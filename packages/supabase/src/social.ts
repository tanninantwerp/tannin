import type { SupabaseClient } from '@supabase/supabase-js';

/** How many published posts the home page strip shows. */
export const SOCIAL_STRIP_SIZE = 4;

interface PostRow {
  id: string;
  image_url: string | null;
  published: boolean | null;
  position: number | null;
}

/**
 * Path inside the `media` bucket for one of our public URLs, or null for an
 * outside URL (an Instagram CDN link, a file in the website's own folder).
 */
export function mediaPathFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const marker = '/storage/v1/object/public/media/';
  const at = url.indexOf(marker);
  if (at === -1) return null;
  const path = url.slice(at + marker.length).split('?')[0];
  return path ? decodeURIComponent(path) : null;
}

/**
 * Published posts that fall off the strip: everything after the first `keep`
 * in running order (lowest position first, which is where new posts go).
 * Unpublished posts are drafts and are left alone.
 */
export function postsBeyondStrip<T extends PostRow>(rows: readonly T[], keep = SOCIAL_STRIP_SIZE): T[] {
  return [...rows]
    .filter((r) => r.published)
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .slice(keep);
}

/**
 * Delete stored photos that nothing points at any more. A path is kept while
 * any social post, event, page or the story setting still uses it.
 */
export async function removeUnusedMedia(db: SupabaseClient, urls: readonly (string | null)[]): Promise<void> {
  const paths = [...new Set(urls.map(mediaPathFromUrl).filter((p): p is string => !!p))];
  if (paths.length === 0) return;

  const [posts, events, pages, story] = await Promise.all([
    db.from('social_posts').select('image_url'),
    db.from('events').select('image_url'),
    db.from('pages').select('image_url'),
    db.from('app_settings').select('value').eq('key', 'story_image_url'),
  ]);
  // If we cannot see what is in use, keep everything rather than guess.
  if (posts.error || events.error || pages.error || story.error) return;
  const used = new Set(
    [...(posts.data ?? []), ...(events.data ?? []), ...(pages.data ?? [])]
      .map((r) => mediaPathFromUrl((r as { image_url: string | null }).image_url))
      .concat((story.data ?? []).map((r) => mediaPathFromUrl((r as { value: string | null }).value)))
      .filter((p): p is string => !!p),
  );
  const unused = paths.filter((p) => !used.has(p));
  if (unused.length === 0) return;
  // Best effort: a file left behind costs a little storage, never a broken page.
  await db.storage.from('media').remove(unused);
}

/**
 * Keep the home page strip at the newest `keep` published posts: delete the
 * older ones and their photos. Call after adding a post.
 */
export async function trimSocialPosts(db: SupabaseClient, keep = SOCIAL_STRIP_SIZE): Promise<number> {
  const { data, error } = await db.from('social_posts').select('id,image_url,published,position');
  if (error) throw error;
  const drop = postsBeyondStrip((data ?? []) as PostRow[], keep);
  if (drop.length === 0) return 0;
  const { error: delErr } = await db
    .from('social_posts')
    .delete()
    .in('id', drop.map((r) => r.id));
  if (delErr) throw delErr;
  await removeUnusedMedia(db, drop.map((r) => r.image_url));
  return drop.length;
}
