-- New vouchers badge on the admin's Vouchers tile (Sacha, 2026-12-10): the
-- number of vouchers that came in since this login last opened Vouchers.
--
-- Per login, not per device: Tawat opening Vouchers on the iPad clears his
-- badge on his phone too, and does not clear anyone else's.
--
--   new_voucher_count()   the number for the badge, one small integer
--   mark_vouchers_seen()  called when Vouchers is opened
--
-- Counted: vouchers that got a code (paid online or issued at the bar) after
-- the login last looked, except the ones that login issued itself. A login's
-- first look starts the count from then, so nobody opens the admin to the
-- whole history as "new".
--
-- Not in the change log: opening a page is not a change.
--
-- Safe to run again.

create table if not exists staff_seen (
  user_id uuid not null references auth.users (id) on delete cascade,
  screen  text not null check (screen in ('vouchers')),
  seen_at timestamptz not null default now(),
  primary key (user_id, screen)
);
alter table staff_seen enable row level security;
-- No policies: read and written only through the two functions below.
revoke all on staff_seen from anon, authenticated;

create or replace function new_voucher_count()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  since timestamptz;
  n int;
begin
  if auth.uid() is null or not has_perm('vouchers') then return 0; end if;

  select seen_at into since from staff_seen where user_id = auth.uid() and screen = 'vouchers';
  if since is null then
    insert into staff_seen (user_id, screen) values (auth.uid(), 'vouchers') on conflict do nothing;
    return 0;
  end if;

  select count(*)::int into n
  from gift_vouchers
  where code is not null
    and activated_at > since
    and issued_by is distinct from auth.uid();
  return n;
end;
$$;

create or replace function mark_vouchers_seen()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not has_perm('vouchers') then return; end if;
  insert into staff_seen (user_id, screen, seen_at) values (auth.uid(), 'vouchers', now())
  on conflict (user_id, screen) do update set seen_at = excluded.seen_at;
end;
$$;

revoke execute on function new_voucher_count() from public, anon;
grant execute on function new_voucher_count() to authenticated;
revoke execute on function mark_vouchers_seen() from public, anon;
grant execute on function mark_vouchers_seen() to authenticated;

-- The count reads gift_vouchers by activated_at.
create index if not exists gift_vouchers_activated_idx on gift_vouchers (activated_at desc);
