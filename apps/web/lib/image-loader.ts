/**
 * Image URLs for next/image.
 *
 * Next's built-in resizer (/_next/image) does not resize on our Cloudflare
 * Worker: asked for a 640px photo it sends the full original back (checked
 * 2026-12-17), so phones downloaded desktop-size JPEGs. The brand photos now
 * have WebP copies at a few widths in public/brand/sized (made by
 * scripts/size-photos.mjs); this picks the smallest one that covers the width
 * the browser asks for. Everything else is served as the file itself, which is
 * what the resizer was doing anyway.
 */
export const PHOTO_WIDTHS = [640, 1080, 1600] as const;

const BRAND_PHOTO = /^\/brand\/(photo-\d+)\.jpg$/;

export default function imageLoader({ src, width }: { src: string; width: number; quality?: number }) {
  const m = BRAND_PHOTO.exec(src);
  if (!m) return src;
  const w = PHOTO_WIDTHS.find((x) => x >= width) ?? PHOTO_WIDTHS[PHOTO_WIDTHS.length - 1];
  return `/brand/sized/${m[1]}-${w}.webp`;
}
