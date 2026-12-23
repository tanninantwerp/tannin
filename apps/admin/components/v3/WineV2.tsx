'use client';

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { createDrink } from '@tannin/supabase';
import { DEFAULT_WINE_SECTIONS, LAST_BOTTLES_SECTION, VINTAGE_HINT, cleanVintage, suggestWineSection, type DrinkCategory } from '@tannin/core';
import { getDb } from '@/lib/supabase';
import { useHoldToDrag } from '@/lib/holdToDrag';
import { ScanLabel } from '@/components/ScanLabel';
import { BarcodeField, saveBarcode } from '@/components/BarcodeField';
import { glassKey } from '@/lib/glassName';
import { hasBarcode } from '@/lib/barcode';
import { applyLabel } from '@/lib/labelScan';
import { SuggestNote } from '@/components/SuggestNote';
import { dropIndex, dropVisible, moveVisible, orderOf, renumber } from '@/lib/wineOrder';
import { LOW_STOCK, REASON_LABEL, stockError, useInventoryUser, when, type Movement } from '@/lib/stock';
import { euro, Field, glassNote, grapeList, PageHead, parseEuro, priceInput, SavedTick, SaveToast, StatusChip, StatusDot, StatusSwitch, useSaved, type Status } from './ui';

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
  grapes?: string[] | null;
  /** A year like '2021', or letters like 'NV' (text since 0071). */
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
  /** Barcodes on the bottle (migration 0067). */
  barcodes?: string[] | null;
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
  grapes: '',
  vintage: '',
  glass: '',
  bottle: '',
  tastingNote: '',
  sectionId: '',
  /** Bottles in (stock, migration 0066); only shown to the inventory login. */
  bottlesIn: '',
  /** Scanned or typed in the Add sheet (migration 0067). */
  barcodes: [] as string[],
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
export function WineV2() {
  const [wines, setWines] = useState<Wine[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** The opened bottle whose Year box held something that is not a year or letters. */
  const [badYear, setBadYear] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [listFilter, setListFilter] = useState<'on' | 'last' | 'sold' | 'off' | 'all'>('on');
  // The home's "See them" opens the last bottles straight away (/wine?status=last).
  useEffect(() => {
    const st = new URLSearchParams(window.location.search).get('status');
    if (st === 'last' || st === 'sold' || st === 'off' || st === 'all') setListFilter(st);
  }, []);
  const [sectionFilter, setSectionFilter] = useState<string>('all');
  // All sections in one list (Sacha, 2026-12-23: the sideways row showed only about 3 on a phone).
  const [pickingSection, setPickingSection] = useState(false);
  const [sections, setSections] = useState<Section[]>([]);
  const [editingSections, setEditingSections] = useState(false);
  const [newSection, setNewSection] = useState('');
  /** Section open in the Sections panel; NEW_SECTION for the add form. */
  const [pickedSection, setPickedSection] = useState('');
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  /** Wines added to the bar list this session; with barNames this keeps a bottle from going on twice. */
  const [addedToBar, setAddedToBar] = useState<Set<string>>(new Set());

  /** One row open at a time, same reasoning as the password/rights boxes on People. */
  const [expanded, setExpanded] = useState<string | null>(null);
  /** The opened wine's tasting note field, so a suggestion can see what is typed in it. */
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const [saved, flash] = useSaved();

  /** Bottle stock: wine id -> count, readable by all staff (0068). Changing it needs the stock tick. */
  const inventory = useInventoryUser();
  const [stock, setStock] = useState<Map<string, number>>(new Map());
  const loadStock = useCallback(async () => {
    const { data } = await getDb().from('wine_stock').select('wine_id, quantity');
    setStock(new Map(((data ?? []) as { wine_id: string; quantity: number }[]).map((r) => [r.wine_id, r.quantity])));
  }, []);
  useEffect(() => {
    void loadStock();
  }, [loadStock]);

  // Glass names already on the bar list: '+ Add to bar list' then shows 'On the bar list ✓'.
  // Wine by the glass is only added from here (Sacha, 2026-12-08), so every wine
  // section of the bar list is offered, staff-made ones (Coravin...) included.
  const [barNames, setBarNames] = useState<Set<string>>(new Set());
  const [glassSections, setGlassSections] = useState<{ id: string; title: string }[]>([]);
  /** Bar section picked per wine; defaults to the one matching its colour. */
  const [glassPick, setGlassPick] = useState<Record<string, string>>({});
  useEffect(() => {
    void getDb()
      .from('drinks')
      .select('name')
      .then(({ data }) => setBarNames(new Set(((data ?? []) as { name: string }[]).map((d) => glassKey(d.name)))));
    void getDb()
      .from('drink_sections')
      .select('id, title, is_wine')
      .order('position')
      .then(({ data }) => setGlassSections(((data ?? []) as { id: string; title: string; is_wine: boolean }[]).filter((x) => x.is_wine)));
  }, []);
  const glassSectionOf = (wine: Wine) => {
    const picked = glassPick[wine.id];
    if (picked && glassSections.some((x) => x.id === picked)) return picked;
    const byColour = COLOUR_TO_BAR[wine.colour];
    return byColour && glassSections.some((x) => x.id === byColour) ? byColour : (glassSections[0]?.id ?? byColour ?? '');
  };
  const onBar = (wine: Wine) => addedToBar.has(wine.id) || barNames.has(glassKey(`${wine.producer} - ${wine.name}`));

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

  // While the Add sheet is open the list behind it stays put (no scrolling
  // underneath), and Escape closes it, so staff land back where they were.
  useEffect(() => {
    if (!adding) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setAdding(false);
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = before;
      window.removeEventListener('keydown', onKey);
    };
  }, [adding]);

  /**
   * Opens the Add sheet. From a section heading it starts filled in for that
   * section: the section itself, the colour most of its bottles have, and the
   * country when every bottle in it comes from the same one (French reds:
   * France; New world reds: left empty).
   */
  function openAdd(sectionId?: string) {
    setError(null);
    if (!sectionId) {
      setDraft(BLANK);
      setAdding(true);
      return;
    }
    const inSection = wines.filter((w) => ownSection(w) === sectionId);
    const tally = <T extends string>(values: T[]) => {
      const counts = new Map<T, number>();
      for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
      return [...counts.entries()].sort((a, b) => b[1] - a[1]);
    };
    const colours = tally(inSection.map((w) => w.colour));
    const isColour = COLOURS.some((c) => c.key === sectionId);
    const colour = isColour ? (sectionId as Colour) : (colours[0]?.[0] ?? BLANK.colour);
    const countries = tally(inSection.map((w) => w.country.trim()).filter(Boolean));
    const country = countries.length === 1 ? countries[0][0] : '';
    setDraft({ ...BLANK, colour, country, sectionId: sections.some((x) => x.id === sectionId) ? sectionId : '' });
    setAdding(true);
  }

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
    } else flash();
  }

  /** Adds or removes one barcode on a saved wine; the list shown is the database's. */
  async function barcode(wine: Wine, code: string, on: boolean) {
    try {
      const barcodes = await saveBarcode('wines', wine.id, code, on);
      setWines((prev) => prev.map((w) => (w.id === wine.id ? { ...w, barcodes } : w)));
      flash();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save that barcode.');
    }
  }

  /** Other wines that already carry a code, named the way the list shows them. */
  function alsoOn(code: string, self?: string): string[] {
    return wines.filter((w) => w.id !== self && hasBarcode(w.barcodes, code)).map((w) => [`${w.producer} - ${w.name}`, w.vintage].filter(Boolean).join(' '));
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
    const bottlesIn = draft.bottlesIn.trim() ? Number(draft.bottlesIn.trim()) : null;
    if (bottlesIn !== null && (!Number.isInteger(bottlesIn) || bottlesIn < 0)) {
      setBusy(false);
      return setError('Bottles in is a whole number, 0 or more.');
    }
    const vintage = cleanVintage(draft.vintage);
    if (vintage === undefined) {
      setBusy(false);
      return setError(`Year: ${VINTAGE_HINT}.`);
    }

    // Last in its section, so a new bottle lands at the foot of its own section
    // rather than at the top of the whole list.
    const sectionId = draft.sectionId || suggestWineSection(draft.colour, draft.country.trim());
    const last = wines
      .filter((w) => ownSection(w) === sectionId)
      .sort((a, b) => a.position - b.position)
      .at(-1);

    const { data: inserted, error: err } = await getDb().from('wines').insert({
      producer: draft.producer.trim(),
      name: draft.name.trim(),
      colour: draft.colour,
      country: draft.country.trim(),
      region: draft.region.trim() || null,
      grapes: grapeList(draft.grapes),
      vintage,
      glass: draft.glass ? Number(draft.glass) : null,
      bottle,
      ...(draft.tastingNote.trim() ? { tasting_note: draft.tastingNote.trim() } : {}),
      // Only when one was scanned, so adding a wine still works before 0067 has run.
      ...(draft.barcodes.length ? { barcodes: draft.barcodes } : {}),
      // Only once the sections exist (migration 0059); before that the column is missing.
      ...(sections.some((x) => x.id === sectionId) ? { section_id: sectionId } : {}),
      position: (last?.position ?? 0) + 1,
    }).select('id').single();

    if (!err && inventory && bottlesIn !== null && inserted) {
      // The wine is saved either way; a failed count says so and can be typed again on Stock.
      const { error: countErr } = await getDb().rpc('stock_count', { p_wine: inserted.id, p_quantity: bottlesIn });
      if (countErr) setError(`Wine added, but the bottles in were not saved: ${stockError(countErr.message)}`);
      void loadStock();
    }
    setBusy(false);
    if (err) return setError(err.message);
    setDraft(BLANK);
    setAdding(false);
    load();
  }

  /**
   * The wine list order, saved one section at a time.
   *
   * Every move (Move up, Move down, drag) works out the section's whole new
   * order and saves it as positions 1, 2, 3... in one database call
   * (reorder_wines, 0072). Saves run one after the other, never side by side,
   * and once the last one is done the positions are read back, so a second
   * phone or a quick run of taps can no longer leave two wines on the same
   * number. Before 2026-12-14 each tap sent two swaps at once, the replies
   * could land out of order, and after a few taps nothing moved until a
   * refresh.
   */
  const winesRef = useRef(wines);
  winesRef.current = wines;
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const saving = useRef(0);

  /** Reads every wine's position again (and its section), keeping all else as it is on screen. */
  const refreshOrder = useCallback(async () => {
    const { data, error: err } = await getDb().from('wines').select('id, position, section_id');
    if (err || !data || saving.current) return;
    const fresh = new Map((data as { id: string; position: number; section_id: string | null }[]).map((r) => [r.id, r]));
    setWines((prev) =>
      prev
        .map((w) => {
          const f = fresh.get(w.id);
          return f && (f.position !== w.position || f.section_id !== w.section_id) ? { ...w, position: f.position, section_id: f.section_id } : w;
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

  /** All wines of a section, hidden ones included, in their current order. */
  const sectionOrder = (sectionId: string) => orderOf(winesRef.current.filter((w) => ownSection(w) === sectionId));

  /** Shows the new order at once, then saves it after any save still running. */
  function saveOrder(order: string[]) {
    const current = new Map(winesRef.current.map((w) => [w.id, w.position]));
    const changed = renumber(order, current);
    if (!changed.size) return;
    setError(null);
    setWines((prev) => prev.map((w) => (changed.has(w.id) ? { ...w, position: changed.get(w.id)! } : w)).sort((a, b) => a.position - b.position));

    saving.current += 1;
    saveQueue.current = saveQueue.current
      .then(async () => {
        const { error: err } = await getDb().rpc('reorder_wines', { p_ids: order });
        if (!err) return;
        // Until 0072 has run there is no reorder_wines: write the changed rows instead.
        if (err.code !== 'PGRST202' && !/reorder_wines/.test(err.message)) throw err;
        const results = await Promise.all([...changed].map(([id, position]) => getDb().from('wines').update({ position }).eq('id', id)));
        const failed = results.find((r) => r.error);
        if (failed?.error) throw failed.error;
      })
      .then(
        () => flash(),
        (e: unknown) => setError(e instanceof Error || (e && typeof e === 'object' && 'message' in e) ? `The new order was not saved: ${(e as { message: string }).message}` : 'The new order was not saved.'),
      )
      .finally(() => {
        saving.current -= 1;
        if (!saving.current) void refreshOrder();
      });
  }

  /** Move up (-1) or Move down (+1), past the nearest wine on screen in the same section. */
  function move(wine: Wine, direction: -1 | 1, visible: ReadonlySet<string>) {
    const order = moveVisible(sectionOrder(ownSection(wine)), visible, wine.id, direction);
    if (order) saveOrder(order);
  }

  /**
   * Drag to reorder, by the grip at the right of each row. Pointer events, so
   * the same code works with a finger on a phone or iPad and with a mouse. The
   * row follows the finger, the others make room, and the page scrolls when
   * the finger gets near the top or bottom. Only within the wine's own
   * section: the website lists each section on its own.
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

  function dragStart(e: React.PointerEvent<HTMLButtonElement>, wine: Wine, visibleIds: string[]) {
    if (e.button !== 0 || visibleIds.length < 2) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rects = visibleIds.map((id) => rowRefs.current.get(id)?.getBoundingClientRect());
    if (rects.some((r) => !r)) return;
    const d = {
      id: wine.id,
      section: ownSection(wine),
      ids: visibleIds,
      from: visibleIds.indexOf(wine.id),
      tops: rects.map((r) => r!.top + window.scrollY),
      heights: rects.map((r) => r!.height),
      startY: e.clientY,
      startScroll: window.scrollY,
      lastY: e.clientY,
      to: visibleIds.indexOf(wine.id),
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
    const section = glassSectionOf(wine);
    if (!section || wine.glass == null || onBar(wine)) return;
    setError(null);
    try {
      await createDrink(getDb(), {
        sectionId: section,
        name: `${wine.producer} - ${wine.name}`,
        // Every fact of the bottle: place, grapes, year, then the tasting note.
        note: glassNote(wine) || undefined,
        price: wine.glass,
        // The bottle's tasting note goes with it; the section stays by colour.
        ...(wine.tasting_note ? { tastingNote: wine.tasting_note } : {}),
        // And the bottle facts themselves, so the glass shows the same fields.
        wine: {
          producer: wine.producer,
          wineName: wine.name,
          colour: wine.colour,
          country: wine.country || null,
          region: wine.region || null,
          grapes: wine.grapes ?? [],
          vintage: wine.vintage ?? null,
        },
      });
      setAddedToBar((prev) => new Set(prev).add(wine.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add to the bar list.');
    }
  }

  if (loading) return <p className="p-8 text-[length:var(--fs-body)] text-[var(--text-muted)]">Loading the wine list…</p>;

  const needle = query.trim().toLowerCase();
  const onMenuCount = wines.filter((w) => w.on_menu !== false).length;
  const sectionRank = new Map(sections.map((x) => [x.id, x.position]));
  const shown = wines
    .filter((w) => {
      if (listFilter === 'on' && w.on_menu === false) return false;
      if (listFilter === 'off' && w.on_menu !== false) return false;
      if ((listFilter === 'last' || listFilter === 'sold') && statusOf(w) !== listFilter) return false;
      if (sectionFilter === LAST_BOTTLES_SECTION) {
        if (!w.last_bottle) return false;
      } else if (sectionFilter !== 'all' && ownSection(w) !== sectionFilter) return false;
      if (!needle) return true;
      return `${w.producer} ${w.name} ${w.country} ${w.region ?? ''} ${(w.grapes ?? []).join(' ')} ${w.vintage ?? ''} ${(w.barcodes ?? []).join(' ')}`.toLowerCase().includes(needle);
    })
    .sort(
      (a, b) =>
        (sectionRank.get(ownSection(a)) ?? 9999) - (sectionRank.get(ownSection(b)) ?? 9999) ||
        a.position - b.position,
    );
  /** Per section, the wines on screen right now, in order: what Move up, Move down and drag move past. */
  const visibleBySection = new Map<string, string[]>();
  for (const w of shown) {
    const list = visibleBySection.get(ownSection(w)) ?? [];
    list.push(w.id);
    visibleBySection.set(ownSection(w), list);
  }
  const sectionTitle = (id: string) => sections.find((x) => x.id === id)?.title ?? id;
  const placeable = sections.filter((x) => x.id !== LAST_BOTTLES_SECTION);

  function statusOf(w: Wine): Status {
    return w.on_menu === false ? 'off' : !w.available ? 'sold' : w.last_bottle ? 'last' : 'on';
  }

  function setStatus(w: Wine, s: Status) {
    const change: Partial<Wine> =
      s === 'on'
        ? { available: true, on_menu: true, last_bottle: false }
        : s === 'last'
          ? { available: true, on_menu: true, last_bottle: true }
          : s === 'sold'
            ? { available: false, on_menu: true, last_bottle: false }
            : { on_menu: false, last_bottle: false };
    patch(w.id, change);
  }

  const counts = {
    sold: wines.filter((w) => statusOf(w) === 'sold').length,
    last: wines.filter((w) => statusOf(w) === 'last').length,
  };

  return (
    <main className="admin-main two-pane">
      <PageHead
        title="Wine"
        intro={
          <>
            {onMenuCount} bottles on the list
            {counts.last > 0 && <>, {counts.last} last bottle{counts.last === 1 ? '' : 's'}</>}
            {counts.sold > 0 && <>, {counts.sold} sold out</>}. Tap a bottle to change it.
          </>
        }
        more={
          <>
            <b>Sold out</b> keeps a bottle on the website, priced out. <b>Last bottle</b> moves it under Last bottles on
            the website and the printed list. <b>Off the menu</b> hides it from the website but keeps it here, ready to
            come back. Delete only what is leaving for good. Changes save when you leave a field.
          </>
        }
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
            placeholder="Producer, wine, country, year"
            aria-label="Search the wine list"
            className="field min-h-12 flex-1"
          />
          <button
            onClick={() => setEditingSections(!editingSections)}
            className="btn btn-quiet min-h-12 px-4"
            aria-pressed={editingSections}
            title="Add, rename or move the headings of the wine list"
          >
            {editingSections ? 'Close sections' : 'Sections'}
          </button>
        </div>
        <div className="v3-chips mt-2" role="group" aria-label="Show">
          {(
            [
              ['on', 'On the menu', onMenuCount, null],
              ['last', 'Last bottle', counts.last, 'last'],
              ['sold', 'Sold out', counts.sold, 'sold'],
              ['off', 'Off the menu', wines.length - onMenuCount, 'off'],
              ['all', 'Everything', wines.length, null],
            ] as const
          ).map(([key, label, n, dot]) => (
            <button key={key} className="v3-chip" aria-pressed={listFilter === key} onClick={() => setListFilter(key)}>
              {dot && <StatusDot status={dot} />}
              {label} <small>{n}</small>
            </button>
          ))}
        </div>
        <button
          type="button"
          className="v3-chip mt-2"
          aria-expanded={pickingSection}
          onClick={() => setPickingSection((v) => !v)}
        >
          Section: {sectionFilter === 'all' ? 'All sections' : sectionTitle(sectionFilter)} <span aria-hidden="true">▾</span>
        </button>
        {pickingSection && (
          <div className="v3-picker" role="group" aria-label="Section">
            {[{ id: 'all', title: 'All sections' }, ...sections].map((x) => {
              const n =
                x.id === 'all'
                  ? wines.length
                  : x.id === LAST_BOTTLES_SECTION
                    ? wines.filter((w) => w.last_bottle && w.on_menu !== false).length
                    : wines.filter((w) => ownSection(w) === x.id).length;
              return (
                <button
                  key={x.id}
                  type="button"
                  aria-pressed={sectionFilter === x.id}
                  onClick={() => {
                    setSectionFilter(x.id);
                    setPickingSection(false);
                  }}
                >
                  <span>{x.title}</span>
                  <small>{n}</small>
                </button>
              );
            })}
          </div>
        )}
        {stock.size > 0 && (
          <p className="mt-1 text-[length:var(--fs-label)] text-[var(--text-muted)]">Number under a dot: bottles in stock</p>
        )}
      </div>
      <button onClick={() => openAdd()} className="v3-fab">
        + Add a wine
      </button>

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
          <div className="card mt-4 grid gap-3 p-4">
            <p className="text-[length:var(--fs-body)] text-[var(--text-muted)]">
              The headings of the wine list, in the order the website and the printed list show them.
            </p>
            <Field label="Section">
              <select value={pickedSection} onChange={(e) => setPickedSection(e.target.value)} className="field min-h-11">
                <option value="">Choose a section…</option>
                <option value={NEW_SECTION}>+ Add a section</option>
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
                  <input
                    value={newSection}
                    onChange={(e) => setNewSection(e.target.value)}
                    placeholder="e.g. Light reds"
                    autoFocus
                    className="field min-h-11"
                  />
                </Field>
                <button type="submit" className="btn btn-primary min-h-11 px-4">Add section</button>
              </form>
            )}

            {x && (
              <>
                <div className="grid gap-2 sm:grid-cols-3">
                  <Field label="English">
                    <input
                      value={x.title}
                      onChange={(e) => setLocal({ title: e.target.value })}
                      onBlur={(e) => patchSection(x.id, { title: e.target.value.trim() || x.id })}
                      className="field min-h-11"
                    />
                  </Field>
                  <Field label="Dutch">
                    <input
                      value={x.title_nl ?? ''}
                      onChange={(e) => setLocal({ title_nl: e.target.value })}
                      onBlur={(e) => patchSection(x.id, { title_nl: e.target.value.trim() || null })}
                      className="field min-h-11"
                    />
                  </Field>
                  <Field label="French">
                    <input
                      value={x.title_fr ?? ''}
                      onChange={(e) => setLocal({ title_fr: e.target.value })}
                      onBlur={(e) => patchSection(x.id, { title_fr: e.target.value.trim() || null })}
                      className="field min-h-11"
                    />
                  </Field>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[length:var(--fs-label)] text-[var(--text-muted)] tabular-nums">{count} on the list</span>
                  <label className="flex min-h-11 items-center gap-2 text-[length:var(--fs-body)]">
                    <input
                      type="checkbox"
                      className="h-5 w-5"
                      checked={x.new_page !== false}
                      onChange={(e) => patchSection(x.id, { new_page: e.target.checked })}
                    />
                    New page when printed
                  </label>
                  <button onClick={() => moveSection(x, -1)} disabled={idx === 0} className="btn btn-quiet min-h-11 px-3">↑ Earlier</button>
                  <button onClick={() => moveSection(x, 1)} disabled={idx === ordered.length - 1} className="btn btn-quiet min-h-11 px-3">↓ Later</button>
                  {x.id !== LAST_BOTTLES_SECTION && (
                    <button onClick={() => removeSection(x)} className="btn btn-quiet min-h-11 px-3 text-[var(--danger)]">Delete section</button>
                  )}
                </div>
              </>
            )}
          </div>
        );
      })()}

      {adding && (
        <div
          className="fixed inset-0 z-50 flex justify-center bg-black/50 sm:items-start sm:px-4 sm:py-8"
          onClick={(e) => e.target === e.currentTarget && setAdding(false)}
        >
          <form
            onSubmit={add}
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-wine-title"
            className="flex h-full w-full flex-col bg-[var(--surface-raised)] sm:h-auto sm:max-h-full sm:max-w-xl sm:rounded-xl sm:border sm:border-[var(--surface-edge)] sm:shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--surface-edge)] px-4 py-3">
              <h2 id="add-wine-title" className="text-[length:var(--fs-emphasis)] font-semibold">
                Add a wine
                {draft.sectionId && (
                  <span className="block text-[length:var(--fs-label)] font-normal text-[var(--text-muted)]">to {sectionTitle(draft.sectionId)}</span>
                )}
              </h2>
              <button type="button" onClick={() => setAdding(false)} className="btn btn-quiet min-h-11 px-4">
                Cancel
              </button>
            </div>

            <div className="grid flex-1 content-start gap-3 overflow-y-auto overscroll-contain px-4 py-4">
              {error && (
                <p role="alert" className="rounded-lg border-2 border-[var(--danger)] px-3 py-2 text-[length:var(--fs-body)] text-[var(--danger)]">
                  {error}
                </p>
              )}
              <ScanLabel onFill={(f, side, frontRead) => setDraft((d) => applyLabel(d, f, side, frontRead))} />
              <BarcodeField
                secondary
                codes={draft.barcodes}
                onAdd={(code) => setDraft((d) => ({ ...d, barcodes: [...d.barcodes, code] }))}
                onRemove={(code) => setDraft((d) => ({ ...d, barcodes: d.barcodes.filter((c) => c !== code) }))}
                alsoOn={(code) => alsoOn(code)}
              />
              <Field label="Producer"><input required value={draft.producer} onChange={(e) => setDraft({ ...draft, producer: e.target.value })} className="field min-h-11" /></Field>
              <Field label="Wine"><input required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="field min-h-11" /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Colour">
                  <select value={draft.colour} onChange={(e) => setDraft({ ...draft, colour: e.target.value as Colour })} className="field min-h-11">
                    {COLOURS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                  </select>
                </Field>
                <Field label="Section">
                  <select value={draft.sectionId} onChange={(e) => setDraft({ ...draft, sectionId: e.target.value })} className="field min-h-11">
                    <option value="">By colour and country</option>
                    {placeable.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
                  </select>
                </Field>
                <Field label="Country"><input required value={draft.country} onChange={(e) => setDraft({ ...draft, country: e.target.value })} className="field min-h-11" /></Field>
                <Field label="Region (optional)"><input value={draft.region} onChange={(e) => setDraft({ ...draft, region: e.target.value })} className="field min-h-11" /></Field>
              </div>
              <Field label="Grapes (optional)"><input value={draft.grapes} onChange={(e) => setDraft({ ...draft, grapes: e.target.value })} placeholder="e.g. Chardonnay, Savagnin" className="field min-h-11" /></Field>
              <div className="grid grid-cols-3 gap-3">
                <Field label="Year"><input value={draft.vintage} onChange={(e) => setDraft({ ...draft, vintage: e.target.value })} autoCapitalize="characters" autoCorrect="off" placeholder="2021 or NV" maxLength={20} className="field min-h-11" /></Field>
                <Field label="Glass €"><input value={draft.glass} onChange={(e) => setDraft({ ...draft, glass: e.target.value })} inputMode="decimal" placeholder="optional" className="field min-h-11" /></Field>
                <Field label="Bottle €"><input required value={draft.bottle} onChange={(e) => setDraft({ ...draft, bottle: e.target.value })} inputMode="decimal" className="field min-h-11" /></Field>
              </div>
              {inventory && (
                <Field label="Bottles in (optional)">
                  <input value={draft.bottlesIn} onChange={(e) => setDraft({ ...draft, bottlesIn: e.target.value })} inputMode="numeric" placeholder="how many came in" className="field min-h-11 w-40 tabular-nums" />
                </Field>
              )}
              <Field label="Tasting note (optional)">
                <textarea value={draft.tastingNote} onChange={(e) => setDraft({ ...draft, tastingNote: e.target.value })} rows={3} className="field" />
                <SuggestNote wine={draft} current={draft.tastingNote} onUse={(note) => setDraft((d) => ({ ...d, tastingNote: note }))} />
              </Field>
            </div>

            <div className="flex border-t border-[var(--surface-edge)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <button type="submit" disabled={busy} className="btn btn-primary min-h-12 flex-1">
                {busy ? 'Adding…' : 'Add to the list'}
              </button>
            </div>
          </form>
        </div>
      )}

      {!editingSections && (
        <>
          <p className="mt-4 text-[length:var(--fs-label)] text-[var(--text-muted)]">
            Showing {shown.length} of {listFilter === 'on' ? onMenuCount : listFilter === 'off' ? wines.length - onMenuCount : wines.length}
          </p>

          <ul className="card mt-2 divide-y divide-[var(--surface-edge)] overflow-hidden">
            {shown.map((wine, i) => {
              const isOpen = expanded === wine.id;
              const sectionStarts = i === 0 || ownSection(shown[i - 1]) !== ownSection(wine);
              const meta = [wine.country, wine.region, wine.vintage].filter(Boolean).join(' · ');
              const group = visibleBySection.get(ownSection(wine)) ?? [wine.id];
              const groupIdx = group.indexOf(wine.id);
              const shift = dragShift(wine.id);
              const dragging = drag?.id === wine.id;
              const status = statusOf(wine);
              const k = `${wine.id}-${wine.position}`;

              return (
                <Fragment key={wine.id}>
                  {sectionStarts && (
                    <li className="flex items-center justify-between gap-3 bg-[color-mix(in_oklab,var(--text)_4%,transparent)] py-2 pl-4 pr-2">
                      <span className="block-title">{sectionTitle(ownSection(wine))}</span>
                      <button
                        type="button"
                        onClick={() => openAdd(ownSection(wine))}
                        aria-label={`Add a wine to ${sectionTitle(ownSection(wine))}`}
                        className="btn btn-quiet min-h-11 shrink-0 px-3"
                      >
                        + Add a wine
                      </button>
                    </li>
                  )}
                  <li
                    ref={(el) => {
                      if (el) rowRefs.current.set(wine.id, el);
                      else rowRefs.current.delete(wine.id);
                    }}
                    style={
                      drag && drag.ids.includes(wine.id)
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
                    <div className="flex items-stretch">
                    <button
                      type="button"
                      onClick={() => setExpanded(isOpen ? null : wine.id)}
                      aria-expanded={isOpen}
                      className={`flex min-h-14 min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-1 text-left ${status === 'off' || status === 'sold' ? 'opacity-70' : ''}`}
                    >
                      <span className="flex w-6 shrink-0 flex-col items-center gap-1">
                        <StatusDot status={status} />
                        {stock.has(wine.id) && (
                          <span
                            title="Bottles in stock"
                            aria-label={`${stock.get(wine.id)} in stock`}
                            className={`text-[length:var(--fs-label)] leading-none tabular-nums ${(stock.get(wine.id) ?? 0) <= LOW_STOCK ? 'font-semibold text-[var(--st-last)]' : 'text-[var(--text-muted)]'}`}
                          >
                            {stock.get(wine.id)}
                          </span>
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 block text-[length:var(--fs-emphasis)] font-semibold">
                          {wine.staff_pick && <span className="mr-1 text-[var(--st-last)]" title="Staff pick">★</span>}
                          {wine.producer} - {wine.name}
                        </span>
                        {meta && <span className="mt-0.5 block truncate text-[length:var(--fs-label)] text-[var(--text-muted)]">{meta}</span>}
                      </span>
                      <span className="hidden sm:inline-flex"><StatusChip status={status} /></span>
                      <span className="shrink-0 text-right">
                        <span className="block text-[length:var(--fs-emphasis)] font-bold tabular-nums">{euro(wine.bottle)}</span>
                        {wine.glass != null && (
                          <span className="block text-[length:var(--fs-label)] text-[var(--text-muted)] tabular-nums">glass {euro(wine.glass)}</span>
                        )}
                      </span>
                      <span aria-hidden="true" className="text-[var(--text-muted)]">{isOpen ? '▴' : '▾'}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Drag ${wine.producer} - ${wine.name} to reorder ${sectionTitle(ownSection(wine))}`}
                      title="Press and hold, then drag to reorder"
                      disabled={group.length < 2}
                      onPointerDown={(e) => hold.down(e, (ev) => dragStart(ev, wine, group))}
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
                          move(wine, e.key === 'ArrowUp' ? -1 : 1, new Set(group));
                        }
                      }}
                      style={{ touchAction: 'pan-y', WebkitTouchCallout: 'none' }}
                      className={`flex w-12 shrink-0 select-none items-center justify-center text-[1.35rem] leading-none text-[var(--text-muted)] disabled:opacity-30 ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
                    >
                      <span aria-hidden="true">⠿</span>
                    </button>
                    </div>

                    {isOpen && (
                      <div className="open-pane grid gap-5 border-t border-[var(--surface-edge)] px-4 pb-5 pt-4">
                        {/* Price first: staff open a saved wine mostly to change its price. A new wine keeps the add form's order. */}
                        <section>
                          <div className="flex items-center justify-between">
                            <h3 className="block-title">Price</h3>
                            <SavedTick shown={saved} />
                          </div>
                          <div className="mt-2 flex flex-wrap items-end gap-3">
                            <Field label="Glass €" className="w-32">
                              <input
                                key={k + 'g' + wine.glass}
                                defaultValue={priceInput(wine.glass)}
                                inputMode="decimal"
                                placeholder="none"
                                onBlur={(e) => {
                                  const raw = e.target.value.trim();
                                  const v = raw ? parseEuro(raw) : null;
                                  if (v !== null && Number.isNaN(v)) return setError('That glass price is not a number.');
                                  if (v !== wine.glass) patch(wine.id, { glass: v });
                                }}
                                className="field min-h-11 tabular-nums"
                              />
                            </Field>
                            <Field label="Bottle €" className="w-32">
                              <input
                                key={k + 'b' + wine.bottle}
                                defaultValue={priceInput(wine.bottle)}
                                inputMode="decimal"
                                onBlur={(e) => {
                                  const v = parseEuro(e.target.value);
                                  if (Number.isNaN(v) || v <= 0) return setError('Give a bottle price, like 92,50.');
                                  if (v !== wine.bottle) patch(wine.id, { bottle: v });
                                }}
                                className="field min-h-11 tabular-nums"
                              />
                            </Field>
                            {wine.glass != null && !onBar(wine) && glassSections.length > 0 && (
                              <Field label="By the glass in" className="min-w-40">
                                <select
                                  value={glassSectionOf(wine)}
                                  onChange={(e) => setGlassPick((p) => ({ ...p, [wine.id]: e.target.value }))}
                                  className="field min-h-11"
                                >
                                  {glassSections.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
                                </select>
                              </Field>
                            )}
                            {wine.glass != null && (glassSections.length > 0 || COLOUR_TO_BAR[wine.colour]) && (
                              <button
                                onClick={() => addToBar(wine)}
                                disabled={onBar(wine)}
                                title={`Add to the bar list by the glass at ${euro(wine.glass)}`}
                                className="btn btn-quiet min-h-11 px-4"
                              >
                                {onBar(wine) ? 'On the bar list ✓' : '+ Add to bar list'}
                              </button>
                            )}
                          </div>
                        </section>

                        <section>
                          <h3 className="block-title">Status</h3>
                          <div className="mt-2">
                            <StatusSwitch value={status} options={['on', 'last', 'sold', 'off']} onChange={(s) => setStatus(wine, s)} />
                          </div>
                        </section>

                        <section>
                          <h3 className="block-title">Wine</h3>
                          <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
                            <Field label="Producer" className="col-span-2">
                              <input key={k + 'p'} defaultValue={wine.producer} onBlur={(e) => e.target.value !== wine.producer && patch(wine.id, { producer: e.target.value.trim() })} className="field min-h-11" />
                            </Field>
                            <Field label="Wine" className="col-span-2">
                              <input key={k + 'n'} defaultValue={wine.name} onBlur={(e) => e.target.value !== wine.name && patch(wine.id, { name: e.target.value.trim() })} className="field min-h-11" />
                            </Field>
                            <Field label="Colour">
                              <select value={wine.colour} onChange={(e) => patch(wine.id, { colour: e.target.value as Colour })} className="field min-h-11">
                                {COLOURS.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                              </select>
                            </Field>
                            <Field label="Section" className="col-span-1 sm:col-span-3">
                              <select value={ownSection(wine)} onChange={(e) => changeSection(wine, e.target.value)} className="field min-h-11">
                                {!placeable.some((x) => x.id === ownSection(wine)) && (
                                  <option value={ownSection(wine)}>{sectionTitle(ownSection(wine))}</option>
                                )}
                                {placeable.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
                              </select>
                            </Field>
                            <Field label="Country">
                              <input key={k + 'c'} defaultValue={wine.country} onBlur={(e) => e.target.value !== wine.country && patch(wine.id, { country: e.target.value.trim() })} className="field min-h-11" />
                            </Field>
                            <Field label="Region">
                              <input key={k + 'r'} defaultValue={wine.region ?? ''} onBlur={(e) => e.target.value !== (wine.region ?? '') && patch(wine.id, { region: e.target.value.trim() || null })} className="field min-h-11" />
                            </Field>
                            <Field label="Year">
                              <input
                                key={k + 'y'}
                                defaultValue={wine.vintage ?? ''}
                                autoCapitalize="characters"
                                autoCorrect="off"
                                placeholder="2021 or NV"
                                maxLength={20}
                                onBlur={(e) => {
                                  const v = cleanVintage(e.target.value);
                                  if (v === undefined) {
                                    setBadYear(wine.id);
                                    e.target.value = wine.vintage ?? '';
                                    return;
                                  }
                                  setBadYear(null);
                                  if (v !== (wine.vintage ?? null)) {
                                    e.target.value = v ?? '';
                                    patch(wine.id, { vintage: v });
                                  }
                                }}
                                className="field min-h-11"
                              />
                              {badYear === wine.id && <span role="alert" className="mt-1 block text-[length:var(--fs-label)] font-semibold text-[var(--danger)]">Not saved. {VINTAGE_HINT}.</span>}
                            </Field>
                            <Field label="Grapes" className="col-span-2 sm:col-span-4">
                              <input
                                key={k + 'gr' + (wine.grapes ?? []).join(',')}
                                defaultValue={(wine.grapes ?? []).join(', ')}
                                placeholder="e.g. Chardonnay, Savagnin"
                                onBlur={(e) => {
                                  const v = grapeList(e.target.value);
                                  if (v.join(',') !== (wine.grapes ?? []).join(',')) patch(wine.id, { grapes: v });
                                }}
                                className="field min-h-11"
                              />
                            </Field>
                          </div>
                          <div className="mt-3">
                            <BarcodeField
                              codes={wine.barcodes ?? []}
                              itemName={`${wine.producer} - ${wine.name}`}
                              onAdd={(code) => barcode(wine, code, true)}
                              onRemove={(code) => barcode(wine, code, false)}
                              alsoOn={(code) => alsoOn(code, wine.id)}
                            />
                          </div>
                        </section>

                        {inventory && (
                          <InStock
                            wineId={wine.id}
                            quantity={stock.get(wine.id) ?? null}
                            onChanged={() => {
                              void loadStock();
                              void load();
                              flash();
                            }}
                            onError={setError}
                          />
                        )}

                        <OrderBottles wineId={wine.id} onOrdered={flash} onError={setError} />

                        <section>
                          <h3 className="block-title">Printed list and website</h3>
                          <div className="mt-2 flex flex-wrap gap-2">
                            <button
                              onClick={() => patch(wine.id, { staff_pick: !wine.staff_pick })}
                              aria-pressed={!!wine.staff_pick}
                              className={`btn min-h-11 px-4 ${wine.staff_pick ? 'btn-primary' : 'btn-quiet'}`}
                            >
                              {wine.staff_pick ? '★ Staff pick' : '☆ Staff pick'}
                            </button>
                            <button
                              onClick={() => patch(wine.id, { page_break_before: !wine.page_break_before })}
                              aria-pressed={!!wine.page_break_before}
                              title="On the printed list, start a new page before this bottle"
                              className={`btn min-h-11 px-4 ${wine.page_break_before ? 'btn-primary' : 'btn-quiet'}`}
                            >
                              {wine.page_break_before ? '✓ New page before' : 'New page before'}
                            </button>
                            <button onClick={() => move(wine, -1, new Set(group))} disabled={groupIdx <= 0} className="btn btn-quiet min-h-11 px-4">
                              ↑ Move up
                            </button>
                            <button onClick={() => move(wine, 1, new Set(group))} disabled={groupIdx >= group.length - 1} className="btn btn-quiet min-h-11 px-4">
                              ↓ Move down
                            </button>
                          </div>
                          <Field label="Tasting note (shown on the website)" className="mt-3">
                            <textarea
                              ref={noteRef}
                              key={`${k}t${wine.tasting_note ?? ''}`}
                              defaultValue={wine.tasting_note ?? ''}
                              onBlur={(e) => e.target.value.trim() !== (wine.tasting_note ?? '') && patch(wine.id, { tasting_note: e.target.value.trim() || null })}
                              placeholder="How it tastes"
                              rows={2}
                              className="field w-full"
                            />
                            <SuggestNote wine={wine} current={() => noteRef.current?.value ?? wine.tasting_note ?? ''} onUse={(note) => patch(wine.id, { tasting_note: note })} />
                          </Field>
                        </section>

                        <div className="flex items-center justify-between border-t border-[var(--surface-edge)] pt-4">
                          <button onClick={() => setExpanded(null)} className="btn btn-quiet min-h-11 px-4">
                            Close
                          </button>
                          <button onClick={() => remove(wine)} className="btn btn-quiet min-h-11 px-4 text-[var(--danger)]">
                            Delete wine
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                </Fragment>
              );
            })}
          </ul>

          {shown.length === 0 && (
            <p className="mt-4 text-[length:var(--fs-body)] text-[var(--text-muted)]">
              {needle ? 'No wine matches that search.' : 'Nothing here.'}
            </p>
          )}
        </>
      )}
    </main>
  );
}

/**
 * Bottle stock inside an opened wine: the count, bottles in, a new count, and
 * the last few changes. Only the inventory login sees it (migration 0066).
 */
function InStock({
  wineId,
  quantity,
  onChanged,
  onError,
}: {
  wineId: string;
  quantity: number | null;
  onChanged: () => void;
  onError: (m: string) => void;
}) {
  const [inn, setInn] = useState('');
  const [count, setCount] = useState('');
  const [moves, setMoves] = useState<Movement[]>([]);
  const [busy, setBusy] = useState(false);

  const loadMoves = useCallback(async () => {
    const { data } = await getDb()
      .from('stock_movements')
      .select('*')
      .eq('wine_id', wineId)
      .order('created_at', { ascending: false })
      .limit(5);
    setMoves((data ?? []) as Movement[]);
  }, [wineId]);

  useEffect(() => {
    void loadMoves();
  }, [loadMoves, quantity]);

  async function run(fn: 'stock_move' | 'stock_count', args: Record<string, unknown>) {
    setBusy(true);
    const { error } = await getDb().rpc(fn, args);
    setBusy(false);
    if (error) return onError(stockError(error.message));
    setInn('');
    setCount('');
    onChanged();
  }

  return (
    <section>
      <h3 className="block-title">In stock</h3>
      <p className="mt-1 text-[length:var(--fs-emphasis)] font-bold tabular-nums">
        {quantity == null ? <span className="font-normal text-[var(--text-muted)]">Not counted yet</span> : `${quantity} bottle${quantity === 1 ? '' : 's'}`}
      </p>
      <div className="mt-2 flex flex-wrap items-end gap-3">
        <Field label="Bottles in" className="w-28">
          <input value={inn} onChange={(e) => setInn(e.target.value)} inputMode="numeric" placeholder="+" className="field min-h-11 tabular-nums" />
        </Field>
        <button
          type="button"
          disabled={busy || !inn.trim()}
          onClick={() => {
            const n = Number(inn.trim());
            if (!Number.isInteger(n) || n <= 0) return onError('Bottles in is a whole number above 0.');
            void run('stock_move', { p_wine: wineId, p_change: n, p_reason: 'delivery' });
          }}
          className="btn btn-quiet min-h-11 px-4"
        >
          Add delivery
        </button>
        <Field label="Counted" className="w-28">
          <input value={count} onChange={(e) => setCount(e.target.value)} inputMode="numeric" placeholder={quantity == null ? '–' : String(quantity)} className="field min-h-11 tabular-nums" />
        </Field>
        <button
          type="button"
          disabled={busy || !count.trim()}
          onClick={() => {
            const n = Number(count.trim());
            if (!Number.isInteger(n) || n < 0) return onError('A count is a whole number, 0 or more.');
            void run('stock_count', { p_wine: wineId, p_quantity: n });
          }}
          className="btn btn-quiet min-h-11 px-4"
        >
          Set count
        </button>
      </div>
      {moves.length > 0 && (
        <ul className="mt-3 grid gap-1 text-[length:var(--fs-label)] text-[var(--text-muted)]">
          {moves.map((m) => (
            <li key={m.id} className="tabular-nums">
              {when(m.created_at)} · {REASON_LABEL[m.reason]} {m.change > 0 ? `+${m.change}` : m.change} → {m.quantity_after}
              {m.created_by_name ? ` · ${m.created_by_name}` : ''}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Put this wine on the Order page's wine list straight from the wine list
 * (audit 2026-12-18: the order list and the wine list were kept by hand
 * twice). Uses order_wine (migration 0066), the same call as Running low:
 * the order line is linked to the wine, an existing line goes up.
 */
function OrderBottles({ wineId, onOrdered, onError }: { wineId: string; onOrdered: () => void; onError: (m: string) => void }) {
  const [qty, setQty] = useState('6');
  const [busy, setBusy] = useState(false);
  const [onList, setOnList] = useState<number | null>(null);

  const loadOnList = useCallback(async () => {
    const { data } = await getDb()
      .from('order_list_items')
      .select('quantity, order_items!inner(wine_id)')
      .eq('order_items.wine_id', wineId);
    const rows = (data ?? []) as unknown as { quantity: number }[];
    setOnList(rows.reduce((n, r) => n + Number(r.quantity), 0));
  }, [wineId]);

  useEffect(() => {
    void loadOnList();
  }, [loadOnList]);

  async function order() {
    const n = Number(qty.trim());
    if (!Number.isFinite(n) || n <= 0) return onError('Give a number of bottles to order.');
    setBusy(true);
    const { error } = await getDb().rpc('order_wine', { p_wine: wineId, p_quantity: n });
    setBusy(false);
    if (error) return onError(stockError(error.message));
    onOrdered();
    void loadOnList();
  }

  return (
    <section>
      <h3 className="block-title">Order</h3>
      <div className="mt-2 flex flex-wrap items-end gap-3">
        <Field label="Bottles" className="w-24">
          <input value={qty} onChange={(e) => setQty(e.target.value)} inputMode="numeric" className="field min-h-11 tabular-nums" />
        </Field>
        <button type="button" onClick={order} disabled={busy} className="btn btn-quiet min-h-11 px-4">
          {busy ? 'Adding…' : 'Add to order'}
        </button>
        {onList ? (
          <span className="pb-3 text-[length:var(--fs-label)] text-[var(--text-muted)]">
            {onList} on the order list
          </span>
        ) : null}
      </div>
    </section>
  );
}
