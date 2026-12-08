/**
 * Barcodes on bottles and bar drinks (migration 0067).
 *
 * Kept on `wines.barcodes` and `drinks.barcodes` as lists: a code can come
 * twice (two vintages of one wine share it), and a wine can carry two codes
 * (a new label, another supplier). The camera part is in
 * components/BarcodeScanner.tsx; this file is the plain logic around it.
 */

/** The formats a bottle or a can carries; QR for a supplier's own SKU labels. */
export const BARCODE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code'] as const;

/** Longest code set_barcode() (0067) keeps. */
export const MAX_CODE = 64;

/**
 * Same cleaning as set_barcode() in 0067: spaces and dashes typed by hand go.
 *
 * QR codes on wine labels (the EU e-label, a producer's page) are usually web
 * addresses, often longer than the 64 characters a code may have. Those are
 * kept as `qr:` plus a fixed 16-character fingerprint of the address, so the
 * same QR code always gives the same short code (Sacha, 2026-12-08).
 */
export function cleanBarcode(raw: string): string {
  const code = raw.replace(/[\s-]+/g, '');
  return code.length > MAX_CODE ? `qr:${fingerprint(code)}` : code;
}

/** FNV-1a, 64-bit, as 16 hex characters: tiny, stable, no async crypto needed. */
function fingerprint(text: string): string {
  let h = 0xcbf29ce484222325n;
  const bytes = new TextEncoder().encode(text);
  for (const b of bytes) {
    h ^= BigInt(b);
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, '0');
}

/** UPC-A read as EAN-13 has a leading 0; treat both spellings as one code. */
export function sameBarcode(a: string, b: string): boolean {
  if (a === b) return true;
  if (/^\d{12,13}$/.test(a) && /^\d{12,13}$/.test(b)) return a.padStart(13, '0') === b.padStart(13, '0');
  return false;
}

export function hasBarcode(list: readonly string[] | null | undefined, code: string): boolean {
  return (list ?? []).some((c) => sameBarcode(c, code));
}

/** What a scanned code points at. */
export interface BarcodeHit {
  kind: 'wine' | 'drink';
  id: string;
  label: string;
}

interface WineLike {
  id: string;
  producer: string;
  name: string;
  vintage?: number | null;
  barcodes?: string[] | null;
}

interface DrinkLike {
  id: string;
  name: string;
  barcodes?: string[] | null;
}

export function wineHitLabel(w: WineLike): string {
  const label = w.name && w.name !== w.producer ? `${w.producer} - ${w.name}` : w.producer;
  return w.vintage ? `${label} ${w.vintage}` : label;
}

/** Every wine and drink carrying the code, wines first. */
export function findBarcode(code: string, wines: readonly WineLike[], drinks: readonly DrinkLike[]): BarcodeHit[] {
  return [
    ...wines.filter((w) => hasBarcode(w.barcodes, code)).map((w) => ({ kind: 'wine' as const, id: w.id, label: wineHitLabel(w) })),
    ...drinks.filter((d) => hasBarcode(d.barcodes, code)).map((d) => ({ kind: 'drink' as const, id: d.id, label: d.name })),
  ];
}

/**
 * Decides when a code seen by the camera counts as a new scan.
 *
 * The camera reads the same bottle many times a second, so in counting mode a
 * code counts again only after it has been out of sight for `gapMs`: take the
 * bottle away, bring the next one. A code is also only taken once it has been
 * read twice in a row, which drops the odd misread of a blurry frame.
 */
export class ScanGate {
  private lastSeen = new Map<string, number>();
  private pending: { code: string; at: number } | null = null;

  constructor(
    private readonly gapMs = 900,
    private readonly confirmMs = 600,
  ) {}

  /** Feed every read; returns the code when it should count, null otherwise. */
  see(code: string, now: number): string | null {
    const before = this.lastSeen.get(code);
    this.lastSeen.set(code, now);
    // Still in front of the camera since it last counted: not a new bottle.
    if (before !== undefined && now - before < this.gapMs && this.pending?.code !== code) return null;
    if (this.pending && this.pending.code === code && now - this.pending.at <= this.confirmMs) {
      this.pending = null;
      return code;
    }
    this.pending = { code, at: now };
    return null;
  }

  /** Lets the same code count again straight away (after a pause, say). */
  reset(): void {
    this.lastSeen.clear();
    this.pending = null;
  }
}
