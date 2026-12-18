'use client';

import { ScanLabel } from '@/components/ScanLabel';
import { applyLabel } from '@/lib/labelScan';
import { SuggestNote } from '@/components/SuggestNote';
import { Fragment, useCallback, useEffect, useState } from 'react';
import { createDrink } from '@tannin/supabase';
import { DEFAULT_WINE_SECTIONS, LAST_BOTTLES_SECTION, VINTAGE_HINT, cleanVintage, suggestWineSection, type DrinkCategory } from '@tannin/core';
import { getDb } from '@/lib/supabase';

type Colour = 'sparkling' | 'white' | 'orange' | 'rose' | 'red' | 'sweet';

/**
 * Which bar-list section a wine drops into when it goes by the glass. The bar
 * list has the same colour buckets as the cellar, bar one: there is no "sweet"
 * pour section, so a sweet wine has nowhere to land and the button stays hidden.
 */
const COLOUR_TO_BAR: Record<Colour, DrinkCategory | null> = {
  sparkling: 'sparkling',
  white: 'white',
  orange: 'orange',
  rose: 'rose',
  red: 'red',
  sweet: null,
};

interface Wine {
  id: string;
  name: string;
  producer: string;
  colour: Colour;
  country: string;
  region: string | null;
  vintage: string | null;
  glass: number | null;
  bottle: number;
  tasting_note: string | null;
  available: boolean;
  staff_pick: boolean;
  on_menu?: boolean;
  section_id?: string | null;
  last_bottle?: boolean;
  page_break_before?: boolean;
  position: number;
}

interface Section {
  id: string;
  title: string;
  title_nl: string | null;
  title_fr: string | null;
  position: number;
  new_page?: boolean;
}

/** The section a wine sits in, ignoring Last bottles (that is a flag on top). */
const ownSection = (w: Wine) => w.section_id ?? suggestWineSection(w.colour, w.country);

/** The "+ Add a section" choice in the Sections dropdown. */
const NEW_SECTION = '__new__';

