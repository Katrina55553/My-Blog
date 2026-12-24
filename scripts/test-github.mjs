import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { planDeployment } from '../deploy/plan.mjs';
import { getGitHubRepoStats, refreshRepoStats } from '../src/lib/github.ts';

const content = 'a'.repeat(64);
const stats = { stars: 50, forks: 2, observedAt: 1700000000000 };
const active = { content, year: 2026, stats };
const success = ({ stars, forks }) => Response.json({ stargazers_count: stars, forks_count: forks });
const offline = () => { throw new Error('offline'); };

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'blog-github-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  t.mock.method(console, 'warn', () => {});
  t.mock.method(Date, 'now', () => stats.observedAt);
  return join(dir, 'counts.json');
}

test('only valid GitHub counts replace the last good snapshot, including decreases and zero', async t => {
  const file = fixture(t);
  assert.equal(await refreshRepoStats(file, offline), null);
  assert.deepEqual(await refreshRepoStats(file, () => success(stats)), stats);
  const updated = { ...stats, stars: 0, forks: 1 };
  assert.deepEqual(await refreshRepoStats(file, () => success(updated)), updated);
  const cached = readFileSync(file, 'utf8');
  for (const fail of [
    offline, () => { throw new DOMException('Timeout', 'TimeoutError'); },
    () => new Response('', { status: 403 }), () => new Response('', { status: 503 }),
    () => new Response('invalid JSON'), () => Response.json({ stargazers_count: 3 }),
    () => success({ stars: -1, forks: 0 }), () => success({ stars: 1, forks: 1.5 }),
    () => success({ stars: '1', forks: 0 }),
  ]) {
    assert.deepEqual(await refreshRepoStats(file, fail), updated);
    assert.equal(readFileSync(file, 'utf8'), cached);
  }
});

test('corrupt or unrelated cache is ignored and a write failure does not discard fresh counts', async t => {
  const file = fixture(t);
  for (const raw of ['{', JSON.stringify({ repository: 'other/project', stats }),
    JSON.stringify({ repository: 'Katrina55553/My-Blog', stats: { ...stats, forks: -1 } }),
    JSON.stringify({ repository: 'Katrina55553/My-Blog', stats: { ...stats, observedAt: stats.observedAt + 1 } })]) {
    writeFileSync(file, raw);
    assert.equal(await refreshRepoStats(file, offline), null);
  }
  assert.deepEqual(await refreshRepoStats(join(file, 'blocked'), () => success(stats)), stats);
});

test('CI builds consume exactly the planned counts without a second request', async t => {
  const prior = process.env.BLOG_GITHUB_STATS;
  t.after(() => {
    if (prior === undefined) delete process.env.BLOG_GITHUB_STATS;
    else process.env.BLOG_GITHUB_STATS = prior;
  });
  const request = t.mock.method(globalThis, 'fetch', offline);
  for (const snapshot of [stats, null, { ...stats, stars: 0, forks: 0 }]) {
    process.env.BLOG_GITHUB_STATS = JSON.stringify(snapshot);
    assert.deepEqual(await getGitHubRepoStats(), snapshot);
  }
  assert.equal(request.mock.callCount(), 0);
});

function plan(file, { event = 'schedule', live = active, api = () => success(stats), year = 2026 } = {}) {
  return planDeployment({
    file, content, event, year,
    request: (url) => {
      if (new URL(url).hostname === 'api.github.com') return api();
      assert.equal(new URL(url).pathname, '/site-state.json');
      return live === null ? new Response('', { status: 404 }) : Response.json(live);
    },
  });
}

test('only unchanged schedules skip. Changes, missing release state and explicit runs publish', async t => {
  const file = fixture(t);
  assert.deepEqual(await plan(file), { publish: false, stats });
  for (const options of [
    { event: 'push' }, { event: 'workflow_dispatch' }, { year: 2027 }, { live: null },
    { live: { ...active, content: 'b'.repeat(64) } }, { live: { ...active, stats: null } },
    { live: { ...active, stats: { ...stats, stars: 49 } } },
    { live: { ...active, stats: { ...stats, forks: 3 } } },
  ]) {
    assert.deepEqual(await plan(file, options), { publish: true, stats });
  }
});

test('a first outage hides counts and only skips when that state is already published', async t => {
  const file = fixture(t);
  assert.deepEqual(await plan(file, { api: offline, live: null }), { publish: true, stats: null });
  const live = { ...active, stats: null };
  assert.deepEqual(await plan(file, { api: offline, live }), { publish: false, stats: null });
  assert.deepEqual(await plan(file, { api: offline, live: { ...live, content: 'invalid' } }), { publish: true, stats: null });
  assert.deepEqual(await plan(file, { live }), { publish: true, stats });
});

test('the live release is the baseline even after failed deployments or cache eviction', async t => {
  const file = fixture(t);
  assert.deepEqual(await plan(file, { api: offline }), { publish: false, stats });
  const changed = { ...stats, stars: 51 };
  assert.deepEqual(await plan(file, { api: () => success(changed) }), { publish: true, stats: changed });
  // The API snapshot was saved but deployment failed. The next run must retry.
  assert.deepEqual(await plan(file, { api: offline }), { publish: true, stats: changed });
  const live = { ...active, stats: changed };
  assert.deepEqual(await plan(file, { live, api: offline }), { publish: false, stats: changed });
  assert.deepEqual(await plan(file, { live }), { publish: true, stats });
});

test('an older cache cannot overwrite newer published counts when the API fails', async t => {
  const file = fixture(t);
  const older = { ...stats, stars: 53, observedAt: stats.observedAt - 10000 };
  writeFileSync(file, JSON.stringify({ repository: 'Katrina55553/My-Blog', stats: older }));
  assert.deepEqual(await plan(file, { api: offline }), { publish: false, stats });
  assert.deepEqual(await refreshRepoStats(file, offline), stats);
  assert.deepEqual(await plan(file, { api: offline, live: null }), { publish: true, stats });
  // The timestamp itself must never trigger a rebuild.
  const live = { ...active, stats: { ...stats, observedAt: older.observedAt } };
  assert.deepEqual(await plan(file, { live }), { publish: false, stats });
});
