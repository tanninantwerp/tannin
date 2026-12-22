import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/**
 * The migrations, run against a real Postgres.
 *
 * This half of the system had no tests at all, which is the wrong way round:
 * `book_table` is the thing that decides whether a stranger gets a table, and
 * it is written in the one language here that no compiler checks. A typo in it
 * is not found by `npm run build` — it is found by a guest, on a Friday.
 *
 * The Postgres is PGlite, which is the real engine compiled to WebAssembly, so
 * this needs no Docker and no server. It is not Supabase: `auth` and the two
 * roles are stubbed below, and row-level security is not exercised because
 * everything here runs as owner. What it does prove is that the migrations
 * apply in order, from nothing, and that the functions behave.
 */

const DIR = join(dirname(fileURLToPath(import.meta.url)), 'migrations');

/** What Supabase supplies and a bare Postgres does not. */
const SUPABASE_STUBS = `
  create schema if not exists auth;
  create table if not exists auth.users (id uuid primary key);
  create or replace function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
  do $$ begin create role anon;          exception when duplicate_object then null; end $$;
  do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
  do $$ begin create role service_role;  exception when duplicate_object then null; end $$;
  do $$ begin create publication supabase_realtime; exception when duplicate_object then null; end $$;
`;

/** Read before anything regenerates it, so the staleness check has a baseline. */
const committedSetup = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'setup.sql'),
  'utf8',
);

let db: PGlite;

/** Far enough ahead to be inside the horizon whenever this happens to run. */
const DAY = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);

interface BookResult {
  ok: boolean;
  status?: string;
  code?: string;
  message?: string;
}

async function book(opts: {
  email?: string;
  client?: string | null;
  name?: string;
  time?: string;
  party?: number;
  note?: string | null;
  area?: string | null;
} = {}): Promise<BookResult> {
  const {
    email = 'marieke@example.com',
    client = null,
    name = 'Marieke De Smet',
    time = '19:30',
    party = 2,
    note = null,
    area = null,
  } = opts;

  try {
    const result = await db.query<{ status: string }>(
      'select * from book_table($1::date, $2::time, $3::int, $4, $5, null, $6, $7, $8, $9)',
      [DAY, time, party, name, email, note, 'en', client, area],
    );
    return { ok: true, status: result.rows[0]?.status };
  } catch (error) {
    const e = error as { code?: string; message: string };
    return { ok: false, code: e.code, message: e.message };
  }
}

/**
 * Runs `fn` as though `auth.uid()` were a real, signed-in staff member.
 *
 * The stub in SUPABASE_STUBS hardcodes `auth.uid()` to null so the rest of
 * this file runs "as owner" — RLS is never exercised here (see the file
 * docstring). `book_table`'s staff/guest branch depends on `is_staff()`,
 * which depends on `auth.uid()`, so exercising that branch needs the stub
 * pointed at a real row for the duration of one test, then put back.
 */
async function asStaff<T>(fn: () => Promise<T>, permissions: string[] = ['bookings', 'tables']): Promise<T> {
  const { rows } = await db.query<{ id: string }>(
    `insert into auth.users (id) values (gen_random_uuid()) returning id`,
  );
  const id = rows[0].id;
  await db.query(`insert into staff (user_id, email, permissions) values ($1, $2, $3)`, [
    id,
    'staff@staff.ta-nnin.be',
    permissions,
  ]);
  await db.exec(`create or replace function auth.uid() returns uuid language sql stable as $$ select '${id}'::uuid $$;`);
  try {
    return await fn();
  } finally {
    await db.exec(`create or replace function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;`);
  }
}

beforeAll(async () => {
  db = await PGlite.create({ extensions: { pgcrypto } });
  await db.exec(SUPABASE_STUBS);

  for (const file of readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort()) {
    // Named in the failure, so a broken migration says which one.
    await db.exec(readFileSync(join(DIR, file), 'utf8')).catch((e: Error) => {
      throw new Error(`${file}: ${e.message}`);
    });
  }
}, 120_000);

beforeEach(async () => {
  /*
   * Staff too: the permission tests count who is left holding 'people', and a
   * row surviving from the previous test makes that count quietly wrong.
   * auth.users cascades into staff, so one delete does both.
   *
   * The guard has to come off to do it — emptying the table is exactly what it
   * exists to prevent, and it fires on the cascade. Off for the teardown only,
   * which is the one moment "leave nobody who can manage people" is the point.
   */
  await db.exec(`
    alter table staff disable trigger staff_guard_last_people;
    delete from booking_throttle; delete from bookings; delete from auth.users;
    delete from area_closures; delete from table_day_overrides; delete from day_notes;
    alter table staff enable trigger staff_guard_last_people;
    -- Back to the seed defaults, so a test that changes pacing or turn times
    -- cannot leak those into the next one (booking_settings is a single row).
    update booking_settings
    set turn_minutes = 105, turn_minutes_large = 105,
        large_party_threshold = 5, buffer_minutes = 0, pace_covers = null;
  `);
});

describe('setup.sql', () => {
  /*
   * The one-paste file somebody actually runs. It is generated, so the risk is
   * not that it is wrong — it is that it is stale, or that pasting it a second
   * time blows up in the face of the person least able to tell whether that
   * matters.
   */
  const SETUP = join(dirname(fileURLToPath(import.meta.url)), 'setup.sql');

  it('matches the migrations it was generated from', () => {
    // Regenerating and diffing, rather than trusting that whoever last touched
    // a migration remembered to re-run the script.
    execFileSync(process.execPath, [join(dirname(SETUP), '../scripts/bundle-setup.mjs')], {
      stdio: 'ignore',
    });
    expect(readFileSync(SETUP, 'utf8')).toBe(committedSetup);
  });

  it('can be pasted twice without complaining', async () => {
    // The whole reason every statement in here is guarded. Somebody who has
    // lost track of what they have run should be able to just run it again.
    const fresh = await PGlite.create({ extensions: { pgcrypto } });
    await fresh.exec(SUPABASE_STUBS);

    const sql = readFileSync(SETUP, 'utf8');
    await fresh.exec(sql);
    await fresh.exec(sql);

    const wines = await fresh.query<{ n: number }>('select count(*)::int as n from wines');
    expect(wines.rows[0].n).toBeGreaterThan(100);

    // Seeded twice, still one of each — the seed truncates before inserting.
    const dupes = await fresh.query<{ n: number }>(
      `select count(*)::int as n from (
         select name, producer from wines group by name, producer having count(*) > 1
       ) d`,
    );
    expect(dupes.rows[0].n).toBe(0);
  }, 120_000);
});

describe('the migrations', () => {
  it('applies every one in order, from nothing', async () => {
    // The work is in beforeAll; reaching here at all is the assertion. Worth
    // its own test so a broken migration reads as a failure rather than as
    // twenty unrelated ones.
    const tables = await db.query<{ n: number }>(
      `select count(*)::int as n from information_schema.tables
       where table_schema = 'public'`,
    );
    expect(tables.rows[0].n).toBeGreaterThan(8);
  });

  it('loads the real table plan, not 0006 placeholders', async () => {
    const placeholders = await db.query<{ n: number }>(
      `select count(*)::int as n from dining_tables where name in ('T1','H1')`,
    );
    expect(placeholders.rows[0].n).toBe(0);
  });

  it('has all 75 covers on the books', async () => {
    // The real, measured floor plan from 0017 — 23 tables, English names.
    // Pinned because it is the number the whole allocator works from: one
    // seat missing here is a guest turned away for no reason.
    const covers = await db.query<{ all: number; bookable: number }>(
      `select sum(seats)::int as all,
              sum(seats) filter (where active)::int as bookable
       from dining_tables`,
    );
    expect(covers.rows[0]).toEqual({ all: 75, bookable: 75 });
  });

  it('seats one person at the smallest table that fits, not a table for two', async () => {
    // Falls out of "smallest table that fits" in book_table's own ordering —
    // a solo guest doesn't consume a two-top while a two-top sits empty.
    //
    // NOTE: 0017 merged the old five one-seat "Barkruk" stools (0010) into a
    // single 3-seat "Terrace — wall counter" row, but that row's own
    // `is_shared` is false — it is an exclusive table like any other, so a
    // solo booking here correctly locks all 3 stools for the turn. The tables
    // that actually carry `is_shared = true` (the Long table, the two street
    // six-tops, Counter Wall) split seat-by-seat instead — see
    // "shares a table between independent parties" below.
    await book({ party: 1 });
    const seated = await db.query<{ name: string; seats: number }>(
      `select t.name, t.seats from bookings b join dining_tables t on t.id = b.table_id`,
    );
    expect(seated.rows[0].name).toBe('Terrace — wall counter');
    expect(seated.rows[0].seats).toBe(3);
  });

  it('has three bookable areas, though the admin only ever switches two', async () => {
    // 'bar' is real for booking and filtering purposes; it just never gets its
    // own open/close button, which is an app-layer decision, not a database one.
    const areas = await db.query<{ area: string }>(
      `select distinct area from dining_tables order by area`,
    );
    expect(areas.rows.map((r) => r.area)).toEqual(['bar', 'inside', 'terrace']);
  });

  it('refuses a fourth area at the database, not just in the dropdown', async () => {
    await expect(
      db.query(`insert into dining_tables (name, seats, area) values ('Patio 1', 2, 'patio')`),
    ).rejects.toThrow(/dining_tables_area_check/);
  });

  it('puts the counter and its wall seating in the bar', async () => {
    const bar = await db.query<{ name: string }>(
      `select name from dining_tables where area = 'bar' order by name`,
    );
    expect(bar.rows.map((r) => r.name)).toEqual(['Counter Bar', 'Counter Wall', 'Window 3']);
  });
});

describe('book_table', () => {
  it('confirms outright when a table fits', async () => {
    expect((await book({ party: 2 })).status).toBe('confirmed');
  });

  it('leaves the long table for people who ask a person', async () => {
    // Sixteen seats with a minimum of ten, and the website stops at eight, so
    // no online booking can ever reach it. This is the test that fails if
    // somebody "helpfully" lowers min_seats.
    const reachable = await db.query<{ n: number }>(
      `select count(*)::int as n from dining_tables
       where active and min_seats <= 8 and seats >= 16`,
    );
    expect(reachable.rows[0].n).toBe(0);
  });

  it('gives a party the smallest table that fits', async () => {
    await book({ party: 2 });
    const taken = await db.query<{ seats: number }>(
      `select t.seats from bookings b join dining_tables t on t.id = b.table_id`,
    );
    expect(taken.rows[0].seats).toBe(2);
  });

  it('only offers a table in the area asked for', async () => {
    await book({ party: 2, area: 'bar' });
    const taken = await db.query<{ area: string }>(
      `select t.area from bookings b join dining_tables t on t.id = b.table_id`,
    );
    expect(taken.rows[0].area).toBe('bar');
  });

  it('falls back to pending rather than a different area, and remembers what was asked for', async () => {
    // Nothing in the bar seats five — the stools hold one each and the high
    // table holds four — so this has to fall to a human, not silently land
    // somewhere else the guest never chose.
    const result = await book({ party: 5, area: 'bar' });
    expect(result.status).toBe('pending');

    const row = await db.query<{ table_id: string | null; requested_area: string }>(
      `select table_id, requested_area from bookings limit 1`,
    );
    expect(row.rows[0].table_id).toBeNull();
    expect(row.rows[0].requested_area).toBe('bar');
  });

  it('remembers the requested area even when a table was found', async () => {
    await book({ party: 2, area: 'terrace' });
    const row = await db.query<{ requested_area: string }>(
      `select requested_area from bookings limit 1`,
    );
    expect(row.rows[0].requested_area).toBe('terrace');
  });

  it('ignores an area nobody offers rather than failing the booking', async () => {
    // Mirrors how an unrecognised `in_lang` is quietly normalised rather than
    // rejected — a stale client sending 'patio' should not be the reason a
    // guest cannot book at all.
    const result = await book({ party: 2, area: 'patio' });
    expect(result.ok).toBe(true);
    const row = await db.query<{ requested_area: string | null }>(
      `select requested_area from bookings limit 1`,
    );
    expect(row.rows[0].requested_area).toBeNull();
  });
});

describe('free_slots with an area', () => {
  it('only counts tables in the requested area', async () => {
    const slots = await db.query<{ slot: string }>(
      `select * from free_slots($1::date, 5, array['19:30']::time[], 'bar')`,
      [DAY],
    );
    // Nothing in the bar seats a party of five.
    expect(slots.rows).toHaveLength(0);
  });

  it('still finds the same slot with no area given', async () => {
    const slots = await db.query<{ slot: string }>(
      `select * from free_slots($1::date, 2, array['19:30']::time[], null)`,
      [DAY],
    );
    expect(slots.rows.map((r) => r.slot)).toContain('19:30:00');
  });
});

describe('a scheduled area closure', () => {
  /** Covers `DAY`, the fixed date every other test in this file books against. */
  async function closeArea(area: string) {
    await db.query(
      `insert into area_closures (area, from_date, to_date, reason) values ($1, $2::date, $2::date, 'test')`,
      [area, DAY],
    );
  }

  it('drops a closed area out of free_slots even with no preference given', async () => {
    await closeArea('terrace');
    const withPreference = await db.query<{ slot: string }>(
      `select * from free_slots($1::date, 2, array['19:30']::time[], 'terrace')`,
      [DAY],
    );
    expect(withPreference.rows).toHaveLength(0);

    // A guest who asked for nothing in particular must not land on the
    // closed area either — the whole point is that it has stopped existing
    // for this date, not just stopped being offered on request.
    const noPreference = await db.query<{ slot: string }>(
      `select * from free_slots($1::date, 2, array['19:30']::time[], null)`,
      [DAY],
    );
    expect(noPreference.rows.map((r) => r.slot)).toContain('19:30:00');
  });

  it('falls back to pending rather than seating a closed area', async () => {
    await closeArea('terrace');
    const result = await book({ party: 2, area: 'terrace' });
    expect(result.status).toBe('pending');
    const row = await db.query<{ table_id: string | null }>(`select table_id from bookings limit 1`);
    expect(row.rows[0].table_id).toBeNull();
  });

  it('leaves other areas bookable', async () => {
    await closeArea('terrace');
    const result = await book({ party: 2, area: 'bar' });
    expect(result.status).toBe('confirmed');
  });

  it('stops applying once reopened', async () => {
    await closeArea('terrace');
    await db.query(`delete from area_closures where area = 'terrace'`);
    const result = await book({ party: 2, area: 'terrace' });
    expect(result.status).toBe('confirmed');
  });
});

