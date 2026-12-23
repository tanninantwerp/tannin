'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { Session } from '@supabase/supabase-js';
import { isStaff } from '@tannin/supabase';
import { getDb } from '@/lib/supabase';
import { displayIdentity, resolveIdentity } from '@/lib/identity';
import { HUB_KEY } from '@/lib/hub';
import { ThemeSwitch } from './ThemeSwitch';
import { StockHome } from './StockHome';
import { VisitorsCard } from './VisitorsCard';
import { NewVouchersBadge } from './NewVouchersBadge';
import { LookSwitch } from '@/components/LookSwitch';

/** The last username signed in on this device (never the PIN). */
const LAST_USER_KEY = 'tannin-admin-last-user';

export type Permission = 'sold_out' | 'menu' | 'drinks' | 'bookings' | 'tables' | 'people' | 'marketing' | 'vouchers' | 'stock' | 'taste';

type State =
  | { status: 'loading' }
  | { status: 'signed-out' }
  | { status: 'not-staff'; email: string }
  | { status: 'ready'; email: string; permissions: Permission[]; logs: boolean; stock: boolean };

export interface Tile {
  href: string;
  label: string;
  icon: string;
  needs: Permission[] | 'everyone' | 'logs';
}

/**
 * The home screen, as Sacha laid it out (2026-12-04): the four service tiles
 * in one row, then Print and Order, then one Settings button for everything
 * else. Same permissions as the original hub (components/AuthGate.tsx): a
 * tile you cannot use is not shown.
 */
const MAIN_TILES: Tile[] = [
  { href: '/v2/wine', label: 'Wine', icon: '🍷', needs: ['drinks', 'sold_out'] },
  { href: '/v2/bar', label: 'Bar', icon: '🥂', needs: ['drinks', 'sold_out'] },
  { href: '/v2/food', label: 'Food', icon: '🍽', needs: ['menu', 'sold_out'] },
  { href: '/v2/vouchers', label: 'Vouchers', icon: '🎁', needs: ['vouchers'] },
  { href: '/v2/taste', label: 'Taste', icon: '👃', needs: ['taste'] },
];

const MENU_TILES: Tile[] = [
  { href: '/v2/print', label: 'Print menus', icon: '🖨', needs: ['menu', 'drinks'] },
  { href: '/v2/order', label: 'Order', icon: '📦', needs: ['menu', 'drinks'] },
];

/** Behind the Settings button (/v2/settings). */
export const SETTINGS_GROUPS: { title: string; tiles: Tile[] }[] = [
  {
    title: 'Website',
    tiles: [
      { href: '/v2/events', label: 'Events', icon: '📅', needs: ['marketing'] },
      { href: '/v2/social', label: 'Social', icon: '📣', needs: ['marketing'] },
      { href: '/v2/texts', label: 'Texts', icon: '✏️', needs: ['marketing'] },
      { href: '/v2/pages', label: 'Pages', icon: '📄', needs: ['marketing'] },
      { href: '/v2/hours', label: 'Opening hours', icon: '🕒', needs: ['tables'] },
    ],
  },
  {
    title: 'You and the team',
    tiles: [
      { href: '/v2/people', label: 'People', icon: '👥', needs: ['people'] },
      { href: '/v2/logs', label: 'Logs', icon: '🧾', needs: 'logs' },
      { href: '/v2/account', label: 'My PIN', icon: '🔑', needs: 'everyone' },
    ],
  },
];

/** The signed-in answer, kept for the life of the page (never across a reload). */
let lastReady: Extract<State, { status: 'ready' }> | null = null;

export function allowed(tile: Tile, state: Extract<State, { status: 'ready' }>): boolean {
  if (tile.needs === 'everyone') return true;
  if (tile.needs === 'logs') return state.logs;
  return tile.needs.some((p) => state.permissions.includes(p));
}

/** Tap a one-line intro (`.page-dek`) on a reused page to read the rest. */
function useExpandableIntros() {
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.('.v2 .page-dek');
      if (el) el.classList.add('is-open');
    };
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);
}

/**
 * Sign-in, header and home screen for admin v2 (/v2).
 *
 * Same sign-in, permissions and 30-minute idle sign-out as the original
 * AuthGate; only the look changes. Row-level security in the database is
 * still what actually guards every write.
 */
