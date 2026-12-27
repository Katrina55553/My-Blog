const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { gzipSync } = require('node:zlib');
const { create: readFont } = require('fontkitten');
const { createManifest } = require('../deploy/health-manifest.cjs');

const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');

function filesUnder(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = path.join(directory, entry.name);
    return entry.isDirectory() ? filesUnder(fullPath) : [fullPath];
  });
}

const files = filesUnder(dist);
const htmlFiles = files.filter((file) => file.endsWith('.html'));
const allHtml = htmlFiles.map((file) => fs.readFileSync(file, 'utf8')).join('\n');
const assetFiles = filesUnder(path.join(dist, '_astro'));

assert(fs.existsSync(path.join(dist, '404.html')), 'custom 404 page was not built');

const siteState = JSON.parse(fs.readFileSync(path.join(dist, 'site-state.json'), 'utf8'));
const home = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
assert.equal(siteState.year, new Date().getFullYear());
if (siteState.content !== null) assert.match(siteState.content, /^[a-f0-9]{64}$/);
if (process.env.BLOG_CONTENT_HASH !== undefined) assert.equal(siteState.content, process.env.BLOG_CONTENT_HASH);
if (process.env.BLOG_GITHUB_STATS !== undefined) {
  assert.deepEqual(siteState.stats, JSON.parse(process.env.BLOG_GITHUB_STATS), 'build used different counts from the plan');
}
assert(home.includes('href="https://github.com/Katrina55553/My-Blog"'), 'missing repository link');
if (siteState.stats === null) {
  assert(!home.includes('class="github-badge-stats '), 'unavailable GitHub counts should be hidden');
} else {
  const { stars, forks, observedAt } = siteState.stats;
  assert([stars, forks].every(n => Number.isSafeInteger(n) && n >= 0));
  assert(Number.isSafeInteger(observedAt) && observedAt > 0);
  const label = `${stars} ${stars === 1 ? 'star' : 'stars'}, ${forks} ${forks === 1 ? 'fork' : 'forks'}`;
  assert(home.includes(`aria-label="${label}"`), 'repository badge disagrees with the published state');
  const badge = home.split('class="github-badge-stats ')[1]?.split('</a>')[0] ?? '';
  assert.deepEqual([...badge.matchAll(/<span>(\d+)<\/span>/g)].map(m => Number(m[1])), [stars, forks]);
}

const canonicalRedirectSource = '^/[^.]*[^/]$';
const canonicalRedirect = new RegExp(canonicalRedirectSource);
const nginx = fs.readFileSync(path.join(root, 'deploy', 'nginx.conf'), 'utf8');
assert(nginx.includes(`$uri ~ ${canonicalRedirectSource}`), 'nginx has an unsafe canonical redirect');
assert(nginx.includes('root /var/www/my-blog/current;'), 'nginx must serve the active release');
assert(nginx.includes('error_page 404 /404.html;'), 'nginx must serve the custom 404 page');

for (const url of ['/404.html', '/robots.txt', '/sitemap-0.xml', '/search.json', '/og-image.png', '/']) {
  assert(!canonicalRedirect.test(url), `static URL would be redirected: ${url}`);
}
for (const url of ['/posts/docker-guide', '/posts/not-found', '/page/2', '/tags/ACM']) {
  assert(canonicalRedirect.test(url), `extensionless page would not be canonicalized: ${url}`);
}

const builtUrls = new Set();
for (const file of files) {
  const relative = path.relative(dist, file).replaceAll(path.sep, '/');
  const url = relative === 'index.html'
    ? '/'
    : relative.endsWith('/index.html')
      ? `/${relative.slice(0, -'index.html'.length)}`
      : `/${relative}`;
  assert(!canonicalRedirect.test(url), `built URL would be redirected: ${url}`);
  builtUrls.add(url);
}

