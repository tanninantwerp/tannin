'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { LAST_CALL_KITCHEN } from '@tannin/core';
import { fetchAllEvents, fetchHoursExceptions, fetchServiceWindowRows } from '@tannin/supabase';
import type { HoursException, ServiceWindowRow } from '@tannin/supabase';
import { getDb } from '@/lib/supabase';
import { BAND_END, BAND_START, bandMinutes, comingUp, todayBand } from '@/lib/today';
import { fetchNewVoucherCount } from '@/lib/vouchersSeen';

/**
 * The new home (Sacha, 2026-12-23): today's hours as one band, the screens
 * with live counts, then what needs a look. Each part loads on its own and
 * stays quiet when it can't (a login without that permission reads nothing).
 */

type Counts = {
  wine?: { on: number; last: number; sold: number; lastNames: string[] };
  bar?: { on: number; sold: number; soldNames: string[] };
  food?: { on: number; sold: number; soldNames: string[] };
  vouchers?: { active: number; open: number; fresh: number };
};

export interface DashTile {
  href: string;
  label: string;
  icon: string;
}

function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () => setNow(new Date());
    const id = window.setInterval(tick, 60_000);
    const onVisible = () => document.visibilityState === 'visible' && tick();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return now;
}

async function loadCounts(): Promise<Counts> {
  const db = getDb();
  const [wines, drinks, dishes, vouchers, fresh] = await Promise.all([
    db.from('wines').select('producer, name, on_menu, available, last_bottle'),
    db.from('drinks').select('name, on_menu, sold_out'),
    db.from('menu_items').select('name, on_menu, sold_out'),
    db.from('gift_vouchers').select('balance_cents, status').eq('status', 'active'),
    fetchNewVoucherCount(db).catch(() => 0),
  ]);
  const out: Counts = {};
  if (!wines.error && wines.data) {
    const on = wines.data.filter((w) => w.on_menu !== false);
    const last = on.filter((w) => w.available !== false && w.last_bottle);
    out.wine = {
      on: on.length,
      last: last.length,
      sold: on.filter((w) => w.available === false).length,
      lastNames: last.map((w) => `${w.producer} ${w.name}`.trim()),
    };
  }
  if (!drinks.error && drinks.data) {
    const on = drinks.data.filter((d) => d.on_menu !== false);
    const sold = on.filter((d) => d.sold_out);
    out.bar = { on: on.length, sold: sold.length, soldNames: sold.map((d) => d.name as string) };
  }
  if (!dishes.error && dishes.data) {
    const on = dishes.data.filter((d) => d.on_menu !== false);
    const sold = on.filter((d) => d.sold_out);
    out.food = { on: on.length, sold: sold.length, soldNames: [...new Set(sold.map((d) => d.name as string))] };
  }
  if (!vouchers.error && vouchers.data) {
    out.vouchers = {
      active: vouchers.data.filter((v) => (v.balance_cents as number) > 0).length,
      open: vouchers.data.reduce((sum, v) => sum + Math.max(0, v.balance_cents as number), 0),
      fresh,
    };
  }
  return out;
}

