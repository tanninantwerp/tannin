'use client';

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  drinkSectionTitle,
  formatDrinkPrice,
  groupWinesBySection,
  resolveWineOrigin,
  wineSectionTitle,
  type DrinkSection,
  type Wine,
  type WineColour,
  type WineSection,
} from '@tannin/core';

const COLOUR_FILTERS = ['all', 'sparkling', 'white', 'orange', 'rose', 'red', 'sweet'] as const;
// Headings come from `wine_sections` (the same sections and order as the
// printed list); the colour buttons stay as a filter on top.

/** The country filter's value for bottles whose country is not settled. */
const UNFILED = '__unfiled__';

/** A dot in roughly the colour of what ends up in the glass. */
const SWATCH: Record<WineColour, string> = {
  sparkling: '#e6d79a',
  white: '#ecdfa6',
  orange: '#d08b3f',
  rose: '#e0a3a0',
  red: '#7d2438',
  sweet: '#b8862f',
};

function Row({ wine, origin }: { wine: Wine; origin: string }) {
  const t = useTranslations('wineList');
  const soldOut = wine.available === false;

  return (
    <li className={`flex items-baseline gap-4 border-b border-[var(--surface-edge)] py-3.5 last:border-0 ${soldOut ? 'opacity-60' : ''}`}>
      <span
        aria-hidden="true"
        className="mt-1.5 size-2 shrink-0 rounded-full ring-1 ring-black/10"
        style={{ background: SWATCH[wine.colour] }}
      />
      <div className="min-w-0 flex-1">
        <p className="text-[0.9rem] leading-snug">
          <span className="font-semibold">{wine.producer}</span>
          {wine.name && wine.name !== wine.producer && (
            <span className="text-[var(--text-muted)]"> - {wine.name}</span>
          )}
        </p>
        <p className="mt-0.5 text-[0.78rem] text-[var(--text-muted)]">
          {wine.vintage ? `${wine.vintage} · ` : 'NV · '}
          {origin}
          {wine.grapes?.length ? ` · ${wine.grapes.join(', ')}` : ''}
        </p>
        {wine.tastingNote && (
          <p className="mt-1 text-[0.78rem] italic leading-snug text-[var(--text-muted)]">{wine.tastingNote}</p>
        )}
      </div>
      {soldOut ? (
        <span className="shrink-0 text-[0.7rem] uppercase tracking-[0.1em] text-[var(--text-muted)]">
          {t('soldOut')}
        </span>
      ) : (
        <span className="shrink-0 text-[0.85rem] font-semibold tabular-nums">
          {wine.bottle > 0 ? wine.bottle.toFixed(2).replace('.', ',') : t('onRequest')}
        </span>
      )}
    </li>
  );
}

/**
 * The By the glass tab: the wine sections of the bar list (Admin > Bar), the
 * same pours and prices as /drinks, without the beers, cocktails and spirits.
 */