// Read the same alias table shipped to Nginx. Every target must be a real
// article, and no alias may intercept an existing page (including a target).
const redirectMap = nginx.match(/map\s+\$blog_post_slug\s+\$blog_post_redirect\s*\{([^}]*)\}/);
assert(redirectMap, 'missing Nginx post redirect map');
const aliases = new Set();
for (const raw of redirectMap[1].split('\n')) {
  const line = raw.split('#')[0].trim();
  if (!line || /^default\s+"";$/.test(line)) continue;
  const entry = line.match(/^([\p{L}\d_-]+)\s+(\/posts\/[a-z0-9_-]+\/);$/u);
  assert(entry, `invalid post redirect: ${line}`);
  const [, slug, target] = entry;
  const source = `/posts/${slug.toLowerCase()}/`;
  assert(!aliases.has(source), `duplicate post redirect: ${source}`);
  assert(!builtUrls.has(source), `post redirect shadows a published page: ${source}`);
  assert(builtUrls.has(target), `missing post redirect target: ${source} -> ${target}`);
  aliases.add(source);
}
assert(aliases.size > 0, 'empty Nginx post redirect map');

const og = fs.readFileSync(path.join(dist, 'og-image.png'));
assert.equal(og.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'OG image is not a PNG');
assert(allHtml.includes('/og-image.png'), 'pages do not reference the PNG OG image');
assert(!allHtml.includes('cdn.jsdelivr.net/npm/mermaid'), 'Mermaid still uses jsDelivr');

const legacyWoff = assetFiles.filter((file) => path.extname(file) === '.woff');
assert.deepEqual(legacyWoff, [], 'legacy .woff assets were emitted');

const cssFiles = assetFiles.filter((file) => file.endsWith('.css'));
const cssSources = cssFiles.map((file) => fs.readFileSync(file));
const cssBytes = cssSources.reduce((sum, source) => sum + source.length, 0);
const cssGzipBytes = cssSources.reduce((sum, source) => sum + gzipSync(source).length, 0);
// unicode-range declarations increase CSS size but let browsers fetch only the
// Chinese font slices needed by a page, instead of two 1.5 MB font files.
assert(cssBytes < 320 * 1024, `CSS budget exceeded: ${cssBytes} bytes`);
assert(cssGzipBytes < 112 * 1024, `Compressed CSS budget exceeded: ${cssGzipBytes} bytes`);
const chineseFonts = assetFiles.filter((file) => path.basename(file).startsWith('noto-serif-sc-'));
for (const file of chineseFonts) {
  assert(file.endsWith('.woff2'), `unexpected Chinese font format: ${file}`);
  assert(fs.statSync(file).size < 64 * 1024, `Chinese font slice exceeds 64 KiB: ${file}`);
}

// The full Fontsource ranges must stay in separate, independently loadable sheets.
const fallbackSheets = new Map();
for (const weight of [400, 600]) {
  const pattern = new RegExp(`noto-serif-sc-\\d+-${weight}-normal`);
  const matches = cssFiles.filter((_, i) => pattern.test(cssSources[i].toString()));
  assert.equal(matches.length, 1, `expected one ${weight} fallback stylesheet`);
  const href = '/_astro/' + path.basename(matches[0]);
  const css = fs.readFileSync(matches[0], 'utf8');
  const source = fs.readFileSync(require.resolve(`@fontsource/noto-serif-sc/${weight}.css`), 'utf8');
  const expected = [...source.matchAll(/files\/(noto-serif-sc-[\w-]+)\.woff2/g)].map(m => m[1]);
  const slices = [...css.matchAll(/url\((\/_astro\/(noto-serif-sc-[\w-]+)\.[\w-]+\.woff2)\)/g)];
  assert(expected.length > 0 && slices.every(([, url]) => builtUrls.has(url)), `missing fallback asset for ${weight}`);
  assert.deepEqual(slices.map(m => m[2]).sort(), expected.sort(), `incomplete ${weight} fallback`);
  assert.equal((css.match(/unicode-range:/g) ?? []).length, expected.length, `missing unicode ranges in ${href}`);
  fallbackSheets.set(weight, href);
}

