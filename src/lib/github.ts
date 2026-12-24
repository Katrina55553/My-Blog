import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

interface GitHubRepoStats {
  stars: number;
  forks: number;
  observedAt: number;
}

const repository = 'Katrina55553/My-Blog';
const cacheFile = resolve('.astro/github-repo-stats.json');

export function isRepoStats(value: unknown): value is GitHubRepoStats {
  if (!value || typeof value !== 'object') return false;
  const { stars, forks, observedAt } = value as GitHubRepoStats;
  return Number.isSafeInteger(stars) && stars >= 0 && Number.isSafeInteger(forks) && forks >= 0 &&
    Number.isSafeInteger(observedAt) && observedAt > 0 && observedAt <= Date.now();
}

async function readCache(file: string): Promise<GitHubRepoStats | null> {
  try {
    const data = JSON.parse(await readFile(file, 'utf8'));
    if (data?.repository === repository && isRepoStats(data.stats)) return data.stats;
    console.warn('Ignoring invalid GitHub statistics cache.');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.warn('Could not read the GitHub statistics cache.');
    }
  }
  return null;
}

async function writeCache(file: string, stats: GitHubRepoStats) {
  const temporary = file + '.' + randomUUID() + '.tmp';
  try {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(temporary, JSON.stringify({ repository, stats }), 'utf8');
    await rename(temporary, file);
  } catch {
    await rm(temporary, { force: true }).catch(() => {});
    console.warn('Could not persist GitHub statistics. Using the fresh counts for this build.');
  }
}

export async function refreshRepoStats(file = cacheFile, request = fetch, published: GitHubRepoStats | null = null) {
  const cached = await readCache(file);
  // A cache upload and a deployment can fail independently. Either copy can be newer.
  let stats = published && (!cached || published.observedAt > cached.observedAt) ? published : cached;
  try {
    const response = await request(`https://api.github.com/repos/${repository}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'my-blog-build',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`GitHub API returned ${response.status}`);
    const data = await response.json();
    const fresh = { stars: data?.stargazers_count, forks: data?.forks_count, observedAt: Date.now() };
    if (!isRepoStats(fresh)) throw new Error('Invalid GitHub repository counts');
    if (stats?.stars !== fresh.stars || stats.forks !== fresh.forks) stats = fresh;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.warn(`GitHub statistics unavailable (${reason}). ${stats ? 'Using cached counts.' : 'No cached counts.'}`);
  }
  if (stats && stats !== cached) await writeCache(file, stats);
  return stats;
}

let repoStatsPromise: Promise<GitHubRepoStats | null> | undefined;

export function getGitHubRepoStats(): Promise<GitHubRepoStats | null> {
  // CI passes the decision step's exact snapshot, including an explicit cache miss.
  const snapshot = process.env.BLOG_GITHUB_STATS;
  if (snapshot !== undefined) {
    const stats: unknown = JSON.parse(snapshot);
    if (stats !== null && !isRepoStats(stats)) throw new Error('Invalid BLOG_GITHUB_STATS');
    return Promise.resolve(stats);
  }
  return repoStatsPromise ??= refreshRepoStats();
}