describe('the booking throttle', () => {
  /*
   * The rail that exists because the site confirms tables by itself. Without
   * it a script takes the whole diary, and the day's email allowance with it.
   */
  const flood = async (n: number, opts: Parameters<typeof book>[0] = {}) => {
    for (let i = 0; i < n; i++) await book({ email: `flood${i}@example.com`, ...opts });
  };

  it('allows six from one address and refuses the seventh', async () => {
    for (let i = 0; i < 6; i++) expect((await book()).ok).toBe(true);

    const seventh = await book();
    expect(seventh.ok).toBe(false);
    // The code is what the route turns into a 429 rather than a generic
    // failure, so it is part of the contract, not an implementation detail.
    expect(seventh.code).toBe('TN001');
  });

  it('is not fooled by a fresh address each time', async () => {
    await flood(6, { client: 'hash-of-one-ip' });
    expect((await book({ email: 'new@example.com', client: 'hash-of-one-ip' })).code).toBe('TN001');
  });

  it('does not punish everybody else for one flood', async () => {
    await flood(6, { client: 'hash-of-one-ip' });
    expect((await book({ email: 'someone@example.com', client: 'other-ip' })).ok).toBe(true);
  });

  it('still counts by address when no client key is configured', async () => {
    // What running without THROTTLE_SALT looks like: weaker, but not off.
    for (let i = 0; i < 6; i++) await book({ client: null });
    expect((await book({ client: null })).code).toBe('TN001');
    expect((await book({ email: 'different@example.com', client: null })).ok).toBe(true);
  });

  it('treats an address as the same address whatever the capitals', async () => {
    for (let i = 0; i < 6; i++) await book({ email: 'Marieke@Example.com' });
    expect((await book({ email: 'marieke@example.COM' })).code).toBe('TN001');
  });

  it('counts only bookings that happened', async () => {
    await book({ client: 'hash' });
    await book({ client: 'hash', name: '   ' }); // rejected: no name
    const rows = await db.query<{ n: number }>('select count(*)::int as n from booking_throttle');
    expect(rows.rows[0].n).toBe(2); // one address key and one IP key, from the first
  });

  it('forgets an hour later, without anything having to sweep up', async () => {
    await db.exec(`insert into booking_throttle (key, at)
                   select 'email:marieke@example.com', now() - interval '2 hours'
                   from generate_series(1, 20)`);

    expect((await book()).ok).toBe(true);

    // Pruned on the way in, so the table stays the size of the last hour and
    // there is no cron job to forget to set up.
    const left = await db.query<{ n: number }>('select count(*)::int as n from booking_throttle');
    expect(left.rows[0].n).toBe(1);
  });
});

describe('field lengths', () => {
  it('accepts a name at the limit and refuses one character more', async () => {
    expect((await book({ name: 'n'.repeat(80) })).ok).toBe(true);
    expect((await book({ name: 'n'.repeat(81), email: 'other@example.com' })).ok).toBe(false);
  });

  it('accepts a note at the limit and refuses one character more', async () => {
    expect((await book({ note: 'x'.repeat(500) })).ok).toBe(true);
    expect((await book({ note: 'x'.repeat(501), email: 'other@example.com' })).ok).toBe(false);
  });

  it('holds the line at the column too, not only in the function', async () => {
    // `book_table` is not the only way a row can arrive — the admin writes
    // bookings directly. The constraint is what covers that.
    await expect(
      db.exec(`insert into bookings (date, time, party_size, guest_name, guest_email)
               values ('${DAY}', '19:30', 2, '${'z'.repeat(81)}', 'a@example.com')`),
    ).rejects.toThrow(/guest_name_length/);
  });
});

/**
 * Permissions, after 0012 replaced the three roles.
 *
 * The guard is the part worth testing: unticking a box is a quieter way to
 * lock the whole room out than deleting an account, and nothing on screen
 * would warn you before it happened.
 */
describe('permissions', () => {
  async function addStaff(name: string, permissions: string[]) {
    const { rows } = await db.query<{ id: string }>(
      `insert into auth.users (id) values (gen_random_uuid()) returning id`,
    );
    const id = rows[0].id;
    await db.query(`insert into staff (user_id, email, permissions) values ($1, $2, $3)`, [
      id,
      `${name}@staff.ta-nnin.be`,
      permissions,
    ]);
    return id;
  }

  it('has no roles left — not the column, not the type', async () => {
    const col = await db.query(
      `select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'staff' and column_name = 'role'`,
    );
    expect(col.rows).toHaveLength(0);

    const type = await db.query(`select 1 from pg_type where typname = 'staff_role'`);
    expect(type.rows).toHaveLength(0);
  });

  it('refuses a permission that is not one of the six', async () => {
    await expect(addStaff('mallory', ['everything'])).rejects.toThrow(/staff_permissions_check/);
  });

  it('will not let the last person who manages people give it up', async () => {
    await addStaff('sacha', ['people', 'bookings']);
    await expect(
      db.query(`update staff set permissions = array['bookings']`),
    ).rejects.toThrow(/manage people/);
  });

  it('will not let the last one be deleted either', async () => {
    await addStaff('sacha', ['people']);
    await expect(db.query(`delete from staff`)).rejects.toThrow(/manage people/);
  });

  it('allows it once somebody else can manage people', async () => {
    const first = await addStaff('sacha', ['people']);
    await addStaff('tawat', ['people']);
    await db.query(`update staff set permissions = array['bookings'] where user_id = $1`, [first]);

    const left = await db.query<{ n: number }>(
      `select count(*)::int as n from staff where 'people' = any(permissions)`,
    );
    expect(left.rows[0].n).toBe(1);
  });
});

describe('switching somebody off', () => {
  async function addStaff(name: string, permissions: string[], active = true) {
    const { rows } = await db.query<{ id: string }>(
      `insert into auth.users (id) values (gen_random_uuid()) returning id`,
    );
    await db.query(
      `insert into staff (user_id, email, permissions, active) values ($1, $2, $3, $4)`,
      [rows[0].id, `${name}@staff.ta-nnin.be`, permissions, active],
    );
    return rows[0].id;
  }

  it('keeps the row and the login', async () => {
    const id = await addStaff('fred', ['sold_out']);
    await db.query(`update staff set active = false where user_id = $1`, [id]);

    const still = await db.query<{ n: number }>(
      `select count(*)::int as n from staff where user_id = $1`,
      [id],
    );
    expect(still.rows[0].n).toBe(1);
  });

  it('will not let the last person who manages people be switched off', async () => {
    // The same lockout as deleting them, and a much easier tap to make.
    await addStaff('sacha', ['people']);
    await expect(db.query(`update staff set active = false`)).rejects.toThrow(/manage people/);
  });

  it('counts only people who are switched on', async () => {
    await addStaff('sacha', ['people']);
    await addStaff('holiday', ['people'], false);
    // The second holds 'people' but is off, so the first is still the last one.
    await expect(
      db.query(`update staff set active = false where email like 'sacha%'`),
    ).rejects.toThrow(/manage people/);
  });
});

describe('a phone booking taken by staff', () => {
  it('is rejected with no email from a guest', async () => {
    const result = await book({ email: '' });
    expect(result.ok).toBe(false);
  });

  it('is accepted with no email from staff', async () => {
    const result = await asStaff(() => book({ email: '' }));
    expect(result.ok).toBe(true);
    expect(result.status).toBe('confirmed');

    const row = await db.query<{ guest_email: string | null }>(`select guest_email from bookings limit 1`);
    expect(row.rows[0].guest_email).toBeNull();
  });

  it('skips the guest throttle entirely', async () => {
    // The public form's abuse guard is about a stranger hammering the anon
    // key, not a busy phone line — five staff calls back to back should never
    // trip it, where five anonymous ones would (booking-throttle.test.ts
    // covers the guest side of that limit).
    await asStaff(async () => {
      for (let i = 0; i < 6; i++) {
        const result = await book({ email: '', client: null });
        expect(result.ok).toBe(true);
      }
    });
  });
});

describe('a per-day table override', () => {
  async function tableId(name: string): Promise<string> {
    const { rows } = await db.query<{ id: string }>(`select id from dining_tables where name = $1`, [name]);
    return rows[0].id;
  }

  it('bumps a table past its normal capacity for just that date', async () => {
    // Window 3 seats two; nothing seats five there normally.
    const before = await book({ party: 5, area: 'bar' });
    expect(before.status).toBe('pending');

    await db.query(
      `insert into table_day_overrides (date, kind, table_id, seats_delta)
       values ($1::date, 'seats_delta', $2, 3)`,
      [DAY, await tableId('Window 3')],
    );

    const after = await book({ party: 5, area: 'bar' });
    expect(after.status).toBe('confirmed');
    const taken = await db.query<{ name: string }>(
      `select t.name from bookings b join dining_tables t on t.id = b.table_id
       where b.id = (select id from bookings order by created_at desc limit 1)`,
    );
    expect(taken.rows[0].name).toBe('Window 3');
  });

  it('does not touch capacity on a different date', async () => {
    const otherDay = new Date(Date.parse(DAY) + 86_400_000).toISOString().slice(0, 10);
    await db.query(
      `insert into table_day_overrides (date, kind, table_id, seats_delta)
       values ($1::date, 'seats_delta', $2, 3)`,
      [DAY, await tableId('Window 3')],
    );
    const slots = await db.query<{ slot: string }>(
      `select * from free_slots($1::date, 5, array['19:30']::time[], 'bar')`,
      [otherDay],
    );
    expect(slots.rows).toHaveLength(0);
  });

  it('takes a table out of the pool for just that date, and only that date', async () => {
    await db.query(
      `insert into table_day_overrides (date, kind, table_id)
       values ($1::date, 'closed', $2)`,
      [DAY, await tableId('Counter Bar')],
    );

    const closedDay = await db.query<{ n: number }>(
      `select count(*)::int as n from effective_tables_for($1::date) where id = $2`,
      [DAY, await tableId('Counter Bar')],
    );
    expect(closedDay.rows[0].n).toBe(0);

    const otherDay = new Date(Date.parse(DAY) + 86_400_000).toISOString().slice(0, 10);
    const openDay = await db.query<{ n: number }>(
      `select count(*)::int as n from effective_tables_for($1::date) where id = $2`,
      [otherDay, await tableId('Counter Bar')],
    );
    expect(openDay.rows[0].n).toBe(1);
  });

  // book_table caps every party at 8 regardless of caller — a pre-existing
  // limit, not something these overrides change — so a large private-event
  // table still needs a party size within that range to actually be reachable
  // through it. Sized at 5, which nothing already in the bar seats (the
  // biggest real bar tables hold 4), so it is always the unique fit.
  it('lets a one-night ad-hoc table be booked', async () => {
    const { rows } = await db.query<{ id: string }>(
      `insert into table_day_overrides (date, kind, name, seats, min_seats, area)
       values ($1::date, 'adhoc', 'Private event table', 5, 2, 'bar')
       returning id`,
      [DAY],
    );

    const result = await book({ party: 5, area: 'bar' });
    expect(result.status).toBe('confirmed');

    const row = await db.query<{ table_id: string | null; day_override_table_id: string | null }>(
      `select table_id, day_override_table_id from bookings limit 1`,
    );
    expect(row.rows[0].table_id).toBeNull();
    expect(row.rows[0].day_override_table_id).toBe(rows[0].id);
  });

  it('never offers the ad-hoc table on a night it was not added for', async () => {
    await db.query(
      `insert into table_day_overrides (date, kind, name, seats, min_seats, area)
       values ($1::date, 'adhoc', 'Private event table', 5, 2, 'bar')`,
      [DAY],
    );
    const otherDay = new Date(Date.parse(DAY) + 86_400_000).toISOString().slice(0, 10);
    const slots = await db.query<{ slot: string }>(
      `select * from free_slots($1::date, 5, array['19:30']::time[], 'bar')`,
      [otherDay],
    );
    expect(slots.rows).toHaveLength(0);
  });

  it('frees the ad-hoc table once its own booking is cancelled', async () => {
    const { rows } = await db.query<{ id: string }>(
      `insert into table_day_overrides (date, kind, name, seats, min_seats, area)
       values ($1::date, 'adhoc', 'Private event table', 5, 2, 'bar')
       returning id`,
      [DAY],
    );
    const first = await book({ party: 5, area: 'bar' });
    expect(first.status).toBe('confirmed');

    const second = await book({ party: 5, area: 'bar', email: 'second@example.com' });
    // The one adhoc table is taken and the largest real bar table seats four
    // — falls to pending rather than landing somewhere the guest never chose.
    expect(second.status).toBe('pending');

    await db.query(`update bookings set status = 'cancelled' where day_override_table_id = $1`, [rows[0].id]);
    const third = await book({ party: 5, area: 'bar', email: 'third@example.com' });
    expect(third.status).toBe('confirmed');
  });
});

