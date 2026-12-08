-- Bottle stock for more people than Sacha.
--
-- Sacha (2026-12-08): turn stock taking on for Tawat, and make it a tick in
-- People so it can be switched on or off for anyone else on the staff. Staff
-- without the tick still see how many bottles there are (the number under a
-- wine's dot and Running low); counting, selling, the history and Lightspeed
-- stay with the tick.
--
-- So stock becomes an ordinary permission, `stock`, like `vouchers`.
-- `is_inventory_user()` (0066) stays the one place every stock table and
-- function asks, it now just asks the permission instead of an email.

-- 1. The permission.
alter table staff drop constraint if exists staff_permissions_check;
alter table staff add constraint staff_permissions_check check (
  permissions <@ array['sold_out', 'menu', 'drinks', 'bookings', 'tables', 'people', 'marketing', 'vouchers', 'stock']::text[]
);

-- 2. Sacha keeps it, Tawat gets it.
update staff s
  set permissions = array_append(s.permissions, 'stock')
  from auth.users u
  where u.id = s.user_id
    and lower(to_jsonb(u) ->> 'email') in ('sacha@staff.ta-nnin.be', 'tawat@staff.ta-nnin.be')
    and not ('stock' = any(s.permissions));

-- 3. Who may see and change stock: anyone active with the tick.
create or replace function is_inventory_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select has_perm('stock');
$$;

grant execute on function is_inventory_user() to authenticated;

-- 4. Every active staff login may read the counts. The history
--    (stock_movements) and every change stay behind is_inventory_user().
drop policy if exists wine_stock_read on wine_stock;
create policy wine_stock_read on wine_stock for select to authenticated using (is_staff());
