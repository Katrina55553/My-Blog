import { getSortedPosts } from '../lib/posts';

export async function GET() {
  const posts = await getSortedPosts();
  const data = posts.map((post) => ({
    title: post.data.title,
    slug: post.slug,
    tags: post.data.tags,
    description: post.data.description,
    date: post.data.date.toISOString().slice(0, 10),
  }));

  return new Response(JSON.stringify(data), {
    headers: { 'Content-Type': 'application/json' },
  });
}