export function V2Gate({
  children,
  variant = 'tab',
  needs,
}: {
  children?: React.ReactNode;
  variant?: 'hub' | 'tab' | 'settings';
  /** Permissions for this page; without one of them the page says so instead. */
  needs?: Permission[];
}) {
  // Moving between screens is a client-side move now, so the last answer is
  // shown at once instead of a blank "One moment…"; it is checked again in
  // the background (audit 2026-12-18).
  const [state, setState] = useState<State>(() => lastReady ?? { status: 'loading' });
  useEffect(() => {
    if (state.status !== 'loading') lastReady = state.status === 'ready' ? state : null;
  }, [state]);
  const [who, setWho] = useState('');
  const [remembered, setRemembered] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useExpandableIntros();

  // On a shared iPad the username stays filled in after the 30-minute
  // sign-out, so staff only tap their PIN again (Sacha, 2026-12-18). Not a
  // secret: the PIN is never stored.
  useEffect(() => {
    try {
      const last = localStorage.getItem(LAST_USER_KEY);
      if (last) {
        setWho(last);
        setRemembered(true);
      }
    } catch {
      /* private mode */
    }
  }, []);

  async function resolve(session: Session | null) {
    if (!session?.user) return setState({ status: 'signed-out' });
    const addr = session.user.email ?? '';
    if (!(await isStaff(getDb()))) return setState({ status: 'not-staff', email: addr });
    const [{ data }, logs, stock] = await Promise.all([
      getDb().from('staff').select('permissions').eq('user_id', session.user.id).maybeSingle(),
      getDb()
        .rpc('is_log_viewer')
        .then(({ data: ok }) => ok === true, () => false),
      // Bottle stock (migration 0066): anyone with the `stock` tick (0068).
      // Before that migration runs the call fails, and stock simply stays hidden.
      getDb()
        .rpc('is_inventory_user')
        .then(({ data: ok }) => ok === true, () => false),
    ]);
    setState({ status: 'ready', email: addr, permissions: (data?.permissions ?? []) as Permission[], logs, stock });
  }

  async function signOut() {
    lastReady = null;
    try {
      sessionStorage.removeItem(HUB_KEY);
    } catch {
      /* private mode */
    }
    await getDb().auth.signOut();
    window.location.href = '/v2';
  }
  const signOutRef = useRef(signOut);
  signOutRef.current = signOut;

  useEffect(() => {
    getDb().auth.getSession().then(({ data }) => resolve(data.session));
    const { data: sub } = getDb().auth.onAuthStateChange((_e, session) => resolve(session));
    return () => sub.subscription.unsubscribe();
  }, []);

  // Print pages and the original screens send "Back" to whichever hub you came from.
  useEffect(() => {
    try {
      sessionStorage.setItem(HUB_KEY, '/v2');
    } catch {
      /* private mode */
    }
  }, []);

  useEffect(() => {
    if (state.status !== 'ready') return;
    const IDLE_MS = 30 * 60 * 1000;
    let timer: ReturnType<typeof setTimeout>;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => signOutRef.current(), IDLE_MS);
    };
    const events = ['pointerdown', 'keydown', 'scroll', 'wheel'] as const;
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    reset();
    return () => {
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [state.status]);

  async function signIn(e?: React.SyntheticEvent) {
    e?.preventDefault();
    if (busy) return;
    setError(null);
    const id = resolveIdentity(who);
    if (!id.ok) return setError(id.reason);
    setBusy(true);
    const { error: err } = await getDb().auth.signInWithPassword({ email: id.address, password });
    setBusy(false);
    if (err) setError('That username and PIN did not match.');
    else {
      try {
        localStorage.setItem(LAST_USER_KEY, who.trim().toLowerCase());
      } catch {
        /* private mode */
      }
    }
    setPassword('');
  }

  if (state.status === 'loading') {
    return <p className="p-8 text-[length:var(--fs-body)] text-[var(--text-muted)]">One moment…</p>;
  }

  if (state.status === 'signed-out') {
    return (
      <main className="flex min-h-svh flex-col px-4 py-4">
        <div className="flex justify-end">
          <ThemeSwitch />
        </div>
        <div className="flex flex-1 items-center justify-center py-6">
          <form
            onSubmit={signIn}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                signIn(e);
              }
            }}
            className="login-card"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo-print.png" alt="Ta-nnin" className="login-logo mx-auto h-20 w-auto" />
            <h1 className="mt-5 text-center text-[1.35rem] font-semibold">Staff sign in</h1>

            <div className="mt-6 flex items-baseline justify-between gap-2">
              <label htmlFor="who" className="label">
                Username
              </label>
              {remembered && who && (
                <button
                  type="button"
                  onClick={() => {
                    setWho('');
                    setRemembered(false);
                    try {
                      localStorage.removeItem(LAST_USER_KEY);
                    } catch {
                      /* private mode */
                    }
                    document.getElementById('who')?.focus();
                  }}
                  className="min-h-11 px-2 text-[length:var(--fs-label)] font-semibold text-[var(--accent)] underline underline-offset-2"
                >
                  Not {who}? Change
                </button>
              )}
            </div>
            <input
              id="who"
              type="text"
              required
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={who}
              onChange={(e) => {
                setWho(e.target.value);
                setRemembered(false);
              }}
              className="field min-h-12"
              placeholder="e.g. tawat"
            />

            <label htmlFor="password" className="label mt-5 text-center">
              PIN
            </label>
            <input
              id="password"
              type="password"
              required
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value.replace(/\D/g, ''))}
              className="sr-only"
            />
            <div
              className="pin-dots"
              aria-hidden="true"
              onClick={() => document.getElementById('password')?.focus()}
            >
              {Array.from({ length: Math.max(6, password.length) }, (_, i) => (
                <span key={i} className={`pin-dot ${i < password.length ? 'is-filled' : ''}`} />
              ))}
            </div>

            <div className="mt-5 grid grid-cols-3 gap-2" role="group" aria-label="PIN keypad">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                <button key={d} type="button" onClick={() => setPassword((p) => p + d)} className="key">
                  {d}
                </button>
              ))}
              <button type="button" onClick={() => setPassword('')} className="key key-quiet">
                Clear
              </button>
              <button type="button" onClick={() => setPassword((p) => p + '0')} className="key">
                0
              </button>
              <button
                type="button"
                onClick={() => setPassword((p) => p.slice(0, -1))}
                aria-label="Delete last digit"
                className="key key-quiet"
              >
                ⌫
              </button>
            </div>

            <button type="submit" disabled={busy} className="btn btn-primary mt-5 min-h-12 w-full text-[1.05rem]">
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
            {error && (
              <p role="alert" className="mt-3 text-center text-[length:var(--fs-body)] text-[var(--danger)]">
                {error}
              </p>
            )}
          </form>
        </div>
      </main>
    );
  }

  if (state.status === 'not-staff') {
    return (
      <main className="mx-auto flex min-h-svh max-w-sm flex-col justify-center px-5">
        <h1 className="text-xl font-semibold">No access</h1>
        <p className="mt-2 text-[length:var(--fs-body)] leading-relaxed text-[var(--text-muted)]">
          You are signed in as {displayIdentity(state.email)}, but that is not on the staff list. Someone with access
          has to add you.
        </p>
        <button onClick={signOut} className="btn btn-quiet mt-6 min-h-11">
          Sign out
        </button>
      </main>
    );
  }

  const ready = state;
  const pageAllowed = !needs || needs.some((p) => ready.permissions.includes(p));

  return (
    <>
      <header className="border-b border-[var(--surface-edge)] bg-[var(--surface)] px-3 py-2 sm:sticky sm:top-0 sm:z-20">
        <div className="mx-auto flex max-w-[56rem] flex-wrap items-center justify-between gap-2">
          <Link href="/v2" className="whitespace-nowrap text-[1.1rem] font-bold tracking-[0.02em]">
            Ta-nnin
          </Link>
          <LookSwitch />
          <div className="order-last flex w-full justify-center sm:order-none sm:w-auto sm:flex-1 sm:justify-end">
            <ThemeSwitch />
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/v2/account"
              title="Change my PIN"
              className="hidden truncate text-[length:var(--fs-label)] text-[var(--text-muted)] underline-offset-2 hover:underline md:inline"
            >
              {displayIdentity(ready.email)}
            </Link>
            <button onClick={signOut} className="btn btn-quiet min-h-11 whitespace-nowrap px-3">
              Sign out
            </button>
          </div>
        </div>
      </header>

      {variant === 'hub' ? (
        <main className="mx-auto max-w-[56rem] px-4 pb-12 pt-5">
          {(['sold_out', 'menu', 'drinks'] as Permission[]).some((p) => ready.permissions.includes(p)) && (
            <form action="/v2/find" className="flex gap-2">
              <input
                type="search"
                name="q"
                placeholder="Find an item: dish, drink or bottle"
                aria-label="Find a dish, drink or bottle"
                className="field min-h-12 flex-1"
              />
              <button type="submit" className="btn btn-primary min-h-12 px-5">
                Find
              </button>
            </form>
          )}
          <TileRow tiles={MAIN_TILES.filter((t) => allowed(t, ready))} big />
          <TileRow tiles={MENU_TILES.filter((t) => allowed(t, ready))} />
          <StockHome manage={ready.stock} />
          <Link href="/v2/settings" className="tile tile-small mt-3 w-full gap-3">
            <span aria-hidden="true">⚙️</span>
            <span className="flex-1">Settings</span>
            <span className="text-[length:var(--fs-label)] font-normal text-[var(--text-muted)]">Website, people, my PIN</span>
          </Link>
          {ready.logs && <VisitorsCard />}
        </main>
      ) : variant === 'settings' ? (
        <>
          <div className="mx-auto max-w-[56rem] px-3 pt-3">
            <Link href="/v2" className="btn btn-quiet inline-flex min-h-11 items-center px-4">
              ← Home
            </Link>
          </div>
          <main className="admin-main">
            <h1 className="page-title">Settings</h1>
            {SETTINGS_GROUPS.map((group) => {
              const tiles = group.tiles.filter((t) => allowed(t, ready));
              if (tiles.length === 0) return null;
              return (
                <section key={group.title} className="mt-6">
                  <h2 className="block-title">{group.title}</h2>
                  <TileRow tiles={tiles} />
                </section>
              );
            })}
          </main>
        </>
      ) : (
        <>
          <div className="mx-auto max-w-[56rem] px-3 pt-3">
            <Link href="/v2" className="btn btn-quiet inline-flex min-h-11 items-center px-4">
              ← Home
            </Link>
          </div>
          {pageAllowed ? (
            children
          ) : (
            <main className="admin-main">
              <p className="text-[length:var(--fs-body)] text-[var(--text-muted)]">
                You don&apos;t have access to this page. Someone with People access can give it to you.
              </p>
            </main>
          )}
        </>
      )}
      <TabBar tiles={MAIN_TILES.filter((t) => allowed(t, ready) && t.href !== '/v2/taste')} />
    </>
  );
}

