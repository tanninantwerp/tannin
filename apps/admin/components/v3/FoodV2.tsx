'use client';

import { useCallback, useEffect, useState } from 'react';
import { createMenuItem, deleteMenuItem, setOnMenu, updateMenuItem } from '@tannin/supabase';
import type { MenuSectionId, MenuService } from '@tannin/core';
import { serviceAt } from '@tannin/core';
import { getDb } from '@/lib/supabase';
import { OffMenuList } from '../OffMenuList';
import { euro, Field, PageHead, parseEuro, priceInput, SavedTick, SaveToast, SectionJump, dishKey, SoldOutButton, StatusDot, useSaved } from './ui';

interface Row {
  id: string;
  section_id: string;
  name: string;
  note: string | null;
  price: number;
  price_mid: number | null;
  price_max: number | null;
  with_crackers: boolean;
  sold_out: boolean;
  on_menu?: boolean;
  position: number;
}

interface SectionRow {
  id: string;
  title: string;
  service: MenuService;
  position: number;
}

const BLANK = { name: '', note: '', price: '', priceMid: '', priceMax: '' };
const BLANK_SECTION = { title: '', service: 'kitchen' as MenuService };

/** A URL-safe id from a section title, e.g. "Land & sea" → "land-sea". */
function slugify(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const SERVICE_LABEL: Record<MenuService, string> = {
  kitchen: 'Kitchen',
  afterhours: 'Afterhours',
};

/**
 * The food menu, editable.
 *
 * Built like the bar list, because the same person uses both and there is no
 * reason for them to behave differently. The one thing food has that drinks do
 * not is a price range - the Ibérico is 11 or 19 depending on the plate - so
 * there is a second, optional price box rather than a separate kind of item.
 */
export function FoodV2() {
  const [sections, setSections] = useState<SectionRow[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [saved, flash] = useSaved();
  // Which card the list shows: the one being served now, the other, or every sold-out dish (2026-12-23).
  const [view, setView] = useState<MenuService | 'sold'>(() => serviceAt());
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [draft, setDraft] = useState(BLANK);
  const [addingSection, setAddingSection] = useState(false);
  // Section arrows and Remove section only while editing sections, so they
  // are not one tap from the dishes during service (audit 2026-12-18).
  const [editingSections, setEditingSections] = useState(false);
  const [sectionDraft, setSectionDraft] = useState(BLANK_SECTION);

  const load = useCallback(async () => {
    setError(null);
    const [s, m] = await Promise.all([
      getDb().from('menu_sections').select('id, title, service, position').order('position'),
      // `*` rather than a fixed list, so price_mid is read the moment its
      // migration lands, without this failing before it.
      getDb().from('menu_items').select('*').order('position'),
    ]);
    if (s.error || m.error) {
      setError((s.error ?? m.error)!.message);
    } else {
      setSections((s.data ?? []) as SectionRow[]);
      setRows(
        ((m.data ?? []) as Row[]).map((r) => ({
          ...r,
          price: Number(r.price),
          price_mid: r.price_mid == null ? null : Number(r.price_mid),
          price_max: r.price_max === null ? null : Number(r.price_max),
        })),
      );
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  /**
   * Applies locally first, then persists. A failed write reloads rather than
   * leaving a wrong price on screen - the menu is printed from this.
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
   * Sold out on one menu, and the same dish on the other menu (Kitchen and
   * Afterhours list almonds, olives, hummus... as separate rows): offer to
   * mark that one too, so the kitchen running out is one tap, not two.
   */
  function toggleSoldOut(row: Row) {
    const next = !row.sold_out;
    const service = sections.find((x) => x.id === row.section_id)?.service;
    const twins = rows.filter(
      (r) =>
        r.id !== row.id &&
        r.on_menu !== false &&
        r.sold_out !== next &&
        dishKey(r.name) === dishKey(row.name) &&
        sections.find((x) => x.id === r.section_id)?.service !== service,
    );
    void optimistic(row.id, { sold_out: next }, () => updateMenuItem(getDb(), row.id, { soldOut: next }));
    if (twins.length === 0) return;
    const where = [...new Set(twins.map((t) => SERVICE_LABEL[sections.find((x) => x.id === t.section_id)!.service]))].join(' and ');
    if (confirm(`${row.name} is also on the ${where} menu. ${next ? 'Mark it sold out there too?' : 'Put it back there too?'}`)) {
      for (const t of twins) void optimistic(t.id, { sold_out: next }, () => updateMenuItem(getDb(), t.id, { soldOut: next }));
    }
  }

  const money = (v: string) => Number(v.replace(',', '.'));

  async function add(sectionId: string) {
    const price = money(draft.price);
    if (!draft.name.trim() || Number.isNaN(price)) return;
    const priceMid = draft.priceMid.trim() ? money(draft.priceMid) : undefined;
    const priceMax = draft.priceMax.trim() ? money(draft.priceMax) : undefined;

    try {
      await createMenuItem(getDb(), {
        sectionId: sectionId as MenuSectionId,
        name: draft.name.trim(),
        ...(draft.note.trim() ? { note: draft.note.trim() } : {}),
        price,
        ...(priceMid !== undefined && !Number.isNaN(priceMid) ? { priceMid } : {}),
        ...(priceMax !== undefined && !Number.isNaN(priceMax) ? { priceMax } : {}),
      });
      setDraft(BLANK);
      setAdding(null);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add that.');
    }
  }

  /** Swaps a dish with its neighbour within the same section. */
  async function move(item: Row, items: Row[], direction: -1 | 1) {
    const idx = items.findIndex((r) => r.id === item.id);
    const other = items[idx + direction];
    if (!other) return;

    const [a, b] = [item.position, other.position];
    // Re-sorted, not just re-valued: a position swap that doesn't also move
    // the row in this array is invisible until the next load() re-fetches in
    // order - which reads as "did that even work" rather than a reorder.
    setRows((prev) => {
      const updated = prev.map((r) =>
        r.id === item.id ? { ...r, position: b } : r.id === other.id ? { ...r, position: a } : r,
      );
      return updated.sort((x, y) => x.position - y.position);
    });

    const [r1, r2] = await Promise.all([
      getDb().from('menu_items').update({ position: b }).eq('id', item.id),
      getDb().from('menu_items').update({ position: a }).eq('id', other.id),
    ]);
    if (r1.error || r2.error) {
      setError((r1.error ?? r2.error)!.message);
      load();
    }
  }

  async function remove(row: Row) {
    // Deleting a dish is rare and unrecoverable, unlike marking it sold out.
    if (!confirm(`Delete ${row.name}? Marking it sold out is usually what you want.`)) return;
    setRows((prev) => prev.filter((r) => r.id !== row.id));
    try {
      await deleteMenuItem(getDb(), row.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete that.');
      load();
    }
  }

  /** Swaps a section with its neighbour inside the same service. */
  async function moveSection(section: SectionRow, direction: -1 | 1) {
    const group = sections
      .filter((s) => s.service === section.service)
      .sort((a, b) => a.position - b.position);
    const idx = group.findIndex((s) => s.id === section.id);
    const other = group[idx + direction];
    if (!other) return;

    const [a, b] = [section.position, other.position];
    setSections((prev) =>
      prev
        .map((s) => (s.id === section.id ? { ...s, position: b } : s.id === other.id ? { ...s, position: a } : s))
        .sort((x, y) => x.position - y.position),
    );
    const [r1, r2] = await Promise.all([
      getDb().from('menu_sections').update({ position: b }).eq('id', section.id),
      getDb().from('menu_sections').update({ position: a }).eq('id', other.id),
    ]);
    if (r1.error || r2.error) {
      setError((r1.error ?? r2.error)!.message);
      load();
    }
  }

  /** Adds a new food section (e.g. "Land & sea") from a title and a service. */
  async function addSection() {
    const title = sectionDraft.title.trim();
    if (!title) return;
    let id = slugify(title);
    if (!id) return;
    // Keep the id unique against what's already there.
    if (sections.some((s) => s.id === id)) id = `${id}-${Date.now().toString(36).slice(-4)}`;
    const position = Math.max(-1, ...sections.map((s) => s.position)) + 1;
    const { error: err } = await getDb()
      .from('menu_sections')
      .insert({ id, title, service: sectionDraft.service, position });
    if (err) {
      setError(err.message);
      return;
    }
    setSectionDraft(BLANK_SECTION);
    setAddingSection(false);
    load();
  }

  /** Removes a section - only when it's empty, so no dishes vanish with it. */
  async function removeSection(section: SectionRow) {
    if (rows.some((r) => r.section_id === section.id)) {
      setError(`Empty ${section.title} before removing it - it still has dishes.`);
      return;
    }
    if (!confirm(`Remove the ${section.title} section?`)) return;
    const { error: err } = await getDb().from('menu_sections').delete().eq('id', section.id);
    if (err) setError(err.message);
    else load();
  }

  if (loading) return <p className="p-8 text-[length:var(--fs-body)] text-[var(--text-muted)]">Loading the menu…</p>;

  const needle = query.trim().toLowerCase();
  const matches = (r: Row) => !needle || `${r.name} ${r.note ?? ''}`.toLowerCase().includes(needle);
  const onList = rows.filter((r) => r.on_menu !== false);
  const soldCount = onList.filter((r) => r.sold_out).length;
  const priceText = (r: Row) =>
    [r.price, r.price_mid, r.price_max]
      .filter((p): p is number => p != null && p > 0)
      .map((p, i) => euro(p, { symbol: i === 0 }))
      .join(' / ');

  function savePrice(row: Row, field: 'price' | 'price_mid' | 'price_max', raw: string) {
    const v = raw.trim() ? parseEuro(raw) : null;
    if (field === 'price' && (v === null || Number.isNaN(v))) return setError('Give a price, like 5,50.');
    if (v !== null && Number.isNaN(v)) return setError('That price is not a number.');
    if (v === row[field]) return;
    if (field === 'price') optimistic(row.id, { price: v as number }, () => updateMenuItem(getDb(), row.id, { price: v as number }));
    if (field === 'price_mid') optimistic(row.id, { price_mid: v }, () => updateMenuItem(getDb(), row.id, { priceMid: v ?? 0 }));
    if (field === 'price_max') optimistic(row.id, { price_max: v }, () => updateMenuItem(getDb(), row.id, { priceMax: v ?? 0 }));
  }

  let lastService: MenuService | null = null;

  return (
    <main className="admin-main">
      <PageHead
        title="Food"
        intro={
          <>
            {onList.length} dishes{soldCount > 0 && <>, {soldCount} sold out</>}. Tap Sold out when the kitchen runs out, or
            tap a dish to change it. Changes save by themselves.
          </>
        }
        more="Changes show on the website straight away. Mid and max are for dishes sold in more than one size (leave them empty otherwise). Off the menu hides a dish from the website and the printed menu and keeps it folded under its section."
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
            placeholder="Search dishes"
            aria-label="Search the food menu"
            className="field min-h-12 flex-1"
          />
          <button type="button" onClick={() => setEditingSections((v) => !v)} aria-pressed={editingSections} className="btn btn-quiet min-h-12 px-4">
            {editingSections ? 'Done' : 'Sections'}
          </button>
        </div>
        <div className="v3-chips mt-2" role="group" aria-label="Show">
          {(['kitchen', 'afterhours'] as MenuService[]).map((sv) => (
            <button key={sv} className="v3-chip" aria-pressed={view === sv} onClick={() => setView(sv)}>
              {SERVICE_LABEL[sv]}
              {serviceAt() === sv && ' (now)'}{' '}
              <small>{onList.filter((r) => sections.find((x) => x.id === r.section_id)?.service === sv).length}</small>
            </button>
          ))}
          <button className="v3-chip" aria-pressed={view === 'sold'} onClick={() => setView('sold')}>
            <StatusDot status="sold" /> Sold out <small>{soldCount}</small>
          </button>
        </div>
      </div>
      {!needle && view !== 'sold' && <SectionJump sections={sections.filter((x) => x.service === view).map((x) => ({ id: x.id, title: x.title }))} />}
      {view === 'sold' && soldCount === 0 && (
        <p className="mt-6 text-[length:var(--fs-body)] text-[var(--text-muted)]">Nothing is sold out.</p>
      )}

      {sections.map((section) => {
        if (view !== 'sold' && section.service !== view) return null;
        const all = rows.filter((r) => r.section_id === section.id && r.on_menu !== false);
        const items = all.filter((r) => matches(r) && (view !== 'sold' || r.sold_out));
        const offMenu = view === 'sold' ? [] : rows.filter((r) => r.section_id === section.id && r.on_menu === false && matches(r));
        if (view === 'sold' && items.length === 0) return null;
        const newService = section.service !== lastService;
        lastService = section.service;
        if (needle && items.length === 0 && offMenu.length === 0) return null;
        const serviceGroup = sections.filter((s) => s.service === section.service).sort((a, b) => a.position - b.position);
        const sIdx = serviceGroup.findIndex((s) => s.id === section.id);

        return (
          <section key={section.id} id={`sec-${section.id}`} className="mt-8 scroll-mt-32">
            {newService && (
              <p className="mb-4 mt-10 text-[length:var(--fs-emphasis)] font-bold text-[var(--accent)]">{SERVICE_LABEL[section.service]}</p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="block-title flex-1">{section.title}</h2>
              {!needle && editingSections && (
                <>
                  <button onClick={() => moveSection(section, -1)} disabled={sIdx === 0} aria-label={`Move ${section.title} up`} title="Move section up" className="btn btn-quiet min-h-10 w-10 px-0">↑</button>
                  <button onClick={() => moveSection(section, 1)} disabled={sIdx === serviceGroup.length - 1} aria-label={`Move ${section.title} down`} title="Move section down" className="btn btn-quiet min-h-10 w-10 px-0">↓</button>
                  {all.length === 0 && offMenu.length === 0 && (
                    <button onClick={() => removeSection(section)} className="btn btn-quiet min-h-10 px-3 text-[var(--danger)]">Remove section</button>
                  )}
                </>
              )}
            </div>

            <ul className="card mt-2 divide-y divide-[var(--surface-edge)] overflow-hidden">
              {items.map((row) => {
                const i = all.findIndex((r) => r.id === row.id);
                const isOpen = open === row.id;
                const k = `${row.id}-${row.position}`;
                return (
                  <li key={row.id} className={isOpen ? 'bg-[color-mix(in_oklab,var(--text)_3%,transparent)]' : ''}>
                    <div className="flex items-center gap-3 px-4 py-2.5">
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
                        <span className="shrink-0 text-[length:var(--fs-emphasis)] font-bold tabular-nums">{priceText(row)}</span>
                      </button>
                      <SoldOutButton
                        soldOut={row.sold_out}
                        name={row.name}
                        onToggle={() => toggleSoldOut(row)}
                      />
                    </div>

                    {isOpen && (
                      <div className="grid gap-3 border-t border-[var(--surface-edge)] px-4 pb-4 pt-3">
                        <div className="flex justify-end"><SavedTick shown={saved} /></div>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <Field label="Dish">
                            <input key={k + 'n'} defaultValue={row.name} onBlur={(e) => e.target.value.trim() !== row.name && optimistic(row.id, { name: e.target.value.trim() }, () => updateMenuItem(getDb(), row.id, { name: e.target.value.trim() }))} className="field min-h-11" />
                          </Field>
                          <Field label="Note (shown under the dish)">
                            <input key={k + 'o'} defaultValue={row.note ?? ''} onBlur={(e) => e.target.value.trim() !== (row.note ?? '') && optimistic(row.id, { note: e.target.value.trim() }, () => updateMenuItem(getDb(), row.id, { note: e.target.value.trim() }))} className="field min-h-11" />
                          </Field>
                        </div>
                        <div className="grid grid-cols-3 gap-3 sm:w-[26rem]">
                          <Field label="Price €">
                            <input key={k + 'p' + row.price} defaultValue={priceInput(row.price)} inputMode="decimal" onBlur={(e) => savePrice(row, 'price', e.target.value)} className="field min-h-11 tabular-nums" />
                          </Field>
                          <Field label="Mid size €">
                            <input key={k + 'm' + row.price_mid} defaultValue={priceInput(row.price_mid)} inputMode="decimal" placeholder="none" onBlur={(e) => savePrice(row, 'price_mid', e.target.value)} className="field min-h-11 tabular-nums" />
                          </Field>
                          <Field label="Large size €">
                            <input key={k + 'x' + row.price_max} defaultValue={priceInput(row.price_max)} inputMode="decimal" placeholder="none" onBlur={(e) => savePrice(row, 'price_max', e.target.value)} className="field min-h-11 tabular-nums" />
                          </Field>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button onClick={() => move(row, all, -1)} disabled={i === 0} className="btn btn-quiet min-h-11 px-4">↑ Move up</button>
                          <button onClick={() => move(row, all, 1)} disabled={i === all.length - 1} className="btn btn-quiet min-h-11 px-4">↓ Move down</button>
                          <button
                            onClick={() => {
                              setOpen(null);
                              optimistic(row.id, { on_menu: false }, () => setOnMenu(getDb(), 'menu_items', row.id, false));
                            }}
                            title="Hidden from the website and printed menu, kept below this section"
                            className="btn btn-quiet min-h-11 px-4"
                          >
                            Off the menu
                          </button>
                        </div>
                        <div className="flex items-center justify-between border-t border-[var(--surface-edge)] pt-3">
                          <button onClick={() => setOpen(null)} className="btn btn-quiet min-h-11 px-4">Close</button>
                          <button onClick={() => { setOpen(null); remove(row); }} className="btn btn-quiet min-h-11 px-4 text-[var(--danger)]">Delete dish</button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}

              {!needle && (adding === section.id ? (
                <li className="grid gap-3 p-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Dish">
                      <input autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="field min-h-11" />
                    </Field>
                    <Field label="Note">
                      <input value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} className="field min-h-11" />
                    </Field>
                  </div>
                  <div className="grid grid-cols-3 gap-3 sm:w-[26rem]">
                    <Field label="Price €"><input inputMode="decimal" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })} placeholder="0,00" className="field min-h-11" /></Field>
                    <Field label="Mid size €"><input inputMode="decimal" value={draft.priceMid} onChange={(e) => setDraft({ ...draft, priceMid: e.target.value })} placeholder="none" className="field min-h-11" /></Field>
                    <Field label="Large size €"><input inputMode="decimal" value={draft.priceMax} onChange={(e) => setDraft({ ...draft, priceMax: e.target.value })} placeholder="none" className="field min-h-11" /></Field>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => add(section.id)} className="btn btn-primary min-h-11 px-4">Add dish</button>
                    <button onClick={() => { setAdding(null); setDraft(BLANK); }} className="btn btn-quiet min-h-11 px-4">Cancel</button>
                  </div>
                </li>
              ) : (
                <li className="p-3">
                  <button onClick={() => setAdding(section.id)} className="btn btn-quiet min-h-11 w-full">
                    + Add to {section.title}
                  </button>
                </li>
              ))}
            </ul>
            <OffMenuList
              items={offMenu.map((r) => ({ id: r.id, name: r.name, detail: r.note, price: r.price }))}
              onRestore={(id) => optimistic(id, { on_menu: true }, () => setOnMenu(getDb(), 'menu_items', id, true))}
            />
          </section>
        );
      })}

      {needle && !rows.some(matches) && (
        <p className="mt-6 text-[length:var(--fs-body)] text-[var(--text-muted)]">No dish matches that search.</p>
      )}

      {!needle && (
        <div className="mt-12 border-t border-[var(--surface-edge)] pt-6">
          {addingSection ? (
            <div className="flex flex-wrap items-end gap-2">
              <Field label="New section" className="min-w-48 flex-1">
                <input autoFocus value={sectionDraft.title} onChange={(e) => setSectionDraft({ ...sectionDraft, title: e.target.value })} placeholder="e.g. Land & sea" className="field min-h-11" />
              </Field>
              <Field label="Menu">
                <select value={sectionDraft.service} onChange={(e) => setSectionDraft({ ...sectionDraft, service: e.target.value as MenuService })} className="field min-h-11 w-auto">
                  {(Object.keys(SERVICE_LABEL) as MenuService[]).map((s) => <option key={s} value={s}>{SERVICE_LABEL[s]}</option>)}
                </select>
              </Field>
              <button onClick={addSection} className="btn btn-primary min-h-11 px-4">Add section</button>
              <button onClick={() => { setAddingSection(false); setSectionDraft(BLANK_SECTION); }} className="btn btn-quiet min-h-11 px-4">Cancel</button>
            </div>
          ) : (
            <button onClick={() => setAddingSection(true)} className="btn btn-quiet min-h-11 px-4">+ New section</button>
          )}
        </div>
      )}
    </main>
  );
}
