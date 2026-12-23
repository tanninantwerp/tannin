'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { createDrink, deleteDrink, setDrinkSoldOut, setOnMenu, updateDrink, type DrinkWine } from '@tannin/supabase';
import { VINTAGE_HINT, cleanVintage, sectionSlug, type DrinkCategory } from '@tannin/core';
import { getDb } from '@/lib/supabase';
import { useHoldToDrag } from '@/lib/holdToDrag';
import { ScanLabel } from '@/components/ScanLabel';
import { BarcodeField, saveBarcode } from '@/components/BarcodeField';
import { hasBarcode } from '@/lib/barcode';
import { SuggestNote } from '@/components/SuggestNote';
import { applyLabel, type LabelFields, type LabelSide } from '@/lib/labelScan';
import { dropIndex, dropVisible, moveVisible, orderOf, renumber } from '@/lib/wineOrder';
import { OffMenuList } from '../OffMenuList';
import { euro, Field, glassNote, grapeList, PageHead, parseEuro, priceInput, SavedTick, SaveToast, SectionJump, SoldOutButton, StatusDot, useSaved, WINE_COLOURS } from './ui';

interface Row {
  id: string;
  section_id: DrinkCategory;
  name: string;
  note: string | null;
  price: number;
  sold_out: boolean;
  on_menu?: boolean;
  /** Wines by the glass (migration 0062). */
  tasting_note?: string | null;
  /** A glass wine's bottle facts (migration 0064). */
  producer?: string | null;
  wine_name?: string | null;
  colour?: string | null;
  country?: string | null;
  region?: string | null;
  grapes?: string[] | null;
  vintage?: string | null;
  /** Barcodes on the bottle or can (migration 0067). */
  barcodes?: string[] | null;
  position: number;
}

/** A glass wine's facts as the form edits them: all text. */
interface WineEdit {
  producer: string;
  name: string;
  colour: string;
  country: string;
  region: string;
  grapes: string;
  vintage: string;
}

function rowWine(r: Row): WineEdit {
  const fallback = wineOf(r.name, r.note);
  return {
    producer: r.producer ?? fallback.producer,
    name: r.wine_name ?? fallback.name,
    colour: r.colour ?? '',
    country: r.country ?? '',
    region: r.region ?? '',
    grapes: (r.grapes ?? []).join(', '),
    vintage: r.vintage == null ? '' : String(r.vintage),
  };
}

function toDrinkWine(w: WineEdit): DrinkWine {
  return {
    producer: w.producer.trim(),
    wineName: w.name.trim(),
    colour: w.colour || null,
    country: w.country.trim() || null,
    region: w.region.trim() || null,
    grapes: grapeList(w.grapes),
    // A year or letters like NV; anything else is left out (saveWine refuses it first).
    vintage: cleanVintage(w.vintage) ?? null,
  };
}

/** "Producer - Wine", the name the website shows. */
function glassName(w: WineEdit): string {
  return [w.producer.trim(), w.name.trim()].filter(Boolean).join(' - ');
}

/**
 * What the tasting-note search needs, read off a glass pour: names are kept as
 * "Producer - Wine", the note as "Region, Country".
 */
function wineOf(name: string, note: string | null | undefined) {
  const [producer, ...rest] = name.split(' - ');
  return { producer: rest.length ? producer : '', name: rest.length ? rest.join(' - ') : name, region: note ?? '' };
}

interface SectionRow {
  id: DrinkCategory;
  title: string;
  /** Dutch and French titles (migration 0061); missing before it has run. */
  title_nl?: string | null;
  title_fr?: string | null;
  /** A wine-by-the-glass section (shown under By the glass on /wine). */
  is_wine?: boolean;
  position: number;
}

/**
 * Wine by the glass only comes from the wine list ('+ Add to bar list' on a
 * bottle), never typed in here (Sacha, 2026-12-08): every glass then matches a
 * bottle on the list and is not entered twice. Wine sections link there instead.
 */
const FROM_WINE_LIST = 'A glass of wine is added from the wine list: open the bottle in Wine and tap "+ Add to bar list".';

const BLANK = { name: '', note: '', price: '', sectionId: '', tastingNote: '', newSection: '', barcodes: [] as string[] };

/** What the label scan has read so far, so the back label only fills gaps. */
const LABEL_BLANK = { producer: '', name: '', vintage: '', colour: '', country: '', region: '', grapes: '', tastingNote: '' };

/** The "+ Add a section" choice in the Sections dropdown. */
const NEW_SECTION = '__new__';

/**
 * The bar list, editable.
 *
 * The list moves weekly, so this is the screen Tawat will actually live in. It
 * is built around the two things that happen most: marking a bottle sold out
 * mid-service, and changing a price. Both are one interaction, in place - no
 * modal, no separate edit page, no save button to hunt for.
 */