function slugify(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** In the order the cellar list runs, which is the order the page shows. */
const COLOURS: { key: Colour; label: string }[] = [
  { key: 'sparkling', label: 'Sparkling' },
  { key: 'white', label: 'White' },
  { key: 'orange', label: 'Orange' },
  { key: 'rose', label: 'Rosé' },
  { key: 'red', label: 'Red' },
  { key: 'sweet', label: 'Sweet' },
];

const BLANK = {
  producer: '',
  name: '',
  colour: 'red' as Colour,
  country: '',
  region: '',
  vintage: '',
  glass: '',
  bottle: '',
  tastingNote: '',
  sectionId: '',
};

/**
 * The cellar list - 167 bottles, and until now the only part of the site with
 * no way to change it.
 *
 * That was the gap that mattered most: the whole point of this admin is to
 * replace a hosted menu nobody here controls, and a wine bar's wine list is
 * the page that changes most. A bottle running out on a Friday had to wait for
 * a developer.
 *
 * Deliberately not the same shape as the bar list. That screen is a short list
 * of pours in sections somebody arranges by hand. This is a long list where the
 * question is nearly always "find one bottle and change one number", so it
 * leads with search and keeps every field on the row.
 *
 * The row itself is two states, not one. Collapsed, it shows what you'd read a
 * label for - bottle, region and vintage, price, whether it's on the list -
 * because nine live inputs sitting open on every one of 167 rows is a wall of
 * near-identical controls, not a list. Tap it and the full field set opens,
 * same fields and same optimistic-save-on-blur behaviour as before.
 */
export function WineEditor() {
  const [wines, setWines] = useState<Wine[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [listFilter, setListFilter] = useState<'on' | 'off' | 'all'>('on');
  const [sectionFilter, setSectionFilter] = useState<string>('all');
  const [sections, setSections] = useState<Section[]>([]);
  const [editingSections, setEditingSections] = useState(false);
  const [newSection, setNewSection] = useState('');
  /** Section open in the Sections panel; NEW_SECTION for the add form. */
  const [pickedSection, setPickedSection] = useState('');
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  /** Wines added to the bar list this session, so the button can confirm it worked. */
  const [addedToBar, setAddedToBar] = useState<Set<string>>(new Set());

  /** One row open at a time, same reasoning as the password/rights boxes on People. */
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    // `*` rather than a fixed list, so tasting_note is read the moment its
    // migration lands, without this failing before it.
    const [{ data, error: err }, secs] = await Promise.all([
      getDb().from('wines').select('*').order('colour').order('position'),
      getDb().from('wine_sections').select('*').order('position'),
    ]);

    if (err) setError(err.message);
    else setWines((data ?? []) as Wine[]);
    // Before migration 0059 there is no table: show the colour sections, read-only.
    setSections(
      secs.error || !secs.data?.length
        ? DEFAULT_WINE_SECTIONS.map((d) => ({ id: d.id, title: d.title, title_nl: d.titleNl ?? null, title_fr: d.titleFr ?? null, position: d.position }))
        : (secs.data as Section[]),
    );
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  /**
   * Saves the one field that changed, on blur.
   *
   * Optimistic, because the alternative on a phone behind the bar is a Save
   * button per row and a hundred rows. If the write fails the message says so
   * and `load()` puts the real value back - nothing is silently kept.
   */
  async function patch(id: string, change: Partial<Wine>) {
    setWines((prev) => prev.map((w) => (w.id === id ? { ...w, ...change } : w)));
    const { error: err } = await getDb().from('wines').update(change).eq('id', id);
    if (err) {
      setError(err.message);
      load();
    }
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);

    const bottle = Number(draft.bottle);
    if (!Number.isFinite(bottle) || bottle <= 0) {
      setBusy(false);
      return setError('Give a bottle price.');
    }

    // Last in its section, so a new bottle lands at the foot of its own section
    // rather than at the top of the whole list.
    const sectionId = draft.sectionId || suggestWineSection(draft.colour, draft.country.trim());
    const last = wines
      .filter((w) => ownSection(w) === sectionId)
      .sort((a, b) => a.position - b.position)
      .at(-1);

    const { error: err } = await getDb().from('wines').insert({
      producer: draft.producer.trim(),
      name: draft.name.trim(),
      colour: draft.colour,
      country: draft.country.trim(),
      region: draft.region.trim() || null,
      vintage: cleanVintage(draft.vintage) ?? null,
      glass: draft.glass ? Number(draft.glass) : null,
      bottle,
      ...(draft.tastingNote.trim() ? { tasting_note: draft.tastingNote.trim() } : {}),
      // Only once the sections exist (migration 0059); before that the column is missing.
      ...(sections.some((x) => x.id === sectionId) ? { section_id: sectionId } : {}),
      position: (last?.position ?? 0) + 1,
    });

    setBusy(false);
    if (err) return setError(err.message);
    setDraft(BLANK);
    setAdding(false);
    load();
  }

  /**
   * Swaps a wine with its neighbour in the same colour section.
   *
   * Within the colour, not within whatever `shown` currently is - a search or
   * a filter narrows what's visible, and reordering has to mean the same thing
   * whether or not a filter happens to be active. `position` only has to be
   * consistent within a colour to begin with: the public list groups by
   * colour first and reads position as the order inside that group.
   */
  async function move(wine: Wine, direction: -1 | 1) {
    const group = wines.filter((w) => ownSection(w) === ownSection(wine)).sort((a, b) => a.position - b.position);
    const idx = group.findIndex((w) => w.id === wine.id);
    const other = group[idx + direction];
    if (!other) return;

    const [a, b] = [wine.position, other.position];
    // Re-sorted, not just re-valued: a position swap that doesn't also move
    // the row in this array is invisible until the next load() re-fetches in
    // order - which reads as "did that even work" rather than a reorder.
    setWines((prev) => {
      const updated = prev.map((w) =>
        w.id === wine.id ? { ...w, position: b } : w.id === other.id ? { ...w, position: a } : w,
      );
      return updated.sort((x, y) => x.position - y.position);
    });

    const [r1, r2] = await Promise.all([
      getDb().from('wines').update({ position: b }).eq('id', wine.id),
      getDb().from('wines').update({ position: a }).eq('id', other.id),
    ]);
    if (r1.error || r2.error) {
      setError((r1.error ?? r2.error)!.message);
      load();
    }
  }

  async function remove(wine: Wine) {
    if (!confirm(`Delete ${wine.producer} ${wine.name}? Marking it sold out is usually what you want.`)) {
      return;
    }
    setError(null);
    const { error: err } = await getDb().from('wines').delete().eq('id', wine.id);
    if (err) setError(err.message);
    load();
  }

  /** Moves a section one place up or down in the list order. */
  async function moveSection(section: Section, direction: -1 | 1) {
    const ordered = [...sections].sort((a, b) => a.position - b.position);
    const idx = ordered.findIndex((x) => x.id === section.id);
    const other = ordered[idx + direction];
    if (!other) return;
    const [a, b] = [section.position, other.position];
    setSections((prev) =>
      prev
        .map((x) => (x.id === section.id ? { ...x, position: b } : x.id === other.id ? { ...x, position: a } : x))
        .sort((x, y) => x.position - y.position),
    );
    const [r1, r2] = await Promise.all([
      getDb().from('wine_sections').update({ position: b }).eq('id', section.id),
      getDb().from('wine_sections').update({ position: a }).eq('id', other.id),
    ]);
    if (r1.error || r2.error) {
      setError((r1.error ?? r2.error)!.message);
      load();
    }
  }

  async function patchSection(id: string, change: Partial<Section>) {
    setSections((prev) => prev.map((x) => (x.id === id ? { ...x, ...change } : x)));
    const { error: err } = await getDb().from('wine_sections').update(change).eq('id', id);
    if (err) {
      setError(err.message);
      load();
    }
  }

  async function addSection(e: React.FormEvent) {
    e.preventDefault();
    const title = newSection.trim();
    const id = slugify(title);
    if (!id) return;
    if (sections.some((x) => x.id === id)) return setError(`There is already a section "${title}".`);
    // Just above Last bottles, which stays at the foot unless moved.
    const last = sections.find((x) => x.id === LAST_BOTTLES_SECTION);
    const maxPos = Math.max(0, ...sections.filter((x) => x.id !== LAST_BOTTLES_SECTION).map((x) => x.position));
    const position = maxPos + 1;
    if (last && last.position <= position) await getDb().from('wine_sections').update({ position: position + 1 }).eq('id', last.id);
    const { error: err } = await getDb().from('wine_sections').insert({ id, title, position });
    if (err) return setError(err.message);
    setNewSection('');
    setPickedSection(id);
    load();
  }

  /** Removes an empty section. One with bottles in it cannot go. */
  async function removeSection(section: Section) {
    if (section.id === LAST_BOTTLES_SECTION) return;
    if (wines.some((w) => ownSection(w) === section.id)) {
      return setError(`Move the bottles out of "${section.title}" first.`);
    }
    if (!confirm(`Remove the section "${section.title}"?`)) return;
    const { error: err } = await getDb().from('wine_sections').delete().eq('id', section.id);
    if (err) setError(err.message);
    else setPickedSection('');
    load();
  }

  /** Into another section: lands at the foot of it. */
  function changeSection(wine: Wine, sectionId: string) {
    const last = wines
      .filter((w) => ownSection(w) === sectionId)
      .sort((a, b) => a.position - b.position)
      .at(-1);
    patch(wine.id, { section_id: sectionId, position: (last?.position ?? 0) + 1 });
  }

  /**
   * Puts this bottle on the bar list by the glass. Copies producer, name,
   * origin and the glass price into the matching bar section - the bar list
   * then owns its own copy, so a later price move on one doesn't touch the
   * other. The button only shows once a glass price is set.
   */
  async function addToBar(wine: Wine) {
    const section = COLOUR_TO_BAR[wine.colour];
    if (!section || wine.glass == null) return;
    setError(null);
    try {
      await createDrink(getDb(), {
        sectionId: section,
        name: `${wine.producer} - ${wine.name}`,
        note: [wine.region, wine.country].filter(Boolean).join(', ') || undefined,
        price: wine.glass,
      });
      setAddedToBar((prev) => new Set(prev).add(wine.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add to the bar list.');
    }
  }

  if (loading) return <p className="p-8 text-[length:var(--fs-body)] text-[var(--text-muted)]">Loading the cellar…</p>;

  const needle = query.trim().toLowerCase();
  const onMenuCount = wines.filter((w) => w.on_menu !== false).length;
  // In list order: section order first, then position inside the section.
  const sectionRank = new Map(sections.map((x) => [x.id, x.position]));
  const shown = wines
    .filter((w) => {
      if (listFilter === 'on' && w.on_menu === false) return false;
      if (listFilter === 'off' && w.on_menu !== false) return false;
      if (sectionFilter === LAST_BOTTLES_SECTION) {
        if (!w.last_bottle) return false;
      } else if (sectionFilter !== 'all' && ownSection(w) !== sectionFilter) return false;
      if (!needle) return true;
      return `${w.producer} ${w.name} ${w.country} ${w.region ?? ''}`.toLowerCase().includes(needle);
    })
    .sort(
      (a, b) =>
        (sectionRank.get(ownSection(a)) ?? 9999) - (sectionRank.get(ownSection(b)) ?? 9999) ||
        a.position - b.position,
    );
  const sectionTitle = (id: string) => sections.find((x) => x.id === id)?.title ?? id;
  const placeable = sections.filter((x) => x.id !== LAST_BOTTLES_SECTION);

  return (
    <main className="admin-main">
      <h1 className="page-title">The wine list</h1>
      <p className="page-dek">
        {onMenuCount} bottles on the menu, {wines.length - onMenuCount} kept off it. <strong>Sold out</strong> keeps
        a bottle on the website, priced out. <strong>Off the menu</strong> hides it from the website but keeps it
        here, ready to come back. Delete only what is leaving for good.
      </p>

      {error && (
        <p role="alert" className="mt-4 rounded-md border border-[var(--danger)] px-4 py-3 text-[length:var(--fs-body)] text-[var(--danger)]">
          {error}
        </p>
      )}

      <div className="mt-5 flex flex-wrap gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search producer, name, country…"
          aria-label="Search the wine list"
          className="field min-h-11 flex-1"
        />
        <select
          value={sectionFilter}
          onChange={(e) => setSectionFilter(e.target.value)}
          aria-label="Filter by section"
          className="field min-h-11 w-auto"
        >
          <option value="all">All sections</option>
          {sections.map((x) => (
            <option key={x.id} value={x.id}>{x.title}</option>
          ))}
        </select>
        <select
          value={listFilter}
          onChange={(e) => setListFilter(e.target.value as 'on' | 'off' | 'all')}
          aria-label="On the menu or not"
          className="field min-h-11 w-auto"
        >
          <option value="on">On the menu</option>
          <option value="off">Not on the menu</option>
          <option value="all">Everything</option>
        </select>
        <button onClick={() => setEditingSections(!editingSections)} className="btn btn-quiet min-h-11 px-4">
          {editingSections ? 'Close sections' : 'Sections'}
        </button>
        <button onClick={() => setAdding(!adding)} className="btn btn-primary min-h-11 px-4">
          {adding ? 'Cancel' : 'Add a wine'}
        </button>
      </div>

      {editingSections && (() => {
        const ordered = [...sections].sort((a, b) => a.position - b.position);
        const idx = ordered.findIndex((x) => x.id === pickedSection);
        const x = idx >= 0 ? ordered[idx] : null;
        const count = !x
          ? 0
          : x.id === LAST_BOTTLES_SECTION
            ? wines.filter((w) => w.last_bottle && w.on_menu !== false).length
            : wines.filter((w) => ownSection(w) === x.id && !w.last_bottle && w.on_menu !== false).length;
        const setLocal = (change: Partial<Section>) =>
          setSections((p) => p.map((y) => (x && y.id === x.id ? { ...y, ...change } : y)));
        return (
          <div className="card mt-4 p-4">
            <p className="text-[length:var(--fs-label)] text-[var(--text-muted)]">
              The headings of the wine list, in the order the website and the printed list show them. Choose a
              section to edit or delete it, or add a new one.
            </p>
            <select
              value={pickedSection}
              onChange={(e) => setPickedSection(e.target.value)}
              aria-label="Choose a section"
              className="field mt-3 min-h-11 w-full"
            >
              <option value="">Choose a section…</option>
              <option value={NEW_SECTION}>+ Add a section</option>
              {ordered.map((s, i) => (
                <option key={s.id} value={s.id}>
                  {i + 1}. {s.title}
                </option>
              ))}
            </select>

            {pickedSection === NEW_SECTION && (
              <form onSubmit={addSection} className="mt-3 flex flex-wrap gap-2">
                <input
                  value={newSection}
                  onChange={(e) => setNewSection(e.target.value)}
                  placeholder="New section, e.g. Light reds"
                  aria-label="New section title"
                  autoFocus
                  className="field min-h-11 flex-1"
                />
                <button type="submit" className="btn btn-primary min-h-11 px-4">Add section</button>
              </form>
            )}

            {x && (
              <div className="mt-3 grid gap-2">
                <div className="flex flex-wrap gap-2">
                  <input
                    value={x.title}
                    onChange={(e) => setLocal({ title: e.target.value })}
                    onBlur={(e) => patchSection(x.id, { title: e.target.value.trim() || x.id })}
                    aria-label="Section title (English)"
                    className="field min-h-11 min-w-40 flex-1"
                  />
                  <input
                    value={x.title_nl ?? ''}
                    onChange={(e) => setLocal({ title_nl: e.target.value })}
                    onBlur={(e) => patchSection(x.id, { title_nl: e.target.value.trim() || null })}
                    placeholder="Dutch title"
                    aria-label="Section title (Dutch)"
                    className="field min-h-11 min-w-32 flex-1"
                  />
                  <input
                    value={x.title_fr ?? ''}
                    onChange={(e) => setLocal({ title_fr: e.target.value })}
                    onBlur={(e) => patchSection(x.id, { title_fr: e.target.value.trim() || null })}
                    placeholder="French title"
                    aria-label="Section title (French)"
                    className="field min-h-11 min-w-32 flex-1"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[length:var(--fs-label)] text-[var(--text-muted)] tabular-nums">{count} on the list</span>
                  <label
                    className="flex min-h-11 items-center gap-1 text-[length:var(--fs-label)] text-[var(--text-muted)]"
                    title="On the printed list, start this section on a new page"
                  >
                    <input
                      type="checkbox"
                      checked={x.new_page !== false}
                      onChange={(e) => patchSection(x.id, { new_page: e.target.checked })}
                      aria-label={`Start ${x.title} on a new page when printed`}
                    />
                    New page when printed
                  </label>
                  <button onClick={() => moveSection(x, -1)} disabled={idx === 0} aria-label="Move section up" className="btn btn-quiet min-h-11 px-3">↑ Earlier</button>
                  <button onClick={() => moveSection(x, 1)} disabled={idx === ordered.length - 1} aria-label="Move section down" className="btn btn-quiet min-h-11 px-3">↓ Later</button>
                  {x.id !== LAST_BOTTLES_SECTION && (
                    <button onClick={() => removeSection(x)} className="btn btn-quiet min-h-11 px-3 text-[var(--danger)]">Delete section</button>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {adding && (
        <form onSubmit={add} className="card mt-4 grid gap-3 p-4 sm:grid-cols-3">
          <div className="sm:col-span-3"><ScanLabel onFill={(f, side, frontRead) => setDraft((d) => applyLabel(d, f, side, frontRead))} /></div>
          <input required value={draft.producer} onChange={(e) => setDraft({ ...draft, producer: e.target.value })} placeholder="Producer" className="field min-h-11" />
          <input required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Name" className="field min-h-11" />
          <select value={draft.colour} onChange={(e) => setDraft({ ...draft, colour: e.target.value as Colour })} aria-label="Colour" className="field min-h-11">
            {COLOURS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </select>
          <select value={draft.sectionId} onChange={(e) => setDraft({ ...draft, sectionId: e.target.value })} aria-label="Section" className="field min-h-11">
            <option value="">Section: by colour and country</option>
            {placeable.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
          </select>
          <input required value={draft.country} onChange={(e) => setDraft({ ...draft, country: e.target.value })} placeholder="Country" className="field min-h-11" />
          <input value={draft.region} onChange={(e) => setDraft({ ...draft, region: e.target.value })} placeholder="Region (optional)" className="field min-h-11" />
          <input value={draft.vintage} onChange={(e) => setDraft({ ...draft, vintage: e.target.value })} placeholder="Year or NV (optional)" autoCapitalize="characters" className="field min-h-11" />
          <input value={draft.glass} onChange={(e) => setDraft({ ...draft, glass: e.target.value })} placeholder="By the glass €" inputMode="decimal" className="field min-h-11" />
          <input required value={draft.bottle} onChange={(e) => setDraft({ ...draft, bottle: e.target.value })} placeholder="Bottle €" inputMode="decimal" className="field min-h-11" />
          <textarea value={draft.tastingNote} onChange={(e) => setDraft({ ...draft, tastingNote: e.target.value })} placeholder="Tasting note (optional) - how it tastes" rows={2} className="field sm:col-span-3" />
          <div className="sm:col-span-3"><SuggestNote wine={draft} current={draft.tastingNote} onUse={(note) => setDraft((d) => ({ ...d, tastingNote: note }))} /></div>
          <button type="submit" disabled={busy} className="btn btn-primary min-h-11">
            {busy ? 'Adding…' : 'Add to the list'}
          </button>
        </form>
      )}

      {/* While editing sections the bottles are out of the way. */}
      {!editingSections && (
      <>
      <p className="mt-5 text-[length:var(--fs-label)] text-[var(--text-muted)]">
        Showing {shown.length} of {listFilter === 'on' ? onMenuCount : listFilter === 'off' ? wines.length - onMenuCount : wines.length}
      </p>

      <ul className="card mt-2 divide-y divide-[var(--surface-edge)]">
        {shown.map((wine, i) => {
          const isOpen = expanded === wine.id;
          // A heading where a new section starts, as on the website and the printed list.
          const sectionStarts = i === 0 || ownSection(shown[i - 1]) !== ownSection(wine);
          const meta = [wine.country, wine.region, wine.vintage].filter(Boolean).join(' · ');
          const group = wines.filter((w) => ownSection(w) === ownSection(wine)).sort((a, b) => a.position - b.position);
          const groupIdx = group.findIndex((w) => w.id === wine.id);

          return (
            <Fragment key={wine.id}>
            {sectionStarts && (
              <li className="px-3 pb-1.5 pt-4 text-[length:var(--fs-label)] font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
                {sectionTitle(ownSection(wine))}
              </li>
            )}
            <li>
              <button
                type="button"
                onClick={() => setExpanded(isOpen ? null : wine.id)}
                aria-expanded={isOpen}
                className={`flex w-full min-h-11 items-center justify-between gap-3 p-3 text-left ${wine.available && wine.on_menu !== false ? '' : 'opacity-60'}`}
              >
                <span className="min-w-0">
                  <span className="block truncate text-[length:var(--fs-emphasis)] font-medium">
                    {wine.producer} - {wine.name}
                  </span>
                  {meta && <span className="mt-0.5 block truncate text-[length:var(--fs-label)] text-[var(--text-muted)]">{meta}</span>}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  {wine.staff_pick && <span aria-hidden className="text-[var(--accent)]">★</span>}
                  {wine.last_bottle && wine.on_menu !== false && <span className="chip chip-on">Last bottle</span>}
                  {wine.page_break_before && <span className="chip" title="Printed list starts a new page here">↵ page</span>}
                  <span className="text-[length:var(--fs-emphasis)] font-semibold tabular-nums">€{wine.bottle}</span>
                  {wine.on_menu === false ? (
                    <span className="chip chip-off">Off menu</span>
                  ) : (
                    <span className={`chip ${wine.available ? 'chip-on' : 'chip-off'}`}>
                      {wine.available ? 'On list' : 'Sold out'}
                    </span>
                  )}
                </span>
              </button>

              {isOpen && (
                <div className="border-t border-[var(--surface-edge)] p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      value={wine.producer}
                      onChange={(e) => setWines((p) => p.map((w) => (w.id === wine.id ? { ...w, producer: e.target.value } : w)))}
                      onBlur={(e) => patch(wine.id, { producer: e.target.value })}
                      aria-label={`Producer of ${wine.name}`}
                      className="field min-h-11 min-w-40 flex-1"
                    />
                    <input
                      value={wine.name}
                      onChange={(e) => setWines((p) => p.map((w) => (w.id === wine.id ? { ...w, name: e.target.value } : w)))}
                      onBlur={(e) => patch(wine.id, { name: e.target.value })}
                      aria-label={`Name of ${wine.producer} wine`}
                      className="field min-h-11 min-w-40 flex-1"
                    />
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <select
                      value={wine.colour}
                      onChange={(e) => patch(wine.id, { colour: e.target.value as Colour })}
                      aria-label={`Colour of ${wine.producer} ${wine.name}`}
                      className="field min-h-11 w-auto"
                    >
                      {COLOURS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                    </select>
                    <select
                      value={ownSection(wine)}
                      onChange={(e) => changeSection(wine, e.target.value)}
                      aria-label={`Section of ${wine.producer} ${wine.name}`}
                      className="field min-h-11 w-auto"
                    >
                      {!placeable.some((x) => x.id === ownSection(wine)) && (
                        <option value={ownSection(wine)}>{sectionTitle(ownSection(wine))}</option>
                      )}
                      {placeable.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
                    </select>
                    <input
                      value={wine.country}
                      onChange={(e) => setWines((p) => p.map((w) => (w.id === wine.id ? { ...w, country: e.target.value } : w)))}
                      onBlur={(e) => patch(wine.id, { country: e.target.value })}
                      aria-label={`Country of ${wine.producer} ${wine.name}`}
                      className="field min-h-11 w-28"
                    />
                    <input
                      value={wine.region ?? ''}
                      onChange={(e) => setWines((p) => p.map((w) => (w.id === wine.id ? { ...w, region: e.target.value } : w)))}
                      onBlur={(e) => patch(wine.id, { region: e.target.value || null })}
                      placeholder="Region"
                      aria-label={`Region of ${wine.producer} ${wine.name}`}
                      className="field min-h-11 w-32"
                    />
                    <input
                      value={wine.vintage ?? ''}
                      autoCapitalize="characters"
                      onChange={(e) => setWines((p) => p.map((w) => (w.id === wine.id ? { ...w, vintage: e.target.value || null } : w)))}
                      onBlur={(e) => {
                        const v = cleanVintage(e.target.value);
                        if (v === undefined) return alert(`Year not saved. ${VINTAGE_HINT}.`);
                        setWines((p) => p.map((w) => (w.id === wine.id ? { ...w, vintage: v } : w)));
                        patch(wine.id, { vintage: v });
                      }}
                      placeholder="Year"
                      aria-label={`Vintage of ${wine.producer} ${wine.name}`}
                      className="field min-h-11 w-20"
                    />

                    <label className="flex items-center gap-1 text-[length:var(--fs-label)] text-[var(--text-muted)]">
                      Glass €
                      <input
                        value={wine.glass ?? ''}
                        inputMode="decimal"
                        onChange={(e) => setWines((p) => p.map((w) => (w.id === wine.id ? { ...w, glass: e.target.value ? Number(e.target.value) : null } : w)))}
                        onBlur={(e) => patch(wine.id, { glass: e.target.value ? Number(e.target.value) : null })}
                        aria-label={`Glass price of ${wine.producer} ${wine.name}`}
                        className="field min-h-11 w-20"
                      />
                    </label>
                    <label className="flex items-center gap-1 text-[length:var(--fs-label)] text-[var(--text-muted)]">
                      Bottle €
                      <input
                        value={wine.bottle}
                        inputMode="decimal"
                        onChange={(e) => setWines((p) => p.map((w) => (w.id === wine.id ? { ...w, bottle: Number(e.target.value) } : w)))}
                        onBlur={(e) => patch(wine.id, { bottle: Number(e.target.value) })}
                        aria-label={`Bottle price of ${wine.producer} ${wine.name}`}
                        className="field min-h-11 w-20"
                      />
                    </label>

                    <button
                      onClick={() => move(wine, -1)}
                      disabled={groupIdx <= 0}
                      title={`Move up within ${sectionTitle(ownSection(wine))}`}
                      aria-label={`Move ${wine.producer} ${wine.name} up`}
                      className="btn btn-quiet min-h-11 w-11 px-0"
                    >
                      ↑
                    </button>
                    <button
                      onClick={() => move(wine, 1)}
                      disabled={groupIdx >= group.length - 1}
                      title={`Move down within ${sectionTitle(ownSection(wine))}`}
                      aria-label={`Move ${wine.producer} ${wine.name} down`}
                      className="btn btn-quiet min-h-11 w-11 px-0"
                    >
                      ↓
                    </button>
                    <button
                      onClick={() => patch(wine.id, { available: !wine.available })}
                      title={wine.available ? 'Mark sold out' : 'Put back on the list'}
                      className="btn btn-quiet min-h-11 px-4"
                    >
                      {wine.available ? 'Sold out' : 'Back on'}
                    </button>
                    <button
                      onClick={() => patch(wine.id, { on_menu: wine.on_menu === false })}
                      title={wine.on_menu === false ? 'Put back on the menu' : 'Take off the menu (kept here, can come back)'}
                      className="btn btn-quiet min-h-11 px-4"
                    >
                      {wine.on_menu === false ? 'Put back on menu' : 'Off the menu'}
                    </button>
                    <button
                      onClick={() => patch(wine.id, { last_bottle: !wine.last_bottle })}
                      title={
                        wine.last_bottle
                          ? `Back to ${sectionTitle(ownSection(wine))}`
                          : 'Show under Last bottles on the website and the printed list'
                      }
                      className={`btn btn-quiet min-h-11 px-4 ${wine.last_bottle ? 'text-[var(--accent)]' : ''}`}
                    >
                      {wine.last_bottle ? '✓ Last bottle' : 'Last bottle'}
                    </button>
                    <button
                      onClick={() => patch(wine.id, { page_break_before: !wine.page_break_before })}
                      title="On the printed list, start a new page before this bottle"
                      className={`btn btn-quiet min-h-11 px-4 ${wine.page_break_before ? 'text-[var(--accent)]' : ''}`}
                    >
                      {wine.page_break_before ? '✓ Page break before' : 'Page break before'}
                    </button>
                    <button
                      onClick={() => patch(wine.id, { staff_pick: !wine.staff_pick })}
                      title="Staff pick"
                      className={`btn btn-quiet min-h-11 px-4 ${wine.staff_pick ? 'text-[var(--accent)]' : ''}`}
                    >
                      {wine.staff_pick ? '★ Pick' : '☆ Pick'}
                    </button>
                    {wine.glass != null && COLOUR_TO_BAR[wine.colour] && (
                      <button
                        onClick={() => addToBar(wine)}
                        disabled={addedToBar.has(wine.id)}
                        title={`Add ${wine.producer} ${wine.name} to the bar list by the glass at €${wine.glass}`}
                        className="btn btn-quiet min-h-11 px-4"
                      >
                        {addedToBar.has(wine.id) ? 'On the bar ✓' : '+ Bar list'}
                      </button>
                    )}
                    <button onClick={() => remove(wine)} className="btn btn-quiet min-h-11 px-3 text-[var(--danger)]">
                      Delete
                    </button>
                  </div>

                  <textarea
                    value={wine.tasting_note ?? ''}
                    onChange={(e) => setWines((p) => p.map((w) => (w.id === wine.id ? { ...w, tasting_note: e.target.value } : w)))}
                    onBlur={(e) => patch(wine.id, { tasting_note: e.target.value.trim() || null })}
                    placeholder="Tasting note - how it tastes (shown on the website)"
                    aria-label={`Tasting note for ${wine.producer} ${wine.name}`}
                    rows={2}
                    className="field mt-2 w-full"
                  />
                  <SuggestNote wine={wine} current={wine.tasting_note ?? ''} onUse={(note) => patch(wine.id, { tasting_note: note })} />
                </div>
              )}
            </li>
            </Fragment>
          );
        })}
      </ul>

      {shown.length === 0 && (
        <p className="mt-4 text-[length:var(--fs-body)] text-[var(--text-muted)]">Nothing matches that.</p>
      )}
      </>
      )}
    </main>
  );
}