describe('deleting a table', () => {
  /** A throwaway table, never one from the real seed — deleting it must not touch the plan every other test relies on. */
  async function addTempTable(): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `insert into dining_tables (name, seats, min_seats, area, active, position)
       values ('Temp test table', 2, 2, 'inside', true, 999) returning id`,
    );
    return rows[0].id;
  }

  it('goes cleanly when nothing points at it', async () => {
    const id = await addTempTable();
    await expect(db.query(`delete from dining_tables where id = $1`, [id])).resolves.toBeDefined();
  });

  it('takes its seats_delta override with it', async () => {
    const id = await addTempTable();
    await db.query(
      `insert into table_day_overrides (date, kind, table_id, seats_delta) values ($1::date, 'seats_delta', $2, 1)`,
      [DAY, id],
    );
    await db.query(`delete from dining_tables where id = $1`, [id]);
    const left = await db.query<{ n: number }>(`select count(*)::int as n from table_day_overrides where table_id = $1`, [id]);
    expect(left.rows[0].n).toBe(0);
  });

  it('survives on a booking, unassigned rather than the delete being refused', async () => {
    const id = await addTempTable();
    const { rows } = await db.query<{ id: string }>(
      `insert into bookings (date, time, party_size, guest_name, guest_email, status, table_id)
       values ($1::date, '19:30', 2, 'Temp Guest', 'temp@example.com', 'confirmed', $2) returning id`,
      [DAY, id],
    );
    await db.query(`delete from dining_tables where id = $1`, [id]);
    const after = await db.query<{ status: string; table_id: string | null }>(
      `select status, table_id from bookings where id = $1`,
      [rows[0].id],
    );
    expect(after.rows[0].status).toBe('confirmed');
    expect(after.rows[0].table_id).toBeNull();
  });
});

describe('reservation and cancellation codes', () => {
  it('gives every booking a reservation code on creation', async () => {
    await book({ party: 2 });
    const row = await db.query<{ ref_code: string }>(`select ref_code from bookings limit 1`);
    expect(row.rows[0].ref_code).toMatch(/^TN-\d+$/);
  });

  it('mints a cancellation code the moment a booking is cancelled', async () => {
    await book({ party: 2 });
    const before = await db.query<{ cancel_code: string | null }>(
      `select cancel_code from bookings limit 1`,
    );
    expect(before.rows[0].cancel_code).toBeNull();

    await db.query(`update bookings set status = 'cancelled'`);
    const after = await db.query<{ status: string; cancel_code: string | null }>(
      `select status, cancel_code from bookings limit 1`,
    );
    expect(after.rows[0].status).toBe('cancelled');
    expect(after.rows[0].cancel_code).toMatch(/^TN-C-\d+$/);
  });

  it('keeps the first cancellation code if reinstated and cancelled again', async () => {
    // The number a guest was told has to stay the number on the row.
    await book({ party: 2 });
    await db.query(`update bookings set status = 'cancelled'`);
    const first = await db.query<{ cancel_code: string }>(`select cancel_code from bookings limit 1`);
    await db.query(`update bookings set status = 'confirmed'`);
    await db.query(`update bookings set status = 'cancelled'`);
    const again = await db.query<{ cancel_code: string }>(`select cancel_code from bookings limit 1`);
    expect(again.rows[0].cancel_code).toBe(first.rows[0].cancel_code);
  });

  it('hands back the reservation code for a manage token, and nothing else', async () => {
    await book({ party: 2 });
    const row = await db.query<{ manage_token: string; ref_code: string }>(
      `select manage_token, ref_code from bookings limit 1`,
    );
    const fn = await db.query<{ booking_ref_by_token: string }>(
      `select booking_ref_by_token($1::uuid)`,
      [row.rows[0].manage_token],
    );
    expect(fn.rows[0].booking_ref_by_token).toBe(row.rows[0].ref_code);
  });
});

describe('a shared table splits seats between independent parties', () => {
  async function longTableId(): Promise<string> {
    const row = await db.query<{ id: string }>(`select id from dining_tables where name = 'Long table'`);
    return row.rows[0].id;
  }

  it('seats a second, unrelated party at the same shared table instead of going exclusive', async () => {
    // 'inside' has no single non-shared table with 3+ seats, so this only
    // succeeds at all if the Long table is genuinely still open to somebody
    // else once it already holds a booking.
    const a = await book({ party: 3, area: 'inside', email: 'a@example.com' });
    const b = await book({ party: 4, area: 'inside', email: 'b@example.com' });
    expect(a.status).toBe('confirmed');
    expect(b.status).toBe('confirmed');

    const rows = await db.query<{ table_id: string }>(`select table_id from bookings order by created_at`);
    expect(rows.rows).toHaveLength(2);
    const longId = await longTableId();
    expect(rows.rows[0].table_id).toBe(longId);
    expect(rows.rows[1].table_id).toBe(longId);
  });

  it('stops handing out seats once the shared table is full, and does not overshoot', async () => {
    const longId = await longTableId();

    const first = await book({ party: 8, area: 'inside', email: 'a@example.com' });
    const second = await book({ party: 6, area: 'inside', email: 'b@example.com' });
    expect(first.status).toBe('confirmed');
    expect(second.status).toBe('confirmed'); // 8 + 6 = 14, exactly the table's seats.

    // A party of 5 now has somewhere to go — three of the back two-tops
    // combine to seat it — but the full Long table must not be pulled in over
    // its capacity: it still holds exactly its two parties.
    const third = await book({ party: 5, area: 'inside', email: 'c@example.com' });
    expect(third.status).toBe('confirmed');

    const thirdRow = await db.query<{ table_id: string; joined_table_ids: string[] }>(
      `select table_id, joined_table_ids from bookings where guest_email = 'c@example.com'`,
    );
    expect(thirdRow.rows[0].table_id).not.toBe(longId);
    expect(thirdRow.rows[0].joined_table_ids).not.toContain(longId);

    const seated = await db.query<{ id: string }>(
      `select id from bookings where table_id = $1 and status = 'confirmed'`,
      [longId],
    );
    expect(seated.rows).toHaveLength(2);
  });

  it('still requires party size 2+, same as any other table there', async () => {
    // min_seats is 2 on every 'inside' table, Long table included — a party
    // of 1 has never fit there and sharing (or a two-table combo) must not
    // manufacture an exception to that floor.
    const solo = await book({ party: 1, area: 'inside', email: 'solo@example.com' });
    expect(solo.status).toBe('pending');
  });

  it('lets free_slots see the room a shared table still has, not just whether it holds a booking', async () => {
    await book({ party: 3, area: 'inside', email: 'a@example.com' });

    const stillRoom = await db.query<{ slot: string }>(
      `select * from free_slots($1::date, 4, array['19:30'::time], 'inside')`,
      [DAY],
    );
    expect(stillRoom.rows).toHaveLength(1);

    await book({ party: 11, area: 'inside', email: 'b@example.com' }); // 3 + 11 = 14, full.

    const stillFree = await db.query<{ slot: string }>(
      `select * from free_slots($1::date, 2, array['19:30'::time], 'inside')`,
      [DAY],
    );
    // The Long table is now full, but every 'inside' two-top is untouched —
    // a party of 2 has plenty of room, just not there.
    expect(stillFree.rows).toHaveLength(1);
  });
});

describe('joining two smaller tables for a party too big for either', () => {
  async function tableId(name: string): Promise<string> {
    const row = await db.query<{ id: string }>(`select id from dining_tables where name = $1`, [name]);
    return row.rows[0].id;
  }

  /**
   * The 'inside' → 'back' connect_group has four equal two-seat tables, not
   * a single fixed pair — combo_tables_for's tie-break picks whichever pair
   * has the smallest positions, so this reads the seed the same way rather
   * than hardcoding which two names that happens to be.
   */
  async function expectedBackPair(): Promise<[string, string]> {
    const rows = await db.query<{ id: string }>(
      `select id from dining_tables where connect_group = 'back' and area = 'inside' order by position asc limit 2`,
    );
    return [rows.rows[0].id, rows.rows[1].id];
  }

  it('books both tables of a connect_group pair to the one party once nothing single fits', async () => {
    const longId = await tableId('Long table');
    // Fill the Long table so it can no longer take the single-table search —
    // 'inside' otherwise has nothing but 2-seat exclusive tables, so this is
    // the only way to force a party of 4 there past the single-table search.
    await book({ party: 8, area: 'inside', email: 'a@example.com' });
    await book({ party: 6, area: 'inside', email: 'b@example.com' });

    const [expectedA, expectedB] = await expectedBackPair();

    const combo = await book({ party: 4, area: 'inside', email: 'c@example.com' });
    expect(combo.status).toBe('confirmed');

    const row = await db.query<{ table_id: string; joined_table_ids: string[] }>(
      `select table_id, joined_table_ids from bookings where guest_email = 'c@example.com'`,
    );
    const { table_id, joined_table_ids } = row.rows[0];
    expect(table_id).not.toBe(longId);
    expect(joined_table_ids).toHaveLength(1);
    expect([table_id, ...joined_table_ids].sort()).toEqual([expectedA, expectedB].sort());
  });

  it('does not reach for a combo when a single table already fits', async () => {
    // A party of 2 has plenty of single exclusive 'inside' two-tops free —
    // joining two tables for it would waste a table for nothing.
    const result = await book({ party: 2, area: 'inside', email: 'a@example.com' });
    expect(result.status).toBe('confirmed');

    const row = await db.query<{ joined_table_ids: string[] }>(
      `select joined_table_ids from bookings limit 1`,
    );
    expect(row.rows[0].joined_table_ids).toEqual([]);
  });

  it('will not join a shared table into a combo — its spare seats are offered on their own', async () => {
    // The 'street' connect_group mixes an is_shared six-top with three
    // exclusive two-tops. A party that does not fit any single terrace table
    // must only ever be paired across the exclusive members.
    const longId = await tableId('Long table');
    await book({ party: 8, area: 'inside', email: 'a@example.com' });
    await book({ party: 6, area: 'inside', email: 'b@example.com' });
    await book({ party: 4, area: 'inside', email: 'c@example.com' }); // takes the back-group combo

    const combo = await db.query<{ table_id: string; joined_table_ids: string[] }>(
      `select table_id, joined_table_ids from bookings where guest_email = 'c@example.com'`,
    );
    expect(combo.rows[0].table_id).not.toBe(longId);
    expect(combo.rows[0].joined_table_ids).not.toContain(longId);
  });

  it('leaves a combo pair fully booked — neither table has room left for anybody else', async () => {
    await book({ party: 8, area: 'inside', email: 'a@example.com' });
    await book({ party: 6, area: 'inside', email: 'b@example.com' });
    await book({ party: 4, area: 'inside', email: 'c@example.com' });

    const [backA, backB] = await expectedBackPair();
    const room = await db.query<{ ok: boolean }>(
      `select table_has_room($1::uuid, null, 2, false, $2::date, '19:30'::time, 1) as ok
       union all
       select table_has_room($3::uuid, null, 2, false, $2::date, '19:30'::time, 1)`,
      [backA, DAY, backB],
    );
    expect(room.rows.map((r) => r.ok)).toEqual([false, false]);
  });

  it('goes pending when a party is too big for every single table and every combo', async () => {
    await book({ party: 8, area: 'inside', email: 'a@example.com' });
    await book({ party: 6, area: 'inside', email: 'b@example.com' }); // Long table now full.

    // The back group's four two-tops are inside's only combinable run; a party
    // of 8 takes all four, so nothing combinable is left for anyone after.
    const eight = await book({ party: 8, area: 'inside', email: 'c@example.com' });
    expect(eight.status).toBe('confirmed');

    const tooBig = await book({ party: 5, area: 'inside', email: 'd@example.com' });
    expect(tooBig.status).toBe('pending');

    const row = await db.query<{ table_id: string | null; joined_table_ids: string[] }>(
      `select table_id, joined_table_ids from bookings where guest_email = 'd@example.com'`,
    );
    expect(row.rows[0].table_id).toBeNull();
    expect(row.rows[0].joined_table_ids).toEqual([]);
  });

  it('lets free_slots see combo-only availability, not just single-table fits', async () => {
    await book({ party: 8, area: 'inside', email: 'a@example.com' });
    await book({ party: 6, area: 'inside', email: 'b@example.com' }); // Long table full.

    // A party of 8 fits inside now only by combining all four back two-tops.
    const viaCombo = await db.query<{ slot: string }>(
      `select * from free_slots($1::date, 8, array['19:30'::time], 'inside')`,
      [DAY],
    );
    expect(viaCombo.rows).toHaveLength(1);

    // Book that whole run away, and nothing inside can seat a party of 5.
    await book({ party: 8, area: 'inside', email: 'c@example.com' });
    const tooBigForAnything = await db.query<{ slot: string }>(
      `select * from free_slots($1::date, 5, array['19:30'::time], 'inside')`,
      [DAY],
    );
    expect(tooBigForAnything.rows).toHaveLength(0);
  });
});

