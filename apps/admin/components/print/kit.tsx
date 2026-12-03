'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { pngsToPdf, sheetsToPngs } from './pdf';
import { QRCodeSVG } from 'qrcode.react';
import { formatPrice, type MenuItem, type MenuSection } from '@tannin/core';

/** Where the "scan me for drinks" QR points: the live bar list on the website. */
export function drinksUrl(): string {
  return 'https://ta-nnin.be/drinks';
}

/**
 * Screen-only bar across the top.
 *
 * The PDF of the sheets is built as soon as the menu is on screen, so Print is
 * a plain link to it: one tap opens the finished PDF in a new tab, ready for
 * Share > Print. Printing the web page itself works in Chrome on a computer,
 * but Safari on iPad and iPhone prints it portrait with the address and date
 * in the margins (see `pdf.ts`). The PDF prints the same everywhere.
 *
 * Building it on tap instead does not work on iPad: Safari only opens a tab
 * straight from a tap, so the tab opened blank and showed the PDF only after
 * switching away and back.
 */
export function PrintToolbar({ title, size }: { title: string; size: string }) {
  /** urls[0] is the whole menu; urls[n] is page n alone. */
  const [urls, setUrls] = useState<string[] | null>(null);
  const [labels, setLabels] = useState<string[]>([]);
  const [pick, setPick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const url = urls?.[pick] ?? null;

  useEffect(() => {
    let cancelled = false;
    const made: string[] = [];

    (async () => {
      // Wait for the menu to load and draw, fonts and logo included.
      for (let i = 0; i < 100 && !document.querySelector('.print-root .sheet'); i++) {
        await new Promise((r) => setTimeout(r, 200));
        if (cancelled) return;
      }
      await document.fonts?.ready;
      await Promise.all(
        Array.from(document.querySelectorAll<HTMLImageElement>('.print-root img')).map((img) =>
          img.complete ? null : new Promise((r) => img.addEventListener('load', r, { once: true })),
        ),
      );
      try {
        // One page alone, for reprinting a page after a change: built now from
        // the same images, so Print stays a plain link (see above).
        const sheets = Array.from(document.querySelectorAll<HTMLElement>('.print-root .sheet'));
        setLabels(
          sheets.map((s, i) => {
            const head = s.querySelector('.sec-head')?.textContent?.trim();
            return `Page ${i + 1}${head ? ` - ${head}` : ''}`;
          }),
        );
        const pngs = await sheetsToPngs();
        if (cancelled) return;
        const blobs = [await pngsToPdf(pngs, size)];
        if (pngs.length > 1) for (const png of pngs) blobs.push(await pngsToPdf([png], size));
        if (cancelled) return;
        for (const b of blobs) made.push(URL.createObjectURL(b));
        setUrls(made);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Could not build the PDF.');
      }
    })();

    return () => {
      cancelled = true;
      made.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [size]);

  return (
    <div className="print-toolbar no-print">
      <Link href="/print" className="print-back">
        ← Back
      </Link>
      {labels.length > 1 && (
        <select
          value={pick}
          onChange={(e) => setPick(Number(e.target.value))}
          aria-label="Which pages to print"
          className="print-btn"
          style={{ fontWeight: 400 }}
        >
          <option value={0}>All {labels.length} pages</option>
          {labels.map((l, i) => (
            <option key={i} value={i + 1}>
              {l}
            </option>
          ))}
        </select>
      )}
      {url ? (
        <a className="print-btn" href={url} target="_blank" rel="noopener" style={{ textDecoration: 'none' }}>
          Print
        </a>
      ) : error ? (
        // The PDF failed: printing the page itself is still better than nothing.
        <button className="print-btn" onClick={() => window.print()}>
          Print
        </button>
      ) : (
        <button className="print-btn" disabled>
          Preparing…
        </button>
      )}
      <span style={{ fontWeight: 700 }}>{title}</span>
      <span className="print-hint">
        {error ??
          `${size} · Print opens the PDF: then Share > Print, on ${size.split(' ')[0]} paper. Prints on your coloured stock - no background is printed.`}
      </span>
    </div>
  );
}

/**
 * The logo. With `width`, uses a copy trimmed to the ink, so the width is the
 * logo itself and no transparent margin pushes the menu down.
 */
export function Logo({ width }: { width?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  if (!width) return <img className="brandmark" src="/brand/logo.png" alt="Ta-nnin" />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="brandmark" src="/brand/logo-print.png" alt="Ta-nnin" style={{ width }} />;
}

function WineGlass() {
  return (
    <svg className="qr-glass" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M7 2h10l-1 7a4 4 0 0 1-4 3 4 4 0 0 1-4-3L7 2zm5 11v7m-3 0h6" stroke="currentColor" strokeWidth="1.4" fill="none" strokeLinecap="round" />
    </svg>
  );
}

/** Wine-glass mark, the QR, and the "scan me for drinks!" line beneath it. */
export function QrBlock({ size = 92 }: { size?: number }) {
  return (
    <div className="qr-block">
      <div className="qr-row">
        <WineGlass />
        <QRCodeSVG className="qr-code" value={drinksUrl()} size={size} level="M" marginSize={0} />
      </div>
      <span className="qr-cta">Scan me for drinks!</span>
    </div>
  );
}

/** One dish: NAME price on the bold line, italic note beneath. */
export function Dish({ item }: { item: MenuItem }) {
  return (
    <div className="dish">
      <div className="dish-line">
        <span className="dish-name">
          {item.name}
          {item.withCrackers ? ' *' : ''}
        </span>
        <span className="dish-price">{formatPrice(item.price)}</span>
      </div>
      {item.note && <div className="dish-note">{item.note}</div>}
    </div>
  );
}

/** A titled block of dishes. */
export function MenuBlock({ section }: { section: MenuSection }) {
  const items = section.items.filter((i) => !i.soldOut);
  if (items.length === 0) return null;
  return (
    <section style={{ breakInside: 'avoid', marginBottom: '26px' }}>
      <h2 className="sec-head">{section.title}</h2>
      {items.map((item) => (
        <Dish key={item.id} item={item} />
      ))}
    </section>
  );
}
