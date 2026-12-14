/**
 * Domain types shared by the website and the iOS/Android apps.
 *
 * Nothing in this package may import React, next/*, react-native or any DOM or
 * native API. If a rule lives here, every platform gets the same behaviour.
 */

// ── Menu ─────────────────────────────────────────────────────────────────────

/** Which card a dish is printed on. The kitchen switches at 21:30. */
export type MenuService = 'kitchen' | 'afterhours';

export type MenuSectionId =
  | 'small-bites'
  | 'classics'
  | 'cheese-cuts'
  | 'starters'
  | 'salads'
  | 'land-sea'
  | 'sides'
  | 'sweet'
  | 'afterhours';

export interface MenuItem {
  id: string;
  name: string;
  /** Sub-line on the paper menu, e.g. "Caramelized onion Miso". */
  note?: string;
  /** Euros. A tuple is a range, as on "Iberico cold cuts 11/19". */
  price: number | readonly number[];
  /** Printed with an asterisk: served with crackers. */
  withCrackers?: boolean;
  /** Hidden from the public menu without deleting the record. */
  soldOut?: boolean;
  allergens?: readonly string[];
}

export interface MenuSection {
  id: MenuSectionId;
  title: string;
  service: MenuService;
  items: readonly MenuItem[];
}

// ── Wine ─────────────────────────────────────────────────────────────────────

export type WineColour = 'sparkling' | 'white' | 'orange' | 'rose' | 'red' | 'sweet';

export interface Wine {
  id: string;
  name: string;
  producer: string;
  colour: WineColour;
  country: string;
  region?: string;
  grapes?: readonly string[];
  /** A year like '2021', or letters like 'NV' (text since migration 0071). */
  vintage?: string;
  /** Euros per glass, when it is on the by-the-glass list. */
  glass?: number;
  /** Euros per bottle. */
  bottle: number;
  /** How it tastes, in the staff's words - shown on the list when written. */
  tastingNote?: string;
  /** Also sold across the road at CE-LLAR. */
  inShop?: boolean;
  staffPick?: boolean;
  /** Absent (as on the static list) means available - only the live cellar table ever sets this false. */
  available?: boolean;
  /** The wine-list section it sits under (`wine_sections.id`). Absent: the section named after its colour. */
  sectionId?: string;
  /** Shown under "Last bottles" instead of its own section, until switched off. */
  lastBottle?: boolean;
  /** Order inside its section. */
  position?: number;
  /** On the printed list, start a new page before this bottle. */
  pageBreakBefore?: boolean;
}

/** A heading on the wine list, in list order. */
export interface WineSection {
  id: string;
  title: string;
  titleNl?: string;
  titleFr?: string;
  position: number;
  /** On the printed list, start this section on a new page (default true). */
  newPage?: boolean;
}

/** The colour sections, used until migration 0059 has run (the site looks as before). */
export const DEFAULT_WINE_SECTIONS: readonly WineSection[] = [
  { id: 'sparkling', title: 'Sparkling Wines', titleNl: 'Mousserende wijnen', titleFr: 'Vins effervescents', position: 10 },
  { id: 'rose', title: 'Rosé Wines', titleNl: 'Roséwijnen', titleFr: 'Vins rosés', position: 20 },
  { id: 'orange', title: 'Orange Wines', titleNl: 'Oranjewijnen', titleFr: 'Vins orange', position: 30 },
  { id: 'white', title: 'White Wines', titleNl: 'Witte wijnen', titleFr: 'Vins blancs', position: 200 },
  { id: 'red', title: 'Red Wines', titleNl: 'Rode wijnen', titleFr: 'Vins rouges', position: 210 },
  { id: 'sweet', title: 'Sweet Wines', titleNl: 'Zoete wijnen', titleFr: 'Vins doux', position: 220 },
  { id: 'last-bottles', title: 'Last bottles', titleNl: 'Laatste flessen', titleFr: 'Dernières bouteilles', position: 230 },
];

/** The section id every "Last bottle" wine is shown under. */
export const LAST_BOTTLES_SECTION = 'last-bottles';