describe('joining a completely empty shared table into a combo for an oversized party', () => {
  async function tableId(name: string): Promise<string> {
    const row = await db.query<{ id: string }>(`select id from dining_tables where name = $1`, [name]);
    return row.rows[0].id;
  }

  it('combines an empty shared table with a neighbor when nothing exclusive-only reaches the party', async () => {
    // The terrace's only route past 6 seats: its shared street six-top plus
    // one of its joined two-tops. No purely exclusive terrace combo reaches
    // past 4 seats, so this only succeeds if a shared table can be annexed.
    const sixTop = await tableId('Terrace — street 6');
    const result = await book({ party: 8, area: 'terrace', email: 'a@example.com' });
    expect(result.status).toBe('confirmed');

    const row = await db.query<{ table_id: string; joined_table_ids: string[] }>(
      `select table_id, joined_table_ids from bookings where guest_email = 'a@example.com'`,
    );
    const { table_id, joined_table_ids } = row.rows[0];
    expect(joined_table_ids.length).toBeGreaterThan(0);
    expect([table_id, ...joined_table_ids]).toContain(sixTop);
  });

  it('will not annex a shared table that already holds anybody, however small', async () => {
    // A party of 5 is exactly large enough that only the two shared six-tops
    // qualify, and the street one wins on position — landing there without
    // needing anything else pre-booked.
    const first = await book({ party: 5, area: 'terrace', email: 'first@example.com' });
    expect(first.status).toBe('confirmed');
    const sixTop = await tableId('Terrace — street 6');
    const seated = await db.query<{ table_id: string }>(
      `select table_id from bookings where guest_email = 'first@example.com'`,
    );
    expect(seated.rows[0].table_id).toBe(sixTop);

    // It is no longer empty, so a party of 8 must not be handed it as part
    // of a combo, even though 5 + 8 would never have fit anyway.
    const result = await book({ party: 8, area: 'terrace', email: 'second@example.com' });
    expect(result.status).toBe('pending');
  });

  it('leaves the annexed shared table with no room for anybody once the combo is booked', async () => {
    const sixTop = await tableId('Terrace — street 6');
    await book({ party: 8, area: 'terrace', email: 'a@example.com' });

    const room = await db.query<{ ok: boolean }>(
      `select table_has_room($1::uuid, null, 6, true, $2::date, '19:30'::time, 1) as ok`,
      [sixTop, DAY],
    );
    expect(room.rows[0].ok).toBe(false);
  });

  it('prefers an all-exclusive combo over annexing a shared table when both would do', async () => {
    // Nothing in the current floor plan actually ties on total seats between
    // an all-exclusive combo and one that uses a shared table (the only
    // combos reaching a shared table's seats are the six-top pairings at 8;
    // exclusive-only pairs cap at 4) — this checks the tie-break exists and
    // does not accidentally reach for a shared table when smaller,
    // sufficient exclusive combos exist for a party they can serve.
    const combo = await db.query<{ table_ids: string[] }>(
      `select table_ids from combo_tables_for($1::date, '19:30'::time, 4, 'terrace')`,
      [DAY],
    );
    const sixTop = await tableId('Terrace — street 6');
    const frontSix = await tableId('Terrace — front 6');
    expect(combo.rows[0].table_ids).not.toContain(sixTop);
    expect(combo.rows[0].table_ids).not.toContain(frontSix);
  });

  it('does not disturb the inside back-group combo, which has no shared table to annex', async () => {
    await book({ party: 8, area: 'inside', email: 'a@example.com' });
    await book({ party: 6, area: 'inside', email: 'b@example.com' });
    const combo = await book({ party: 4, area: 'inside', email: 'c@example.com' });
    expect(combo.status).toBe('confirmed');

    const longId = await tableId('Long table');
    const row = await db.query<{ table_id: string; joined_table_ids: string[] }>(
      `select table_id, joined_table_ids from bookings where guest_email = 'c@example.com'`,
    );
    expect(row.rows[0].table_id).not.toBe(longId);
    expect(row.rows[0].joined_table_ids).not.toContain(longId);
  });
});

describe('joining more than two tables for one big party', () => {
  async function tableId(name: string): Promise<string> {
    const row = await db.query<{ id: string }>(`select id from dining_tables where name = $1`, [name]);
    return row.rows[0].id;
  }

  it('seats a party of eight across all four back two-tops when nothing smaller fits', async () => {
    // 'inside' past the Long table is four exclusive two-tops in one run —
    // eight only fits by pushing all four together.
    await book({ party: 8, area: 'inside', email: 'a@example.com' });
    await book({ party: 6, area: 'inside', email: 'b@example.com' }); // Long table full.

    const eight = await book({ party: 8, area: 'inside', email: 'c@example.com' });
    expect(eight.status).toBe('confirmed');

    const row = await db.query<{ table_id: string; joined_table_ids: string[] }>(
      `select table_id, joined_table_ids from bookings where guest_email = 'c@example.com'`,
    );
    const run = [row.rows[0].table_id, ...row.rows[0].joined_table_ids].sort();
    const back = await db.query<{ id: string }>(
      `select id from dining_tables where connect_group = 'back' and area = 'inside'`,
    );
    expect(run).toEqual(back.rows.map((r) => r.id).sort());
  });

  it('takes the biggest free pieces first — a six-top plus one two-top for a party of eight', async () => {
    // The terrace street run is a shared six-top and three exclusive two-tops.
    // Eight should come out as 6 + 2, not four twos.
    const result = await book({ party: 8, area: 'terrace', email: 'a@example.com' });
    expect(result.status).toBe('confirmed');

    const sixTop = await tableId('Terrace — street 6');
    const row = await db.query<{ table_id: string; joined_table_ids: string[] }>(
      `select table_id, joined_table_ids from bookings where guest_email = 'a@example.com'`,
    );
    const run = [row.rows[0].table_id, ...row.rows[0].joined_table_ids];
    expect(run).toHaveLength(2);
    expect(run).toContain(sixTop);
  });

  it('never mixes heights in one run', async () => {
    // Whatever run it picks for a party no single terrace table fits, every
    // table in it must share is_high — you cannot push a bar-height table
    // against a low one.
    const combo = await db.query<{ table_ids: string[] }>(
      `select table_ids from combo_tables_for($1::date, '19:30'::time, 8, 'terrace')`,
      [DAY],
    );
    const heights = await db.query<{ is_high: boolean }>(
      `select distinct is_high from dining_tables where id = any($1::uuid[])`,
      [combo.rows[0].table_ids],
    );
    expect(heights.rows).toHaveLength(1);
  });

  it('takes a removed table back out of every run it was part of', async () => {
    // The array has no per-element foreign key; the delete-time trigger stands
    // in for the old ON DELETE SET NULL.
    await book({ party: 8, area: 'inside', email: 'a@example.com' });
    await book({ party: 6, area: 'inside', email: 'b@example.com' });
    await book({ party: 8, area: 'inside', email: 'c@example.com' }); // the four-back run

    const row = await db.query<{ table_id: string; joined_table_ids: string[] }>(
      `select table_id, joined_table_ids from bookings where guest_email = 'c@example.com'`,
    );
    const dropped = row.rows[0].joined_table_ids[0];
    await db.query(`delete from dining_tables where id = $1`, [dropped]);

    const after = await db.query<{ joined_table_ids: string[] }>(
      `select joined_table_ids from bookings where guest_email = 'c@example.com'`,
    );
    expect(after.rows[0].joined_table_ids).not.toContain(dropped);
  });
});

describe('rescheduling an existing booking', () => {
  async function onlyId(): Promise<string> {
    const row = await db.query<{ id: string }>(`select id from bookings limit 1`);
    return row.rows[0].id;
  }

  it('moves a booking to a new time without it blocking itself', async () => {
    // The same 2-top is free at both times; the move must not read the booking's
    // own 19:00 hold as occupying 19:30.
    await book({ party: 2, area: 'inside', time: '19:00' });
    const id = await onlyId();

    await asStaff(async () => {
      const r = await db.query<{ reschedule_booking: string }>(
        `select reschedule_booking($1::uuid, $2::date, '19:30'::time, 2, 'inside')`,
        [id, DAY],
      );
      expect(r.rows[0].reschedule_booking).toBe('confirmed');
    });

    const after = await db.query<{ time: string; status: string; table_id: string | null }>(
      `select time, status, table_id from bookings where id = $1`,
      [id],
    );
    expect(after.rows[0].time).toBe('19:30:00');
    expect(after.rows[0].status).toBe('confirmed');
    expect(after.rows[0].table_id).not.toBeNull();
  });

  it('re-fits a grown party onto the shared long table', async () => {
    await book({ party: 2, area: 'inside' });
    const id = await onlyId();
    const longId = (await db.query<{ id: string }>(`select id from dining_tables where name = 'Long table'`))
      .rows[0].id;

    await asStaff(async () => {
      const r = await db.query<{ reschedule_booking: string }>(
        `select reschedule_booking($1::uuid, $2::date, '19:30'::time, 8, 'inside')`,
        [id, DAY],
      );
      expect(r.rows[0].reschedule_booking).toBe('confirmed');
    });

    const after = await db.query<{ party_size: number; table_id: string }>(
      `select party_size, table_id from bookings where id = $1`,
      [id],
    );
    expect(after.rows[0].party_size).toBe(8);
    expect(after.rows[0].table_id).toBe(longId);
  });

  it('comes back pending and tableless when nothing fits the new shape', async () => {
    await book({ party: 2, area: 'bar' });
    const id = await onlyId();

    await asStaff(async () => {
      const r = await db.query<{ reschedule_booking: string }>(
        `select reschedule_booking($1::uuid, $2::date, '19:30'::time, 8, 'bar')`,
        [id, DAY],
      );
      expect(r.rows[0].reschedule_booking).toBe('pending');
    });

    const after = await db.query<{ status: string; table_id: string | null; joined_table_ids: string[] }>(
      `select status, table_id, joined_table_ids from bookings where id = $1`,
      [id],
    );
    expect(after.rows[0].status).toBe('pending');
    expect(after.rows[0].table_id).toBeNull();
    expect(after.rows[0].joined_table_ids).toEqual([]);
  });

  it('refuses to move a booking that is no longer upcoming', async () => {
    await book({ party: 2, area: 'inside' });
    const id = await onlyId();
    await db.query(`update bookings set status = 'seated' where id = $1`, [id]);

    await asStaff(async () => {
      await expect(
        db.query(`select reschedule_booking($1::uuid, $2::date, '20:00'::time, 2, 'inside')`, [id, DAY]),
      ).rejects.toThrow(/upcoming/);
    });
  });

  it('is staff only', async () => {
    await book({ party: 2, area: 'inside' });
    const id = await onlyId();
    // No asStaff wrapper: auth.uid() is null, so is_staff() is false.
    await expect(
      db.query(`select reschedule_booking($1::uuid, $2::date, '20:00'::time, 2, 'inside')`, [id, DAY]),
    ).rejects.toThrow(/staff only/);
  });
});

describe('assign_booking_seats — the manual reseat path staff use, re-validated server-side', () => {
  async function onlyId(): Promise<string> {
    const row = await db.query<{ id: string }>(`select id from bookings limit 1`);
    return row.rows[0].id;
  }

  async function tableId(name: string): Promise<string> {
    const row = await db.query<{ id: string }>(`select id from dining_tables where name = $1`, [name]);
    return row.rows[0].id;
  }

  it('is staff only', async () => {
    await book({ party: 2, area: 'inside' });
    const id = await onlyId();
    const t = await tableId('Long table');
    await expect(
      db.query(`select assign_booking_seats($1::uuid, $2::uuid)`, [id, t]),
    ).rejects.toThrow(/staff only/);
  });

  it('seats a pending request onto a free table by hand', async () => {
    const pending = await book({ party: 5, area: 'bar' }); // nothing in the bar seats 5
    expect(pending.status).toBe('pending');
    const id = await onlyId();
    const t = await tableId('Counter Bar');

    await asStaff(() => db.query(`select assign_booking_seats($1::uuid, $2::uuid)`, [id, t]));

    const row = await db.query<{ table_id: string }>(`select table_id from bookings where id = $1`, [id]);
    expect(row.rows[0].table_id).toBe(t);
  });

  it('refuses to double-book a table two different staff members confirm onto it at once', async () => {
    const a = await book({ party: 2, area: 'inside', email: 'a@example.com' });
    const b = await book({ party: 2, area: 'inside', email: 'b@example.com' });
    const aId = (await db.query<{ id: string }>(`select id from bookings where guest_email = 'a@example.com'`))
      .rows[0].id;
    const bId = (await db.query<{ id: string }>(`select id from bookings where guest_email = 'b@example.com'`))
      .rows[0].id;
    const t = await tableId('Window 3'); // an exclusive two-top

    await asStaff(() => db.query(`select assign_booking_seats($1::uuid, $2::uuid)`, [aId, t]));
    await asStaff(async () => {
      await expect(
        db.query(`select assign_booking_seats($1::uuid, $2::uuid)`, [bId, t]),
      ).rejects.toThrow(/not free/);
    });
    void a;
    void b;
  });

  it('does not read a booking as blocking the very table it already holds', async () => {
    await book({ party: 2, area: 'inside' });
    const id = await onlyId();
    const t = await tableId('Window 3');
    await asStaff(() => db.query(`select assign_booking_seats($1::uuid, $2::uuid)`, [id, t]));
    // Reassigning it to the same table it is already on must not trip the
    // overlap check against itself.
    await asStaff(() => db.query(`select assign_booking_seats($1::uuid, $2::uuid, $3::int[])`, [id, t, [0, 1]]));
    const row = await db.query<{ table_id: string; seat_indices: number[] }>(
      `select table_id, seat_indices from bookings where id = $1`,
      [id],
    );
    expect(row.rows[0].table_id).toBe(t);
    expect(row.rows[0].seat_indices).toEqual([0, 1]);
  });

  it('refuses a table closed for the night, even though the client sent it', async () => {
    await book({ party: 2, area: 'inside' });
    const id = await onlyId();
    const t = await tableId('Window 3');
    await db.query(
      `insert into table_day_overrides (date, kind, table_id) values ($1::date, 'closed', $2)`,
      [DAY, t],
    );
    await asStaff(async () => {
      await expect(
        db.query(`select assign_booking_seats($1::uuid, $2::uuid)`, [id, t]),
      ).rejects.toThrow(/not available/);
    });
  });

  it('clears the seating when the table id is null', async () => {
    await book({ party: 2, area: 'inside' });
    const id = await onlyId();
    const t = await tableId('Window 3');
    await asStaff(async () => {
      await db.query(`select assign_booking_seats($1::uuid, $2::uuid)`, [id, t]);
      await db.query(`select assign_booking_seats($1::uuid, null)`, [id]);
    });
    const row = await db.query<{ table_id: string | null }>(`select table_id from bookings where id = $1`, [id]);
    expect(row.rows[0].table_id).toBeNull();
  });

  it('only joins a second table when it is entirely free, same as a manual join in the seat picker', async () => {
    const [a, b] = await expectedBackPair();
    // Occupy table b with somebody else first.
    await book({ party: 2, area: 'inside', email: 'other@example.com' });
    const otherId = (await db.query<{ id: string }>(`select id from bookings where guest_email = 'other@example.com'`))
      .rows[0].id;
    await asStaff(() => db.query(`select assign_booking_seats($1::uuid, $2::uuid)`, [otherId, b]));

    await book({ party: 4, area: 'inside', email: 'party@example.com' });
    const partyId = (await db.query<{ id: string }>(`select id from bookings where guest_email = 'party@example.com'`))
      .rows[0].id;

    await asStaff(async () => {
      await expect(
        db.query(`select assign_booking_seats($1::uuid, $2::uuid, null, $3::uuid[])`, [partyId, a, [b]]),
      ).rejects.toThrow(/joined table.*not free/);
    });
  });

  async function expectedBackPair(): Promise<[string, string]> {
    const rows = await db.query<{ id: string }>(
      `select id from dining_tables where connect_group = 'back' and area = 'inside' order by position asc limit 2`,
    );
    return [rows.rows[0].id, rows.rows[1].id];
  }
});

