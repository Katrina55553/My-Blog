export interface SearchPost {
  title: string;
  slug: string;
  tags: string[];
  description: string;
  date: string;
}

// Keep character offsets aligned with the original text for snippets and marks.
function fold(text: string) {
  return text.replace(/[！-～]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ').replace(/İ/g, 'i').toLowerCase();
}

export function parseQuery(query: string) {
  const terms = new Set<string>();
  for (const match of fold(query).matchAll(/["“]([^"”]+)["”]|[^\s"“”]+/gu)) {
    if (match[1]) {
      const phrase = match[1].trim().replace(/\s+/g, ' ');
      if (phrase) terms.add(phrase);
    } else {
      // Redis集群 and Redis 集群 should work alike. Keep quoted phrases intact.
      for (const part of match[0].match(/\p{Script=Han}+|[^\p{Script=Han}]+/gu) ?? []) terms.add(part);
    }
  }
  return [...terms];
}

export function buildSearchIndex(posts: SearchPost[], bodies: Record<string, string> = {}) {
  return posts.map(post => {
    const body = Object.hasOwn(bodies, post.slug) ? bodies[post.slug] : '';
    return {
      post, body, title: fold(post.title), tags: post.tags.map(fold),
      description: fold(post.description), text: fold(body),
    };
  });
}

type Span = { start: number; end: number };

function wholeWord(text: string, at: number, term: string) {
  return !/[a-z0-9]/.test(text.charAt(at - 1) + text.charAt(at + term.length));
}

function locate(text: string, term: string, from = 0) {
  if (!term) return -1;
  let at = text.indexOf(term, from);
  // Short acronyms like AI and IP should not match main, email or script.
  if (/^[a-z]{1,2}$/.test(term)) {
    while (at >= 0 && !wholeWord(text, at, term)) at = text.indexOf(term, at + 1);
  }
  return at;
}

// The metadata endpoint already orders posts by date and slug. Stable sorting
// preserves that order for ties, as well as for the unfiltered archive.
export function searchPosts(
  index: ReturnType<typeof buildSearchIndex>, terms: string[], tag = '', byDate = false,
) {
  const hits = [];
  const phrase = terms.join(' ');
  for (const { post, title, tags, description, text, body } of index) {
    if (tag && !post.tags.includes(tag)) continue;
    let score = 0;
    let descriptionHit = false;
    const bodyHits: Span[] = [];
    for (const term of terms) {
      const titleAt = locate(title, term);
      if (titleAt >= 0) score += /^[a-z]+$/.test(term) && !wholeWord(title, titleAt, term) ? 6 : 10;
      else if (tags.includes(term)) score += 8;
      else if (tags.some(t => locate(t, term) >= 0)) score += 6;
      else if (locate(description, term) >= 0) {
        score += 4;
        descriptionHit = true;
      } else {
        const start = locate(text, term);
        if (start < 0) {
          score = -1;
          break;
        }
        score += 1;
        bodyHits.push({ start, end: start + term.length });
      }
    }
    if (score < 0) continue;
    if (phrase && title === phrase) score += 10;
    else if (terms.length > 1 && title.includes(phrase)) score += 4;
    hits.push({ post, score, body, bodyHits, descriptionHit });
  }
  return byDate || !terms.length ? hits : hits.sort((a, b) => b.score - a.score);
}

// Combine nearby hits, keeping two short excerpts if the words are far apart.
export function bodyExcerpt(body: string, hits: Span[]) {
  const parts: Span[] = [];
  for (const range of [...hits].sort((a, b) => a.start - b.start)) {
    const prev = parts.at(-1);
    if (prev && range.end - prev.start <= 70) prev.end = Math.max(prev.end, range.end);
    else if (parts.length < 2) parts.push({ ...range });
  }
  return parts.map(({ start, end }) => {
    const from = Math.max(0, start - (parts.length === 1 ? 36 : 14));
    const to = Math.min(body.length, end + (parts.length === 1 ? 62 : 24));
    const before = body.slice(from, start).split(/[。！？；]/).at(-1)!;
    const after = body.slice(end, to).match(/^[^。！？；]*[。！？；]/)?.[0];
    const prefix = from > 0 && before.length === start - from ? '…' : '';
    const suffix = !after && to < body.length ? '…' : '';
    return prefix + (before + body.slice(start, end) + (after ?? body.slice(end, to))).trim() + suffix;
  }).join(' ');
}

// Literal matching keeps code such as C++, [i] and .* out of regular expressions.
export function highlightRanges(value: string, terms: string[]) {
  const text = fold(value);
  const ranges: Span[] = [];
  for (const term of terms) {
    for (let i = locate(text, term); i !== -1; i = locate(text, term, i + term.length)) {
      ranges.push({ start: i, end: i + term.length });
    }
  }
  ranges.sort((a, b) => a.start - b.start);
  const merged: typeof ranges = [];
  for (const range of ranges) {
    const last = merged.at(-1);
    if (last && range.start < last.end) last.end = Math.max(last.end, range.end);
    else merged.push(range);
  }
  return merged;
}
