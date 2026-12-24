import { getGitHubRepoStats } from '../lib/github';

// Publish the same snapshot as the badge, including when these counts were observed.
export async function GET() {
  const stats = await getGitHubRepoStats();
  return Response.json({
    content: process.env.BLOG_CONTENT_HASH ?? null,
    year: new Date().getFullYear(),
    stats: stats && { stars: stats.stars, forks: stats.forks, observedAt: stats.observedAt },
  });
}
