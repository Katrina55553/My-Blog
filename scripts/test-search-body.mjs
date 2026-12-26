import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractSearchBody } from '../src/lib/search-body.ts';

test('headings, inline formatting and Chinese soft wraps preserve searchable phrases', () => {
  const markdown = [
    '# **主从**复制',
    '',
    '通过 *REPLCONF* 完成**握手**通信，优先级更',
    '高。使用 `PSYNC ? -1` 同步。',
    '',
    '## 全量复制',
    '',
    '缓冲区',
  ].join('\n');
  assert.equal(extractSearchBody(markdown), '主从复制 通过 REPLCONF 完成握手通信，优先级更高。使用 PSYNC ? -1 同步。 全量复制 缓冲区');
});

test('links keep visible labels but bare URLs, image paths and comments are omitted', () => {
  const markdown = [
    '参见[文档](https://example.org/secret)和[参考资料][docs]。',
    '![架构图](../../assets/images/diagram.png)',
    'https://example.org/bare',
    '<!-- hidden -->',
    '',
    '[docs]: https://example.org/docs',
  ].join('\n');
  assert.equal(extractSearchBody(markdown), '参见文档和参考资料。');
});

test('table columns and rows stay separate without Markdown separators', () => {
  const markdown = [
    '| 命令 | 说明 |',
    '| :--- | ---: |',
    '| `PSYNC` | **增量**同步 |',
    '| AUTH | 身份认证 |',
  ].join('\n');
  assert.equal(extractSearchBody(markdown), '命令 说明 PSYNC 增量同步 AUTH 身份认证');
});

test('prose precedes code examples and identifiers survive without diagrams or image data', () => {
  const markdown = [
    '```ts',
    'const db = new PostgreSQLDB();',
    '```',
    '如何选择数据库',
    '```mermaid',
    'graph TD',
    '```',
    '```shell',
    'docker exec -it cache',
    '```',
    '```text',
    'data:image/png;base64,QUJDRA==',
    '```',
    '选择 PostgreSQLDB。',
  ].join('\n');
  assert.equal(extractSearchBody(markdown), '如何选择数据库 选择 PostgreSQLDB。 const db = new PostgreSQLDB(); docker exec -it cache');
});