function GlassList({ sections, locale }: { sections: readonly DrinkSection[]; locale: string }) {
  const t = useTranslations('wineList');
  const drinks = useTranslations('drinks');
  const notes = useTranslations('drinks.notes');
  const page = useTranslations('drinksPage');
  const title = (section: DrinkSection) =>
    drinkSectionTitle(
      section,
      locale,
      drinks.has(`sections.${section.id}`) ? drinks(`sections.${section.id}`) : null,
    );
  // The same two controls as the drinks list: a section to start from, and
  // search over the names and notes (grape, producer, place).
  const [pick, setPick] = useState('all');
  const [query, setQuery] = useState('');
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sections
      .filter((s) => pick === 'all' || s.id === pick)
      .map((s) => ({
        ...s,
        items: q
          ? s.items.filter((d) => `${d.name} ${d.note ?? ''}`.toLowerCase().includes(q))
          : s.items,
      }))
      .filter((s) => s.items.length > 0);
  }, [sections, pick, query]);
  const filtered = pick !== 'all' || query.trim() !== '';

  if (sections.length === 0) {
    return (
      <div className="card-stock rounded-sm px-6 py-12 text-center">
        <p className="text-[var(--text-muted)]">{t('glassEmpty')}</p>
      </div>
    );
  }

  return (
    <>
      <div className="mb-8 flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap gap-1 rounded-3xl border border-[var(--surface-edge)] p-1">
          {[{ id: 'all', label: t('colours.all') }, ...sections.map((s) => ({ id: s.id as string, label: title(s) }))].map(
            ({ id, label }) => (
              <button
                key={id}
                onClick={() => setPick(id)}
                aria-pressed={pick === id}
                className={`min-h-11 rounded-full px-4 text-[0.7rem] font-semibold uppercase tracking-[0.12em] transition-colors ${
                  pick === id
                    ? 'bg-[var(--color-green-deep)] text-[var(--color-bone)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                {label}
              </button>
            ),
          )}
        </div>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={page('searchPlaceholder')}
          aria-label={page('searchLabel')}
          className="min-h-11 min-w-52 flex-1 rounded-full border border-[var(--surface-edge)] bg-transparent px-4 py-2 text-[0.78rem]"
        />
        {filtered && (
          <button
            onClick={() => {
              setPick('all');
              setQuery('');
            }}
            className="min-h-11 rounded-full border border-[var(--surface-edge)] px-4 text-[0.72rem] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)] hover:text-[var(--text)]"
          >
            {t('reset')}
          </button>
        )}
      </div>

      {shown.length === 0 ? (
        <div className="card-stock rounded-sm px-6 py-12 text-center">
          <p className="text-[var(--text-muted)]">{page('empty')}</p>
        </div>
      ) : (
    <div className="card-stock rounded-sm px-6 py-8 sm:px-10">
      {shown.map((section) => (
        <section key={section.id} className="mb-10 last:mb-0">
          <h2 className="menu-heading text-[0.7rem] mb-2">{title(section)}</h2>
          <ul>
            {section.items.map((drink, i) => (
              <li
                key={`${drink.name}-${i}`}
                className={`border-b border-[var(--surface-edge)] py-3.5 last:border-0 ${drink.soldOut ? 'opacity-60' : ''}`}
              >
                <div className="flex items-baseline gap-4">
                  <span className="min-w-0 flex-1 text-[0.9rem] leading-snug">{drink.name}</span>
                  {drink.soldOut ? (
                    <span className="shrink-0 text-[0.7rem] uppercase tracking-[0.1em] text-[var(--text-muted)]">
                      {t('soldOut')}
                    </span>
                  ) : (
                    <span className="shrink-0 text-[0.85rem] font-semibold tabular-nums">
                      {formatDrinkPrice(drink.price)}
                    </span>
                  )}
                </div>
                {drink.note && (
                  <p className="mt-1 text-[0.78rem] italic leading-snug text-[var(--text-muted)]">
                    {notes.has(drink.note) ? notes(drink.note) : drink.note}
                  </p>
                )}
                {drink.tastingNote && (
                  <p className="mt-1 text-[0.78rem] italic leading-snug text-[var(--text-muted)]">{drink.tastingNote}</p>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
      )}
    </>
  );
}

type View = 'bottles' | 'glass';

export function WineList({
  wines,
  sections,
  glass = [],
  locale,
}: {
  wines: readonly Wine[];
  sections: readonly WineSection[];
  glass?: readonly DrinkSection[];
  locale: string;
}) {
  const t = useTranslations('wineList');
  // `/wine#glass` opens on the By the glass tab, so it can be linked to.
  const [view, setView] = useState<View>('bottles');
  useEffect(() => {
    if (window.location.hash === '#glass') setView('glass');
  }, []);
  function choose(next: View) {
    setView(next);
    const url = `${window.location.pathname}${window.location.search}${next === 'glass' ? '#glass' : ''}`;
    window.history.replaceState(null, '', url);
  }
  const [colour, setColour] = useState<WineColour | 'all'>('all');
  const [country, setCountry] = useState('all');
  const [region, setRegion] = useState('all');
  const [query, setQuery] = useState('');
  // Only the bottles marked Last bottle in Admin > Wine (the same flag that
  // files them under the Last bottles heading). It sits beside the colour
  // buttons rather than among them, so it can be combined with a colour.
  const [lastOnly, setLastOnly] = useState(false);

  /*
   * Country and region, separated.
   *
   * The list was transcribed from a printed card that prints one line of
   * origin, so "Burgundy", "Rioja" and "Auxey-Duresses" all landed in the
   * country column next to "France" and "Spain". The filter therefore offered
   * sixty-nine options, most of which were not countries, and choosing France
   * quietly hid every French wine whose line happened to say Burgundy.
   *
   * `resolveWineOrigin` (in core, and unit-tested there) does the untangling and
   * refuses to guess: a bottle it cannot place keeps `country: null` and is
   * offered under its own heading rather than being filed under something
   * plausible. Two rows in the current cellar are genuinely undecidable -
   * "Slovenia x Italy" and "Macedonia" - and that is exactly where they land.
   */
  const rows = useMemo(
    () => wines.map((wine) => ({ wine, ...resolveWineOrigin(wine) })),
    [wines],
  );

  const countries = useMemo(
    () =>
      [...new Set(rows.map((r) => r.country).filter((c): c is string => c !== null))].sort((a, b) =>
        a.localeCompare(b),
      ),
    [rows],
  );

  const hasUnfiled = useMemo(() => rows.some((r) => r.country === null), [rows]);

  // No last bottles tonight, no button: a filter that can only come up empty is a dead end.
  const hasLastBottles = useMemo(() => rows.some((r) => r.wine.lastBottle), [rows]);

  // Regions are offered only once a country is chosen: the cellar holds well
  // over a hundred of them, and an unfiltered list of that length is a worse
  // control than no control at all.
  const regions = useMemo(() => {
    if (country === 'all' || country === UNFILED) return [];
    return [
      ...new Set(
        rows
          .filter((r) => r.country === country && r.region)
          .map((r) => r.region as string),
      ),
    ].sort((a, b) => a.localeCompare(b));
  }, [rows, country]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (lastOnly && !r.wine.lastBottle) return false;
      if (colour !== 'all' && r.wine.colour !== colour) return false;
      if (country === UNFILED) {
        if (r.country !== null) return false;
      } else if (country !== 'all' && r.country !== country) {
        return false;
      }
      if (region !== 'all' && r.region !== region) return false;
      if (!q) return true;
      // Producers, cuvées, grapes and places are all things people search by -
      // including the resolved country, so "france" finds the Burgundies.
      return [r.wine.producer, r.wine.name, r.region, r.country, ...(r.wine.grapes ?? [])]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(q));
    });
  }, [rows, lastOnly, colour, country, region, query]);

  const grouped = useMemo(() => {
    const byId = new Map(matches.map((m) => [m.wine.id, m]));
    return groupWinesBySection(
      matches.map((m) => m.wine),
      sections,
    ).map(({ section, wines: list, parts }) => ({
      section,
      // Last bottles come split by the section each bottle belongs to, in the
      // wine list's order; every other section is one part with no sub-heading.
      parts: (parts ?? [{ section: undefined, wines: list }]).map((p) => ({
        section: p.section,
        rows: p.wines.map((w) => byId.get(w.id)!),
      })),
    }));
  }, [matches, sections]);

  const filtered =
    lastOnly || colour !== 'all' || country !== 'all' || region !== 'all' || query.trim() !== '';

  function reset() {
    setLastOnly(false);
    setColour('all');
    setCountry('all');
    setRegion('all');
    setQuery('');
  }

  const selectClass =
    'min-h-11 rounded-full border border-[var(--surface-edge)] bg-transparent px-4 py-2 text-[0.78rem]';

  return (
    <section id="wine-list" className="px-5 py-14 sm:py-28">
      <div className="mx-auto max-w-4xl">
        <div role="tablist" aria-label={t('tabsLabel')} className="mb-9 grid grid-cols-2 gap-1 rounded-full border border-[var(--surface-edge)] p-1 sm:inline-grid">
          {(['bottles', 'glass'] as const).map((value) => (
            <button
              key={value}
              role="tab"
              aria-selected={view === value}
              onClick={() => choose(value)}
              className={`min-h-11 rounded-full px-6 text-[0.72rem] font-semibold uppercase tracking-[0.14em] transition-colors ${
                view === value
                  ? 'bg-[var(--color-green-deep)] text-[var(--color-bone)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              {t(value === 'bottles' ? 'tabBottles' : 'tabGlass')}
            </button>
          ))}
        </div>

        <header className="mb-9">
          <p className="text-[0.7rem] uppercase tracking-[0.26em] text-[var(--text-muted)]">
            {view === 'glass' ? t('glassEyebrow') : t('eyebrow')}
          </p>
          <h1 className="mt-2 font-[family-name:var(--font-voces)] text-[length:var(--text-section)] leading-tight text-balance">
            {view === 'glass' ? t('glassHeading') : t('heading')}
          </h1>
          <p className="mt-4 max-w-prose text-[var(--text-muted)]">
            {view === 'glass' ? t('glassBody') : t('body')}
          </p>
        </header>

        {view === 'glass' ? (
          <GlassList sections={glass} locale={locale} />
        ) : (
          <>

            <div className="mb-8 flex flex-wrap items-center gap-3">
              {/*
                `rounded-3xl`, not `rounded-full`.

                A full radius is half the box's height, which is a tidy pill only
                while the row fits on one line. On a phone these seven filters wrap
                to two rows, the radius grows with the taller box, and the corner
                pills end up sitting outside the curve - the selected one worst of
                all, because it is filled and the overflow is obvious.

                A fixed 24px corner matches the wrapped block on a phone and is
                within 2px of the full radius on one desktop row, so the shape it
                replaces is not visibly different where it used to be correct.
              */}
              <div className="flex flex-wrap gap-1 rounded-3xl border border-[var(--surface-edge)] p-1">
                {COLOUR_FILTERS.map((value) => (
                  <button
                    key={value}
                    onClick={() => setColour(value)}
                    aria-pressed={colour === value}
                    className={`min-h-11 rounded-full px-4 text-[0.7rem] font-semibold uppercase tracking-[0.12em] transition-colors ${
                      colour === value
                        ? 'bg-[var(--color-green-deep)] text-[var(--color-bone)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {t(`colours.${value}`)}
                  </button>
                ))}
              </div>

              {(hasLastBottles || lastOnly) && (
                <div className="flex rounded-3xl border border-[var(--surface-edge)] p-1">
                  <button
                    onClick={() => setLastOnly((on) => !on)}
                    aria-pressed={lastOnly}
                    className={`min-h-11 rounded-full px-4 text-[0.7rem] font-semibold uppercase tracking-[0.12em] transition-colors ${
                      lastOnly
                        ? 'bg-[var(--color-green-deep)] text-[var(--color-bone)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {t('lastBottle')}
                  </button>
                </div>
              )}

              <select
                value={country}
                onChange={(e) => {
                  setCountry(e.target.value);
                  // The old region no longer belongs to the new country.
                  setRegion('all');
                }}
                aria-label={t('countryLabel')}
                className={selectClass}
              >
                <option value="all">{t('allCountries')}</option>
                {countries.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                {hasUnfiled && <option value={UNFILED}>{t('unfiled')}</option>}
              </select>

              {regions.length > 0 && (
                <select
                  value={region}
                  onChange={(e) => setRegion(e.target.value)}
                  aria-label={t('regionLabel')}
                  className={selectClass}
                >
                  <option value="all">{t('allRegions')}</option>
                  {regions.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              )}

              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('searchPlaceholder')}
                aria-label={t('searchLabel')}
                className="min-h-11 min-w-52 flex-1 rounded-full border border-[var(--surface-edge)] bg-transparent px-4 py-2 text-[0.78rem]"
              />

              {filtered && (
                <button
                  onClick={reset}
                  className="min-h-11 rounded-full border border-[var(--surface-edge)] px-4 text-[0.72rem] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)] hover:text-[var(--text)]"
                >
                  {t('reset')}
                </button>
              )}
            </div>

            <p aria-live="polite" className="mb-6 text-[0.75rem] text-[var(--text-muted)]">
              {t('results', { count: matches.length })}
            </p>

            {grouped.length === 0 ? (
              <div className="card-stock rounded-sm px-6 py-12 text-center">
                <p className="text-[var(--text-muted)]">{t('empty')}</p>
                {/* Nothing found is a dead end without a way back out of it. */}
                {filtered && (
                  <button
                    onClick={reset}
                    className="mt-5 inline-flex min-h-11 items-center rounded-full bg-[var(--color-green-deep)] px-6 text-[0.72rem] font-semibold uppercase tracking-[0.12em] text-[var(--color-bone)]"
                  >
                    {t('reset')}
                  </button>
                )}
              </div>
            ) : (
              <div className="card-stock rounded-sm px-6 py-8 sm:px-10">
                {grouped.map(({ section, parts }) => (
                  <section key={section.id} className="mb-10 last:mb-0">
                    <h2 className="menu-heading text-[0.7rem] mb-2">{wineSectionTitle(section, locale)}</h2>
                    {parts.map((part, i) => (
                      <div key={part.section?.id ?? 'all'} className={part.section ? (i === 0 ? 'mt-5' : 'mt-11') : undefined}>
                        {part.section && (
                          <h3 className="mb-1 text-[0.66rem] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                            {wineSectionTitle(part.section, locale)}
                          </h3>
                        )}
                        <ul>
                          {part.rows.map(({ wine, region: r, country: c }) => (
                            <Row
                              key={wine.id}
                              wine={wine}
                              origin={[r, c].filter(Boolean).join(', ')}
                            />
                          ))}
                        </ul>
                      </div>
                    ))}
                  </section>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
