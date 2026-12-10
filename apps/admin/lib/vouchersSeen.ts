import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * The new vouchers badge on the home's Vouchers tile (migration 0070).
 *
 * Kept per login in the database, so a login's phone and iPad agree and
 * opening Vouchers clears only your own badge. One small call each way: the
 * count is a single number, never the voucher list, to keep Supabase traffic
 * low.
 *
 * Before 0070 is run the calls fail; the badge then simply stays hidden.
 */

/** The last "seen" write, so a count asked for straight after waits for it. */
let pendingMark: Promise<unknown> = Promise.resolve();

export function markVouchersSeen(db: SupabaseClient): Promise<unknown> {
  pendingMark = Promise.resolve(db.rpc('mark_vouchers_seen')).catch(() => undefined);
  return pendingMark;
}

export async function fetchNewVoucherCount(db: SupabaseClient): Promise<number> {
  await pendingMark;
  try {
    const { data, error } = await db.rpc('new_voucher_count');
    if (error) return 0;
    return badgeCount(data);
  } catch {
    return 0;
  }
}

/** Whatever the call returned, as a whole number of 0 or more. */
export function badgeCount(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** What the badge shows: 1 to 9, then 9+. */
export function badgeLabel(count: number): string {
  return count > 9 ? '9+' : String(count);
}