describe('pacing, turn times, and the reset buffer', () => {
  async function setSettings(patch: Record<string, number | null>): Promise<void> {
    const cols = Object.keys(patch);
    const sets = cols.map((c, i) => `${c} = $${i + 1}`).join(', ');
    await db.query(`update booking_settings set ${sets}`, cols.map((c) => patch[c]));
  }

  it('leaves everything unchanged at the default settings', async () => {
    // Two inside parties an hour apart still both fit — the refactor and the
    // new columns must not move the baseline.
    const a = await book({ party: 2, area: 'inside', time: '18:00' });
    const b = await book({ party: 2, area: 'inside', time: '20:00', email: 'b@example.com' });
    expect(a.status).toBe('confirmed');
    expect(b.status).toBe('confirmed');
  });

  it('caps covers arriving in the same 15-minute window once pacing is set', async () => {
    await setSettings({ pace_covers: 6 });
    const first = await book({ party: 4, area: 'inside', time: '19:00', email: 'a@example.com' });
    expect(first.status).toBe('confirmed');
    // 4 + 4 = 8 > 6 in the 19:00–19:15 window: nothing free, however many tables.
    const second = await book({ party: 4, area: 'inside', time: '19:05', email: 'b@example.com' });
    expect(second.status).toBe('pending');
    // A different window is unaffected.
    const later = await book({ party: 4, area: 'inside', time: '19:30', email: 'c@example.com' });
    expect(later.status).toBe('confirmed');
  });

  it('free_slots respects the pacing cap too, so the picker cannot offer a paced-out slot', async () => {
    await setSettings({ pace_covers: 4 });
    await book({ party: 4, area: 'inside', time: '19:00', email: 'a@example.com' });
    const slots = await db.query<{ slot: string }>(
      `select * from free_slots($1::date, 2, array['19:00'::time, '19:45'::time], 'inside')`,
      [DAY],
    );
    // 19:00 is full to the cap; 19:45 is a fresh window.
    expect(slots.rows.map((r) => r.slot)).toEqual(['19:45:00']);
  });

  it('holds a big party longer than a small one once a large turn is set', async () => {
    // Base 105, large 180 from party 5 up. A 6-top at 18:00 blocks its table
    // until 21:00; a 2-top at 20:30 would fit under the 105 turn but not the 180.
    await setSettings({ turn_minutes: 105, turn_minutes_large: 180, large_party_threshold: 5 });
    const big = await book({ party: 6, area: 'inside', time: '18:00', email: 'a@example.com' });
    expect(big.status).toBe('confirmed');
    const bigId = (await db.query<{ table_id: string }>(
      `select table_id from bookings where guest_email = 'a@example.com'`,
    )).rows[0].table_id;

    // A second party forced onto the same table: fill every other inside option
    // is hard, so instead check table_has_room directly for that table.
    const roomAt2030 = await db.query<{ ok: boolean }>(
      `select table_has_room($1::uuid, null, 6, false, $2::date, '20:30'::time, 2) as ok`,
      [bigId, DAY],
    );
    expect(roomAt2030.rows[0].ok).toBe(false); // 18:00 + 180 = 21:00 still overlaps 20:30
    const roomAt2115 = await db.query<{ ok: boolean }>(
      `select table_has_room($1::uuid, null, 6, false, $2::date, '21:15'::time, 2) as ok`,
      [bigId, DAY],
    );
    expect(roomAt2115.rows[0].ok).toBe(true); // past the big turn
  });

  it('keeps a table out of use for the reset buffer after a booking', async () => {
    await setSettings({ turn_minutes: 105, buffer_minutes: 15 });
    const first = await book({ party: 2, area: 'inside', time: '18:00', email: 'a@example.com' });
    const tableId = (await db.query<{ table_id: string }>(
      `select table_id from bookings where guest_email = 'a@example.com'`,
    )).rows[0].table_id;
    expect(first.status).toBe('confirmed');

    // 18:00 + 105 = 19:45; with a 15-minute buffer the table is not free until 20:00.
    const at1945 = await db.query<{ ok: boolean }>(
      `select table_has_room($1::uuid, null, 2, false, $2::date, '19:45'::time, 2) as ok`,
      [tableId, DAY],
    );
    expect(at1945.rows[0].ok).toBe(false);
    const at2000 = await db.query<{ ok: boolean }>(
      `select table_has_room($1::uuid, null, 2, false, $2::date, '20:00'::time, 2) as ok`,
      [tableId, DAY],
    );
    expect(at2000.rows[0].ok).toBe(true);
  });

  it('does not count the booking being moved against its own pacing window', async () => {
    await setSettings({ pace_covers: 4 });
    await book({ party: 4, area: 'inside', time: '19:00', email: 'a@example.com' });
    const id = (await db.query<{ id: string }>(`select id from bookings limit 1`)).rows[0].id;
    // Move it within the same 19:00 window: it must not read its own 4 covers as
    // blocking, or a booking could never be nudged inside its window.
    await asStaff(async () => {
      const r = await db.query<{ reschedule_booking: string }>(
        `select reschedule_booking($1::uuid, $2::date, '19:10'::time, 4, 'inside')`,
        [id, DAY],
      );
      expect(r.rows[0].reschedule_booking).toBe('confirmed');
    });
  });
});

describe('a shared note for the day', () => {
  it('stamps who set it and when, without the caller passing either', async () => {
    await asStaff(async () => {
      await db.query(`insert into day_notes (date, note) values ($1::date, 'Chef running late')`, [DAY]);
    });
    const row = await db.query<{ note: string; updated_by: string | null; updated_at: string }>(
      `select note, updated_by, updated_at from day_notes where date = $1::date`,
      [DAY],
    );
    expect(row.rows[0].note).toBe('Chef running late');
    expect(row.rows[0].updated_by).not.toBeNull();
    expect(row.rows[0].updated_at).not.toBeNull();
  });

  it('restamps updated_at on a later edit', async () => {
    await asStaff(async () => {
      await db.query(`insert into day_notes (date, note) values ($1::date, 'First note')`, [DAY]);
    });
    const first = (
      await db.query<{ updated_at: string }>(`select updated_at from day_notes where date = $1::date`, [DAY])
    ).rows[0].updated_at;

    await asStaff(async () => {
      await db.query(`update day_notes set note = 'Revised note' where date = $1::date`, [DAY]);
    });
    const second = await db.query<{ note: string; updated_at: string }>(
      `select note, updated_at from day_notes where date = $1::date`,
      [DAY],
    );
    expect(second.rows[0].note).toBe('Revised note');
    expect(new Date(second.rows[0].updated_at).getTime()).toBeGreaterThanOrEqual(new Date(first).getTime());
  });
});

describe('booking change history', () => {
  it('logs a status change with the old and new value, attributed to the staff member', async () => {
    await book({ party: 2, area: 'inside', email: 'a@example.com' });
    const id = (await db.query<{ id: string }>(`select id from bookings where guest_email = 'a@example.com'`))
      .rows[0].id;

    await asStaff(async () => {
      await db.query(`update bookings set status = 'seated' where id = $1::uuid`, [id]);
    });

    const rows = await db.query<{
      changed_by: string | null;
      changes: { status: { old: string; new: string } };
    }>(`select changed_by, changes from booking_changes where booking_id = $1::uuid`, [id]);
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0].changed_by).not.toBeNull();
    expect(rows.rows[0].changes.status).toEqual({ old: 'confirmed', new: 'seated' });
  });

  it('does not log a contact-detail-only edit — name, phone, e-mail and notes are not "the room changed"', async () => {
    await book({ party: 2, area: 'inside', email: 'a@example.com' });
    const id = (await db.query<{ id: string }>(`select id from bookings where guest_email = 'a@example.com'`))
      .rows[0].id;

    await asStaff(async () => {
      await db.query(`update bookings set guest_name = 'A Different Name' where id = $1::uuid`, [id]);
    });

    const rows = await db.query(`select 1 from booking_changes where booking_id = $1::uuid`, [id]);
    expect(rows.rows).toHaveLength(0);
  });

  it('logs every field changed in one update as a single row, not one row per field', async () => {
    await book({ party: 2, area: 'inside', email: 'a@example.com' });
    const id = (await db.query<{ id: string }>(`select id from bookings where guest_email = 'a@example.com'`))
      .rows[0].id;

    await asStaff(async () => {
      await db.query(`update bookings set party_size = 4, status = 'seated' where id = $1::uuid`, [id]);
    });

    const rows = await db.query<{ changes: Record<string, unknown> }>(
      `select changes from booking_changes where booking_id = $1::uuid`,
      [id],
    );
    expect(rows.rows).toHaveLength(1);
    expect(Object.keys(rows.rows[0].changes).sort()).toEqual(['party_size', 'status']);
  });

  it('logs a guest-made change with no staff attribution', async () => {
    const result = await book({ party: 2, area: 'inside', email: 'a@example.com' });
    expect(result.status).toBe('confirmed');
    const row = await db.query<{ id: string; manage_token: string }>(
      `select id, manage_token from bookings where guest_email = 'a@example.com'`,
    );
    const { id, manage_token } = row.rows[0];

    await db.query(`select cancel_booking_by_token($1::uuid)`, [manage_token]);

    const changes = await db.query<{ changed_by: string | null; changes: Record<string, unknown> }>(
      `select changed_by, changes from booking_changes where booking_id = $1::uuid`,
      [id],
    );
    expect(changes.rows).toHaveLength(1);
    expect(changes.rows[0].changed_by).toBeNull();
    expect(changes.rows[0].changes.status).toEqual({ old: 'confirmed', new: 'cancelled' });
  });
});

describe('an event Instagram source (0042)', () => {
  /*
   * The source_account check constraint is exactly the kind of thing the
   * TypeScript union cannot enforce at the database — a bad value only fails
   * here, so this is where it is proven.
   */
  it('accepts a known account, and no account', async () => {
    await db.exec(`
      insert into events (slug, title, source_url, source_account) values
        ('ev-tannin', 'A', 'https://www.instagram.com/p/x/', 'tannin'),
        ('ev-cellar', 'B', 'https://www.instagram.com/p/y/', 'cellar'),
        ('ev-none',   'C', null, null);
    `);
    const { rows } = await db.query<{ n: number }>(
      `select count(*)::int as n from events where slug like 'ev-%'`,
    );
    expect(rows[0].n).toBe(3);
  });

  it('refuses an unknown account', async () => {
    await expect(
      db.exec(`insert into events (slug, title, source_account) values ('ev-bad', 'D', 'facebook')`),
    ).rejects.toThrow();
  });
});