/**
 * A bar along the bottom on phones and tablets: Home and the service screens
 * one tap apart, without going back Home first (audit 2026-12-18). Hidden on
 * a wide computer screen, where everything fits. Sets --tabbar-h so the Saved
 * toast and the page's last row stay above it.
 */
function TabBar({ tiles }: { tiles: Tile[] }) {
  const path = usePathname() || '/';
  const items = [{ href: '/v2', label: 'Home', icon: '🏠' }, ...tiles.map((t) => ({ href: t.href, label: t.label, icon: t.icon }))];
  if (items.length < 2) return null;
  const isHere = (href: string) => (href === '/v2' ? path === '/v2' : path === href || path.startsWith(`${href}/`));
  // The tab of the screen you are on is left out (Sacha, 2026-12-18): it only
  // takes room, and the page title already says where you are. On phones the
  // row keeps a little room at each side so Vouchers doesn't touch the edge.
  const shown = items.filter((it) => !isHere(it.href));
  return (
    <>
      <style>{`@media (max-width: 1279px) { .v2 { --tabbar-h: 4.25rem; padding-bottom: calc(var(--tabbar-h) + env(safe-area-inset-bottom)); } }`}</style>
      <nav
        aria-label="Screens"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--surface-edge)] bg-[var(--surface)] pb-[env(safe-area-inset-bottom)] xl:hidden print:hidden"
      >
        <ul className="mx-auto flex max-w-[56rem] px-3 sm:px-0">
          {shown.map((it) => (
            <li key={it.href} className="flex-1">
              <Link
                href={it.href}
                className="flex min-h-[4.25rem] flex-col items-center justify-center gap-0.5 text-[length:var(--fs-label)] font-semibold text-[var(--text-muted)]"
              >
                <span aria-hidden="true" className="text-[1.25rem] leading-none">{it.icon}</span>
                {it.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}

const BIG_COLS: Record<number, string> = { 3: 'sm:grid-cols-3', 4: 'sm:grid-cols-4', 5: 'sm:grid-cols-5' };
const SMALL_COLS: Record<number, string> = { 2: 'sm:grid-cols-2', 4: 'sm:grid-cols-4' };

function TileRow({ tiles, big = false }: { tiles: Tile[]; big?: boolean }) {
  if (tiles.length === 0) return null;
  return (
    // As many columns as tiles on a wide screen (up to 5 big, 3 small), so no
    // tile sits alone on a row; on a phone an odd last tile takes the full width.
    <nav
      className={`mt-3 grid grid-cols-2 gap-3 [&>*:last-child:nth-child(odd)]:col-span-2 sm:[&>*:last-child:nth-child(odd)]:col-span-1 ${
        big ? (BIG_COLS[tiles.length] ?? 'sm:grid-cols-4') : (SMALL_COLS[tiles.length] ?? 'sm:grid-cols-3')
      }`}
    >
      {tiles.map((t) => (
        <Link key={t.href} href={t.href} className={`tile ${big ? 'tile-main' : 'tile-small gap-2'}`}>
          <span className={big ? 'tile-icon' : ''} aria-hidden="true">
            {t.icon}
          </span>
          <span>{t.label}</span>
          {t.href === '/v2/vouchers' && <NewVouchersBadge />}
        </Link>
      ))}
    </nav>
  );
}
