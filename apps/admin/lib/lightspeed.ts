/**
 * Lightspeed (L-Series) by file, until the API (migration 0066).
 *
 * L-Series takes no product file in, and gives its sales out only as files
 * (Restaurant Manager > Export data). So the admin reads two of those files:
 *
 *   Products       to link each till product to what it sells on our menu once,
 *                  then list what to change by hand in Lightspeed
 *   Receipt items  to take the bottles sold off the stock
 *
 * and writes one: everything on the menu now, with prices.
 */

// ── CSV ─────────────────────────────────────────────────────────────────────

/**
 * Splits a CSV file into rows. Quotes, "" inside quotes, CRLF, and a ; file from Excel in Belgium all work.
 *
 * Invisible control characters are dropped: Lightspeed's Products export
 * (2026-12-08) had NUL bytes inside two product names, and the database
 * refuses those, so the whole file was turned down.
 */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const sep = firstLine.split(';').length > firstLine.split(',').length ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

/** Rows as objects keyed by the header, compared without case or spaces. */
function records(text: string): { get: (r: string[], ...names: string[]) => string; rows: string[][]; has: (name: string) => boolean } {
  const [head = [], ...rows] = parseCsv(text);
  const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const index = new Map(head.map((h, i) => [key(h), i]));
  return {
    rows,
    has: (name) => index.has(key(name)),
    get: (r, ...names) => {
      for (const n of names) {
        const i = index.get(key(n));
        if (i != null) return (r[i] ?? '').trim();
      }
      return '';
    },
  };
}

