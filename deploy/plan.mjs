import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isRepoStats, refreshRepoStats } from '../src/lib/github.ts';

// Read the active release, so a failed deployment or rollback cannot advance the baseline.
async function readPublishedState(request) {
  try {
    const response = await request(`https://blog.cogod.cn/site-state.json?t=${Date.now()}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const state = await response.json();
    if (!/^[a-f0-9]{64}$/.test(state?.content) || !Number.isInteger(state.year) ||
        (state.stats !== null && !isRepoStats(state.stats))) {
      throw new Error('Invalid published state');
    }
    return state;
  } catch (error) {
    console.warn(`Could not confirm the active release (${error.message}). Proceeding with publication.`);
    return null;
  }
}

export async function planDeployment({ event, content, year = new Date().getFullYear(), file, request = fetch }) {
  if (!/^[a-f0-9]{64}$/.test(content)) throw new Error('Missing site content digest');
  const scheduled = event === 'schedule';
  const active = await readPublishedState(request);
  const counts = await refreshRepoStats(file, request, active?.stats);
  const stats = counts ? { stars: counts.stars, forks: counts.forks, observedAt: counts.observedAt } : null;
  const unchanged = active?.content === content && active.year === year &&
    active.stats?.stars === stats?.stars && active.stats?.forks === stats?.forks;
  return { publish: !scheduled || !unchanged, stats };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { BLOG_CONTENT_HASH: content, GITHUB_EVENT_NAME: event, GITHUB_OUTPUT } = process.env;
  const { publish, stats } = await planDeployment({ event, content });
  appendFileSync(GITHUB_OUTPUT, `publish=${publish}\ncontent=${content}\nstats=${JSON.stringify(stats)}\n`);
  console.log(publish ? 'Building the site.' : 'Published content and GitHub counts are unchanged. Skipping build and deploy.');
}
