-- CE-LLAR's own opening hours and closures (2026-12-17).
--
-- Sacha asked that the bottle shop across the road get its own hours and
-- closures in the admin, the same way Ta-nnin has them. Until now the shop's
-- week was a constant in packages/core (SHOP.hours), so any change meant a
-- deploy.
--
-- Two tables, the same shape as Ta-nnin's service_windows and
-- hours_exceptions, minus last seating (the shop has no kitchen):
--   shop_hours             one row per weekday (0 = Sunday ... 6 = Saturday)
--   shop_hours_exceptions  one row per date: closed all day, or one-off hours
-- Kept apart from Ta-nnin's tables so nothing that reads the bar's hours (the
-- website's hours block, the search-result schema, the booking guard) changes.
--
-- Seeded from SHOP.hours: Thursday and Friday 15:00 to 19:00, Saturday 14:00
-- to 19:00, the other days closed (times kept, as for the bar).
--
-- Public read (the hours are on the website), staff write: the same rules as
-- the bar's hours. Logged in the change log like every other table.
--
-- Safe to run twice. Safe with the current live website and admin, which do
-- not read these tables yet.

create table if not exists shop_hours (
  weekday int primary key check (weekday between 0 and 6),
  opens   time not null,
  closes  time not null,
  closed  boolean not null default false
);

insert into shop_hours (weekday, opens, closes, closed) values
  (1, '15:00', '19:00', true),
  (2, '15:00', '19:00', true),
  (3, '15:00', '19:00', true),
  (4, '15:00', '19:00', false),
  (5, '15:00', '19:00', false),
  (6, '14:00', '19:00', false),
  (0, '14:00', '19:00', true)
on conflict (weekday) do nothing;

create table if not exists shop_hours_exceptions (
  date   date primary key,
  closed boolean not null default false,
  opens  time,
  closes time,
  note   text,
  constraint shop_hours_exception_shape check (
    closed = true or (opens is not null and closes is not null)
  )
);

alter table shop_hours enable row level security;
alter table shop_hours_exceptions enable row level security;

drop policy if exists "shop hours public" on shop_hours;
create policy "shop hours public" on shop_hours for select using (true);
drop policy if exists "staff write shop hours" on shop_hours;
create policy "staff write shop hours" on shop_hours for all using (is_staff()) with check (is_staff());

drop policy if exists "shop hours exceptions public" on shop_hours_exceptions;
create policy "shop hours exceptions public" on shop_hours_exceptions for select using (true);
drop policy if exists "staff write shop hours exceptions" on shop_hours_exceptions;
create policy "staff write shop hours exceptions" on shop_hours_exceptions
  for all using (is_staff()) with check (is_staff());

-- The change log (0057), where it exists.
do $$
begin
  if exists (select 1 from pg_proc where proname = 'audit_enable') then
    perform audit_enable('shop_hours');
    perform audit_enable('shop_hours_exceptions');
  end if;
end;
$$;
