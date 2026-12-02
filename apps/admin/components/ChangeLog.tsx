'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getDb } from '@/lib/supabase';
import { displayIdentity } from '@/lib/identity';

/**
 * Every change made anywhere on the site and in the admin, newest first.
 *
 * The rows are written by database triggers (migration 0057), not by this
 * screen, so nothing can be changed without showing up here. Only the logins
 * named in `is_log_viewer()` can read them: row-level security returns nothing
 * to anyone else, whatever this page does.
 */

type Entry = {
  id: number;
  at: string;
  actor: string;
  actor_kind: 'staff' | 'server' | 'website' | 'database';
  table_name: string;
  record_id: string | null;
  label: string | null;
  action: 'insert' | 'update' | 'delete' | 'pin';
  changes: Record<string, unknown>;
  hidden_at: string | null;
};

/** The database's table names, in the words the admin uses for them. */
const PLACES: Record<string, string> = {
  menu_items: 'Food',
  menu_sections: 'Food sections',
  drinks: 'Bar',
  drink_sections: 'Bar sections',
  wines: 'Wine',
  events: 'Events',
  social_posts: 'Social',
  site_texts: 'Texts',
  pages: 'Pages',
  staff: 'People',
  'auth.users': 'PIN',
  gift_vouchers: 'Vouchers',
  gift_voucher_redemptions: 'Voucher redemptions',
  hours_exceptions: 'Closures',
  area_closures: 'Closures (areas)',
  blackouts: 'Blackouts',
  bookings: 'Bookings',
  booking_changes: 'Booking changes',
  booking_settings: 'Booking settings',
  service_windows: 'Opening hours',
  dining_tables: 'Tables',
  table_day_overrides: 'Tables (day)',
  day_notes: 'Day notes',
  app_settings: 'Settings',
  order_items: 'Order',
  order_list_items: 'Order list',
  order_suppliers: 'Order suppliers',
  order_history: 'Order history',
  products: 'Products',
};

const ACTIONS: Record<Entry['action'], string> = {
  insert: 'Added',
  update: 'Changed',
  delete: 'Deleted',
  pin: 'PIN changed',
};

const WHEN = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Brussels',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const PAGE = 100;

function place(table: string) {
  return PLACES[table] ?? table;
}

function who(e: Entry) {
  if (e.actor_kind === 'website') return 'Website visitor';
  // PIN changes are written by Supabase Auth, which cannot say who asked.
  if (e.actor_kind === 'database' && e.actor === 'auth') return 'Login system';
  if (e.actor_kind === 'database') return `Database (${e.actor})`;
  if (e.actor === 'server') return 'Server';
  const name = displayIdentity(e.actor);
  return e.actor_kind === 'server' ? `${name} (via server)` : name;
}

/** A value as one readable line: long texts and objects are shortened. */
function show(v: unknown): string {
  if (v === null || v === undefined || v === '') return '(empty)';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > 300 ? `${s.slice(0, 300)}…` : s;
}

function Changes({ e }: { e: Entry }) {
  if (e.action === 'pin') return null;
  const entries = Object.entries(e.changes ?? {});
  if (!entries.length) return null;

  if (e.action === 'update') {
    return (
      <ul className="mt-2 flex flex-col gap-1 text-[var(--fs-label)]">
        {entries.map(([field, pair]) => {
          const [before, after] = Array.isArray(pair) ? pair : [undefined, pair];
          return (
            <li key={field} className="break-words">
              <span className="font-medium">{field}</span>:{' '}
              <span className="text-[var(--text-muted)] line-through">{show(before)}</span>
              {' → '}
              <span>{show(after)}</span>
            </li>
          );
        })}
      </ul>
    );
  }

  // Added or deleted: the whole row, folded away.
  return (
    <details className="mt-2 text-[var(--fs-label)]">
      <summary className="cursor-pointer text-[var(--text-muted)]">All fields</summary>
      <ul className="mt-1 flex flex-col gap-1">
        {entries.map(([field, value]) => (
          <li key={field} className="break-words">
            <span className="font-medium">{field}</span>: {show(value)}
          </li>
        ))}
      </ul>
    </details>
  );
}