/** Section title in the page's language, falling back to English. */
export function wineSectionTitle(section: WineSection, locale: string): string {
  if (locale === 'nl' && section.titleNl) return section.titleNl;
  if (locale === 'fr' && section.titleFr) return section.titleFr;
  return section.title;
}

const EASTERN_EUROPE = new Set(['Slovakia', 'Czech Republic', 'Slovenia', 'Bulgaria', 'Georgia', 'Serbia', 'Hungary', 'Croatia', 'Romania', 'Moldova', 'North Macedonia', 'Macedonia']);
const NEW_WORLD = new Set(['Canada', 'Chile', 'South Africa', 'New Zealand', 'USA', 'Australia', 'Argentina', 'Uruguay']);

/**
 * The section a wine belongs in by colour and country, the way the paper list
 * groups them (same rule as migration 0059). Used for new bottles and as the
 * fallback for a wine with no section; falls back to the colour section.
 */
export function suggestWineSection(colour: WineColour, country: string): string {
  if (colour === 'sparkling' || colour === 'rose' || colour === 'orange' || colour === 'sweet') return colour;
  const red = colour === 'red';
  const pick = (white: string, redId: string) => (red ? redId : white);
  if (country === 'Austria' || country === 'Germany') return pick('aus-ger-white', 'aus-ger-red');
  if (country === 'France') return pick('french-white', 'french-red');
  if (country === 'Spain') return pick('spanish-white', 'spanish-red');
  if (country === 'Portugal') return pick('portuguese-white', 'portuguese-red');
  if (country === 'Italy') return pick('italian-white', 'italian-red');
  if (country === 'Greece' || country === 'Cyprus') return pick('greek-cypriot-white', 'greek-red');
  if (EASTERN_EUROPE.has(country)) return pick('eastern-european-white', 'eastern-european-red');
  if (NEW_WORLD.has(country)) return pick('new-world-white', 'new-world-red');
  return colour;
}

/** The section a wine is shown under right now. */
export function wineSectionOf(wine: Pick<Wine, 'sectionId' | 'lastBottle' | 'colour' | 'country'>): string {
  if (wine.lastBottle) return LAST_BOTTLES_SECTION;
  return wine.sectionId ?? suggestWineSection(wine.colour, wine.country);
}

/** The section a wine belongs to on the list, ignoring the Last bottle flag. */
export function ownWineSection(wine: Pick<Wine, 'sectionId' | 'colour' | 'country'>): string {
  return wine.sectionId ?? suggestWineSection(wine.colour, wine.country);
}

/** One section's wines, in list order. */
export interface WineSectionGroup<W extends Wine> {
  section: WineSection;
  wines: W[];
  /**
   * Last bottles only: the same wines split by the section each one belongs
   * to, in the wine list's section order, so the Last bottles list reads in
   * the same order as the list above it (Sacha, 2026-12-14).
   */
  parts?: { section: WineSection; wines: W[] }[];
}

/**
 * Wines grouped under their sections, in section order then position order.
 * Empty sections are left out. A wine pointing at a section that is not in the
 * list (should not happen) lands at the end under its colour title rather than
 * vanishing. Last bottles are ordered by their own section (wine list order),
 * then position, and carry `parts`: one per section with its title.
 */
export function groupWinesBySection<W extends Wine>(
  wines: readonly W[],
  sections: readonly WineSection[],
): WineSectionGroup<W>[] {
  const ordered = [...sections].sort((a, b) => a.position - b.position);
  const known = new Set(ordered.map((s) => s.id));
  // A section that is not in the list (e.g. before migration 0059 has run)
  // falls back to the colour section.
  const placed = (id: string, w: W) => (known.has(id) ? id : w.colour);
  const bucket = (pick: (w: W) => string, list: readonly W[]) => {
    const byId = new Map<string, W[]>();
    for (const w of list) {
      const id = placed(pick(w), w);
      const rows = byId.get(id);
      if (rows) rows.push(w);
      else byId.set(id, [w]);
    }
    const out: { section: WineSection; wines: W[] }[] = [];
    const sortRows = (rows: W[]) => rows.sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    for (const s of ordered) {
      const rows = byId.get(s.id);
      if (rows?.length) out.push({ section: s, wines: sortRows(rows) });
    }
    for (const [id, rows] of byId) {
      if (!known.has(id)) out.push({ section: { id, title: id, position: 9999 }, wines: sortRows(rows) });
    }
    return out;
  };

  return bucket(wineSectionOf, wines).map((g) => {
    if (g.section.id !== LAST_BOTTLES_SECTION) return g;
    const parts = bucket(ownWineSection, g.wines);
    return { ...g, wines: parts.flatMap((p) => p.wines), parts };
  });
}

