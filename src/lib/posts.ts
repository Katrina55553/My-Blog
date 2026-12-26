import { getCollection, type CollectionEntry } from 'astro:content';

type Post = CollectionEntry<'posts'>;

export function comparePosts(a: Post, b: Post) {
  return b.data.date.getTime() - a.data.date.getTime() || a.slug.localeCompare(b.slug);
}

export async function getSortedPosts() {
  return (await getCollection('posts')).sort(comparePosts);
}
