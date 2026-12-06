'use client';

import { useEffect, useState } from 'react';
import { getDb } from '@/lib/supabase';

/**
 * Bottle stock (migration 0066).
 *
 * Only the logins `is_inventory_user()` names see any of this - for now just
 * Sacha's. The database enforces it (row-level security and the two stock
 * functions); the screens only hide what would not work anyway.
 */

/** At or below this many bottles a wine shows under Running low. */
export const LOW_STOCK = 2;

export interface StockWine {
  id: string;
  producer: string;
  name: string;
  vintage: number | null;
  country: string | null;
  region: string | null;
  available: boolean;
  on_menu?: boolean;
  /** Wine list section (wine_sections.id); null when not filed. */
  section_id?: string | null;
  /** null: not counted yet. */
  quantity: number | null;
}

export interface Movement {
  id: number;
  wine_id: string | null;
  wine_label: string;
  reason: 'delivery' | 'sale' | 'count' | 'correction';
  change: number;
  quantity_after: number;
  note: string | null;
  source: 'admin' | 'lightspeed';
  created_at: string;
  created_by_name: string | null;
}

export const REASON_LABEL: Record<Movement['reason'], string> = {
  delivery: 'Delivery',
  sale: 'Sold',
  count: 'Counted',
  correction: 'Correction',
};

export function wineLabel(w: { producer: string; name: string }): string {
  return w.name && w.name !== w.producer ? `${w.producer} - ${w.name}` : w.producer;
}

/** True once we know the signed-in login may see stock. False until then, and on any error. */
export function useInventoryUser(): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    let live = true;
    getDb()
      .rpc('is_inventory_user')
      .then(
        ({ data }) => live && setOk(data === true),
        () => undefined,
      );
    return () => {
      live = false;
    };
  }, []);
  return ok;
}

/** Every wine with its stock (null when not counted). */
export async function loadStockWines(): Promise<{ wines: StockWine[]; error: string | null }> {
  const db = getDb();
  const [w, s] = await Promise.all([
    db.from('wines').select('id, producer, name, vintage, country, region, available, on_menu, section_id').order('producer'),
    db.from('wine_stock').select('wine_id, quantity'),
  ]);
  const error = w.error?.message ?? s.error?.message ?? null;
  const counts = new Map(((s.data ?? []) as { wine_id: string; quantity: number }[]).map((r) => [r.wine_id, r.quantity]));
  const wines = ((w.data ?? []) as Omit<StockWine, 'quantity'>[]).map((x) => ({ ...x, quantity: counts.get(x.id) ?? null }));
  return { wines, error };
}

/** Postgres's message, without the noise around it. */
export function stockError(message: string): string {
  return message.replace(/^.*?ERROR:\s*/i, '');
}

export function when(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Brussels',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}