describe('gift vouchers (0053)', () => {
  beforeEach(async () => {
    await db.exec(`delete from gift_vouchers;`);
  });

  const VOUCHERS = ['vouchers'];

  /** A paid online voucher, the way the website makes one. */
  async function paidOnline(amount = 5000) {
    const { rows } = await db.query<{ id: string }>(
      `insert into gift_vouchers (amount_cents, balance_cents, source, recipient_name, from_name, buyer_email)
       values ($1, $1, 'online', 'Marieke', 'Jan', 'jan@example.com') returning id`,
      [amount],
    );
    const active = await db.query<{ code: string; status: string; valid_until: string }>(
      `select code, status, valid_until::text from activate_gift_voucher($1, 'pi_123')`,
      [rows[0].id],
    );
    return { id: rows[0].id, ...active.rows[0] };
  }

  async function redeem(code: string, amount: number) {
    return db
      .query<{ balance_cents: number }>(`select balance_cents from redeem_gift_voucher($1, $2, null)`, [code, amount])
      .then((r) => ({ ok: true as const, balance: r.rows[0].balance_cents }))
      .catch((e: { code?: string }) => ({ ok: false as const, code: e.code }));
  }

  it('gives a pending voucher no code until it is paid for', async () => {
    const { rows } = await db.query<{ code: string | null; status: string }>(
      `insert into gift_vouchers (amount_cents, balance_cents, source) values (5000, 5000, 'online') returning code, status`,
    );
    expect(rows[0]).toEqual({ code: null, status: 'pending' });
  });

  it('activates once, with a well-formed code valid for a year', async () => {
    const v = await paidOnline();
    expect(v.status).toBe('active');
    expect(v.code).toMatch(/^\d{5}$/);
    expect(Number(v.code)).toBeGreaterThanOrEqual(10000);

    const days = await db.query<{ n: number }>(`select ($1::date - gift_voucher_today())::int as n`, [v.valid_until]);
    expect(days.rows[0].n).toBeGreaterThanOrEqual(365);

    // The webhook and the thank-you page both activate; the second call must
    // hand back the same code, not mint a new one.
    const again = await db.query<{ code: string }>(`select code from activate_gift_voucher($1, 'pi_123')`, [v.id]);
    expect(again.rows[0].code).toBe(v.code);
  });

  it('spends a voucher over several visits and refuses to overspend', async () => {
    const v = await paidOnline(5000);
    await asStaff(async () => {
      expect(await redeem(v.code, 3000)).toEqual({ ok: true, balance: 2000 });
      // Typed sloppily at the bar, still the same voucher.
      expect(await redeem(v.code.toLowerCase().replace(/-/g, ''), 1500)).toEqual({ ok: true, balance: 500 });
      expect(await redeem(v.code, 600)).toEqual({ ok: false, code: 'TN014' });
      expect(await redeem(v.code, 0)).toEqual({ ok: false, code: 'TN013' });
    }, VOUCHERS);

    const ledger = await db.query<{ n: number; total: number }>(
      `select count(*)::int as n, sum(amount_cents)::int as total from gift_voucher_redemptions where voucher_id = $1`,
      [v.id],
    );
    expect(ledger.rows[0]).toEqual({ n: 2, total: 4500 });
  });

  it('refuses unknown, unpaid, cancelled and expired vouchers', async () => {
    const v = await paidOnline();
    await asStaff(async () => {
      expect(await redeem('22222', 100)).toEqual({ ok: false, code: 'TN010' });

      await db.query(`select void_gift_voucher($1, 'refunded')`, [v.id]);
      expect(await redeem(v.code, 100)).toEqual({ ok: false, code: 'TN011' });
    }, VOUCHERS);

    const old = await paidOnline();
    await db.query(`update gift_vouchers set valid_until = gift_voucher_today() - 1 where id = $1`, [old.id]);
    await asStaff(async () => {
      expect(await redeem(old.code, 100)).toEqual({ ok: false, code: 'TN012' });
    }, VOUCHERS);
  });

  it('is staff with the vouchers permission only', async () => {
    const v = await paidOnline();
    expect(await redeem(v.code, 100)).toEqual({ ok: false, code: '42501' });
    await asStaff(async () => {
      expect(await redeem(v.code, 100)).toEqual({ ok: false, code: '42501' });
    }, ['bookings']);
  });

  it('issues a bar voucher straight to active, attributed to whoever sold it', async () => {
    await asStaff(async () => {
      const { rows } = await db.query<{ status: string; source: string; code: string; issued_by: string | null; balance_cents: number }>(
        `select status, source, code, issued_by, balance_cents from issue_gift_voucher(7500, 'Kat', 'Fred', '')`,
      );
      expect(rows[0].status).toBe('active');
      expect(rows[0].source).toBe('bar');
      expect(rows[0].balance_cents).toBe(7500);
      expect(rows[0].issued_by).not.toBeNull();
      expect(rows[0].code).toMatch(/^\d{5}$/);
    }, VOUCHERS);
  });

  it('refuses a balance above the value or below zero', async () => {
    await expect(
      db.exec(`insert into gift_vouchers (amount_cents, balance_cents, source) values (5000, 6000, 'bar')`),
    ).rejects.toThrow();
    await expect(
      db.exec(`insert into gift_vouchers (amount_cents, balance_cents, source) values (5000, -1, 'bar')`),
    ).rejects.toThrow();
  });

  it('takes vouchers up to 3000 euros and no more (0054)', async () => {
    await db.exec(`insert into gift_vouchers (amount_cents, balance_cents, source) values (300000, 300000, 'online')`);
    await expect(
      db.exec(`insert into gift_vouchers (amount_cents, balance_cents, source) values (300100, 300100, 'online')`),
    ).rejects.toThrow();
  });

  it('accepts the vouchers permission on a staff member', async () => {
    const { rows } = await db.query<{ id: string }>(`insert into auth.users (id) values (gen_random_uuid()) returning id`);
    await db.query(`insert into staff (user_id, email, permissions) values ($1, 'till@staff.ta-nnin.be', $2)`, [
      rows[0].id,
      ['vouchers'],
    ]);
  });
});

describe('site texts and pages (0055)', () => {
  it('keeps a text edit keyed by its message path', async () => {
    await db.exec(`insert into site_texts (key, value) values ('about.heading', '{"en":"Hello","nl":"Hallo"}')
                   on conflict (key) do update set value = excluded.value`);
    const r = await db.query<{ v: string }>(`select value->>'nl' as v from site_texts where key = 'about.heading'`);
    expect(r.rows[0].v).toBe('Hallo');
    await expect(db.exec(`insert into site_texts (key) values ('no spaces allowed')`)).rejects.toThrow();
  });

  it('starts a page as a draft and refuses an address with spaces or capitals', async () => {
    await db.exec(`insert into pages (slug, title) values ('private-events', '{"en":"Private events"}') on conflict (slug) do nothing`);
    const r = await db.query<{ published: boolean; in_footer: boolean }>(`select published, in_footer from pages where slug = 'private-events'`);
    expect(r.rows[0]).toEqual({ published: false, in_footer: false });
    await expect(db.exec(`insert into pages (slug) values ('Private Events')`)).rejects.toThrow();
  });
});

/*
 * Since 0065 a change made straight in the database is not logged, so the
 * change log tests write as the server (service role), like the apps do.
 */
async function asServer() {
  await db.query(`select set_config('request.jwt.claims', '{"role":"service_role"}', false), set_config('request.headers', '', false)`);
}
async function asDatabase() {
  await db.query(`select set_config('request.jwt.claims', '', false), set_config('request.headers', '', false)`);
}

describe('change log (0057)', () => {
  beforeEach(asServer);
  afterEach(asDatabase);

  it('logs an added, changed and deleted row, with only the fields that changed', async () => {
    await db.exec(`insert into site_texts (key, value) values ('log.test', '{"en":"One"}')`);
    await db.exec(`update site_texts set value = '{"en":"Two"}' where key = 'log.test'`);
    await db.exec(`delete from site_texts where key = 'log.test'`);
    const { rows } = await db.query<{ action: string; record_id: string; changes: Record<string, unknown>; actor_kind: string }>(
      `select action, record_id, changes, actor_kind from audit_log where table_name = 'site_texts' and record_id = 'log.test' order by id`,
    );
    expect(rows.map((r) => r.action)).toEqual(['insert', 'update', 'delete']);
    expect(Object.keys(rows[1].changes)).toEqual(['value']);
    expect(rows[1].changes.value).toEqual([{ en: 'One' }, { en: 'Two' }]);
    expect(rows[0].actor_kind).toBe('server');
  });

  it('skips a save that changed nothing', async () => {
    await db.exec(`insert into site_texts (key, value) values ('log.same', '{"en":"Same"}')`);
    const before = await db.query<{ n: number }>(`select count(*)::int as n from audit_log`);
    await db.exec(`update site_texts set value = value where key = 'log.same'`);
    const after = await db.query<{ n: number }>(`select count(*)::int as n from audit_log`);
    expect(after.rows[0].n).toBe(before.rows[0].n);
  });

  it('names the website, the server, and the admin user a server route acts for', async () => {
    const { rows: u } = await db.query<{ id: string }>(`insert into auth.users (id) values (gen_random_uuid()) returning id`);
    const kinds: string[] = [];
    for (const [claims, headers] of [
      ['{"role":"anon"}', '{}'],
      ['{"role":"service_role"}', '{}'],
      ['{"role":"service_role"}', JSON.stringify({ 'x-audit-user': u[0].id })],
      // Only the service role may say who it acts for.
      ['{"role":"anon"}', JSON.stringify({ 'x-audit-user': u[0].id })],
    ]) {
      await db.query(`select set_config('request.jwt.claims', $1, false), set_config('request.headers', $2, false)`, [claims, headers]);
      await db.exec(`update site_texts set value = jsonb_build_object('en', gen_random_uuid()::text) where key = 'log.same'`);
      const { rows } = await db.query<{ k: string; a: string | null }>(`select actor_kind as k, actor_id::text as a from audit_log order by id desc limit 1`);
      kinds.push(`${rows[0].k}:${rows[0].a === u[0].id ? 'user' : rows[0].a ?? '-'}`);
    }
    await db.query(`select set_config('request.jwt.claims', '', false), set_config('request.headers', '', false)`);
    expect(kinds).toEqual(['website:-', 'server:-', 'server:user', 'website:-']);
  });

  it('hides tokens and passwords', async () => {
    expect(await db.query(`select audit_redact('{"manage_token":"abc","name":"x"}'::jsonb) as r`).then((x) => x.rows[0])).toEqual({
      r: { manage_token: '(hidden)', name: 'x' },
    });
  });

  it('covers every public table but the log and the booking rate limiter', async () => {
    const { rows } = await db.query<{ t: string }>(`
      select tablename as t from pg_tables
      where schemaname = 'public' and tablename not in ('audit_log', 'booking_throttle', 'site_visits', 'staff_seen')
        and not exists (
          select 1 from pg_trigger g join pg_class c on c.oid = g.tgrelid
          where c.relname = pg_tables.tablename and g.tgname = 'audit_row'
        )`);
    // A table listed here needs `select audit_enable('<table>');` in its migration.
    expect(rows.map((r) => r.t)).toEqual([]);
  });
});

describe('erasing from the change log (0058)', () => {
  beforeEach(asServer);
  afterEach(asDatabase);

  it('hides an entry and leaves the record in place', async () => {
    await db.exec(`insert into site_texts (key, value) values ('log.erase', '{"en":"x"}')`);
    const { rows } = await db.query<{ id: number }>(`select id from audit_log where record_id = 'log.erase'`);
    await db.query(`update audit_log set hidden_at = now() where id = $1`, [rows[0].id]);
    const after = await db.query<{ n: number }>(`select count(*)::int as n from audit_log where id = $1 and hidden_at is not null`, [rows[0].id]);
    expect(after.rows[0].n).toBe(1);
  });
});

describe('no change log for changes made straight in the database (0065)', () => {
  it('skips a SQL editor change, drops the old ones, keeps PIN changes, and can run again', async () => {
    await asDatabase();
    const before = await db.query<{ n: number }>(`select count(*)::int as n from audit_log`);
    await db.exec(`insert into site_texts (key, value) values ('log.sql', '{"en":"x"}')`);
    await db.exec(`update site_texts set value = '{"en":"y"}' where key = 'log.sql'`);
    await db.exec(`delete from site_texts where key = 'log.sql'`);
    const after = await db.query<{ n: number }>(`select count(*)::int as n from audit_log`);
    expect(after.rows[0].n).toBe(before.rows[0].n);

    // Entries from before 0065: the database ones go, a PIN change stays.
    await db.exec(`
      insert into audit_log (actor, actor_kind, table_name, action) values
        ('postgres', 'database', 'wines', 'update'),
        ('auth', 'database', 'auth.users', 'pin'),
        ('website', 'website', 'bookings', 'insert');
    `);
    const sql = readFileSync(join(DIR, '0065_audit_log_skip_database.sql'), 'utf8');
    await db.exec(sql);
    await db.exec(sql);
    const { rows } = await db.query(`select actor, action from audit_log where actor_kind = 'database' or actor = 'website' order by id`);
    expect(rows).toContainEqual({ actor: 'auth', action: 'pin' });
    expect(rows).toContainEqual({ actor: 'website', action: 'insert' });
    expect(rows).not.toContainEqual({ actor: 'postgres', action: 'update' });

    // The apps are still logged.
    await asServer();
    await db.exec(`insert into site_texts (key, value) values ('log.app', '{"en":"x"}')`);
    const app = await db.query(`select actor_kind from audit_log where record_id = 'log.app'`);
    expect(app.rows).toEqual([{ actor_kind: 'server' }]);
    await asDatabase();
    await db.exec(`delete from site_texts where key = 'log.app'`);
  });
});

describe('bar sections staff add themselves (0061)', () => {
  it('takes any section id, keeps a section with drinks, and can run again', async () => {
    await db.exec(`
      insert into drink_sections (id, title, position) values ('beer', 'Beers', 0), ('hot-drinks', 'Hot drinks', 1);
      insert into site_texts (key, value) values ('drinks.sections.beer', '{"nl":"Bier"}');
      insert into drinks (section_id, name, price) values ('hot-drinks', 'Irish coffee', 9);
    `);
    // Run again: safe, and fills the Dutch and French titles (an Admin > Texts edit wins).
    await db.exec(readFileSync(join(DIR, '0002_drinks.sql'), 'utf8'));
    await db.exec(readFileSync(join(DIR, '0061_bar_sections.sql'), 'utf8'));
    const { rows } = await db.query(`select id, title, title_nl, title_fr from drink_sections order by position`);
    expect(rows).toEqual([
      { id: 'beer', title: 'Beers', title_nl: 'Bier', title_fr: 'Bières' },
      { id: 'hot-drinks', title: 'Hot drinks', title_nl: null, title_fr: null },
    ]);

    // Renaming an id carries its drinks; deleting a section with drinks is refused.
    await db.exec(`update drink_sections set id = 'warm' where id = 'hot-drinks'`);
    expect((await db.query(`select section_id from drinks`)).rows).toEqual([{ section_id: 'warm' }]);
    await expect(db.exec(`delete from drink_sections where id = 'warm'`)).rejects.toThrow();

    await db.exec(`delete from drinks; delete from drink_sections; delete from site_texts where key = 'drinks.sections.beer';`);
  });
});

