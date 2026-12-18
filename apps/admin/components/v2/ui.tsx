'use client';

import { useEffect, useRef, useState } from 'react';

/** A price the Belgian way: €92,50, €7,50, €12. Whole euros drop the cents. */
export function euro(value: number | null | undefined, { symbol = true }: { symbol?: boolean } = {}): string {
  if (value == null || Number.isNaN(Number(value))) return '';
  const n = Number(value);
  const text = Number.isInteger(n)
    ? String(n)
    : n.toLocaleString('nl-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return symbol ? `€${text}` : text;
}

/** What a typed price means: "7,5", "7.50" and " 12 " all work. NaN when it is not a number. */
export function parseEuro(raw: string): number {
  const cleaned = raw.replace(/€/g, '').trim().replace(',', '.');
  if (!cleaned) return NaN;
  return Number(cleaned);
}

/** A price as it sits in an input: comma, no symbol, no trailing ,00 noise. */
export function priceInput(value: number | null | undefined): string {
  if (value == null) return '';
  return euro(value, { symbol: false });
}

export type Status = 'on' | 'last' | 'sold' | 'off';

export const STATUS_LABEL: Record<Status, string> = {
  on: 'On the list',
  last: 'Last bottle',
  sold: 'Sold out',
  off: 'Off the menu',
};

/** Coloured dot for a row: green, amber, red or grey. */
export function StatusDot({ status }: { status: Status }) {
  return <span className={`st-dot is-${status}`} role="img" aria-label={STATUS_LABEL[status]} title={STATUS_LABEL[status]} />;
}

/** A chip only for the exceptions; a row that is simply on the list shows none. */
export function StatusChip({ status }: { status: Status }) {
  if (status === 'on') return null;
  return <span className={`st-chip is-${status}`}>{STATUS_LABEL[status]}</span>;
}

/** The four-way status switch inside an opened row. */
export function StatusSwitch({
  value,
  options,
  onChange,
}: {
  value: Status;
  options: Status[];
  onChange: (next: Status) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Status">
      {options.map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={value === s}
          onClick={() => onChange(s)}
          className={`st-btn is-${s}`}
        >
          {STATUS_LABEL[s]}
        </button>
      ))}
    </div>
  );
}

/** The same red Sold out button on Food, Bar and Tonight. Filled while sold out. */
export function SoldOutButton({ soldOut, onToggle, name }: { soldOut: boolean; onToggle: () => void; name: string }) {
  return (
    <button
      type="button"
      aria-pressed={soldOut}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      aria-label={soldOut ? `${name} is sold out. Tap to put it back.` : `Mark ${name} sold out`}
      className="sold-btn"
    >
      {soldOut ? 'Sold out ✓' : 'Sold out'}
    </button>
  );
}

/**
 * A short "Saved" after a change, so nobody wonders whether it took.
 * Call `flash()` after a successful save.
 */