/**
 * A row that slides left to show Erase (Put back when it is already erased).
 *
 * Swipe far enough and let go: it acts. A short swipe springs back with the
 * button showing, to tap. On a computer the button sits at the row's right.
 */
function SwipeRow({
  children,
  action,
  label,
}: {
  children: React.ReactNode;
  action: () => void;
  label: string;
}) {
  const BUTTON = 96;
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; y: number; base: number; horizontal: boolean | null } | null>(null);
  const width = useRef(0);

  return (
    <li
      className="relative overflow-hidden rounded-[inherit]"
      onTouchStart={(e) => {
        const t = e.touches[0];
        width.current = e.currentTarget.offsetWidth;
        start.current = { x: t.clientX, y: t.clientY, base: dx, horizontal: null };
        setDragging(true);
      }}
      onTouchMove={(e) => {
        const s0 = start.current;
        if (!s0) return;
        const t = e.touches[0];
        const mx = t.clientX - s0.x;
        const my = t.clientY - s0.y;
        // Decide once per gesture: scrolling the list wins over sliding.
        if (s0.horizontal === null && Math.abs(mx) + Math.abs(my) > 8) s0.horizontal = Math.abs(mx) > Math.abs(my);
        if (!s0.horizontal) return;
        setDx(Math.min(0, Math.max(-width.current, s0.base + mx)));
      }}
      onTouchEnd={() => {
        const s0 = start.current;
        start.current = null;
        setDragging(false);
        if (!s0?.horizontal) return;
        if (-dx > width.current * 0.5) {
          setDx(-width.current);
          action();
        } else {
          setDx(-dx > BUTTON / 2 ? -BUTTON : 0);
        }
      }}
    >
      <button
        type="button"
        onClick={action}
        tabIndex={dx ? 0 : -1}
        className="absolute inset-y-0 right-0 flex items-center justify-end bg-[var(--danger)] px-5 text-sm font-medium text-white"
        style={{ width: Math.max(BUTTON, -dx) }}
      >
        {label}
      </button>
      <div
        className="card relative p-4"
        style={{ transform: `translateX(${dx}px)`, transition: dragging ? 'none' : 'transform 0.2s ease' }}
      >
        {children}
        <button
          type="button"
          onClick={action}
          className="absolute right-3 top-3 hidden text-[var(--fs-label)] text-[var(--text-muted)] underline underline-offset-2 md:block"
        >
          {label}
        </button>
      </div>
    </li>
  );
}

