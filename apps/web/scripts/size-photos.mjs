// Makes the sized WebP copies of the brand photos that lib/image-loader.ts points at.
// Next's own image resizing does not run on our Cloudflare Worker (it sends the
// original file back), so the sizes are made once here and committed.
// Run from apps/web after adding or changing a photo: node scripts/size-photos.mjs
import fs from 'node:fs';
import sharp from 'sharp';

export const WIDTHS = [640, 1080, 1600];
const dir = 'public/brand';
for (const file of fs.readdirSync(dir).filter((f) => /^photo-\d+\.jpg$/.test(f))) {
  const name = file.replace(/\.jpg$/, '');
  for (const w of WIDTHS) {
    const out = `${dir}/sized/${name}-${w}.webp`;
    await sharp(`${dir}/${file}`).resize({ width: w, withoutEnlargement: true }).webp({ quality: 72 }).toFile(out);
    console.log(out, fs.statSync(out).size);
  }
}
