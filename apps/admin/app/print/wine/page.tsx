'use client';

import { useEffect, useRef, useState } from 'react';
import { fetchWineSections, fetchWines } from '@tannin/supabase';
import { groupWinesBySection, type Wine, type WineSection } from '@tannin/core';
import { getDb } from '@/lib/supabase';
import { Logo, PrintToolbar } from '@/components/print/kit';

const MM = 3.7795275591; // CSS px per mm
const PADDING_MM = 14;
const BLOCK_GAP_MM = 6; // space above a section that starts mid-page
const PAGE_BUDGET = (297 - 2 * PADDING_MM) * MM; // usable height per A4 page, in px

function price(n: number): string {
  return n > 0 ? n.toFixed(2).replace('.', ',') : 'On request';
}

function WineRow({ wine }: { wine: Wine }) {
  const origin = [wine.region, wine.country].filter(Boolean).join(', ');
  return (
    <div className="wine-row">
      <div className="wine-main">
        <span className="wine-producer">{wine.producer}</span>
        {wine.name && wine.name !== wine.producer && <span> - {wine.name}</span>}
        <div className="wine-meta">
          {wine.vintage ? `${wine.vintage} · ` : 'NV · '}
          {origin}
          {wine.grapes?.length ? ` · ${wine.grapes.join(', ')}` : ''}
        </div>
      </div>
      <span className="wine-price">{price(wine.bottle)}</span>
    </div>
  );
}

type Block = { title: string; rows: Wine[] };
type Page = Block[];

export default function WinePrint() {
  const [wines, setWines] = useState<Wine[] | null>(null);
  const [sections, setSections] = useState<WineSection[]>([]);
  const [pages, setPages] = useState<Page[] | null>(null);
  const measure = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const db = getDb();
    Promise.all([fetchWines(db), fetchWineSections(db)])
      .then(([all, secs]) => {
        setSections(secs);
        setWines(all.filter((w) => w.available !== false));
      })
      .catch(() => setWines([]));
  }, []);

  // Same sections, in the same order, as the website (`wine_sections`).
  const groups = wines
    ? groupWinesBySection(wines, sections).map((g) => ({
        title: g.section.title,
        newPage: g.section.newPage !== false,
        rows: g.wines,
      }))
    : [];

  // Measure real heights (logo, a section header, every row) then pack rows into
  // fixed A4 pages. Each page repeats the logo and the section header, so a long
  // section continues cleanly with its own margins on the next page. Measuring
  // waits for the font so row heights match what actually prints.
  useEffect(() => {
    if (!wines) return;
    let cancelled = false;
    const run = () => {
      const el = measure.current;
      if (!el || cancelled) return;
      const logoH = (el.querySelector('[data-m="logo"]') as HTMLElement)?.offsetHeight ?? 60;
      // Header height plus its bottom margin (7px) and the gap above a section
      // that starts mid-page - counted for every header, so pages never overrun.
      const headerH =
        ((el.querySelector('[data-m="header"]') as HTMLElement)?.offsetHeight ?? 34) + 7 + BLOCK_GAP_MM * MM;
      const rowH = new Map<string, number>();
      el.querySelectorAll('[data-row]').forEach((n) => {
        rowH.set((n as HTMLElement).dataset.row!, (n as HTMLElement).offsetHeight);
      });

      // A section starts on a new page when it is marked so (most are, as on
      // the paper list); otherwise it follows on the current page when its
      // header and first row fit. A section that runs over repeats its header
      // at the top of the next page.
      const result: Page[] = [];
      let page: Page = [];
      let budget = PAGE_BUDGET - logoH;
      const newPage = () => {
        if (page.length) result.push(page);
        page = [];
        budget = PAGE_BUDGET - logoH;
      };
      for (const g of groups) {
        // Same page breaks as the paper list: a section marked "new page"
        // starts on a fresh sheet; the others follow on the current one.
        if (g.newPage && page.length > 0) newPage();
        let block: Block | null = null;
        for (const row of g.rows) {
          // Pad measured heights so a row that renders a hair taller never spills.
          const h = (rowH.get(row.id) ?? 40) * 1.1;
          const need = block ? h : headerH + h;
          // A break set on this bottle in the admin, or the page is full.
          const forced = row.pageBreakBefore === true && (page.length > 0 || block !== null);
          if (forced || (budget - need < 0 && (page.length > 0 || block))) {
            newPage();
            block = null;
          }
          if (!block) {
            block = { title: g.title, rows: [] };
            page.push(block);
            budget -= headerH;
          }
          block.rows.push(row);
          budget -= h;
        }
      }
      newPage();
      if (!cancelled) setPages(result);
    };
    // Wait for the web font before measuring; fall back if the API is absent.
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(run);
    } else {
      run();
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wines]);

  return (
    <>
      <style>{`@page { size: A4 portrait; margin: 0; }`}</style>
      <PrintToolbar title="Wine list - by section" size="A4 portrait" />

      {wines === null ? (
        <p style={{ color: '#f7f4ec' }} className="no-print">
          Loading the cellar…
        </p>
      ) : pages === null ? (
        // Hidden measuring pass - same content width as a real page.
        <div
          ref={measure}
          aria-hidden
          style={{ position: 'absolute', visibility: 'hidden', width: `${210 - 2 * PADDING_MM}mm` }}
        >
          <div data-m="logo">
            <Logo />
          </div>
          <h2 className="sec-head" data-m="header">
            {groups[0]?.title ?? 'Red'}
          </h2>
          {groups.flatMap((g) =>
            g.rows.map((w) => (
              <div key={w.id} data-row={w.id}>
                <WineRow wine={w} />
              </div>
            )),
          )}
        </div>
      ) : (
        pages.map((p, i) => (
          <div
            key={i}
            className="sheet"
            style={{ width: '210mm', height: '297mm', padding: `${PADDING_MM}mm`, boxSizing: 'border-box' }}
          >
            <div style={{ marginBottom: '9mm' }}>
              <Logo />
            </div>
            {p.map((b, j) => (
              <div key={j} style={j > 0 ? { marginTop: `${BLOCK_GAP_MM}mm` } : undefined}>
                <h2 className="sec-head">{b.title}</h2>
                {b.rows.map((w) => (
                  <WineRow key={w.id} wine={w} />
                ))}
              </div>
            ))}
          </div>
        ))
      )}
    </>
  );
}