export function ChangeLog() {
  const [rows, setRows] = useState<Entry[] | null>(null);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [table, setTable] = useState('');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [showErased, setShowErased] = useState(false);

  const load = useCallback(
    async (before?: number) => {
      setBusy(true);
      setError(null);
      let q = getDb()
        .from('audit_log')
        .select('id, at, actor, actor_kind, table_name, record_id, label, action, changes, hidden_at')
        .order('id', { ascending: false })
        .limit(PAGE);
      if (before) q = q.lt('id', before);
      if (table) q = q.eq('table_name', table);
      q = showErased ? q.not('hidden_at', 'is', null) : q.is('hidden_at', null);
      if (search) {
        const s = search.replace(/[%,()]/g, ' ');
        q = q.or(`actor.ilike.%${s}%,label.ilike.%${s}%,record_id.ilike.%${s}%`);
      }
      const { data, error: err } = await q;
      setBusy(false);
      if (err) {
        setError('Could not read the change log. Has the database update (migration 0057) been run?');
        setRows((r) => r ?? []);
        return;
      }
      const page = (data ?? []) as Entry[];
      setRows((r) => (before && r ? [...r, ...page] : page));
      setMore(page.length === PAGE);
    },
    [table, search, showErased],
  );

  useEffect(() => {
    load();
  }, [load]);

  /**
   * Erase takes the entry off the list; the record stays (0058), so Put back
   * on the "Erased" list undoes it. Off the screen first, so the swipe feels
   * instant; back on it if the database refuses.
   */
  async function toggle(e: Entry) {
    const erase = !e.hidden_at;
    setRows((r) => r?.filter((x) => x.id !== e.id) ?? r);
    const { data: auth } = await getDb().auth.getUser();
    const { error: err } = await getDb()
      .from('audit_log')
      .update(erase ? { hidden_at: new Date().toISOString(), hidden_by: auth.user?.id ?? null } : { hidden_at: null, hidden_by: null })
      .eq('id', e.id);
    if (err) {
      setError('Could not change that entry. Try again.');
      setRows((r) => (r ? [...r, e].sort((a, b) => b.id - a.id) : r));
    }
  }

  return (
    <main className="admin-main">
      <h1 className="page-title">Logs</h1>
      <p className="page-dek">
        Every change made on the website and in the admin: who, where and when (Antwerp time). Newest first.
        Swipe an entry left to erase it from the list; tick Erased to see those and put them back.
      </p>

      <form
        className="mt-6 flex flex-wrap items-center gap-3"
        onSubmit={(ev) => {
          ev.preventDefault();
          setSearch(query.trim());
        }}
      >
        <select
          value={table}
          onChange={(ev) => setTable(ev.target.value)}
          aria-label="Where"
          className="field min-h-11 max-w-56"
        >
          <option value="">Everywhere</option>
          {Object.entries(PLACES)
            .sort((a, b) => a[1].localeCompare(b[1]))
            .map(([t, name]) => (
              <option key={t} value={t}>
                {name}
              </option>
            ))}
        </select>
        <input
          value={query}
          onChange={(ev) => setQuery(ev.target.value)}
          placeholder="Search person or item"
          aria-label="Search the log"
          className="field min-h-11 max-w-72"
        />
        <button type="submit" className="btn btn-quiet min-h-11">
          Search
        </button>
        <label className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={showErased} onChange={(ev) => setShowErased(ev.target.checked)} />
          Erased
        </label>
      </form>

      {error && <p className="mt-4 text-[var(--fs-body)] text-[var(--danger)]">{error}</p>}

      {!rows ? (
        <p className="mt-6 text-sm text-[var(--text-muted)]">One moment…</p>
      ) : rows.length === 0 && !error ? (
        <p className="mt-6 text-sm text-[var(--text-muted)]">{showErased ? 'Nothing erased.' : 'No changes logged yet.'}</p>
      ) : (
        <ol className="mt-6 flex flex-col gap-2">
          {rows.map((e) => (
            <SwipeRow key={e.id} action={() => toggle(e)} label={e.hidden_at ? 'Put back' : 'Erase'}>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 md:pr-16">
                <time dateTime={e.at} className="text-[var(--fs-label)] tabular-nums text-[var(--text-muted)]">
                  {WHEN.format(new Date(e.at))}
                </time>
                <span className="font-medium">{who(e)}</span>
                <span>
                  {ACTIONS[e.action]} in {place(e.table_name)}
                </span>
              </div>
              {(e.label || e.record_id) && (
                <p className="mt-1 break-words text-[var(--fs-body)]">
                  {e.table_name === 'auth.users' && e.label ? displayIdentity(e.label) : e.label ?? `#${e.record_id}`}
                </p>
              )}
              <Changes e={e} />
            </SwipeRow>
          ))}
        </ol>
      )}

      {more && rows && (
        <button
          type="button"
          disabled={busy}
          onClick={() => load(rows[rows.length - 1]?.id)}
          className="btn btn-quiet mt-4 min-h-11"
        >
          {busy ? 'Loading…' : 'Show older'}
        </button>
      )}
    </main>
  );
}
