'use client';

import type { SupabaseClient } from '@supabase/supabase-js';
import { createTanninClient } from '@tannin/supabase';
import { SUPABASE_ANON_KEY } from '@/lib/supabase-keys';
import { revalidateHomepage } from '@/lib/actions/social';

/**
 * One client for the whole admin, created on first use.
 *
 * Deliberately lazy: building it at module scope runs during the production
 * build, where the env vars are absent, and the whole export fails. Nothing in
 * here is needed until a user actually interacts.
 *
 * Everything runs in the browser against the anon key, which is safe by design
 * - the row-level security in the migrations rejects every write unless the
 * signed-in user has a row in `staff`. The gate is Postgres, not this file.
 */
let client: SupabaseClient | null = null;

/**
 * Tables shown on the public website: wine list, bar list, food menu, opening hours.
 * A save to any of them tells the website to refresh, so the change shows at
 * once instead of after the website's 3 minute list cache (Sacha asked
 * 2026-12-10). Stock moves and counts go through database functions (rpc),
 * not these tables, so selling or scanning bottles never triggers a refresh.
 */
const WEBSITE_TABLES = new Set([
  'wines',
  'wine_sections',
  'drinks',
  'drink_sections',
  'menu_items',
  'menu_sections',
  // Opening hours and Closures (Admin > Closures): the Visit page and the
  // search-result hours on every page (Sacha, 2026-12-17: changes did not show).
  'service_windows',
  'hours_exceptions',
  // CE-LLAR's own hours and closures (0073), on the CE-LLAR page.
  'shop_hours',
  'shop_hours_exceptions',
]);

/**
 * Database functions that change what the website shows, and the table they
 * change. reorder_wines (0072) and reorder_drinks (0074) save the wine list
 * and bar list order in one go.
 */
const WEBSITE_RPCS = new Map([
  ['reorder_wines', 'wines'],
  ['reorder_drinks', 'drinks'],
]);

/** Wait this long after the last save, so a reorder or a burst of edits sends one refresh. */
const REFRESH_DELAY_MS = 1500;
let refreshTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleWebsiteRefresh(): void {
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    void revalidateHomepage().catch(() => {});
  }, REFRESH_DELAY_MS);
}

/** The table a PostgREST write goes to (or a website function changes), or null for reads, other rpc calls and other hosts. */
export function websiteTableWritten(input: RequestInfo | URL, method: string): string | null {
  if (method === 'GET' || method === 'HEAD') return null;
  let path: string;
  try {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    path = new URL(raw).pathname;
  } catch {
    return null;
  }
  const rpc = /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(path);
  if (rpc) return WEBSITE_RPCS.get(rpc[1]) ?? null;
  const match = /^\/rest\/v1\/([a-z_]+)$/.exec(path);
  return match && WEBSITE_TABLES.has(match[1]) ? match[1] : null;
}

const watchingFetch: typeof fetch = async (input, init) => {
  const res = await fetch(input, init);
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  if (res.ok && websiteTableWritten(input, method)) scheduleWebsiteRefresh();
  return res;
};

export function getDb(): SupabaseClient {
  if (!client) {
    client = createTanninClient({
      url: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
      anonKey: SUPABASE_ANON_KEY,
      fetch: watchingFetch,
    });
  }
  return client;
}