const euro0 = (cents: number) => `€${Math.round(cents / 100).toLocaleString('nl-BE')}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pct = (m: number) => `${(100 * (Math.min(Math.max(m, BAND_START), BAND_END) - BAND_START)) / (BAND_END - BAND_START)}%`;

export function Dashboard({ tiles, small, canHours }: { tiles: DashTile[]; small: DashTile[]; canHours: boolean }) {
  const now = useNow();
  const [windows, setWindows] = useState<ServiceWindowRow[] | null>(null);
  const [exceptions, setExceptions] = useState<HoursException[]>([]);
  const [event, setEvent] = useState<{ title: string; when: string } | null>(null);
  const [counts, setCounts] = useState<Counts>({});

  useEffect(() => {
    const db = getDb();
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Brussels' });
    fetchServiceWindowRows(db).then(setWindows, () => setWindows([]));
    fetchHoursExceptions(db, today).then(setExceptions, () => undefined);
    fetchAllEvents(db).then(
      (all) => {
        const next = all
          .filter((e) => e.published !== false && e.startsOn && (e.endsOn ?? e.startsOn) >= today)
          .sort((a, b) => (a.startsOn ?? '').localeCompare(b.startsOn ?? ''))[0];
        if (next?.startsOn) {
          const when = new Date(`${next.startsOn}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
          setEvent({ title: next.title, when });
        }
      },
      () => undefined,
    );
    const refresh = () => void loadCounts().then(setCounts, () => undefined);
    refresh();
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  const band = windows ? todayBand(windows, exceptions, LAST_CALL_KITCHEN, now) : null;
  const ahead = band ? comingUp(exceptions, band.date) : [];
  const clock = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Brussels' });

  const meter = (parts: [number, string][]) => {
    const total = parts.reduce((s, [n]) => s + n, 0);
    if (!total) return null;
    return (
      <span className="dash-meter" aria-hidden="true">
        {parts.filter(([n]) => n > 0).map(([n, c]) => (
          <i key={c} style={{ flexGrow: n, background: `var(${c})` }} />
        ))}
      </span>
    );
  };

  const tileInfo = (href: string): { sub?: string; meter?: React.ReactNode; badge?: string } => {
    const c = counts;
    if (href === '/wine' && c.wine)
      return {
        sub: `${c.wine.on} on the list${c.wine.last ? `, ${plural(c.wine.last, 'last bottle')}` : ''}${c.wine.sold ? `, ${c.wine.sold} sold out` : ''}`,
        meter: meter([[c.wine.on - c.wine.last - c.wine.sold, '--st-on'], [c.wine.last, '--st-last'], [c.wine.sold, '--st-sold']]),
      };
    if (href === '/bar' && c.bar)
      return { sub: `${c.bar.on} on the list${c.bar.sold ? `, ${c.bar.sold} sold out` : ''}`, meter: meter([[c.bar.on - c.bar.sold, '--st-on'], [c.bar.sold, '--st-sold']]) };
    if (href === '/food' && c.food)
      return { sub: `${c.food.on} dishes${c.food.sold ? `, ${c.food.sold} sold out` : ''}`, meter: meter([[c.food.on - c.food.sold, '--st-on'], [c.food.sold, '--st-sold']]) };
    if (href === '/vouchers' && c.vouchers)
      return { sub: `${c.vouchers.active} active, ${euro0(c.vouchers.open)} to spend`, badge: c.vouchers.fresh ? `${c.vouchers.fresh} new` : undefined };
    return {};
  };

  const needs: { tone: 'sold' | 'last' | 'new'; title: string; sub: string; href: string; act: string }[] = [];
  const allowedHref = new Set(tiles.map((t) => t.href));
  if (counts.food?.sold && allowedHref.has('/food'))
    needs.push({ tone: 'sold', title: `${plural(counts.food.sold, 'dish', 'dishes')} sold out`, sub: counts.food.soldNames.slice(0, 3).join(', '), href: '/food', act: 'Open Food' });
  if (counts.bar?.sold && allowedHref.has('/bar'))
    needs.push({ tone: 'sold', title: `${plural(counts.bar.sold, 'drink')} sold out`, sub: counts.bar.soldNames.slice(0, 3).join(', '), href: '/bar', act: 'Open Bar' });
  if (counts.wine?.last && allowedHref.has('/wine'))
    needs.push({ tone: 'last', title: `${plural(counts.wine.last, 'wine')} on the last bottle`, sub: counts.wine.lastNames.slice(0, 3).join(', '), href: '/wine?status=last', act: 'See them' });
  if (counts.vouchers?.fresh && allowedHref.has('/vouchers'))
    needs.push({ tone: 'new', title: `${plural(counts.vouchers.fresh, 'new voucher')}`, sub: 'Sold since you last opened Vouchers', href: '/vouchers', act: 'Open' });

  return (
    <>
      <section className="dash-day" aria-label="Today">
        <h1 className="dash-date">{band?.title ?? now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Brussels' })}</h1>
        {band && (
          <p className="dash-state">
            <span className={`dash-dot ${band.open ? 'is-open' : ''}`} aria-hidden="true" />
            {band.line}
          </p>
        )}
        {band && (
          <div className="dash-band" role="img" aria-label={band.closed ? 'Closed today' : `Open ${band.opens} to ${band.closes}`}>
            <div className="dash-track">
              {!band.closed && band.opens && band.closes && (
                <>
                  <span
                    className="dash-seg is-kitchen"
                    style={{ left: pct(bandMinutes(band.opens)), right: `calc(100% - ${pct(bandMinutes(band.kitchenUntil ?? band.opens))})` }}
                  >
                    {band.kitchenUntil && `Kitchen ${band.opens}`}
                  </span>
                  <span
                    className="dash-seg is-after"
                    style={{ left: pct(bandMinutes(band.kitchenUntil ?? band.opens)), right: `calc(100% - ${pct(bandMinutes(band.closes))})` }}
                  >
                    Afterhours {band.kitchenUntil ?? band.opens}
                  </span>
                </>
              )}
              {band.closed && <span className="dash-closed">Closed{band.note ? `: ${band.note}` : ''}</span>}
            </div>
            {band.now >= BAND_START && band.now <= BAND_END && (
              <span className="dash-now" style={{ left: pct(band.now) }}>
                <b>{clock}</b>
              </span>
            )}
            <div className="dash-hours" aria-hidden="true">
              <span>14:00</span>
              <span>17:00</span>
              <span>20:00</span>
              <span>23:00</span>
              <span>02:00</span>
            </div>
          </div>
        )}
        {(ahead.length > 0 || event) && (
          <div className="dash-ahead">
            {ahead.slice(0, 3).map((a) =>
              canHours ? (
                <Link key={a.date} href="/hours" className={`dash-pill ${a.closed ? 'is-warn' : ''}`}>
                  {a.text}
                </Link>
              ) : (
                <span key={a.date} className={`dash-pill ${a.closed ? 'is-warn' : ''}`}>
                  {a.text}
                </span>
              ),
            )}
            {event && (
              <span className="dash-pill">
                <b>{event.title}</b>, {event.when}
              </span>
            )}
          </div>
        )}
      </section>

      <div className="dash-cols">
        {tiles.length > 0 && (
          <section aria-labelledby="dash-go">
            <h2 id="dash-go" className="dash-h">
              Go to
            </h2>
            <nav className="dash-tiles">
              {tiles.map((t) => {
                const info = tileInfo(t.href);
                return (
                  <Link key={t.href} href={t.href} className="dash-tile">
                    {info.badge && <span className="dash-badge">{info.badge}</span>}
                    <span className="dash-ic" aria-hidden="true">
                      {t.icon}
                    </span>
                    <span>
                      <span className="dash-name">{t.label}</span>
                      {info.meter}
                      {info.sub && <span className="dash-sub">{info.sub}</span>}
                    </span>
                  </Link>
                );
              })}
            </nav>
            {small.length > 0 && (
              <nav className="dash-small">
                {small.map((t) => (
                  <Link key={t.href} href={t.href} className="dash-sm">
                    <span aria-hidden="true">{t.icon}</span> {t.label}
                  </Link>
                ))}
              </nav>
            )}
          </section>
        )}

        {needs.length > 0 && (
          <section aria-labelledby="dash-needs">
            <h2 id="dash-needs" className="dash-h">
              Needs a look <small>{plural(needs.length, 'thing')}</small>
            </h2>
            <div className="dash-needs">
              {needs.map((n) => (
                <div key={n.title} className={`dash-need is-${n.tone}`}>
                  <i aria-hidden="true" />
                  <div>
                    <div className="dash-need-t">{n.title}</div>
                    {n.sub && <div className="dash-need-s">{n.sub}</div>}
                  </div>
                  <Link href={n.href} className="dash-act">
                    {n.act}
                  </Link>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </>
  );
}