export function BarV2() {
  const [sections, setSections] = useState<SectionRow[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [saved, flash] = useSaved();
  const [soldOnly, setSoldOnly] = useState(false);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  /** The opened row's tasting note field, so a suggestion can see what is typed in it. */
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<DrinkCategory | null>(null);
  const [draft, setDraft] = useState(BLANK);
  const [label, setLabel] = useState(LABEL_BLANK);
  const [addTop, setAddTop] = useState(false);
  const [editingSections, setEditingSections] = useState(false);
  /** Section open in the Sections panel; NEW_SECTION for the add form. */
  const [pickedSection, setPickedSection] = useState('');
  const [newSection, setNewSection] = useState('');

  const load = useCallback(async () => {
    setError(null);
    const [s, d] = await Promise.all([
      getDb().from('drink_sections').select('*').order('position'),
      getDb().from('drinks').select('*').order('position'),
    ]);
    if (s.error || d.error) {
      setError((s.error ?? d.error)!.message);
    } else {
      setSections((s.data ?? []) as SectionRow[]);
      setRows(((d.data ?? []) as Row[]).map((r) => ({ ...r, price: Number(r.price) })));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  /**
   * Applies the change locally first, then persists. If the write fails we
   * reload rather than leave the screen showing a price that is not real - a
   * silently wrong price on the bar list is worse than a visible error.
   */
  async function optimistic(id: string, patch: Partial<Row>, persist: () => Promise<void>) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    try {
      await persist();
      flash();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save that.');
      load();
    }
  }

  /**
   * The bar list order, saved one section at a time, the same way as the wine
   * list (Sacha, 2026-12-22: "move them like the wines, with the handle on the
   * right"). Every move (Move up, Move down, drag) works out the section's
   * whole new order and saves it as positions 1, 2, 3... in one call
   * (reorder_drinks, 0074). Saves run one after the other, and once the last
   * one is done the positions are read back, so quick taps or a second device
   * cannot leave two drinks on the same number.
   */
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const saving = useRef(0);

  /** Reads every drink's position (and section) again, keeping all else as it is on screen. */
  const refreshOrder = useCallback(async () => {
    const { data, error: err } = await getDb().from('drinks').select('id, position, section_id');
    if (err || !data || saving.current) return;
    const fresh = new Map((data as { id: string; position: number; section_id: DrinkCategory }[]).map((r) => [r.id, r]));
    setRows((prev) =>
      prev
        .map((r) => {
          const f = fresh.get(r.id);
          return f && (f.position !== r.position || f.section_id !== r.section_id) ? { ...r, position: f.position, section_id: f.section_id } : r;
        })
        .sort((a, b) => a.position - b.position),
    );
  }, []);

  // Back on the page (another tab, the phone woke up): someone may have
  // reordered from another device in the meantime.
  useEffect(() => {
    const onBack = () => document.visibilityState === 'visible' && void refreshOrder();
    document.addEventListener('visibilitychange', onBack);
    window.addEventListener('focus', onBack);
    return () => {
      document.removeEventListener('visibilitychange', onBack);
      window.removeEventListener('focus', onBack);
    };
  }, [refreshOrder]);

  /** All drinks of a section, off-menu ones included, in their current order. */
  const sectionOrder = (sectionId: string) => orderOf(rowsRef.current.filter((r) => r.section_id === sectionId));

  /** Shows the new order at once, then saves it after any save still running. */
  function saveOrder(order: string[]) {
    const current = new Map(rowsRef.current.map((r) => [r.id, r.position]));
    const changed = renumber(order, current);
    if (!changed.size) return;
    setError(null);
    setRows((prev) => prev.map((r) => (changed.has(r.id) ? { ...r, position: changed.get(r.id)! } : r)).sort((a, b) => a.position - b.position));

    saving.current += 1;
    saveQueue.current = saveQueue.current
      .then(async () => {
        const { error: err } = await getDb().rpc('reorder_drinks', { p_ids: order });
        if (!err) return;
        // Until 0074 has run there is no reorder_drinks: write the changed rows instead.
        if (err.code !== 'PGRST202' && !/reorder_drinks/.test(err.message)) throw err;
        for (const [id, position] of changed) {
          const { error: e } = await getDb().from('drinks').update({ position }).eq('id', id);
          if (e) throw e;
        }
      })
      .then(
        () => flash(),
        (e: unknown) => setError(e && typeof e === 'object' && 'message' in e ? `The new order was not saved: ${(e as { message: string }).message}` : 'The new order was not saved.'),
      )
      .finally(() => {
        saving.current -= 1;
        if (!saving.current) void refreshOrder();
      });
  }

  /** Move up (-1) or Move down (+1), past the nearest drink on screen in the same section. */
  function move(row: Row, visibleIds: string[], direction: -1 | 1) {
    const order = moveVisible(sectionOrder(row.section_id), new Set(visibleIds), row.id, direction);
    if (order) saveOrder(order);
  }

  /**
   * Drag to reorder, by the grip at the right of each row. Pointer events, so
   * a finger on a phone or iPad and a mouse work the same. The row follows the
   * finger, the others make room, and the page scrolls near the top or bottom
   * edge. Only within the drink's own section.
   */
  const rowRefs = useRef(new Map<string, HTMLLIElement>());
  const [drag, setDrag] = useState<{ id: string; ids: string[]; from: number; to: number; dy: number; height: number } | null>(null);
  const dragRef = useRef<{
    id: string;
    section: string;
    ids: string[];
    from: number;
    tops: number[];
    heights: number[];
    startY: number;
    startScroll: number;
    lastY: number;
    to: number;
    frame: number;
  } | null>(null);

  const isDragging = useCallback(() => dragRef.current !== null, []);
  const hold = useHoldToDrag(isDragging);

  function dragUpdate() {
    const d = dragRef.current;
    if (!d) return;
    const dy = d.lastY - d.startY + (window.scrollY - d.startScroll);
    const centre = d.tops[d.from] + dy + d.heights[d.from] / 2;
    const middles = d.tops.map((t, i) => t + d.heights[i] / 2).filter((_, i) => i !== d.from);
    d.to = dropIndex(centre, middles);
    setDrag({ id: d.id, ids: d.ids, from: d.from, to: d.to, dy, height: d.heights[d.from] });
  }

  function dragStart(e: React.PointerEvent<HTMLButtonElement>, row: Row, visibleIds: string[]) {
    if (e.button !== 0 || visibleIds.length < 2) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rects = visibleIds.map((id) => rowRefs.current.get(id)?.getBoundingClientRect());
    if (rects.some((r) => !r)) return;
    const d = {
      id: row.id,
      section: row.section_id,
      ids: visibleIds,
      from: visibleIds.indexOf(row.id),
      tops: rects.map((r) => r!.top + window.scrollY),
      heights: rects.map((r) => r!.height),
      startY: e.clientY,
      startScroll: window.scrollY,
      lastY: e.clientY,
      to: visibleIds.indexOf(row.id),
      frame: 0,
    };
    dragRef.current = d;
    // Near the top or bottom edge the page scrolls, faster the closer the finger gets.
    const tick = () => {
      const cur = dragRef.current;
      if (!cur) return;
      const edge = 90;
      const speed = cur.lastY < edge ? -(edge - cur.lastY) / 4 : cur.lastY > window.innerHeight - edge ? (cur.lastY - (window.innerHeight - edge)) / 4 : 0;
      if (speed) {
        window.scrollBy(0, speed);
        dragUpdate();
      }
      cur.frame = requestAnimationFrame(tick);
    };
    d.frame = requestAnimationFrame(tick);
    dragUpdate();
  }

  function dragMove(e: React.PointerEvent<HTMLButtonElement>) {
    if (!dragRef.current) return;
    dragRef.current.lastY = e.clientY;
    dragUpdate();
  }

  function dragEnd(commit: boolean) {
    const d = dragRef.current;
    if (!d) return;
    cancelAnimationFrame(d.frame);
    dragRef.current = null;
    setDrag(null);
    if (!commit || d.to === d.from) return;
    const visibleAfter = d.ids.filter((id) => id !== d.id);
    visibleAfter.splice(d.to, 0, d.id);
    saveOrder(dropVisible(sectionOrder(d.section), visibleAfter, d.id));
  }

  /** How far a row is pushed while another is being dragged over it. */
  function dragShift(id: string): number {
    if (!drag) return 0;
    if (id === drag.id) return drag.dy;
    const j = drag.ids.indexOf(id);
    if (j < 0) return 0;
    if (drag.from < drag.to && j > drag.from && j <= drag.to) return -drag.height;
    if (drag.to < drag.from && j >= drag.to && j < drag.from) return drag.height;
    return 0;
  }

  /** `top`: opened from the section heading, so the form shows right under it. */
  function openAdd(sectionId: DrinkCategory | null, top = false) {
    setAddTop(top);
    setAdding(sectionId);
    setDraft({ ...BLANK, sectionId: sectionId ?? '' });
    setLabel(LABEL_BLANK);
  }

  /**
   * A glass wine from its label: name as "Producer - Wine" and the note as
   * "Region, Country · Grapes · Year", the same shape as "+ Add to bar list" on the Wine page.
   * The colour picks the matching wine section (White, Red...) when there is one.
   */
  function fillFromLabel(f: LabelFields, side: LabelSide, frontRead: boolean) {
    const next = applyLabel(label, f, side, frontRead);
    setLabel(next);
    const colourSection = sections.find((x) => x.id === next.colour && x.is_wine);
    setDraft((d) => ({
      ...d,
      name: [next.producer, next.name].filter(Boolean).join(' - ') || d.name,
      note: glassNote(next) || d.note,
      tastingNote: d.tastingNote || next.tastingNote,
      ...(colourSection && side === 'front' ? { sectionId: colourSection.id } : {}),
    }));
  }

  async function add(sectionId: DrinkCategory) {
    const price = Number(draft.price.replace(',', '.'));
    let target = draft.sectionId || sectionId;
    const wineMode = isWineTarget(target);
    if (wineMode) return setError(FROM_WINE_LIST);
    const name = wineMode ? glassName(label) : draft.name.trim();
    if (!name) return setError(wineMode ? 'Give the producer or the wine.' : 'Give the drink a name.');
    if (!draft.price.trim() || Number.isNaN(price)) return setError('Give the price.');
    // "+ New section" in the form: make it first, then add the drink to it.
    if (target === NEW_SECTION) {
      const id = await createSection(draft.newSection);
      if (!id) return;
      target = id;
    }
    try {
      await createDrink(getDb(), {
        sectionId: target,
        name,
        note: (wineMode ? glassNote(toDrinkWine(label)) : draft.note.trim()) || undefined,
        price,
        ...(draft.tastingNote.trim() ? { tastingNote: draft.tastingNote.trim() } : {}),
        ...(wineMode ? { wine: toDrinkWine(label) } : {}),
        barcodes: draft.barcodes,
      });
      setError(null);
      openAdd(null);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add that.');
    }
  }

  /** Adds or removes one barcode on a saved drink; the list shown is the database's. */
  async function barcode(row: Row, code: string, on: boolean) {
    try {
      const barcodes = await saveBarcode('drinks', row.id, code, on);
      setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, barcodes } : r)));
      flash();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save that barcode.');
    }
  }

  /** Other drinks that already carry a code. */
  function alsoOn(code: string, self?: string): string[] {
    return rows.filter((r) => r.id !== self && hasBarcode(r.barcodes, code)).map((r) => r.name);
  }

  /** Wine sections (and a new one, which is always wine) get the bottle fields. */
  function isWineTarget(id: string) {
    return id === NEW_SECTION || !!sections.find((x) => x.id === id)?.is_wine;
  }

  /** Saves one changed fact of a glass wine, and rebuilds the name and note the website shows. */
  function saveWine(row: Row, change: Partial<WineEdit>) {
    if (change.vintage !== undefined) {
      const v = cleanVintage(change.vintage);
      if (v === undefined) {
        // A pop-up too: the page's own error line can be out of sight on a phone.
        const msg = `Year of ${row.name} not saved. ${VINTAGE_HINT}.`;
        setError(msg);
        window.alert(msg);
        return;
      }
      change = { ...change, vintage: v ?? '' };
    }
    const before = rowWine(row);
    const next = { ...before, ...change };
    if (JSON.stringify(next) === JSON.stringify(before)) return;
    const wine = toDrinkWine(next);
    const name = glassName(next) || row.name;
    const note = glassNote(wine) || row.note || '';
    optimistic(
      row.id,
      { producer: wine.producer, wine_name: wine.wineName, colour: wine.colour, country: wine.country, region: wine.region, grapes: wine.grapes, vintage: wine.vintage, name, note },
      () => updateDrink(getDb(), row.id, { name, note, wine }),
    );
  }

  /** Before migration 0061 section ids are a fixed list: no adding or deleting. */
  const sectionsEditable = sections.some((x) => 'title_nl' in x);

  /**
   * Moves a section one place earlier or later. Every section is renumbered
   * 0, 1, 2... in the new order, so two sections that share a position can
   * never get stuck next to each other.
   */
  async function moveSection(section: SectionRow, direction: -1 | 1) {
    const ordered = [...sections].sort((a, b) => a.position - b.position);
    const idx = ordered.findIndex((x) => x.id === section.id);
    const other = idx + direction;
    if (idx < 0 || other < 0 || other >= ordered.length) return;
    [ordered[idx], ordered[other]] = [ordered[other], ordered[idx]];
    const changed = ordered
      .map((x, i) => ({ ...x, position: i }))
      .filter((x) => sections.find((y) => y.id === x.id)?.position !== x.position);
    setSections(ordered.map((x, i) => ({ ...x, position: i })));
    const results = await Promise.all(
      changed.map((x) => getDb().from('drink_sections').update({ position: x.position }).eq('id', x.id)),
    );
    const failed = results.find((r) => r.error);
    if (failed) {
      setError(failed.error!.message);
      load();
    }
  }

  async function patchSection(id: string, change: Partial<SectionRow>) {
    setSections((prev) => prev.map((x) => (x.id === id ? { ...x, ...change } : x)));
    const { error: err } = await getDb().from('drink_sections').update(change).eq('id', id);
    if (err) {
      setError(err.message);
      load();
    }
  }

  /** A new section goes to the foot of the list; move it from there. */
  /** Makes a section at the foot of the list; its id, or null after showing why not. */
  async function createSection(raw: string): Promise<string | null> {
    const title = raw.trim();
    const id = sectionSlug(title);
    if (!id) {
      setError('Give the new section a name.');
      return null;
    }
    if (sections.some((x) => x.id === id || x.title.toLowerCase() === title.toLowerCase())) {
      setError(`There is already a section "${title}".`);
      return null;
    }
    const position = Math.max(-1, ...sections.map((x) => x.position)) + 1;
    // New sections are wine by the glass (Sacha, 2026-12-05): label scan, tasting note, By the glass tab.
    const { error: err } = await getDb().from('drink_sections').insert({ id, title, position, is_wine: true });
    if (err) {
      setError(err.message);
      return null;
    }
    setError(null);
    return id;
  }

  async function addSection(e: React.FormEvent) {
    e.preventDefault();
    const id = await createSection(newSection);
    if (!id) return;
    setNewSection('');
    setPickedSection(id);
    load();
  }

  /** Removes an empty section. One with drinks in it, hidden ones too, cannot go. */
  async function removeSection(section: SectionRow) {
    if (rows.some((r) => r.section_id === section.id)) {
      return setError(`Move or delete the drinks in "${section.title}" first (hidden ones too).`);
    }
    if (!confirm(`Remove the section "${section.title}"?`)) return;
    const { error: err } = await getDb().from('drink_sections').delete().eq('id', section.id);
    if (err) setError(err.message);
    else setPickedSection('');
    load();
  }

  /** Into another section: lands at the foot of it. */
  function changeSection(row: Row, sectionId: string) {
    if (sectionId === row.section_id) return;
    const last = rows
      .filter((r) => r.section_id === sectionId)
      .reduce((max, r) => Math.max(max, r.position), -1);
    const position = last + 1;
    optimistic(row.id, { section_id: sectionId, position }, async () => {
      const { error: err } = await getDb().from('drinks').update({ section_id: sectionId, position }).eq('id', row.id);
      if (err) throw err;
    });
  }

  if (loading) return <p className="p-8 text-[length:var(--fs-body)] text-[var(--text-muted)]">Loading the bar list…</p>;

  const needle = query.trim().toLowerCase();
  const matches = (r: Row) =>
    (!soldOnly || r.sold_out) && (!needle || `${r.name} ${r.note ?? ''} ${(r.barcodes ?? []).join(' ')}`.toLowerCase().includes(needle));
  const onList = rows.filter((r) => r.on_menu !== false);
  const soldCount = onList.filter((r) => r.sold_out).length;

  function remove(row: Row) {
    if (!confirm(`Delete ${row.name} for good? "Off the menu" keeps it for later.`)) return;
    setRows((p) => p.filter((r) => r.id !== row.id));
    setOpen(null);
    deleteDrink(getDb(), row.id).catch(load);
  }

  return (
    <main className="admin-main two-pane">
      <PageHead
        title="Bar"
        intro={
          <>
            {onList.length} drinks{soldCount > 0 && <>, {soldCount} sold out</>}. Tap Sold out when one runs out, or tap a
            drink to change it. Changes save by themselves.
          </>
        }
        more="Changes are live on the website the moment you make them. Off the menu hides a drink from the website and keeps it folded under its section, ready to come back. Edit sections to add, rename or reorder the headings."
      />

      <SaveToast saved={saved} error={error} onDismiss={() => setError(null)} />
      {error && (
        <p role="alert" className="mt-4 rounded-lg border-2 border-[var(--danger)] px-4 py-3 text-[length:var(--fs-body)] text-[var(--danger)]">
          {error}
        </p>
      )}

      <div className="v3-sticky">
        <div className="flex gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Drink, glass wine, beer"
            aria-label="Search the bar list"
            className="field min-h-12 min-w-0 flex-1"
          />
          <button
            onClick={() => setEditingSections(!editingSections)}
            aria-expanded={editingSections}
            className="btn btn-quiet min-h-12 px-4"
          >
            {editingSections ? 'Close sections' : 'Sections'}
          </button>
        </div>
        <div className="v3-chips mt-2" role="group" aria-label="Show">
          <button className="v3-chip" aria-pressed={!soldOnly} onClick={() => setSoldOnly(false)}>
            On the list <small>{onList.length}</small>
          </button>
          <button className="v3-chip" aria-pressed={soldOnly} onClick={() => setSoldOnly(true)}>
            <StatusDot status="sold" /> Sold out <small>{soldCount}</small>
          </button>
        </div>
      </div>
      {!needle && !soldOnly && !editingSections && (
        <SectionJump sections={[...sections].sort((a, b) => a.position - b.position).map((x) => ({ id: x.id, title: x.title }))} />
      )}

      {editingSections && (() => {
        const ordered = [...sections].sort((a, b) => a.position - b.position);
        const idx = ordered.findIndex((x) => x.id === pickedSection);
        const x = idx >= 0 ? ordered[idx] : null;
        const count = x ? rows.filter((r) => r.section_id === x.id && r.on_menu !== false).length : 0;
        const hidden = x ? rows.filter((r) => r.section_id === x.id && r.on_menu === false).length : 0;
        const setLocal = (change: Partial<SectionRow>) =>
          setSections((p) => p.map((y) => (x && y.id === x.id ? { ...y, ...change } : y)));
        return (
          <div className="card mt-4 grid gap-3 p-4">
            <p className="text-[length:var(--fs-body)] text-[var(--text-muted)]">
              The headings of the bar list, in the order the website shows them. To move a drink to another section,
              open the drink. A new section is a wine-by-the-glass section: it shows on the website&apos;s By the glass
              tab, and its glasses are added from the wine list (&quot;+ Add to bar list&quot; on a bottle).
            </p>
            <Field label="Section">
              <select value={pickedSection} onChange={(e) => setPickedSection(e.target.value)} className="field min-h-11">
                <option value="">Choose a section…</option>
                {sectionsEditable && <option value={NEW_SECTION}>+ Add a section</option>}
                {ordered.map((s, i) => (
                  <option key={s.id} value={s.id}>
                    {i + 1}. {s.title}
                  </option>
                ))}
              </select>
            </Field>
            {pickedSection === NEW_SECTION && (
              <form onSubmit={addSection} className="flex flex-wrap items-end gap-2">
                <Field label="New section" className="min-w-48 flex-1">
                  <input value={newSection} onChange={(e) => setNewSection(e.target.value)} placeholder="e.g. Hot drinks" autoFocus className="field min-h-11" />
                </Field>
                <button type="submit" className="btn btn-primary min-h-11 px-4">Add section</button>
              </form>
            )}
            {x && (
              <>
                <div className="grid gap-2 sm:grid-cols-3">
                  <Field label="English">
                    <input value={x.title} onChange={(e) => setLocal({ title: e.target.value })} onBlur={(e) => patchSection(x.id, { title: e.target.value.trim() || x.id })} className="field min-h-11" />
                  </Field>
                  {sectionsEditable && (
                    <>
                      <Field label="Dutch">
                        <input value={x.title_nl ?? ''} onChange={(e) => setLocal({ title_nl: e.target.value })} onBlur={(e) => patchSection(x.id, { title_nl: e.target.value.trim() || null })} className="field min-h-11" />
                      </Field>
                      <Field label="French">
                        <input value={x.title_fr ?? ''} onChange={(e) => setLocal({ title_fr: e.target.value })} onBlur={(e) => patchSection(x.id, { title_fr: e.target.value.trim() || null })} className="field min-h-11" />
                      </Field>
                    </>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[length:var(--fs-label)] text-[var(--text-muted)] tabular-nums">
                    {count} on the list{hidden > 0 ? `, ${hidden} off the menu` : ''}
                    {count === 0 ? ' (hidden on the website until it has a drink)' : ''}
                  </span>
                  <button onClick={() => moveSection(x, -1)} disabled={idx === 0} className="btn btn-quiet min-h-11 px-3">↑ Earlier</button>
                  <button onClick={() => moveSection(x, 1)} disabled={idx === ordered.length - 1} className="btn btn-quiet min-h-11 px-3">↓ Later</button>
                  {sectionsEditable && (
                    <button onClick={() => removeSection(x)} className="btn btn-quiet min-h-11 px-3 text-[var(--danger)]">Delete section</button>
                  )}
                </div>
              </>
            )}
          </div>
        );
      })()}

      {sections.map((section) => {
        const all = rows.filter((r) => r.section_id === section.id && r.on_menu !== false);
        const items = all.filter(matches);
        /** The drinks on screen in this section, in order: what Move up, Move down and drag move past. */
        const visibleIds = items.map((r) => r.id);
        const offMenu = rows.filter((r) => r.section_id === section.id && r.on_menu === false && matches(r));
        if ((needle || soldOnly) && items.length === 0 && (soldOnly || offMenu.length === 0)) return null;
        const target = draft.sectionId || section.id;
        const wineMode = isWineTarget(target);
        const setW = (change: Partial<WineEdit>) => setLabel((l) => ({ ...l, ...change }));
        const addForm = (
                <li className="grid gap-3 p-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Section" className="min-w-0">
                      <select value={target} onChange={(e) => setDraft({ ...draft, sectionId: e.target.value })} className="field min-h-11">
                        {/* Only non-wine sections: glasses of wine come from the wine list, and new sections are wine sections. */}
                        {sections.filter((x) => !x.is_wine).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
                      </select>
                    </Field>
                    {draft.sectionId === NEW_SECTION && (
                      <Field label="New section name" className="min-w-0">
                        <input autoFocus value={draft.newSection} onChange={(e) => setDraft({ ...draft, newSection: e.target.value })} placeholder="e.g. Magnums" className="field min-h-11" />
                      </Field>
                    )}
                  </div>
                  {wineMode ? (
                    <>
                      <ScanLabel onFill={fillFromLabel} />
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Field label="Producer">
                          <input autoFocus value={label.producer} onChange={(e) => setW({ producer: e.target.value })} className="field min-h-11" />
                        </Field>
                        <Field label="Wine">
                          <input value={label.name} onChange={(e) => setW({ name: e.target.value })} className="field min-h-11" />
                        </Field>
                      </div>
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                        <Field label="Colour">
                          <select value={label.colour} onChange={(e) => setW({ colour: e.target.value })} className="field min-h-11">
                            <option value="">Choose…</option>
                            {WINE_COLOURS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                          </select>
                        </Field>
                        <Field label="Country">
                          <input value={label.country} onChange={(e) => setW({ country: e.target.value })} className="field min-h-11" />
                        </Field>
                        <Field label="Region (optional)" className="col-span-2 sm:col-span-1">
                          <input value={label.region} onChange={(e) => setW({ region: e.target.value })} className="field min-h-11" />
                        </Field>
                      </div>
                      <Field label="Grapes (optional)">
                        <input value={label.grapes} onChange={(e) => setW({ grapes: e.target.value })} placeholder="e.g. Chardonnay, Savagnin" className="field min-h-11" />
                      </Field>
                      <div className="grid grid-cols-2 gap-3">
                        <Field label="Year">
                          <input value={label.vintage} onChange={(e) => setW({ vintage: e.target.value })} autoCapitalize="characters" placeholder="2021 or NV" className="field min-h-11" />
                        </Field>
                        <Field label="Glass €">
                          <input inputMode="decimal" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })} placeholder="0,00" className="field min-h-11" />
                        </Field>
                      </div>
                      <Field label="Tasting note (optional)">
                        <textarea value={draft.tastingNote} onChange={(e) => setDraft({ ...draft, tastingNote: e.target.value })} placeholder="How it tastes" rows={2} className="field w-full" />
                        <SuggestNote wine={label} current={draft.tastingNote} onUse={(note) => setDraft((d) => ({ ...d, tastingNote: note }))} />
                      </Field>
                    </>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-[2fr_2fr_1fr]">
                      <Field label="Name">
                        <input autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Name" className="field min-h-11" />
                      </Field>
                      <Field label="Note">
                        <input value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} placeholder="What is in it" className="field min-h-11" />
                      </Field>
                      <Field label="Price €">
                        <input inputMode="decimal" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })} placeholder="0,00" className="field min-h-11" />
                      </Field>
                    </div>
                  )}
                  <BarcodeField
                    secondary={wineMode}
                    codes={draft.barcodes}
                    onAdd={(code) => setDraft((d) => ({ ...d, barcodes: [...d.barcodes, code] }))}
                    onRemove={(code) => setDraft((d) => ({ ...d, barcodes: d.barcodes.filter((c) => c !== code) }))}
                    alsoOn={(code) => alsoOn(code)}
                  />
                  <div className="flex gap-2">
                    <button onClick={() => add(section.id)} className="btn btn-primary min-h-11 px-5">Add</button>
                    <button onClick={() => openAdd(null)} className="btn btn-quiet min-h-11 px-4">Cancel</button>
                  </div>
                </li>
        );
        return (
          <section key={section.id} id={`sec-${section.id}`} className="mt-8 scroll-mt-32">
            <div className="flex items-end justify-between gap-3">
              <h2 className="block-title">{section.title}</h2>
              {!needle && section.is_wine ? (
                <Link href="/wine" className="btn btn-quiet min-h-11 shrink-0 px-3" title={FROM_WINE_LIST}>
                  + Add from the wine list
                </Link>
              ) : !needle && (
                <button
                  onClick={() => openAdd(section.id, true)}
                  aria-label={`Add to ${section.title}`}
                  className="btn btn-quiet min-h-11 shrink-0 px-3"
                >
                  {section.is_wine ? '+ Add a glass' : '+ Add a drink'}
                </button>
              )}
            </div>
            <ul className="card mt-2 divide-y divide-[var(--surface-edge)] overflow-hidden">
              {!needle && adding === section.id && addTop && addForm}
              {items.map((row, i) => {
                const isOpen = open === row.id;
                const k = `${row.id}-${row.position}`;
                const shift = dragShift(row.id);
                const dragging = drag?.id === row.id;
                return (
                  <li
                    key={row.id}
                    ref={(el) => {
                      if (el) rowRefs.current.set(row.id, el);
                      else rowRefs.current.delete(row.id);
                    }}
                    style={
                      drag && drag.ids.includes(row.id)
                        ? {
                            transform: shift ? `translateY(${shift}px)` : undefined,
                            transition: dragging ? 'none' : 'transform 150ms ease',
                            position: 'relative',
                            zIndex: dragging ? 10 : undefined,
                          }
                        : undefined
                    }
                    className={`${isOpen || dragging ? 'bg-[color-mix(in_oklab,var(--text)_3%,transparent)]' : ''} ${dragging ? 'bg-[var(--surface)] shadow-lg ring-1 ring-[var(--surface-edge)]' : ''}`}
                  >
                    <div className="flex items-center gap-3 py-2.5 pl-4">
                      <button
                        type="button"
                        onClick={() => setOpen(isOpen ? null : row.id)}
                        aria-expanded={isOpen}
                        className={`flex min-h-12 min-w-0 flex-1 items-center gap-3 text-left ${row.sold_out ? 'opacity-70' : ''}`}
                      >
                        <StatusDot status={row.sold_out ? 'sold' : 'on'} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[length:var(--fs-emphasis)] font-semibold leading-snug">{row.name}</span>
                          {row.note && <span className="block truncate text-[length:var(--fs-label)] text-[var(--text-muted)]">{row.note}</span>}
                        </span>
                        <span className="shrink-0 text-[length:var(--fs-emphasis)] font-bold tabular-nums">{euro(row.price)}</span>
                      </button>
                      <SoldOutButton
                        soldOut={row.sold_out}
                        name={row.name}
                        onToggle={() => optimistic(row.id, { sold_out: !row.sold_out }, () => setDrinkSoldOut(getDb(), row.id, !row.sold_out))}
                      />
                      <button
                        type="button"
                        aria-label={`Drag ${row.name} to reorder ${section.title}`}
                        title="Press and hold, then drag to reorder"
                        disabled={visibleIds.length < 2}
                        onPointerDown={(e) => hold.down(e, (ev) => dragStart(ev, row, visibleIds))}
                        onPointerMove={(e) => hold.move(e) || dragMove(e)}
                        onPointerUp={() => {
                        hold.cancel();
                        dragEnd(true);
                      }}
                        onPointerCancel={() => {
                        hold.cancel();
                        dragEnd(false);
                      }}
                        onLostPointerCapture={() => dragEnd(true)}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                            e.preventDefault();
                            move(row, visibleIds, e.key === 'ArrowUp' ? -1 : 1);
                          }
                        }}
                        style={{ touchAction: 'pan-y', WebkitTouchCallout: 'none' }}
                        className={`-ml-2 flex min-h-12 w-12 shrink-0 select-none items-center justify-center self-stretch text-[1.35rem] leading-none text-[var(--text-muted)] disabled:opacity-30 ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
                      >
                        <span aria-hidden="true">⠿</span>
                      </button>
                    </div>

                    {isOpen && (
                      <div className="open-pane grid gap-3 border-t border-[var(--surface-edge)] px-4 pb-4 pt-3">
                        {/* Price first: staff open a saved drink mostly to change its price. A new drink keeps the add form's order. */}
                        <div className="flex items-end gap-3">
                          <Field label={section.is_wine ? 'Glass €' : 'Price €'} className="w-28 shrink-0">
                            <input
                              key={k + 'p' + row.price}
                              defaultValue={priceInput(row.price)}
                              inputMode="decimal"
                              onBlur={(e) => {
                                const price = parseEuro(e.target.value);
                                if (Number.isNaN(price)) return setError('That price is not a number.');
                                if (price !== row.price) optimistic(row.id, { price }, () => updateDrink(getDb(), row.id, { price }));
                              }}
                              className="field min-h-11 tabular-nums"
                            />
                          </Field>
                          <Field label="Section (pick another to move it)" className="min-w-0 flex-1 sm:max-w-xs">
                            <select value={row.section_id} onChange={(e) => changeSection(row, e.target.value)} className="field min-h-11">
                              {/* A glass of wine moves between wine sections only, other drinks between the others. */}
                              {sections.filter((x) => !!x.is_wine === !!section.is_wine).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
                            </select>
                          </Field>
                          <span className="ml-auto pb-3"><SavedTick shown={saved} /></span>
                        </div>
                        {section.is_wine ? (() => {
                          const w = rowWine(row);
                          const text = (key: keyof WineEdit, label: string, extra: { className?: string; placeholder?: string; inputMode?: 'numeric' } = {}) => (
                            <Field label={label} className={extra.className}>
                              <input
                                key={`${k}${key}${w[key]}`}
                                defaultValue={w[key]}
                                onBlur={(e) => saveWine(row, { [key]: e.target.value })}
                                placeholder={extra.placeholder}
                                inputMode={extra.inputMode}
                                className="field min-h-11"
                              />
                            </Field>
                          );
                          return (
                            <>
                              <div className="grid gap-3 sm:grid-cols-2">
                                {text('producer', 'Producer')}
                                {text('name', 'Wine')}
                              </div>
                              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                                <Field label="Colour">
                                  <select value={w.colour} onChange={(e) => saveWine(row, { colour: e.target.value })} className="field min-h-11">
                                    <option value="">Choose…</option>
                                    {WINE_COLOURS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                                  </select>
                                </Field>
                                {text('country', 'Country')}
                                {text('region', 'Region', { className: 'col-span-2 sm:col-span-1' })}
                              </div>
                              {text('grapes', 'Grapes', { placeholder: 'e.g. Chardonnay, Savagnin' })}
                              <div className="grid grid-cols-2 gap-3">
                                {text('vintage', 'Year', { placeholder: '2021 or NV' })}
                              </div>
                            </>
                          );
                        })() : (
                        <div className="grid gap-3 sm:grid-cols-2">
                          <Field label="Name">
                            <input key={k + 'n'} defaultValue={row.name} onBlur={(e) => e.target.value.trim() !== row.name && optimistic(row.id, { name: e.target.value.trim() }, () => updateDrink(getDb(), row.id, { name: e.target.value.trim() }))} className="field min-h-11" />
                          </Field>
                          <Field label="Note (region, grapes, what's in it)">
                            <input key={k + 'o'} defaultValue={row.note ?? ''} onBlur={(e) => e.target.value.trim() !== (row.note ?? '') && optimistic(row.id, { note: e.target.value.trim() }, () => updateDrink(getDb(), row.id, { note: e.target.value.trim() }))} className="field min-h-11" />
                          </Field>
                        </div>
                        )}
                        {section.is_wine && (
                          <Field label="Tasting note (optional, shown on the website)">
                            <textarea
                              ref={noteRef}
                              key={`${k}t${row.tasting_note ?? ''}`}
                              defaultValue={row.tasting_note ?? ''}
                              onBlur={(e) => {
                                const v = e.target.value.trim();
                                if (v !== (row.tasting_note ?? '')) optimistic(row.id, { tasting_note: v || null }, () => updateDrink(getDb(), row.id, { tastingNote: v }));
                              }}
                              placeholder="How it tastes"
                              rows={2}
                              className="field w-full"
                            />
                            <SuggestNote
                              wine={rowWine(row)}
                              current={() => noteRef.current?.value ?? row.tasting_note ?? ''}
                              onUse={(note) => optimistic(row.id, { tasting_note: note }, () => updateDrink(getDb(), row.id, { tastingNote: note }))}
                            />
                          </Field>
                        )}
                        <BarcodeField
                          codes={row.barcodes ?? []}
                          itemName={row.name}
                          onAdd={(code) => barcode(row, code, true)}
                          onRemove={(code) => barcode(row, code, false)}
                          alsoOn={(code) => alsoOn(code, row.id)}
                        />
                        <div className="flex flex-wrap gap-2">
                          <button onClick={() => move(row, visibleIds, -1)} disabled={i === 0} className="btn btn-quiet min-h-11 px-4">↑ Move up</button>
                          <button onClick={() => move(row, visibleIds, 1)} disabled={i === items.length - 1} className="btn btn-quiet min-h-11 px-4">↓ Move down</button>
                          <button
                            onClick={() => {
                              setOpen(null);
                              optimistic(row.id, { on_menu: false }, () => setOnMenu(getDb(), 'drinks', row.id, false));
                            }}
                            title="Hidden from the website, kept below this section"
                            className="btn btn-quiet min-h-11 px-4"
                          >
                            Off the menu
                          </button>
                        </div>
                        <div className="flex items-center justify-between border-t border-[var(--surface-edge)] pt-3">
                          <button onClick={() => setOpen(null)} className="btn btn-quiet min-h-11 px-4">Close</button>
                          <button onClick={() => remove(row)} className="btn btn-quiet min-h-11 px-4 text-[var(--danger)]">Delete drink</button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}

              {!needle && (section.is_wine ? (
                <li className="p-3">
                  <Link href="/wine" className="btn btn-quiet min-h-11 w-full" title={FROM_WINE_LIST}>
                    + Add from the wine list
                  </Link>
                </li>
              ) : adding === section.id && !addTop ? (
                addForm
              ) : (
                <li className="p-3">
                  <button onClick={() => openAdd(section.id)} className="btn btn-quiet min-h-11 w-full">
                    + Add to {section.title}
                  </button>
                </li>
              ))}
            </ul>
            <OffMenuList
              items={offMenu.map((r) => ({ id: r.id, name: r.name, detail: r.note, price: r.price }))}
              onRestore={(id) => optimistic(id, { on_menu: true }, () => setOnMenu(getDb(), 'drinks', id, true))}
            />
          </section>
        );
      })}

      {needle && !rows.some(matches) && (
        <p className="mt-6 text-[length:var(--fs-body)] text-[var(--text-muted)]">No drink matches that search.</p>
      )}
    </main>
  );
}
