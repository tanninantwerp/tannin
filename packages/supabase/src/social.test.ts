import { describe, expect, it } from 'vitest';
import { mediaPathFromUrl, postsBeyondStrip } from './social';

const url = 'https://abc.supabase.co/storage/v1/object/public/media/social/x%20y.jpg';

describe('mediaPathFromUrl', () => {
  it('reads the bucket path from a public URL', () => {
    expect(mediaPathFromUrl(url)).toBe('social/x y.jpg');
    expect(mediaPathFromUrl(url + '?v=2')).toBe('social/x y.jpg');
  });
  it('ignores outside URLs and empty values', () => {
    expect(mediaPathFromUrl('https://scontent.cdninstagram.com/a.jpg')).toBeNull();
    expect(mediaPathFromUrl('/events/instagram/a.jpg')).toBeNull();
    expect(mediaPathFromUrl(null)).toBeNull();
  });
});

describe('postsBeyondStrip', () => {
  const row = (id: string, position: number, published = true) => ({ id, position, published, image_url: null });
  it('keeps the first 4 published posts in running order', () => {
    const rows = [row('e', 3), row('a', -2), row('b', -1), row('c', 0), row('d', 1)];
    expect(postsBeyondStrip(rows).map((r) => r.id)).toEqual(['e']);
  });
  it('leaves drafts alone and does not count them', () => {
    const rows = [row('draft', -5, false), row('a', 0), row('b', 1), row('c', 2), row('d', 3)];
    expect(postsBeyondStrip(rows)).toEqual([]);
  });
});
