import { createHash } from 'node:crypto';
import { copyFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { create } from 'fontkitten';
import subsetFont from 'subset-font';

const require = createRequire(import.meta.url);
const entryPages = new Set(['index.html', 'tags/index.html', 'search/index.html']);
const chineseCharacters = /[\p{Script=Han}\u3000-\u303f\uff00-\uffef]/gu;
const sliceLimit = 64 * 1024;
// Most groups fit in one slice at this size. Check the encoded bytes as well.
const charsPerSlice = 290;
const fontOptions = { preserveNameIds: [0, 13, 14] };

// Group shared entry text first, then other listings, then article-only glyphs.
// Keep groups independent so a new home page doesn't shift every slice boundary.
function groupCharacters(pages) {
  const groups = [new Set(), new Set(), new Set()];
  for (const [file, html] of pages) {
    const group = entryPages.has(file) ? 0 : file.startsWith('posts/') ? 2 : 1;
    for (const char of html.match(chineseCharacters) ?? []) {
      groups[group].add(char);
    }
  }
  const seen = new Set();
  return groups.map(group => {
    const chars = [...group].filter(char => !seen.has(char));
    for (const char of chars) seen.add(char);
    return chars.sort();
  });
}

function writeAsset(dir, name, extension, bytes) {
  const digest = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  const file = `${name}.${digest}.${extension}`;
  writeFileSync(join(dir, '_astro', file), bytes);
  return `/_astro/${file}`;
}

async function buildFaces(dir, groups, weight) {
  const file = `@fontsource/noto-serif-sc/files/noto-serif-sc-chinese-simplified-${weight}-normal.woff2`;
  const source = readFileSync(require.resolve(file));
  const font = create(source);
  // Fontsource's numbered slices still handle symbols and rare characters.
  const supported = groups.map(group => group.filter(char => font.hasGlyphForCodePoint(char.codePointAt(0))));
  const base = await subsetFont(source, supported.flat().join(''), { ...fontOptions, targetFormat: 'sfnt' });
  const faces = [];

  async function emit(chars) {
    const bytes = await subsetFont(base, chars.join(''), { ...fontOptions, targetFormat: 'woff2' });
    if (bytes.length >= sliceLimit) {
      if (chars.length === 1) throw new Error(`Oversized glyph: ${chars[0]}`);
      const mid = Math.ceil(chars.length / 2);
      await emit(chars.slice(0, mid));
      await emit(chars.slice(mid));
      return;
    }
    const url = writeAsset(dir, `noto-serif-sc-site-${weight}`, 'woff2', bytes);
    const range = chars.map(char => 'U+' + char.codePointAt(0).toString(16)).join(',');
    const rule = `@font-face{font-family:"Noto Serif SC Site";font-weight:${weight};font-display:swap;src:url(${url}) format("woff2");unicode-range:${range}}`;
    faces.push({ url, rule });
  }

  for (const group of supported) {
    for (let i = 0; i < group.length; i += charsPerSlice) await emit(group.slice(i, i + charsPerSlice));
  }
  return { faces, coverage: new Set(supported.flat()) };
}

// Keep real links for missing glyphs, including when JavaScript is disabled.
// On search, inert templates let the client activate either weight independently.
function selectFallbacks(html, file, coverage) {
  const chars = new Set(html.match(chineseCharacters) ?? []);
  return html.replace(/<link data-cjk-fallback="(400|600)"[^>]*>/g, (link, weight) => {
    const supported = coverage.get(Number(weight));
    for (const char of chars) if (!supported.has(char)) return link;
    return file === 'search/index.html' ? `<template data-cjk-weight="${weight}">${link}</template>` : '';
  });
}

/** @returns {import('astro').AstroIntegration} */
export function chineseFonts() {
  return {
    name: 'chinese-fonts',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const root = fileURLToPath(dir);
        const pages = readdirSync(root, { recursive: true })
          .filter(file => file.endsWith('.html'))
          .map(file => [file.replaceAll('\\', '/'), readFileSync(join(root, file), 'utf8')]);
        const groups = groupCharacters(pages);
        const rules = [];
        const preloads = [];
        const coverage = new Map();
        for (const weight of [400, 600]) {
          const { faces, coverage: supported } = await buildFaces(root, groups, weight);
          coverage.set(weight, supported);
          rules.push(...faces.map(face => face.rule));
          preloads.push(`<link rel="preload" href="${faces[0].url}" as="font" type="font/woff2" crossorigin>`);
        }
        const url = writeAsset(root, 'chinese-fonts', 'css', rules.join('\n'));
        const stylesheet = `<link rel="stylesheet" href="${url}">`;
        copyFileSync(require.resolve('@fontsource/noto-serif-sc/LICENSE'), join(root, 'noto-serif-sc-license.txt'));
        for (const [file, html] of pages) {
          const links = entryPages.has(file) ? preloads.join('') + stylesheet : stylesheet;
          const page = selectFallbacks(html, file, coverage);
          writeFileSync(join(root, file), page.replace('</head>', links + '</head>'));
        }
        logger.info(`Generated ${rules.length} shared Chinese font slices for ${pages.length} pages`);
      },
    },
  };
}
