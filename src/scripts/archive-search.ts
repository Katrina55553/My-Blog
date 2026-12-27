import { POSTS_PER_PAGE } from '../lib/pagination';
import { createFontFallback } from './search-fonts';
import { bodyExcerpt, buildSearchIndex, highlightRanges, parseQuery, searchPosts, type SearchPost } from '../lib/search';

function highlight(element: Element, value: string, terms: string[]) {
  const fragment = document.createDocumentFragment();
  let offset = 0;
  for (const { start, end } of highlightRanges(value, terms)) {
    const mark = document.createElement('mark');
    mark.textContent = value.slice(start, end);
    fragment.append(value.slice(offset, start), mark);
    offset = end;
  }
  fragment.append(value.slice(offset));
  element.replaceChildren(fragment);
}

function isSearchPost(value: unknown): value is SearchPost {
  if (!value || typeof value !== 'object') return false;
  const post = value as Record<string, unknown>;
  return typeof post.title === 'string' && typeof post.slug === 'string'
    && typeof post.description === 'string' && typeof post.date === 'string'
    && Number.isFinite(Date.parse(post.date))
    && Array.isArray(post.tags) && post.tags.every((tag) => typeof tag === 'string');
}

async function initializeSearch() {
  const input = document.getElementById('archive-search') as HTMLInputElement;
  const tag = document.getElementById('search-tag') as HTMLSelectElement;
  const sort = document.getElementById('search-sort') as HTMLSelectElement;
  const clear = document.getElementById('clear-search')!;
  const header = document.getElementById('search-results-header')!;
  const bodyError = document.getElementById('body-load-error')!;
  const list = document.getElementById('archive-list')!;
  const count = document.getElementById('result-count')!;
  const empty = document.getElementById('search-empty')!;
  const pagination = document.getElementById('search-pagination')!;
  const cardTemplate = document.getElementById('search-card-template') as HTMLTemplateElement | null;
  const ensureRegular = createFontFallback('400');
  const ensureSemibold = createFontFallback('600');

  const response = await fetch('/search.json');
  if (!response.ok) throw new Error('Unable to load search index');
  const data: unknown = await response.json();
  if (!Array.isArray(data) || !data.every(isSearchPost)) throw new Error('Invalid search index');
  const posts = data;
  let index = buildSearchIndex(posts);
  let bodyState: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  let query = '';
  let requestedPage = 1;

  async function loadBodies() {
    bodyState = 'loading';
    try {
      const response = await fetch('/search-body.json', { signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error('Unable to load article text');
      const bodies = await response.json();
      if (!bodies || !posts.every(post => typeof bodies[post.slug] === 'string')) {
        throw new Error('Incomplete article text');
      }
      index = buildSearchIndex(posts, bodies);
      bodyState = 'ready';
    } catch {
      bodyState = 'failed';
    }
    // The query or browser history may have changed while the request was in flight.
    if (query) render();
  }

  // Reuse the server-rendered group shell and shared PostCard template.
  // Cloned article metadata is assigned as text, never parsed as HTML.
  const groupTemplate = list.querySelector<HTMLElement>('[data-year]')?.cloneNode(true) as HTMLElement | undefined;
  groupTemplate?.querySelector('[data-post-list]')!.replaceChildren();

  function createCard(hit: ReturnType<typeof searchPosts>[number], terms: string[]) {
    const { post, body, bodyHits } = hit;
    const card = cardTemplate!.content.firstElementChild!.cloneNode(true) as HTMLElement;
    card.dataset.slug = post.slug;
    card.classList.remove('reveal');
    const title = card.querySelector<HTMLAnchorElement>('[data-post-title]')!;
    ensureSemibold(post.title);
    highlight(title, post.title, terms);
    title.href = `/posts/${post.slug}/`;
    const description = card.querySelector('[data-post-description]')!;
    if (!bodyHits.length || hit.descriptionHit) {
      ensureRegular(post.description);
      highlight(description, post.description, terms);
    }
    if (bodyHits.length) {
      // Keep the summary if another keyword was only found there.
      const excerpt = hit.descriptionHit ? description.cloneNode(false) as Element : description;
      excerpt.setAttribute('data-excerpt', '');
      const snippet = bodyExcerpt(body, bodyHits);
      ensureRegular(snippet);
      highlight(excerpt, snippet, terms);
      if (excerpt !== description) description.after(excerpt);
    }
    const time = card.querySelector('time')!;
    time.dateTime = post.date;
    time.textContent = post.date;
    const tags = card.querySelector<HTMLElement>('[data-post-tags]')!;
    const tagTemplate = tags.querySelector('a')!;
    tags.replaceChildren(...post.tags.map((tag) => {
      const link = tagTemplate.cloneNode(true) as HTMLAnchorElement;
      link.href = `/tags/${encodeURIComponent(tag)}/`;
      const hash = link.firstElementChild!;
      highlight(link, tag, terms);
      link.prepend(hash);
      return link;
    }));
    return card;
  }

  function readLocation() {
    const params = new URLSearchParams(window.location.search);
    input.value = (params.get('q') || '').slice(0, input.maxLength);
    query = input.value.trim();
    tag.value = params.get('tag') || '';
    if (tag.selectedIndex < 0) tag.selectedIndex = 0;
    sort.value = query && params.get('sort') === 'date' ? 'date' : 'relevance';
    const page = Number(params.get('page') || '1');
    requestedPage = Number.isSafeInteger(page) && page > 0 ? page : 1;
  }

  function updateLocation(mode: 'push' | 'replace') {
    const url = new URL(window.location.href);
    if (query) url.searchParams.set('q', query);
    else url.searchParams.delete('q');
    if (tag.value) url.searchParams.set('tag', tag.value);
    else url.searchParams.delete('tag');
    if (query && sort.value === 'date') url.searchParams.set('sort', 'date');
    else url.searchParams.delete('sort');
    if (requestedPage > 1) url.searchParams.set('page', String(requestedPage));
    else url.searchParams.delete('page');
    if (url.href !== window.location.href) {
      if (mode === 'push') history.pushState(null, '', url);
      else history.replaceState(null, '', url);
    }
  }

  function render(mode: 'push' | 'replace' = 'replace', initial = false) {
    ensureRegular(input.value);
    const terms = parseQuery(query);
    const searching = terms.length > 0;
    if (searching && bodyState === 'idle') void loadBodies();
    const pending = searching && bodyState === 'loading';
    const matches = searchPosts(index, terms, tag.value, sort.value === 'date');
    const totalPages = Math.ceil(matches.length / POSTS_PER_PAGE);
    // A metadata-only fallback can show fewer pages. Keep the requested page for retries.
    const currentPage = pending ? requestedPage : Math.min(requestedPage, totalPages || 1);
    if (!searching || bodyState === 'ready') requestedPage = currentPage;
    clear.hidden = !input.value;
    header.hidden = !searching;
    sort.hidden = matches.length < 2;
    bodyError.hidden = !searching || bodyState !== 'failed';
    count.textContent = pending ? '正在搜索正文…' : matches.length ? `找到 ${matches.length} 篇文章` : '没有找到匹配的文章';
    empty.hidden = pending || matches.length > 0;
    updateLocation(mode);
    pagination.dispatchEvent(new CustomEvent('pagination:update', {
      detail: { current: currentPage, total: pending ? 0 : totalPages },
    }));
    if (initial && !searching && !tag.value && currentPage === 1) return;

    const start = (currentPage - 1) * POSTS_PER_PAGE;
    const pagePosts = matches.slice(start, start + POSTS_PER_PAGE);
    if (!pagePosts.length) {
      list.replaceChildren();
      return;
    }
    if (searching) {
      // Relevance order can cross year boundaries. Do not regroup the ranked hits.
      const grid = groupTemplate!.querySelector('[data-post-list]')!.cloneNode(false) as HTMLElement;
      grid.append(...pagePosts.map(hit => createCard(hit, terms)));
      list.replaceChildren(grid);
      return;
    }
    const yearCounts = new Map<string, number>();
    for (const { post } of matches) {
      const year = post.date.slice(0, 4);
      yearCounts.set(year, (yearCounts.get(year) ?? 0) + 1);
    }

    const groups = new Map<string, HTMLElement>();
    const fragment = document.createDocumentFragment();
    pagePosts.forEach(hit => {
      const year = hit.post.date.slice(0, 4);
      let group = groups.get(year);
      if (!group) {
        group = groupTemplate!.cloneNode(true) as HTMLElement;
        group.dataset.year = year;
        group.querySelector('h2')!.textContent = year;
        group.querySelector('[data-year-count]')!.textContent = `${yearCounts.get(year)} 篇文章`;
        groups.set(year, group);
        fragment.append(group);
      }
      group.querySelector('[data-post-list]')!.append(createCard(hit, terms));
    });
    list.replaceChildren(fragment);
  }

  await customElements.whenDefined('blog-pagination');
  function changeQuery() {
    query = input.value.trim();
    if (!query) sort.value = 'relevance';
    requestedPage = 1;
    render();
  }
  function clearQuery() {
    input.value = '';
    changeQuery();
    input.focus();
  }
  input.addEventListener('input', event => {
    if (!(event as InputEvent).isComposing) changeQuery();
  });
  input.addEventListener('compositionend', changeQuery);
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.isComposing) clearQuery();
  });
  clear.addEventListener('click', clearQuery);
  document.getElementById('reset-search')!.addEventListener('click', () => {
    tag.value = '';
    clearQuery();
  });
  document.getElementById('retry-search')!.addEventListener('click', () => {
    bodyState = 'idle';
    render();
  });
  for (const select of [tag, sort]) {
    select.addEventListener('change', () => {
      requestedPage = 1;
      render('push');
    });
  }
  pagination.addEventListener('pagination:change', (event) => {
    const page = (event as CustomEvent<{ page: number }>).detail.page;
    if (page === requestedPage) return;
    requestedPage = page;
    render('push');
    pagination.querySelector<HTMLAnchorElement>('a[aria-current="page"]')?.focus({ preventScroll: true });
    list.scrollIntoView({ block: 'start' });
  });
  window.addEventListener('popstate', () => {
    readLocation();
    render();
  });
  readLocation();
  render('replace', true);
  tag.disabled = false;
  input.disabled = false;
  input.setAttribute('aria-busy', 'false');
}

void initializeSearch().catch(() => {
  document.getElementById('search-load-error')!.hidden = false;
  document.getElementById('archive-search')!.setAttribute('aria-busy', 'false');
});
