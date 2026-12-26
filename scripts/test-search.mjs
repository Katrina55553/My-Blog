import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bodyExcerpt, buildSearchIndex, highlightRanges, parseQuery, searchPosts } from '../src/lib/search.ts';

// Already sorted by date, as in /search.json.
const posts = [
  { slug: 'body', title: '防雪崩', description: '服务降级', tags: ['架构'], date: '2026-01-02' },
  { slug: 'description', title: '常见问题', description: 'Redis 的使用', tags: ['后端'], date: '2026-01-01' },
  { slug: 'tag', title: '缓存策略', description: '内存淘汰', tags: ['Redis'], date: '2025-05-01' },
  { slug: 'title', title: 'Redis 集群', description: '架构', tags: ['后端'], date: '2024-04-01' },
];
const bodies = { body: '不同主题。使用 Redis 限流。其他细节。', description: '集群', tag: '布隆过滤器', title: 'REPLCONF' };
const index = buildSearchIndex(posts, bodies);
const slugs = (query, ...options) => searchPosts(index, parseQuery(query), ...options).map(hit => hit.post.slug);

test('rank title, tag, summary and body across years, retaining date order for ties and browsing', () => {
  assert.deepEqual(slugs('Redis'), ['title', 'tag', 'description', 'body']);
  assert.deepEqual(slugs('Redis', '', true), posts.map(p => p.slug));
  assert.deepEqual(slugs('   '), posts.map(p => p.slug));
  assert.deepEqual(slugs('', '后端'), ['description', 'title']);
  assert.deepEqual(slugs('Redis', '后端'), ['title', 'description']);
  assert.deepEqual(slugs('Redis', '端'), []);
});

test('AND across fields, repeated words, full-width Latin letters and Chinese input', () => {
  assert.deepEqual(parseQuery('  ＲＥＤＩＳ　布隆过滤器 redis '), ['redis', '布隆过滤器']);
  assert.deepEqual(slugs('Redis集群'), ['title', 'description']);
  assert.deepEqual(slugs('  Redis   集群 后端  REPLCONF '), ['title']);
  assert.deepEqual(slugs('Redis 布隆过滤器'), ['tag']);
  assert.deepEqual(slugs('Redis 不存在'), []);
  assert.deepEqual(slugs('“Redis 集群”'), ['title']);
  assert.deepEqual(slugs('"redis 集群"'), ['title']);
  assert.deepEqual(slugs('"redis集群"'), []);
});

test('metadata searches work without the body index and newly loaded text adds matches', () => {
  const metadata = buildSearchIndex(posts);
  assert.equal(searchPosts(metadata, parseQuery('Redis')).length, 3);
  assert.equal(searchPosts(metadata, parseQuery('布隆过滤器')).length, 0);
  const [hit] = searchPosts(index, parseQuery('服务降级 Redis'));
  assert.equal(hit.descriptionHit, true);
  assert.equal(bodyExcerpt(hit.body, hit.bodyHits), '使用 Redis 限流。');
});

test('distant body matches are shown together without rendering an entire article', () => {
  const body = '开头'.repeat(100) + '计数器' + '中间'.repeat(1000) + '漏桶' + '结尾'.repeat(100);
  const [hit] = searchPosts(buildSearchIndex(posts, { body }), parseQuery('漏桶 计数器'));
  const excerpt = bodyExcerpt(hit.body, hit.bodyHits);
  assert.match(excerpt, /计数器.*漏桶/);
  assert(excerpt.length < 100);
});

test('literal highlighting preserves case and offsets, merges overlaps and skips short substrings', () => {
  const value = 'main email AI ＡＩ C++ .* <img> [x] abcd';
  const ranges = highlightRanges(value, parseQuery('ai c++ .* <img> [x] abc bcd'));
  assert.deepEqual(ranges.map(r => value.slice(r.start, r.end)), ['AI', 'ＡＩ', 'C++', '.*', '<img>', '[x]', 'abcd']);
  assert.deepEqual(highlightRanges('123', []), []);
});