export function useSaved(): [boolean, () => void] {
  const [shown, setShown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [
    shown,
    () => {
      setShown(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setShown(false), 1800);
    },
  ];
}

export function SavedTick({ shown }: { shown: boolean }) {
  return (
    <span className="saved" aria-live="polite">
      {shown ? '✓ Saved' : ''}
    </span>
  );
}

/** A labelled field: small label on top, the input under it. */
export function Field({ label, children, className = '' }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

/** Page heading with a one-line intro; the rest opens with "How this works". */
export function PageHead({ title, intro, more }: { title: string; intro?: React.ReactNode; more?: React.ReactNode }) {
  return (
    <header>
      <h1 className="page-title">{title}</h1>
      {intro && <p className="mt-1 text-[length:var(--fs-body)] text-[var(--text-muted)]">{intro}</p>}
      {more && (
        <details className="mt-1">
          <summary className="cursor-pointer text-[length:var(--fs-label)] font-semibold text-[var(--accent)]">How this works</summary>
          <div className="mt-2 text-[length:var(--fs-body)] leading-relaxed text-[var(--text-muted)]">{more}</div>
        </details>
      )}
    </header>
  );
}

/**
 * The note line of a wine by the glass, built from the bottle's facts:
 * "Jura, France · Chardonnay, Savagnin · 2022". Empty parts are left out.
 */
export function glassNote(w: { region?: string | null; country?: string | null; grapes?: string | readonly string[] | null; vintage?: string | number | null }): string {
  const place = [w.region, w.country].map((x) => (x ?? '').trim()).filter(Boolean).join(', ');
  const grapes = (Array.isArray(w.grapes) ? w.grapes.join(', ') : String(w.grapes ?? '')).trim();
  return [place, grapes, String(w.vintage ?? '').trim()].filter(Boolean).join(' · ');
}

/** "Chardonnay, Savagnin" as the list the database keeps. */
export function grapeList(raw: string): string[] {
  return raw.split(/[,;/]/).map((g) => g.trim()).filter(Boolean);
}

/** Wine colours, in the order the cellar list runs. */
export const WINE_COLOURS = [
  { key: 'sparkling', label: 'Sparkling' },
  { key: 'white', label: 'White' },
  { key: 'orange', label: 'Orange' },
  { key: 'rose', label: 'Rosé' },
  { key: 'red', label: 'Red' },
  { key: 'sweet', label: 'Sweet' },
] as const;

/**
 * A row of section names under the search that stays in view while the list
 * scrolls; a tap jumps to that section (audit 2026-12-18: Bar has 90 drinks,
 * Food 41 dishes, in one long list). Sections carry id="sec-<id>".
 */
export function SectionJump({ sections }: { sections: { id: string; title: string }[] }) {
  if (sections.length < 2) return null;
  return (
    <nav
      aria-label="Jump to a section"
      className="sticky top-0 z-10 -mx-4 mt-3 flex gap-2 overflow-x-auto bg-[var(--surface)] px-4 py-2 sm:top-[61px]"
    >
      {sections.map((s) => (
        <a
          key={s.id}
          href={`#sec-${s.id}`}
          onClick={(e) => {
            e.preventDefault();
            document.getElementById(`sec-${s.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-full border border-[var(--surface-edge)] px-4 text-[length:var(--fs-label)] font-semibold"
        >
          {s.title}
        </a>
      ))}
    </nav>
  );
}

/** "Crème brûlée" and "Creme Brulee" are the same dish: lower case, no accents, letters and digits only. */
export function dishKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

/**
 * "Saved" or the error, pinned to the bottom of the screen, so it shows
 * wherever the change was made (audit 2026-12-18: the top banner and the
 * tick beside Price were out of sight when editing Grapes on a phone).
 * Lists (Wine, Bar, Food) save each change by themselves; this is how they
 * say so. The error stays until tapped away.
 */
export function SaveToast({ saved, error, onDismiss }: { saved: boolean; error: string | null; onDismiss: () => void }) {
  if (!saved && !error) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(1rem+var(--tabbar-h,0px))] z-40 flex justify-center px-4" aria-live="polite">
      {error ? (
        <button
          type="button"
          role="alert"
          onClick={onDismiss}
          className="pointer-events-auto max-w-[36rem] rounded-xl border-2 border-[var(--danger)] bg-[var(--surface-raised)] px-4 py-3 text-left text-[length:var(--fs-body)] text-[var(--danger)] shadow-lg"
        >
          {error}
          <span className="mt-1 block text-[length:var(--fs-label)] text-[var(--text-muted)]">Tap to close</span>
        </button>
      ) : (
        <span className="rounded-full bg-[var(--surface-raised)] px-4 py-2 text-[length:var(--fs-body)] font-semibold shadow-lg ring-1 ring-[var(--surface-edge)]">
          ✓ Saved
        </span>
      )}
    </div>
  );
}