// Check the deployed stylesheet and the font files it actually references.
function readHashedAsset(file) {
  const bytes = fs.readFileSync(file);
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  assert(path.basename(file).includes(`.${hash}.`), `incorrect asset hash: ${file}`);
  return bytes;
}

const siteCss = cssFiles.find(file => path.basename(file).startsWith('chinese-fonts.'));
assert(siteCss, 'missing Chinese subset stylesheet');
assert(fs.existsSync(path.join(dist, 'noto-serif-sc-license.txt')), 'missing Noto Serif SC license');
const siteHref = '/_astro/' + path.basename(siteCss);
const coverage = new Map([[400, new Map()], [600, new Map()]]);
const sliceSizes = new Map();
for (const face of readHashedAsset(siteCss).toString().trim().split('\n')) {
  const weight = Number(face.match(/font-weight:(\d+)/)?.[1]);
  const filename = face.match(/url\(\/_astro\/(noto-serif-sc-site-[\w.-]+\.woff2)\)/)?.[1];
  const chars = coverage.get(weight);
  assert(chars && filename && face.includes('font-display:swap'), `invalid font face: ${filename}`);
  const bytes = readHashedAsset(path.join(dist, '_astro', filename));
  sliceSizes.set(filename, bytes.length);
  const font = readFont(bytes);
  assert.equal(font['OS/2'].usWeightClass, weight, `unexpected font weight: ${filename}`);
  for (const [, hex] of face.matchAll(/U\+([0-9a-f]+)/gi)) {
    const code = parseInt(hex, 16);
    assert(!chars.has(code) && font.hasGlyphForCodePoint(code), `missing or duplicate U+${hex}: ${filename}`);
    chars.set(code, filename);
  }
}

const chineseChars = text => new Set(text.match(/[\p{Script=Han}\u3000-\u303f\uff00-\uffef]/gu));
const siteChars = chineseChars(allHtml);
for (const [weight, chars] of coverage) {
  const source = readFont(fs.readFileSync(require.resolve(
    `@fontsource/noto-serif-sc/files/noto-serif-sc-chinese-simplified-${weight}-normal.woff2`,
  )));
  for (const char of siteChars) {
    const code = char.codePointAt(0);
    if (source.hasGlyphForCodePoint(code)) assert(chars.has(code), `missing ${weight} glyph: ${char}`);
  }
}

