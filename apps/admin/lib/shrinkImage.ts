/**
 * Photos are shrunk in the browser before they go to Supabase Storage.
 *
 * Why: the website shows these images straight from Supabase, so every visitor
 * downloads the file as it was uploaded. Phone photos of 1 to 3 MB on the home
 * page's social strip were about 170 MB of Supabase traffic a day (Logs
 * Explorer, 2026-12-07), against a 5 GB monthly free plan. Nothing on the site
 * shows an image wider than about 1400 pixels, so a 1400 pixel JPEG of about
 * 200 KB looks the same.
 *
 * Rules:
 * - Longest side at most MAX_SIDE pixels, never enlarged.
 * - JPEG at QUALITY, unless the picture has see-through parts (a logo on a
 *   PNG): then it stays PNG, only resized.
 * - GIF and SVG are left alone (animation, vectors).
 * - A file that is already small enough and not too large in pixels is left
 *   alone, and so is anything the browser cannot read (it uploads as before).
 * - If shrinking would not make it smaller, the original is kept.
 */

export const MAX_SIDE = 1400;
export const QUALITY = 0.8;
/** Below this, and within MAX_SIDE, a file is not worth touching. */
export const SMALL_ENOUGH = 300 * 1024;

/** Width and height that fit within `max` on the longest side, never larger. */
export function fitWithin(width: number, height: number, max = MAX_SIDE): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= max || longest === 0) return { width, height };
  const scale = max / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** True when any pixel is not fully opaque (RGBA bytes). */
export function hasTransparency(rgba: Uint8ClampedArray): boolean {
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] !== 255) return true;
  }
  return false;
}

/** The file name with its extension swapped, for the upload path. */
export function renameExtension(name: string, ext: '.jpg' | '.png'): string {
  const base = name.replace(/\.[a-z0-9]+$/i, '');
  return `${base || 'image'}${ext}`;
}

const LEAVE_ALONE = new Set(['image/gif', 'image/svg+xml']);

export async function shrinkImage(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || LEAVE_ALONE.has(file.type)) return file;
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return file;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return file; // a format this browser cannot read, e.g. HEIC outside Safari
  }

  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height);
    const resized = width !== bitmap.width || height !== bitmap.height;
    if (!resized && file.size <= SMALL_ENOUGH) return file;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, width, height);

    const keepPng = file.type !== 'image/jpeg' && hasTransparency(ctx.getImageData(0, 0, width, height).data);
    const type = keepPng ? 'image/png' : 'image/jpeg';
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, type, keepPng ? undefined : QUALITY),
    );
    if (!blob || blob.type !== type || blob.size >= file.size) return file;

    return new File([blob], renameExtension(file.name, keepPng ? '.png' : '.jpg'), {
      type,
      lastModified: file.lastModified,
    });
  } catch {
    return file;
  } finally {
    bitmap.close();
  }
}
