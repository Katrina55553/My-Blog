import { getSortedPosts } from '../lib/posts';
import { extractSearchBody } from '../lib/search-body';

export async function GET() {
  const posts = await getSortedPosts();
  return Response.json(Object.fromEntries(posts.map(post => [post.slug, extractSearchBody(post.body)])));
}