function checkPostFormatting(html, route) {
  assert.equal((html.match(/<h1\b/gi) ?? []).length, 1, `Expected one article title in ${route}`);
  // Preserve the text on both sides of inline code, but ignore Markdown examples in code.
  const prose = html
    .replace(/<(pre|code|script|style|math)\b[^>]*>[\s\S]*?<\/\1>/gi, '…')
    .replace(/<\/(?:p|li|td|th|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  const marker = prose.match(/\*\*(?!\s)[^*\n]+(?<!\s)\*\*/);
  assert(!marker, `Unrendered Markdown in ${route}: ${marker?.[0]}`);
}

// Count each matching or preloaded site slice once, conservatively including both weights.
const pageFonts = new Map();
for (const file of htmlFiles) {
  const html = fs.readFileSync(file, 'utf8');
  assert(html.includes(`rel="stylesheet" href="${siteHref}"`), `missing font stylesheet: ${file}`);
  const chars = chineseChars(html);
  const head = html.split('</head>')[0];
  const activeHead = head.replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, '');
  for (const [weight, href] of fallbackSheets) {
    const needsFallback = [...chars].some(char => !coverage.get(weight).has(char.codePointAt(0)));
    assert.equal(activeHead.includes(href), needsFallback, `wrong ${weight} fallback loading on ${file}`);
    if (file === path.join(dist, 'search', 'index.html')) {
      assert(head.includes(href), `search missing ${weight} fallback`);
    }
  }
  const slices = new Set();
  for (const [, name] of html.matchAll(/href="\/_astro\/(noto-serif-sc-site-[\w.-]+\.woff2)"/g)) {
    assert(sliceSizes.has(name), `unknown preloaded font: ${name}`);
    slices.add(name);
  }
  for (const char of chars) {
    for (const chars of coverage.values()) {
      const name = chars.get(char.codePointAt(0));
      if (name) slices.add(name);
    }
  }
  const size = [...slices].reduce((sum, name) => sum + sliceSizes.get(name), 0);
  const route = path.relative(dist, file).replaceAll(path.sep, '/');
  if (route.startsWith('posts/')) {
    checkPostFormatting(html, route);
    assert(!html.includes('class="katex-error"'), `KaTeX failed to render a formula in ${route}`);
  }
  const entry = ['index.html', 'tags/index.html', 'search/index.html'].includes(route);
  assert(size <= (entry ? 176 : 640) * 1024, `Chinese subset budget exceeded: ${route} (${size} bytes)`);
  pageFonts.set(route, size);
}

const imageArticle = fs.readFileSync(
  path.join(dist, 'posts', 'os-core-concepts-notes', 'index.html'),
  'utf8',
);
const optimizedImage = imageArticle.match(/<img[^>]+process-states[^>]+>/i)?.[0] || '';
assert(optimizedImage.includes('.webp'), 'article image was not converted to WebP');
assert(optimizedImage.includes('srcset='), 'article image has no responsive srcset');
assert(optimizedImage.includes('width=') && optimizedImage.includes('height='), 'article image has no intrinsic dimensions');

const plainArticle = fs.readFileSync(path.join(dist, 'posts', 'avoid-ai-code-chaos', 'index.html'), 'utf8');
assert(!plainArticle.includes('katex.min.'), 'KaTeX CSS loaded on a non-math article');

const searchHtml = fs.readFileSync(path.join(dist, 'search', 'index.html'), 'utf8');
const activeSearchHtml = searchHtml.replace(/<template\b[^>]*>[\s\S]*?<\/template>/gi, '');
const searchIndex = JSON.parse(fs.readFileSync(path.join(dist, 'search.json'), 'utf8'));
const searchBodyBytes = fs.readFileSync(path.join(dist, 'search-body.json'));
const searchBodies = JSON.parse(searchBodyBytes);
const bodyGzipBytes = gzipSync(searchBodyBytes).length;
assert.deepEqual(Object.keys(searchBodies).sort(), searchIndex.map(post => post.slug).sort(), 'search indexes disagree');
for (const post of searchIndex) {
  assert.equal(typeof searchBodies[post.slug], 'string', `missing article text: ${post.slug}`);
  assert(!('body' in post), 'article text leaked into the initial search index');
}
assert(!/<link[^>]*href=["']\/search-body\.json/i.test(searchHtml), 'search text must load on demand');
assert(Object.values(searchBodies).some(body => body.trim()), 'article text index is empty');
const pageSize = 6;
assert.equal((activeSearchHtml.match(/<article\b/g) || []).length, Math.min(pageSize, searchIndex.length), 'search must render only the first page of cards');
assert(Buffer.byteLength(searchHtml) < 48 * 1024, 'search HTML exceeds 48 KiB; check repeated scripts/cards');
assert(searchIndex.every((post) => typeof post.date === 'string' && Number.isFinite(Date.parse(post.date))), 'search index dates are missing or invalid');
for (let i = 1; i < searchIndex.length; i++) {
  const previous = searchIndex[i - 1];
  const current = searchIndex[i];
  assert(previous.date > current.date ||
    (previous.date === current.date && previous.slug.localeCompare(current.slug) < 0),
    `unexpected post order: ${previous.slug}, ${current.slug}`);
}
for (let start = 0; start < searchIndex.length; start += pageSize) {
  const route = start === 0 ? '/' : `/page/${start / pageSize + 1}/`;
  const html = fs.readFileSync(path.join(dist, route, 'index.html'), 'utf8');
  const slugs = Array.from(html.matchAll(/href="\/posts\/([^"]+)\/"/g), (match) => match[1]);
  assert.deepEqual(slugs, searchIndex.slice(start, start + pageSize).map(post => post.slug), 'wrong articles on ' + route);
}
assert(plainArticle.includes('id="toc-mobile"'), 'article has no mobile directory');

// Check the actual deployment sample against the rendered site and homepage order.
const healthUrls = createManifest(dist).trim().split('\n').map(line => line.split('\t')[1]);
const sampleUrls = healthUrls.filter(url => url.startsWith('/posts/') && url.endsWith('/'));
assert(sampleUrls.some(url => decodeURIComponent(url) === `/posts/${searchIndex[0].slug}/`), 'latest post missing from health checks');
const sampleHtml = sampleUrls.map(url => fs.readFileSync(path.join(dist, decodeURIComponent(url), 'index.html'), 'utf8')).join('\n');
for (const marker of ['<pre class="mermaid"', 'class="katex-mathml"', 'class="katex-display"', '<pre class="astro-code',
  'data-astro-image=', 'id="toc-mobile"', '<table>']) {
  if (allHtml.includes(marker)) assert(sampleHtml.includes(marker), `health checks do not cover ${marker}`);
}
if (sampleHtml.includes('class="katex-mathml"')) {
  assert(healthUrls.some(url => /\/katex\.min\..+\.css$/.test(url)), 'KaTeX stylesheet missing from health checks');
}
if (sampleHtml.includes('<pre class="mermaid"')) {
  assert(healthUrls.some(url => /\/mermaid[\w.-]*\.js$/.test(url)), 'Mermaid renderer missing from health checks');
}
console.log(`Deployment article samples: ${sampleUrls.join(', ')}`);

function readTagPage(route) {
  const html = fs.readFileSync(path.join(dist, route, 'index.html'), 'utf8');
  for (const [, delay] of html.matchAll(/animation-delay:\s*(\d+)ms/g)) {
    assert(Number(delay) <= 450, `reveal delay exceeds 450ms on ${route}`);
  }
  return html;
}

readTagPage('/tags/');
for (const tag of new Set(searchIndex.flatMap((post) => post.tags))) {
  const posts = searchIndex.filter((post) => post.tags.includes(tag));
  const total = Math.ceil(posts.length / pageSize);
  const base = '/tags/' + tag + '/';
  const pageUrl = (n) => n === 1 ? base : base + 'page/' + n + '/';
  assert(!builtUrls.has(base + 'page/1/'), 'duplicate first page for ' + tag);
  for (let current = 1; current <= total; current++) {
    const route = pageUrl(current);
    const html = readTagPage(route);
    const start = (current - 1) * pageSize;
    const slugs = Array.from(html.matchAll(/href="\/posts\/([^"]+)\/"/g), (match) => match[1]);
    assert.deepEqual(slugs, posts.slice(start, start + pageSize).map((post) => post.slug), 'wrong articles on ' + route);
    const links = [...html.matchAll(/<a href="([^"]+)" data-page="(\d+)"/g)];
    assert.equal(links.length > 0, total > 1, 'unexpected pagination on ' + route);
    for (const [, href, page] of links) {
      assert.equal(decodeURIComponent(href), pageUrl(Number(page)), 'wrong pagination link on ' + route);
    }
  }
}

for (const match of allHtml.matchAll(/href="(\/posts\/[^"#?]+)"/g)) {
  assert(match[1].endsWith('/'), `non-canonical post URL found: ${match[1]}`);
}
for (const match of allHtml.matchAll(/href="(\/page\/\d+[^"#?]*)"/g)) {
  assert(match[1].endsWith('/'), `non-canonical pagination URL found: ${match[1]}`);
}

assert(fs.existsSync(path.join(dist, 'sitemap-index.xml')), 'sitemap index was not built');
assert(
  files.some((file) => /^sitemap-\d+\.xml$/.test(path.basename(file))),
  'numbered sitemap was not built',
);

console.log(`Build verification passed: ${htmlFiles.length} HTML files, ${aliases.size} post redirects, ${cssBytes} CSS bytes (${cssGzipBytes} gzip), search body ${bodyGzipBytes} bytes gzip, Chinese subset bytes: ${pageFonts.get('index.html')} home, ${Math.max(...pageFonts.values())} max.`);
