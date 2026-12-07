import { describe, expect, it } from 'vitest';
import { fitWithin, hasTransparency, MAX_SIDE, renameExtension, shrinkImage } from './shrinkImage';

describe('fitWithin', () => {
  it('brings the longest side down to the limit and keeps the shape', () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: MAX_SIDE, height: 1050 });
    expect(fitWithin(3024, 4032)).toEqual({ width: 1050, height: MAX_SIDE });
  });

  it('never enlarges a picture that already fits', () => {
    expect(fitWithin(1080, 1080)).toEqual({ width: 1080, height: 1080 });
    expect(fitWithin(MAX_SIDE, 10)).toEqual({ width: MAX_SIDE, height: 10 });
  });

  it('keeps at least one pixel on a very thin picture', () => {
    expect(fitWithin(10000, 2)).toEqual({ width: MAX_SIDE, height: 1 });
  });
});

describe('hasTransparency', () => {
  it('finds a see-through pixel', () => {
    expect(hasTransparency(new Uint8ClampedArray([0, 0, 0, 255, 9, 9, 9, 128]))).toBe(true);
  });

  it('is false when every pixel is opaque', () => {
    expect(hasTransparency(new Uint8ClampedArray([0, 0, 0, 255, 9, 9, 9, 255]))).toBe(false);
  });
});

describe('renameExtension', () => {
  it('swaps the extension so the stored path matches the new type', () => {
    expect(renameExtension('IMG_5194.PNG', '.jpg')).toBe('IMG_5194.jpg');
    expect(renameExtension('photo.heic', '.jpg')).toBe('photo.jpg');
    expect(renameExtension('noext', '.png')).toBe('noext.png');
  });
});

describe('shrinkImage', () => {
  it('leaves files that are not images, GIFs and SVGs alone', async () => {
    const pdf = new File(['x'], 'menu.pdf', { type: 'application/pdf' });
    const gif = new File(['x'], 'a.gif', { type: 'image/gif' });
    const svg = new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' });
    expect(await shrinkImage(pdf)).toBe(pdf);
    expect(await shrinkImage(gif)).toBe(gif);
    expect(await shrinkImage(svg)).toBe(svg);
  });

  it('uploads the original where the browser tools are missing', async () => {
    const jpg = new File(['x'], 'a.jpg', { type: 'image/jpeg' });
    expect(await shrinkImage(jpg)).toBe(jpg);
  });
});