/** "12,50", "12.50", "1.234,50" and "€ 12" all read as numbers. */
export function readNumber(raw: string): number | null {
  let s = raw.replace(/[€\s]/g, '');
  if (!s) return null;
  if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else s = s.replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function readBool(raw: string): boolean | null {
  const s = raw.trim().toLowerCase();
  if (['true', 'yes', '1', 'ja', 'oui', 'y'].includes(s)) return true;
  if (['false', 'no', '0', 'nee', 'non', 'n'].includes(s)) return false;
  return null;
}

export interface PosProductRow {
  product_id: string;
  name: string;
  category: string | null;
  price: number | null;
  visible: boolean | null;
}

export type FileKind = 'products' | 'sales' | 'unknown';

/** Which Lightspeed export a file is, from its header. */
export function fileKind(text: string): FileKind {
  const r = records(text);
  if (r.has('Receipt ID') && r.has('Product ID') && r.has('Amount')) return 'sales';
  if (r.has('Product ID') && r.has('Name')) return 'products';
  return 'unknown';
}

/** The Products export: one row per product. */
export function readProducts(text: string): PosProductRow[] {
  const r = records(text);
  return r.rows
    // Discounts ("Reduction ...") are products in Lightspeed too, and "LINE" is a
    // blank separator on the till screen: neither sells anything to link.
    .filter((row) => {
      const type = r.get(row, 'Product Type');
      return !type.toLowerCase().startsWith('reduction') && r.get(row, 'Name', 'Product Name', 'Item Name').toUpperCase() !== 'LINE';
    })
    .map((row) => ({
      product_id: r.get(row, 'Product ID'),
      name: r.get(row, 'Name', 'Product Name', 'Item Name'),
      category: r.get(row, 'Category Name', 'Category') || null,
      price: readNumber(r.get(row, 'Price')),
      visible: readBool(r.get(row, 'Visible')),
    }))
    .filter((p) => p.product_id && p.name);
}

export interface SaleLine {
  receipt: string;
  product: string;
  name: string;
  quantity: number;
  at: string | null;
}

/**
 * The Receipt items export, added up per receipt and product (the till can
 * list one product on a receipt twice). Items not yet sent to the bar or
 * kitchen ("Unsent") are left out; a later file picks them up once sent.
 */
export function readSales(text: string): SaleLine[] {
  const r = records(text);
  const lines = new Map<string, SaleLine>();
  for (const row of r.rows) {
    const receipt = r.get(row, 'Receipt ID');
    const product = r.get(row, 'Product ID');
    const quantity = readNumber(r.get(row, 'Amount'));
    if (!receipt || !product || quantity == null) continue;
    if (r.get(row, 'Status').toLowerCase() === 'unsent') continue;
    const key = `${receipt}:${product}`;
    const line = lines.get(key);
    if (line) line.quantity += quantity;
    else {
      const created = r.get(row, 'Creation Date');
      const at = created && !Number.isNaN(Date.parse(created)) ? new Date(created).toISOString() : null;
      lines.set(key, { receipt, product, name: r.get(row, 'Item Name'), quantity, at });
    }
  }
  return [...lines.values()].map((l) => ({ ...l, quantity: Math.round(l.quantity) }));
}

// ── The menu, as lines Lightspeed would sell ───────────────────────────────

export type LineKind = 'bottle' | 'glass' | 'drink' | 'food';

export interface MenuLine {
  /** `${kind}:${id}` */
  key: string;
  kind: LineKind;
  id: string;
  /** Wine by the bottle, Wine by the glass, Bar, Kitchen, Afterhours. */
  type: string;
  section: string;
  name: string;
  details: string;
  /** The price, and for a ranged dish the other prices (11/15/19). */
  prices: number[];
  /** On the menu now. */
  onMenu: boolean;
  /** On the menu and not sold out. */
  selling: boolean;
  status: string;
}

export const TYPE_ORDER = ['Wine by the glass', 'Wine by the bottle', 'Bar', 'Kitchen', 'Afterhours'];

interface WineRow {
  id: string;
  producer: string;
  name: string;
  colour: string;
  country: string | null;
  region: string | null;
  vintage: number | null;
  glass: number | null;
  bottle: number;
  available: boolean;
  last_bottle: boolean;
  on_menu: boolean;
  section_id: string | null;
  position: number;
}
interface DrinkRow {
  id: string;
  section_id: string;
  name: string;
  note: string | null;
  price: number;
  sold_out: boolean;
  on_menu: boolean;
  position: number;
}
interface ItemRow {
  id: string;
  section_id: string;
  name: string;
  note: string | null;
  price: number;
  price_mid: number | null;
  price_max: number | null;
  sold_out: boolean;
  on_menu: boolean;
  position: number;
}
interface Section {
  id: string;
  title: string;
  position: number;
  service?: 'kitchen' | 'afterhours';
}

export interface MenuData {
  wines: WineRow[];
  wineSections: Section[];
  drinks: DrinkRow[];
  drinkSections: Section[];
  items: ItemRow[];
  menuSections: Section[];
}

const COLOUR: Record<string, string> = { red: 'Red', white: 'White', rose: 'Rosé', orange: 'Orange', sparkling: 'Sparkling', sweet: 'Sweet' };

export function menuLines(d: MenuData): MenuLine[] {
  const title = (list: Section[], id: string | null) => list.find((s) => s.id === id)?.title ?? '';
  const out: MenuLine[] = [];
  const wines = [...d.wines].sort((a, b) => a.position - b.position);
  for (const w of wines) {
    const name = w.name && w.name !== w.producer ? `${w.producer} - ${w.name}` : w.producer;
    const details = [w.vintage, w.region, w.country].filter(Boolean).join(' · ');
    const section = title(d.wineSections, w.section_id) || COLOUR[w.colour] || w.colour;
    const status = !w.on_menu ? 'Off the menu' : !w.available ? 'Sold out' : w.last_bottle ? 'Last bottle' : 'On the menu';
    const selling = w.on_menu && w.available;
    if (w.glass != null) {
      out.push({ key: `glass:${w.id}`, kind: 'glass', id: w.id, type: 'Wine by the glass', section, name, details, prices: [Number(w.glass)], onMenu: w.on_menu, selling, status });
    }
    out.push({ key: `bottle:${w.id}`, kind: 'bottle', id: w.id, type: 'Wine by the bottle', section, name, details, prices: [Number(w.bottle)], onMenu: w.on_menu, selling, status });
  }
  const bySection = <T extends { section_id: string; position: number }>(rows: T[], sections: Section[]) =>
    [...rows].sort((a, b) => {
      const sa = sections.find((s) => s.id === a.section_id)?.position ?? 0;
      const sb = sections.find((s) => s.id === b.section_id)?.position ?? 0;
      return sa - sb || a.position - b.position;
    });
  for (const x of bySection(d.drinks, d.drinkSections)) {
    out.push({
      key: `drink:${x.id}`, kind: 'drink', id: x.id, type: 'Bar', section: title(d.drinkSections, x.section_id), name: x.name,
      details: x.note ?? '', prices: [Number(x.price)], onMenu: x.on_menu, selling: x.on_menu && !x.sold_out,
      status: !x.on_menu ? 'Off the menu' : x.sold_out ? 'Sold out' : 'On the menu',
    });
  }
  for (const x of bySection(d.items, d.menuSections)) {
    const sec = d.menuSections.find((s) => s.id === x.section_id);
    out.push({
      key: `food:${x.id}`, kind: 'food', id: x.id, type: sec?.service === 'afterhours' ? 'Afterhours' : 'Kitchen', section: sec?.title ?? '',
      name: x.name, details: x.note ?? '',
      prices: [x.price, x.price_mid, x.price_max].filter((p): p is number => p != null).map(Number),
      onMenu: x.on_menu, selling: x.on_menu && !x.sold_out, status: !x.on_menu ? 'Off the menu' : x.sold_out ? 'Sold out' : 'On the menu',
    });
  }
  return out;
}

/** Everything on the menu now, with prices, as a CSV Excel opens (comma, UTF-8). */
export function menuCsv(lines: MenuLine[]): string {
  const cell = (v: string | number) => {
    const s = typeof v === 'number' ? v.toFixed(2) : v;
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = lines
    .filter((l) => l.onMenu)
    .sort((a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type))
    .map((l) => [l.type, l.section, l.name, l.details, l.prices[0] ?? '', l.prices[1] ?? '', l.prices[2] ?? '', l.status]);
  const head = ['Type', 'Section', 'Name', 'Details', 'Price', 'Price 2', 'Price 3', 'Status'];
  return '﻿' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

// ── Guessing which menu line a till product sells ─────────────────────────

const GLASS = /\b(glas|glass|glasses|verre|gl|coupe)\b/;
const BOTTLE = /\b(fles|bottle|btl|bouteille|bt|fl)\b/;

function words(s: string): string[] {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w.length > 1 && !GLASS.test(w) && !BOTTLE.test(w) && !/^(19|20)\d\d$/.test(w));
}

/**
 * The menu line a Lightspeed product most likely sells, or null when nothing
 * is close. Only a suggestion: the link is made when Sacha confirms it.
 */
export function suggest(product: { name: string; price: number | null }, lines: MenuLine[]): MenuLine | null {
  const lower = product.name.toLowerCase();
  const wantsGlass = GLASS.test(lower);
  const wantsBottle = BOTTLE.test(lower);
  const mine = new Set(words(product.name));
  if (mine.size === 0) return null;
  let best: MenuLine | null = null;
  let bestScore = 0;
  for (const l of lines) {
    if (wantsGlass && l.kind === 'bottle') continue;
    if (wantsBottle && l.kind === 'glass') continue;
    const theirs = new Set(words(l.name));
    if (theirs.size === 0) continue;
    let shared = 0;
    for (const w of mine) if (theirs.has(w)) shared++;
    let score = shared / Math.max(mine.size, theirs.size);
    if (product.price != null && l.prices.some((p) => Math.abs(p - product.price!) < 0.005)) score += 0.3;
    if (l.onMenu) score += 0.05;
    if (score > bestScore) {
      bestScore = score;
      best = l;
    }
  }
  return bestScore >= 0.6 ? best : null;
}

// ── What to change in Lightspeed ──────────────────────────────────────────

export interface PosProduct extends PosProductRow {
  kind: LineKind | 'none' | null;
  wine_id: string | null;
  drink_id: string | null;
  menu_item_id: string | null;
  seen_at: string;
}

export function linkedKey(p: PosProduct): string | null {
  if ((p.kind === 'bottle' || p.kind === 'glass') && p.wine_id) return `${p.kind}:${p.wine_id}`;
  if (p.kind === 'drink' && p.drink_id) return `drink:${p.drink_id}`;
  if (p.kind === 'food' && p.menu_item_id) return `food:${p.menu_item_id}`;
  return null;
}

export interface Check {
  /** Lightspeed price differs from the menu. */
  price: { product: PosProduct; line: MenuLine }[];
  /** Visible in Lightspeed, but sold out or off our menu. */
  hide: { product: PosProduct; line: MenuLine }[];
  /** Hidden in Lightspeed, but selling on our menu again. */
  show: { product: PosProduct; line: MenuLine }[];
  /** On our menu, with no Lightspeed product linked. */
  missing: MenuLine[];
  /** Lightspeed products not linked yet. */
  unlinked: PosProduct[];
}

export function check(products: PosProduct[], lines: MenuLine[]): Check {
  const byKey = new Map(lines.map((l) => [l.key, l]));
  const linked = new Set<string>();
  const out: Check = { price: [], hide: [], show: [], missing: [], unlinked: [] };
  for (const p of products) {
    if (p.kind === 'none') continue;
    const key = linkedKey(p);
    const line = key ? byKey.get(key) : undefined;
    if (!line) {
      out.unlinked.push(p);
      continue;
    }
    linked.add(line.key);
    if (p.price != null && line.selling && !line.prices.some((x) => Math.abs(x - p.price!) < 0.005)) out.price.push({ product: p, line });
    if (p.visible !== false && !line.selling) out.hide.push({ product: p, line });
    if (p.visible === false && line.selling) out.show.push({ product: p, line });
  }
  out.missing = lines.filter((l) => l.selling && !linked.has(l.key));
  return out;
}
