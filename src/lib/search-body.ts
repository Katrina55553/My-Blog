import type { Nodes } from 'mdast';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath);

export function extractSearchBody(markdown: string): string {
  const examples: string[] = [];

  function text(node: Nodes): string {
    if (node.type === 'text' || node.type === 'inlineCode' || node.type === 'inlineMath') return node.value;
    if (node.type === 'code' && node.lang?.toLowerCase() !== 'mermaid') examples.push(node.value);
    if (!('children' in node)) return ' ';

    // Inline formatting must not split Chinese words. Separate paragraphs and table cells.
    const value = node.children.map(text).join('');
    if (node.type === 'link' && /^(?:https?:\/\/|www\.)/i.test(value)) return ' ';
    return node.type === 'paragraph' || node.type === 'heading' || node.type === 'tableCell' ? value + ' ' : value;
  }

  // A source line wrap between Han characters should not split a search phrase.
  const prose = text(parser.parse(markdown)).replace(/(?<=\p{Script=Han})\r?\n(?=\p{Script=Han})/gu, '');
  // Prefer prose in result snippets while keeping code-only identifiers searchable.
  return [prose, ...examples].join(' ')
    .replace(/data:image\/[\w.+-]+;base64,[\w+/=]+/gi, ' ')
    .replace(/https?:\/\/[^\s"'<>]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
