'use client';

/**
 * Turn the print sheets on the page into a PDF.
 *
 * Safari on iPad and iPhone ignores `@page { size: ... landscape }` and
 * `margin: 0`, so printing the page itself comes out portrait with the URL,
 * date and page number in the margins, and there is no setting to turn those
 * off. A PDF carries its own page size and has no browser header or footer,
 * so it prints the same from any device.
 *
 * Each `.sheet` is drawn to an image at print resolution and placed on a page
 * of the size the menu is meant for. Screen-only bits (`.no-print`) are left
 * out, and the beige paper background is dropped, as in a normal print:
 * the menus go on coloured stock.
 */

const MM = 72 / 25.4;

/** 'A4 landscape' -> [297, 210] (width, height in mm). */
export function pageMm(size: string): [number, number] {
  const [paper, orientation] = size.toLowerCase().split(/\s+/);
  const portrait: [number, number] = paper === 'a5' ? [148, 210] : [210, 297];
  return orientation === 'landscape' ? [portrait[1], portrait[0]] : portrait;
}

export async function sheetsToPdf(size: string): Promise<Blob> {
  const [{ toPng }, { PDFDocument }] = await Promise.all([import('html-to-image'), import('pdf-lib')]);
  const sheets = Array.from(document.querySelectorAll<HTMLElement>('.print-root .sheet'));
  if (sheets.length === 0) throw new Error('Nothing to print yet.');

  const [w, h] = pageMm(size);
  const pdf = await PDFDocument.create();
  const options = {
    pixelRatio: 3,
    backgroundColor: '#ffffff',
    style: { background: 'transparent', boxShadow: 'none', margin: '0' },
    filter: (node: HTMLElement) => !node.classList?.contains('no-print'),
  };

  for (const sheet of sheets) {
    // Safari draws images into the snapshot only from the second pass on.
    await toPng(sheet, options);
    const png = await toPng(sheet, options);
    const image = await pdf.embedPng(png);
    const page = pdf.addPage([w * MM, h * MM]);
    page.drawImage(image, { x: 0, y: 0, width: w * MM, height: h * MM });
  }

  const bytes = await pdf.save();
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}