describe('tasting note on a drink (0062)', () => {
  it('adds an optional tasting note and can run again', async () => {
    await db.exec(readFileSync(join(DIR, '0062_drink_tasting_note.sql'), 'utf8'));
    await db.exec(`
      insert into drink_sections (id, title, position) values ('white', 'White', 0);
      insert into drinks (section_id, name, price, tasting_note) values ('white', 'Dom. X - Y', 8, 'Light body. Citrus.');
      insert into drinks (section_id, name, price) values ('white', 'Dom. X - Z', 9);
    `);
    const { rows } = await db.query(`select tasting_note from drinks order by price`);
    expect(rows).toEqual([{ tasting_note: 'Light body. Citrus.' }, { tasting_note: null }]);
    await db.exec(`delete from drinks; delete from drink_sections;`);
  });
});

describe('bar sections staff added are wine by the glass (0063)', () => {
  it('marks only the added sections, and can run again', async () => {
    await db.exec(`insert into drink_sections (id, title, position) values ('beer', 'Beers', 0), ('coravin', 'Coravin', 1)`);
    const sql = readFileSync(join(DIR, '0063_new_bar_sections_are_wine.sql'), 'utf8');
    await db.exec(sql);
    await db.exec(sql);
    const { rows } = await db.query(`select id, is_wine from drink_sections order by position`);
    expect(rows).toEqual([{ id: 'beer', is_wine: false }, { id: 'coravin', is_wine: true }]);
    await db.exec(`delete from drink_sections;`);
  });
});

describe('wine fields on drinks (0064)', () => {
  it('fills glass wines from name and note, leaves the rest, and can run again', async () => {
    await db.exec(`
      insert into drink_sections (id, title, position, is_wine) values ('red', 'Red', 0, true), ('beer', 'Beers', 1, false);
      insert into drinks (section_id, name, note, price) values
        ('red', 'Dom. Machard - Pinot Noir', 'Burgundy, France · Pinot Noir, Gamay · 2021', 11),
        ('red', 'House red', 'Sicily', 6),
        ('red', '2024 Dom. A - Rosso', 'Etna, Italy', 9),
        ('beer', 'Duvel - Blond', 'Belgium', 5);
    `);
    const sql = readFileSync(join(DIR, '0064_drink_wine_fields.sql'), 'utf8');
    await db.exec(sql);
    await db.exec(sql);
    const { rows } = await db.query(
      `select name, producer, wine_name, colour, country, region, grapes, vintage from drinks order by price desc`,
    );
    expect(rows).toEqual([
      { name: 'Dom. Machard - Pinot Noir', producer: 'Dom. Machard', wine_name: 'Pinot Noir', colour: 'red', country: 'France', region: 'Burgundy', grapes: ['Pinot Noir', 'Gamay'], vintage: '2021' },
      { name: '2024 Dom. A - Rosso', producer: 'Dom. A', wine_name: 'Rosso', colour: 'red', country: 'Italy', region: 'Etna', grapes: [], vintage: '2024' },
      { name: 'House red', producer: '', wine_name: 'House red', colour: 'red', country: 'Sicily', region: null, grapes: [], vintage: null },
      { name: 'Duvel - Blond', producer: null, wine_name: null, colour: null, country: null, region: null, grapes: [], vintage: null },
    ]);
    await db.exec(`delete from drinks; delete from drink_sections;`);
  });
});

describe('bottle stock (0066)', () => {
  /** Like asStaff, but a real login; stock needs the `stock` tick (0068). */
  async function asLogin<T>(email: string, fn: () => Promise<T>, permissions = ['drinks', 'menu', 'stock']): Promise<T> {
    await db.exec(`alter table auth.users add column if not exists email text`);
    const { rows } = await db.query<{ id: string }>(
      `insert into auth.users (id, email) values (gen_random_uuid(), $1) returning id`,
      [email],
    );
    const id = rows[0].id;
    await db.query(`insert into staff (user_id, email, full_name, permissions) values ($1, $2, 'Sacha', $3)`, [
      id,
      email,
      permissions,
    ]);
    await db.exec(`create or replace function auth.uid() returns uuid language sql stable as $$ select '${id}'::uuid $$;`);
    try {
      return await fn();
    } finally {
      await db.exec(`create or replace function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;`);
    }
  }

  async function wine(producer: string, name: string): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `insert into wines (producer, name, colour, country, bottle) values ($1, $2, 'red', 'France', 40) returning id`,
      [producer, name],
    );
    return rows[0].id;
  }

  async function stock(id: string) {
    const r = await db.query<{ quantity: number }>(`select quantity from wine_stock where wine_id = $1`, [id]);
    return r.rows[0]?.quantity ?? null;
  }

  async function available(id: string) {
    const r = await db.query<{ available: boolean }>(`select available from wines where id = $1`, [id]);
    return r.rows[0].available;
  }

  it('counts, sells, refuses to go below zero, and sells out at zero', async () => {
    const id = await wine('Dom. Stock', 'Rouge');
    await asLogin('sacha@staff.ta-nnin.be', async () => {
      expect(await stock(id)).toBeNull();
      await db.query(`select stock_count($1, 6)`, [id]);
      expect(await stock(id)).toBe(6);
      await db.query(`select stock_move($1, -2, 'sale')`, [id]);
      expect(await stock(id)).toBe(4);
      await expect(db.query(`select stock_move($1, -5, 'sale')`, [id])).rejects.toThrow(/Only 4 in stock/);
      await expect(db.query(`select stock_move($1, 2, 'sale')`, [id])).rejects.toThrow();
      await expect(db.query(`select stock_move($1, -2, 'delivery')`, [id])).rejects.toThrow();
      await db.query(`select stock_move($1, -4, 'sale')`, [id]);
      expect(await stock(id)).toBe(0);
      expect(await available(id)).toBe(false);
      await db.query(`select stock_move($1, 12, 'delivery')`, [id]);
      expect(await stock(id)).toBe(12);
      expect(await available(id)).toBe(true);
      // The same count again changes and logs nothing.
      await db.query(`select stock_count($1, 12)`, [id]);
    });
    const { rows } = await db.query<{ reason: string; change: number; quantity_after: number; wine_label: string; created_by_name: string }>(
      `select reason, change, quantity_after, wine_label, created_by_name from stock_movements where wine_id = $1 order by id`,
      [id],
    );
    expect(rows.map((r) => [r.reason, r.change, r.quantity_after])).toEqual([
      ['count', 6, 6],
      ['sale', -2, 4],
      ['sale', -4, 0],
      ['delivery', 12, 12],
    ]);
    expect(rows[0].wine_label).toBe('Dom. Stock - Rouge');
    expect(rows[0].created_by_name).toBe('Sacha');
  });

  it('is only for logins with the stock tick', async () => {
    const id = await wine('Dom. Other', 'Blanc');
    await asLogin(
      'bar@staff.ta-nnin.be',
      async () => {
        await expect(db.query(`select stock_count($1, 3)`, [id])).rejects.toThrow(/Not allowed/);
        await expect(db.query(`select stock_move($1, 3, 'delivery')`, [id])).rejects.toThrow(/Not allowed/);
      },
      ['drinks', 'menu'],
    );
    expect(await stock(id)).toBeNull();
    await asLogin('tawat@staff.ta-nnin.be', async () => {
      await db.query(`select stock_count($1, 3)`, [id]);
    });
    expect(await stock(id)).toBe(3);
  });

  it('ticks Taste for active staff and allows the permission', async () => {
    await asLogin('taster@staff.ta-nnin.be', async () => undefined, ['sold_out']);
    await db.exec(readFileSync(join(DIR, '0068_stock_and_taste_permissions.sql'), 'utf8'));
    const { rows } = await db.query<{ permissions: string[] }>(`select permissions from staff where email = 'taster@staff.ta-nnin.be'`);
    expect(rows[0].permissions).toEqual(['sold_out', 'taste']);
  });

  it('lets staff without the tick read the counts, not the history', async () => {
    const id = await wine('Dom. Read', 'Rouge');
    await asLogin('tawat@staff.ta-nnin.be', async () => {
      await db.query(`select stock_count($1, 4)`, [id]);
    });
    await asLogin(
      'bar3@staff.ta-nnin.be',
      async () => {
        await db.exec(`set role authenticated`);
        try {
          const s = await db.query<{ quantity: number }>(`select quantity from wine_stock where wine_id = $1`, [id]);
          expect(s.rows).toEqual([{ quantity: 4 }]);
          const m = await db.query(`select id from stock_movements where wine_id = $1`, [id]);
          expect(m.rows).toEqual([]);
        } finally {
          await db.exec(`reset role`);
        }
      },
      ['sold_out', 'bookings'],
    );
  });

  it('puts a wine on the order list, linking or making its catalogue row', async () => {
    const listed = await wine('Dom. Order', 'Listed');
    const fresh = await wine('Dom. Order', 'Fresh');
    await db.exec(`delete from order_list_items`);
    await db.exec(`insert into order_items (category, name, unit) values ('wine', 'Dom. Order - Listed', 'bottle')`);

    await db.query(`select order_wine($1, 6)`, [listed]);
    await db.query(`select order_wine($1, 6)`, [listed]);
    await db.query(`select order_wine($1, 3)`, [fresh]);

    const { rows } = await db.query<{ name: string; wine_id: string; quantity: string }>(`
      select i.name, i.wine_id, l.quantity::text as quantity
      from order_list_items l join order_items i on i.id = l.order_item_id
      where i.name like 'Dom. Order%' order by i.name`);
    expect(rows).toEqual([
      { name: 'Dom. Order - Fresh', wine_id: fresh, quantity: '3' },
      { name: 'Dom. Order - Listed', wine_id: listed, quantity: '12' },
    ]);
    const n = await db.query<{ n: number }>(`select count(*)::int as n from order_items where name = 'Dom. Order - Listed'`);
    expect(n.rows[0].n).toBe(1);
    await db.exec(`delete from order_list_items; delete from order_items where name like 'Dom. Order%'`);
  });

  it('takes Lightspeed bottle sales off once, by the difference, and skips glasses', async () => {
    const id = await wine('Dom. Till', 'Rouge');
    const fresh = await wine('Dom. Till', 'Uncounted');
    await asLogin('sacha@staff.ta-nnin.be', async () => {
      await db.query(`select stock_count($1, 5)`, [id]);
      await db.query(`select pos_products_save($1::jsonb)`, [
        JSON.stringify([
          { product_id: '101', name: 'Till Rouge btl', price: 48, visible: true },
          { product_id: '102', name: 'Till Rouge glas', price: 9, visible: true },
          { product_id: '103', name: 'Till Uncounted btl' },
          { product_id: '104', name: 'Olives' },
        ]),
      ]);
      await db.query(`select pos_link('101', 'bottle', $1)`, [id]);
      await db.query(`select pos_link('102', 'glass', $1)`, [id]);
      await db.query(`select pos_link('103', 'bottle', $1)`, [fresh]);
      await expect(db.query(`select pos_link('101', 'bottle', null)`)).rejects.toThrow(/Pick what it sells/);

      const day = [
        { receipt: 'R1', product: '101', quantity: 2, at: '2026-12-06T20:00:00Z' },
        { receipt: 'R1', product: '102', quantity: 3 },
        { receipt: 'R2', product: '103', quantity: 1 },
        { receipt: 'R2', product: '104', quantity: 1 },
      ];
      const first = await db.query<{ r: Record<string, unknown> }>(`select pos_import_sales($1::jsonb) as r`, [JSON.stringify(day)]);
      expect(first.rows[0].r).toMatchObject({ sold: 2, already: 0, unlinked: 1, other: 1, uncounted: ['Dom. Till - Uncounted'] });
      expect(await stock(id)).toBe(3);
      expect(await stock(fresh)).toBeNull();

      // The same file again: nothing moves.
      const again = await db.query<{ r: Record<string, unknown> }>(`select pos_import_sales($1::jsonb) as r`, [JSON.stringify(day)]);
      expect(again.rows[0].r).toMatchObject({ sold: 0, already: 2 });
      expect(await stock(id)).toBe(3);

      // The receipt grew by one bottle, then more were sold than were counted.
      await db.query(`select pos_import_sales($1::jsonb)`, [JSON.stringify([{ receipt: 'R1', product: '101', quantity: 3 }])]);
      expect(await stock(id)).toBe(2);
      const over = await db.query<{ r: Record<string, unknown> }>(`select pos_import_sales($1::jsonb) as r`, [
        JSON.stringify([{ receipt: 'R3', product: '101', quantity: 4 }]),
      ]);
      expect(over.rows[0].r).toMatchObject({ sold: 2, short: ['Dom. Till - Rouge'] });
      expect(await stock(id)).toBe(0);
      expect(await available(id)).toBe(false);
    });
    const { rows } = await db.query<{ change: number; source: string; external_ref: string }>(
      `select change, source, external_ref from stock_movements where wine_id = $1 and source = 'lightspeed' order by id`,
      [id],
    );
    expect(rows).toEqual([
      { change: -2, source: 'lightspeed', external_ref: 'ls:R1:101' },
      { change: -1, source: 'lightspeed', external_ref: 'ls:R1:101#1' },
      { change: -2, source: 'lightspeed', external_ref: 'ls:R3:101' },
    ]);
    await asLogin(
      'bar2@staff.ta-nnin.be',
      async () => {
        await expect(db.query(`select pos_import_sales('[]'::jsonb)`)).rejects.toThrow(/Not allowed/);
        await expect(db.query(`select pos_link('101', null)`)).rejects.toThrow(/Not allowed/);
      },
      ['drinks', 'menu'],
    );
  });

  it('can run again', async () => {
    const sql = readFileSync(join(DIR, '0066_wine_stock.sql'), 'utf8');
    await db.exec(sql);
    await db.exec(sql);
    const perm = readFileSync(join(DIR, '0068_stock_and_taste_permissions.sql'), 'utf8');
    await db.exec(perm);
    await db.exec(perm);
  });
});

