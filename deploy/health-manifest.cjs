const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

function articleFeatures(html) {
  // Match rendered elements, not script text or the badge in the site footer.
  const features = [];
  if (/<pre\b[^>]*\bclass="mermaid"/.test(html)) features.push('mermaid');
  if (/<span class="katex">/.test(html)) features.push('katex');
  if (/<span class="katex-display">/.test(html)) features.push('display-math');
  if (/<img\b[^>]*\bsrcset=/.test(html)) features.push('responsive-image');
  if (/<table\b/.test(html)) features.push('table');
  if (html.includes('id="toc-mobile"')) features.push('toc');
  const blocks = html.match(/<pre class="astro-code\b[^>]*>[\s\S]*?<\/pre>/g) ?? [];
  if (blocks.length) features.push('shiki');
  // Match the fold threshold in src/scripts/code-blocks.ts, per block.
  if (blocks.some(block => (block.match(/class="line"/g) ?? []).length > 30)) features.push('long-code');
  return features;
}

function selectArticleSamples(dist) {
  // search.json follows the same date-descending, slug-tiebreak order as the home page.
  const posts = JSON.parse(fs.readFileSync(path.join(dist, 'search.json'), 'utf8'));
  assert(Array.isArray(posts) && posts.length, 'No article available for deployment health checks');
  const candidates = posts.map(({ slug }) => {
    const segments = typeof slug === 'string' ? slug.split('/') : [];
    assert(segments.length && segments.every(part => part && part !== '.' && part !== '..' && !part.includes('\\')),
      `Invalid article slug: ${slug}`);
    const route = `/posts/${segments.map(encodeURIComponent).join('/')}/`;
    const html = fs.readFileSync(path.join(dist, 'posts', slug, 'index.html'), 'utf8');
    return { slug, route, features: articleFeatures(html) };
  });
  const selected = new Set();
  const covered = new Set();
  function include(article) {
    selected.add(article);
    for (const feature of article.features) covered.add(feature);
  }
  include(candidates[0]);
  // Retain the previous alphabetical sample, even when the latest post changes.
  include(candidates.reduce((first, item) => item.slug < first.slug ? item : first));

  // HTTPS probes run sequentially. Prefer the page covering the most remaining
  // features, breaking ties by publication order. Missing categories need no probe.
  while (true) {
    let best;
    let bestCount = 0;
    for (const article of candidates) {
      const count = article.features.filter(feature => !covered.has(feature)).length;
      if (count > bestCount) {
        best = article;
        bestCount = count;
      }
    }
    if (!best) break;
    include(best);
  }
  return [...selected];
}

// Hash the actual CI output. HTTP checks then catch stale HTML, missing assets,
// and an HTML fallback served with a misleading 200 status.
function createManifest(distDirectory) {
  const dist = path.resolve(distDirectory);
  const samples = selectArticleSamples(dist);
  const routes = ['/', '/search/', '/tags/', ...samples.map(sample => sample.route)];
  const resources = new Map();

  function add(urlPath) {
    const pathname = new URL(urlPath, 'https://health.invalid').pathname;
    const relative = decodeURIComponent(pathname).replace(/^\//, '');
    const file = path.resolve(dist, relative || 'index.html', pathname.endsWith('/') && relative ? 'index.html' : '');
    assert(file.startsWith(`${dist}${path.sep}`), `Resource escapes dist: ${urlPath}`);
    assert(fs.statSync(file).isFile(), `Missing deployment resource: ${urlPath}`);
    resources.set(pathname, file);
  }

  for (const route of routes) {
    add(route);
    const html = fs.readFileSync(resources.get(route), 'utf8');
    // Check assets directly used by these pages, including responsive images.
    for (const element of html.matchAll(/<(?:script|link|img|source)\b[^>]*>/gi)) {
      for (const attribute of element[0].matchAll(/\b(?:src|href|srcset)\s*=\s*["']([^"']*)["']/gi)) {
        const values = /^srcset/i.test(attribute[0])
          ? attribute[1].split(',').map((candidate) => candidate.trim().split(/\s+/)[0])
          : [attribute[1]];
        for (const value of values) {
          if (!value || /^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(value)) continue;
          const url = new URL(value.replaceAll('&amp;', '&'), `https://health.invalid${route}`);
          if (/\.(?:css|m?js|png|svg|webp|avif|jpe?g|gif|ico|woff2)$/i.test(url.pathname)) add(url.pathname);
        }
      }
    }
  }
  // Mermaid loads its renderer via import() instead of an HTML script tag.
  if (samples.some(sample => sample.features.includes('mermaid'))) {
    for (const [url, file] of [...resources]) {
      if (!url.endsWith('.js')) continue;
      const script = fs.readFileSync(file, 'utf8');
      for (const [, src] of script.matchAll(/import\(\s*["']((?:\.\/|\/_astro\/)mermaid[\w.-]*\.js)["']/g)) {
        add(new URL(src, `https://health.invalid${url}`).pathname);
      }
    }
  }
  // Include the social image and the public search/feed endpoints as well.
  for (const resource of ['/og-image.png', '/search.json', '/search-body.json', '/site-state.json', '/robots.txt', '/sitemap-index.xml', '/sitemap-0.xml']) add(resource);
  return [...resources].map(([url, file]) => {
    const checksum = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    return `${checksum}\t${url}`;
  }).join('\n') + '\n';
}

if (require.main === module) {
  assert(process.argv[2] && process.argv[3], 'Usage: node deploy/health-manifest.cjs <dist> <manifest.tsv>');
  fs.writeFileSync(process.argv[3], createManifest(process.argv[2]));
}

module.exports = { createManifest };