// ── Bookings ─────────────────────────────────────────────────────────────────

export type BookingStatus = 'pending' | 'confirmed' | 'seated' | 'cancelled' | 'no_show';

/** Where a guest asked to sit. Matches `dining_tables.area` and `bookings.requested_area`. */
export type BookingArea = 'inside' | 'terrace' | 'bar';

export interface Booking {
  id: string;
  /** ISO date, `YYYY-MM-DD`, in Europe/Brussels. */
  date: string;
  /** 24h wall clock, `HH:mm`. */
  time: string;
  partySize: number;
  guestName: string;
  /** Absent for a phone booking staff took with no address on file. */
  guestEmail?: string;
  guestPhone?: string;
  notes?: string;
  status: BookingStatus;
  /**
   * The language the guest booked in, so a confirmation sent hours later still
   * arrives in the language they used.
   */
  locale?: 'en' | 'nl';
  createdAt: string;
  /** The primary table this booking is seated at, if one has been assigned. */
  tableId?: string;
  /**
   * The rest of the run - further tables pushed together with `tableId`
   * because the party did not fit on one. Set when the allocator combined a
   * run (two tables or more), or when staff joined tables by hand. Absent or
   * empty means the booking sits on `tableId` alone.
   */
  joinedTableIds?: string[];
  /**
   * Which specific seats at that table, 0-indexed in the same order the
   * floor plan draws them. Absent means the whole table - every booking
   * `book_table` allocates automatically, and any assigned before staff
   * could pick seats by hand.
   */
  seatIndices?: number[];
  /**
   * What the guest asked for, kept even when nothing was found - `book_table`
   * still records it on a `pending` row that has no `tableId` yet.
   */
  area?: BookingArea;
  /** The reservation reference, `TN-…`, assigned to every booking on creation. */
  refCode?: string;
  /** The cancellation reference, `TN-C-…`, set once the booking is cancelled. */
  cancelCode?: string;
}

/** A shared, staff-visible note for one service day - not tied to any one booking. */
export interface DayNote {
  date: string;
  note: string;
  updatedAt: string;
}

/** One tracked edit to a booking's operational shape - table, seats, status, time, or party size. */
export interface BookingChange {
  id: string;
  changedAt: string;
  /** The staff member's email, or absent for a guest-made change (a self-cancel, the booking form). */
  changedBy?: string;
  changes: Record<string, { old: unknown; new: unknown }>;
}

/** A day, or part of a day, the room is not open to the public. */
export interface Blackout {
  id: string;
  date: string;
  reason: string;
  /** Absent means the whole day is blocked. */
  from?: string;
  to?: string;
}

export interface ServiceWindow {
  /** 0 = Sunday … 6 = Saturday, matching `Date.prototype.getDay`. */
  weekday: number;
  opens: string;
  /** Doors shut. After midnight this reads `00:30`, i.e. the following day. */
  closes: string;
  /** Kitchen's last order - earlier than `closes`; the bar keeps going. */
  lastSeating: string;
}

// ── Shop ─────────────────────────────────────────────────────────────────────

export interface ShopProduct {
  id: string;
  wineId?: string;
  title: string;
  price: number;
  stock: number;
  /** Below this, the reorder mail is drafted. */
  reorderAt: number;
  supplier?: string;
}

export interface CartLine {
  productId: string;
  quantity: number;
}