describe('barcodes (0067)', () => {
  it('adds a code once, cleans typed spaces and dashes, and removes it', async () => {
    const { rows } = await db.query<{ id: string }>(
      `insert into wines (producer, name, colour, country, bottle) values ('Dom. Code', 'Blanc', 'white', 'France', 40) returning id`,
    );
    const id = rows[0].id;
    await db.query(`select set_barcode('wines', $1, ' 3 760-1234 56789 2 ')`, [id]);
    await db.query(`select set_barcode('wines', $1, '3760123456789 2')`, [id]);
    await db.query(`select set_barcode('wines', $1, 'SKU-77')`, [id]);
    let r = await db.query<{ barcodes: string[] }>(`select barcodes from wines where id = $1`, [id]);
    expect(r.rows[0].barcodes).toEqual(['37601234567892', 'SKU77']);

    const found = await db.query<{ id: string }>(`select id from wines where barcodes @> array['SKU77']`);
    expect(found.rows.map((x) => x.id)).toEqual([id]);

    await db.query(`select set_barcode('wines', $1, '37601234567892', false)`, [id]);
    r = await db.query<{ barcodes: string[] }>(`select barcodes from wines where id = $1`, [id]);
    expect(r.rows[0].barcodes).toEqual(['SKU77']);
  });

  it('works on bar drinks and refuses an empty code, another table or a missing row', async () => {
    await db.exec(`insert into drink_sections (id, title, position) values ('softs-barcode', 'Softs', 90) on conflict do nothing`);
    const { rows } = await db.query<{ id: string }>(
      `insert into drinks (section_id, name, price, position) values ('softs-barcode', 'Tonic', 4, 999) returning id`,
    );
    await db.query(`select set_barcode('drinks', $1, '5449000000996')`, [rows[0].id]);
    const r = await db.query<{ barcodes: string[] }>(`select barcodes from drinks where id = $1`, [rows[0].id]);
    expect(r.rows[0].barcodes).toEqual(['5449000000996']);

    await expect(db.query(`select set_barcode('drinks', $1, '  ')`, [rows[0].id])).rejects.toThrow(/Give a barcode/);
    await expect(db.query(`select set_barcode('staff', $1, '1')`, [rows[0].id])).rejects.toThrow(/Unknown table/);
    await expect(db.query(`select set_barcode('wines', gen_random_uuid(), '1')`)).rejects.toThrow(/Not found/);
  });

  it('can run again', async () => {
    const sql = readFileSync(join(DIR, '0067_barcodes.sql'), 'utf8');
    await db.exec(sql);
    await db.exec(sql);
  });
});

describe('website visitors (0069)', () => {
  async function asLogin<T>(email: string, fn: () => Promise<T>): Promise<T> {
    await db.exec(`alter table auth.users add column if not exists email text`);
    const { rows } = await db.query<{ id: string }>(
      `insert into auth.users (id, email) values (gen_random_uuid(), $1) returning id`,
      [email],
    );
    const id = rows[0].id;
    await db.query(`insert into staff (user_id, email, permissions) values ($1, $2, '{drinks}')`, [id, email]);
    await db.exec(`create or replace function auth.uid() returns uuid language sql stable as $$ select '${id}'::uuid $$;`);
    try {
      return await fn();
    } finally {
      await db.exec(`create or replace function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;`);
    }
  }

  it('counts each visitor once per period and forgets visits older than 35 days', async () => {
    await db.exec(`
      delete from site_visits;
      insert into site_visits (day, visitor) values
        ((now() at time zone 'Europe/Brussels')::date, 'a'),
        ((now() at time zone 'Europe/Brussels')::date, 'b'),
        ((now() at time zone 'Europe/Brussels')::date - 1, 'a'),
        ((now() at time zone 'Europe/Brussels')::date - 10, 'c'),
        ((now() at time zone 'Europe/Brussels')::date - 40, 'd');
    `);
    const r = await asLogin('sacha@staff.ta-nnin.be', () =>
      db.query<{ c: { today: number; yesterday: number; week: number; month: number; days: unknown[] } }>(
        'select visitor_counts() as c',
      ),
    );
    expect(r.rows[0].c).toMatchObject({ today: 2, yesterday: 1, week: 2, month: 3 });
    expect(r.rows[0].c.days).toHaveLength(3);
    const left = await db.query<{ n: number }>(`select count(*)::int as n from site_visits where visitor = 'd'`);
    expect(left.rows[0].n).toBe(0);
  });

  it('only shows the counts to the Logs logins', async () => {
    await expect(asLogin('anna@staff.ta-nnin.be', () => db.query('select visitor_counts()'))).rejects.toThrow(/not allowed/);
  });
});

describe('new vouchers badge (0070)', () => {
  beforeEach(async () => {
    await db.exec(`delete from gift_vouchers; delete from staff_seen;`);
  });

  /** A login with these permissions; returns its id. */
  async function login(permissions: string[]): Promise<string> {
    const { rows } = await db.query<{ id: string }>(`insert into auth.users (id) values (gen_random_uuid()) returning id`);
    await db.query(`insert into staff (user_id, email, permissions) values ($1, $2, $3)`, [
      rows[0].id,
      `${rows[0].id.slice(0, 8)}@staff.ta-nnin.be`,
      permissions,
    ]);
    return rows[0].id;
  }

  async function as<T>(id: string, fn: () => Promise<T>): Promise<T> {
    await db.exec(`create or replace function auth.uid() returns uuid language sql stable as $$ select '${id}'::uuid $$;`);
    try {
      return await fn();
    } finally {
      await db.exec(`create or replace function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;`);
    }
  }

  const count = () => db.query<{ n: number }>('select new_voucher_count() as n').then((r) => r.rows[0].n);

  /** A paid online voucher, activated `minutesAgo` minutes ago. */
  async function sold(minutesAgo = 0, issuedBy: string | null = null) {
    const { rows } = await db.query<{ id: string }>(
      `insert into gift_vouchers (amount_cents, balance_cents, source) values (2000, 2000, 'online') returning id`,
    );
    await db.query(`select activate_gift_voucher($1, 'pi_1')`, [rows[0].id]);
    await db.query(`update gift_vouchers set activated_at = now() - make_interval(mins => $2), issued_by = $3 where id = $1`, [
      rows[0].id,
      minutesAgo,
      issuedBy,
    ]);
  }

  it('starts at nothing the first time, then counts what came in since', async () => {
    const tawat = await login(['vouchers']);
    await sold(60);
    expect(await as(tawat, count)).toBe(0);
    await db.query(`update staff_seen set seen_at = now() - interval '10 minutes'`);
    await sold(5);
    await sold(1);
    expect(await as(tawat, count)).toBe(2);
  });

  it('clears only for the login that opened Vouchers', async () => {
    const tawat = await login(['vouchers']);
    const sacha = await login(['vouchers', 'people']);
    await as(tawat, count);
    await as(sacha, count);
    await db.query(`update staff_seen set seen_at = now() - interval '10 minutes'`);
    await sold(2);
    await as(tawat, () => db.query('select mark_vouchers_seen()'));
    expect(await as(tawat, count)).toBe(0);
    expect(await as(sacha, count)).toBe(1);
  });

  it('leaves out unpaid vouchers and ones this login issued itself', async () => {
    const tawat = await login(['vouchers']);
    await as(tawat, count);
    await db.query(`update staff_seen set seen_at = now() - interval '10 minutes'`);
    await db.query(`insert into gift_vouchers (amount_cents, balance_cents, source) values (2000, 2000, 'online')`);
    await sold(1, tawat);
    expect(await as(tawat, count)).toBe(0);
  });

  it('gives nothing to a login without the vouchers permission', async () => {
    const kitchen = await login(['menu']);
    await sold(1);
    expect(await as(kitchen, count)).toBe(0);
    await as(kitchen, () => db.query('select mark_vouchers_seen()'));
    const rows = await db.query<{ n: number }>('select count(*)::int as n from staff_seen');
    expect(rows.rows[0].n).toBe(0);
  });
});

describe('year as text, so NV fits (0071)', () => {
  const add = (vintage: string | number | null) =>
    db.query<{ vintage: string | null }>(
      `insert into wines (producer, name, colour, country, bottle, vintage) values ('Dom. NV', 'Brut', 'sparkling', 'France', 60, $1) returning vintage`,
      [vintage],
    );

  it('keeps years as they were and takes NV', async () => {
    expect((await add(2021)).rows[0].vintage).toBe('2021');
    expect((await add('NV')).rows[0].vintage).toBe('NV');
    expect((await add(null)).rows[0].vintage).toBeNull();
    await db.exec(`insert into drink_sections (id, title, position) values ('nv-test', 'Sparkling', 0) on conflict do nothing`);
    const { rows } = await db.query<{ vintage: string }>(
      `insert into drinks (section_id, name, price, vintage) values ('nv-test', 'Dom. NV - Glass', 9, 'NV') returning vintage`,
    );
    expect(rows[0].vintage).toBe('NV');
    await db.exec(`delete from drinks where section_id = 'nv-test'; delete from drink_sections where id = 'nv-test';`);
  });

  it('refuses what is plainly not a year', async () => {
    await expect(add('21')).rejects.toThrow(/wines_vintage_format/);
    await expect(add('')).rejects.toThrow(/wines_vintage_format/);
    await expect(add('Non vintage cuvée')).rejects.toThrow(/wines_vintage_format/);
  });

  it('can run again', async () => {
    const sql = readFileSync(join(DIR, '0071_vintage_text.sql'), 'utf8');
    await db.exec(sql);
    await db.exec(sql);
  });
});

describe('wine list order saved in one go (0072)', () => {
  const add = async (name: string, position: number) =>
    (
      await db.query<{ id: string }>(
        `insert into wines (producer, name, colour, country, bottle, position) values ('Reorder test', $1, 'white', 'Germany', 40, $2) returning id`,
        [name, position],
      )
    ).rows[0].id;
  const order = async () =>
    (
      await db.query<{ name: string; position: number }>(
        `select name, position from wines where producer = 'Reorder test' order by position, name`,
      )
    ).rows;

  afterEach(async () => {
    await db.exec(`delete from wines where producer = 'Reorder test'`);
  });

  it('numbers the wines 1, 2, 3 in the order given, doubles included', async () => {
    const a = await add('A', 6);
    const b = await add('B', 6);
    const c = await add('C', 913);
    const { rows } = await db.query<{ n: number }>('select reorder_wines($1::uuid[]) as n', [[c, a, b]]);
    expect(rows[0].n).toBe(3);
    expect(await order()).toEqual([
      { name: 'C', position: 1 },
      { name: 'A', position: 2 },
      { name: 'B', position: 3 },
    ]);
    // Same order again changes nothing.
    const again = await db.query<{ n: number }>('select reorder_wines($1::uuid[]) as n', [[c, a, b]]);
    expect(again.rows[0].n).toBe(0);
  });

  it('takes an empty list and refuses the same wine twice', async () => {
    expect((await db.query<{ n: number }>(`select reorder_wines('{}'::uuid[]) as n`)).rows[0].n).toBe(0);
    const a = await add('A', 1);
    await expect(db.query('select reorder_wines($1::uuid[])', [[a, a]])).rejects.toThrow(/listed twice/);
  });

  it('can run again', async () => {
    const sql = readFileSync(join(DIR, '0072_reorder_wines.sql'), 'utf8');
    await db.exec(sql);
    await db.exec(sql);
  });
});

describe('bar list order saved in one go (0074)', () => {
  const add = async (name: string, position: number) =>
    (
      await db.query<{ id: string }>(
        `insert into drinks (section_id, name, note, price, position) values ((select id from drink_sections order by position limit 1), $1, 'Reorder test', 5, $2) returning id`,
        [name, position],
      )
    ).rows[0].id;
  const order = async () =>
    (
      await db.query<{ name: string; position: number }>(
        `select name, position from drinks where note = 'Reorder test' order by position, name`,
      )
    ).rows;

  afterEach(async () => {
    await db.exec(`delete from drinks where note = 'Reorder test'`);
  });

  it('numbers the drinks 1, 2, 3 in the order given, doubles included', async () => {
    const a = await add('A', 4);
    const b = await add('B', 4);
    const c = await add('C', 0);
    const { rows } = await db.query<{ n: number }>('select reorder_drinks($1::uuid[]) as n', [[b, c, a]]);
    expect(rows[0].n).toBe(3);
    expect(await order()).toEqual([
      { name: 'B', position: 1 },
      { name: 'C', position: 2 },
      { name: 'A', position: 3 },
    ]);
    const again = await db.query<{ n: number }>('select reorder_drinks($1::uuid[]) as n', [[b, c, a]]);
    expect(again.rows[0].n).toBe(0);
  });

  it('takes an empty list and refuses the same drink twice', async () => {
    expect((await db.query<{ n: number }>(`select reorder_drinks('{}'::uuid[]) as n`)).rows[0].n).toBe(0);
    const a = await add('A', 1);
    await expect(db.query('select reorder_drinks($1::uuid[])', [[a, a]])).rejects.toThrow(/listed twice/);
  });

  it('can run again', async () => {
    const sql = readFileSync(join(DIR, '0074_reorder_drinks.sql'), 'utf8');
    await db.exec(sql);
    await db.exec(sql);
  });
});
