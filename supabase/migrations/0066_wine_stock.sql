-- Bottle stock, counted by hand for now.
--
-- Sacha (2026-12-06): bottles in when a wine is added, a count on every wine,
-- a Sell button on the admin home that takes 1, 2, 3 or more bottles off in
-- one go, and a list of wines running low with a button to put them on the
-- order list. Bottles only: a glass poured is not a bottle sold.
--
-- Two tables, not a column on `wines`:
--
--   wine_stock       how many bottles there are now, one row per counted wine
--   stock_movements  every change to that number: who, when, why, by how much
--
-- Not a column on `wines` because the website reads `wines` as anon, and how
-- many bottles are in the cellar is not the public's business. A wine with no
-- `wine_stock` row has not been counted yet; that is not the same as zero.
--
-- The log is the part built for Lightspeed. When the till's sales come in by
-- API they become `sale` rows with source 'lightspeed' and the till's receipt
-- line in `external_ref`, which is unique, so a sale the sync sees twice is
-- counted once. Nothing here talks to Lightspeed yet.
--
-- For now only Sacha's own login sees any of it (his choice, 2026-12-06):
-- `is_inventory_user()` is the one place that says who, so opening it to more
-- people later is one line.

create or replace function is_inventory_user()
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return exists (
    select 1
    from auth.users u
    join staff s on s.user_id = u.id and s.active
    where u.id = auth.uid()
      and lower(to_jsonb(u) ->> 'email') = 'sacha@staff.ta-nnin.be'
  );
end;
$$;

create table if not exists wine_stock (
  wine_id    uuid primary key references wines (id) on delete cascade,
  quantity   integer not null default 0 check (quantity >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists stock_movements (
  id              bigint generated always as identity primary key,
  -- set null, not cascade: deleting a wine must not erase what was sold of it.
  wine_id         uuid references wines (id) on delete set null,
  -- The wine as it read at the time, for the same reason as order_history.
  wine_label      text not null,
  reason          text not null check (reason in ('delivery', 'sale', 'count', 'correction')),
  change          integer not null,
  quantity_after  integer not null,
  note            text,
  source          text not null default 'admin' check (source in ('admin', 'lightspeed')),
  external_ref    text unique,
  created_at      timestamptz not null default now(),
  created_by      uuid,
  created_by_name text
);

create index if not exists stock_movements_wine_idx on stock_movements (wine_id, created_at desc);
create index if not exists stock_movements_created_idx on stock_movements (created_at desc);

alter table wine_stock enable row level security;
alter table stock_movements enable row level security;

-- Read only. Every change goes through stock_move / stock_count below, so the
-- number and its log line can never disagree.
drop policy if exists wine_stock_read on wine_stock;
create policy wine_stock_read on wine_stock for select to authenticated using (is_inventory_user());
drop policy if exists stock_movements_read on stock_movements;
create policy stock_movements_read on stock_movements for select to authenticated using (is_inventory_user());

revoke all on wine_stock, stock_movements from anon, authenticated;
grant select on wine_stock, stock_movements to authenticated;

select audit_enable('wine_stock');
select audit_enable('stock_movements');

/** 'Producer - Wine', the label the order list and the printed list use. */
create or replace function wine_label(w wines)
returns text
language sql
immutable
as $$
  select w.producer || case when w.name is not null and w.name <> '' and w.name <> w.producer
                            then ' - ' || w.name else '' end;
$$;

/**
 * Moves stock by `p_change` bottles and logs it, in one go.
 *
 * delivery: positive. sale: negative, and refused if it would go below zero
 * (the count is wrong then, and the answer is a new count, not a negative
 * cellar). correction: either way.
 *
 * At zero the wine goes to Sold out; a delivery onto a sold-out wine puts it
 * back. Last bottle is left alone: it moves the wine on the website and the
 * printed list, and that stays a choice somebody makes.
 */
create or replace function stock_move(p_wine uuid, p_change integer, p_reason text, p_note text default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  w       wines;
  before  integer;
  after   integer;
begin
  if not is_inventory_user() then
    raise exception 'Not allowed to change stock' using errcode = '42501';
  end if;
  if p_reason not in ('delivery', 'sale', 'correction') then
    raise exception 'Unknown reason %', p_reason using errcode = '22023';
  end if;
  if p_change is null or p_change = 0 then
    raise exception 'Give a number of bottles' using errcode = '22023';
  end if;
  if p_reason = 'delivery' and p_change < 0 then
    raise exception 'A delivery adds bottles' using errcode = '22023';
  end if;
  if p_reason = 'sale' and p_change > 0 then
    raise exception 'A sale takes bottles off' using errcode = '22023';
  end if;

  select * into w from wines where id = p_wine;
  if not found then
    raise exception 'No such wine' using errcode = 'P0002';
  end if;

  insert into wine_stock (wine_id, quantity) values (p_wine, 0) on conflict (wine_id) do nothing;
  select quantity into before from wine_stock where wine_id = p_wine for update;
  after := before + p_change;
  if after < 0 then
    raise exception 'Only % in stock', before using errcode = '22023';
  end if;

  update wine_stock set quantity = after, updated_at = now() where wine_id = p_wine;
  insert into stock_movements (wine_id, wine_label, reason, change, quantity_after, note, created_by, created_by_name)
  values (p_wine, wine_label(w), p_reason, p_change, after, nullif(trim(p_note), ''), auth.uid(),
          (select coalesce(nullif(full_name, ''), email) from staff where user_id = auth.uid()));

  if after = 0 and w.available then
    update wines set available = false where id = p_wine;
  elsif before = 0 and after > 0 and not w.available then
    update wines set available = true where id = p_wine;
  end if;

  return after;
end;
$$;

/** Sets the count after counting the shelf; logs the difference as a 'count'. */
create or replace function stock_count(p_wine uuid, p_quantity integer, p_note text default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  w      wines;
  before integer;
begin
  if not is_inventory_user() then
    raise exception 'Not allowed to change stock' using errcode = '42501';
  end if;
  if p_quantity is null or p_quantity < 0 then
    raise exception 'Give a count of 0 or more' using errcode = '22023';
  end if;

  select * into w from wines where id = p_wine;
  if not found then
    raise exception 'No such wine' using errcode = 'P0002';
  end if;

  select quantity into before from wine_stock where wine_id = p_wine for update;
  -- A first count is logged even when it is zero: "counted, none" is news.
  if before is not null and before = p_quantity then
    return p_quantity;
  end if;

  insert into wine_stock (wine_id, quantity, updated_at) values (p_wine, p_quantity, now())
  on conflict (wine_id) do update set quantity = excluded.quantity, updated_at = now();
  insert into stock_movements (wine_id, wine_label, reason, change, quantity_after, note, created_by, created_by_name)
  values (p_wine, wine_label(w), 'count', p_quantity - coalesce(before, 0), p_quantity, nullif(trim(p_note), ''),
          auth.uid(), (select coalesce(nullif(full_name, ''), email) from staff where user_id = auth.uid()));

  if p_quantity = 0 and w.available then
    update wines set available = false where id = p_wine;
  elsif coalesce(before, 0) = 0 and p_quantity > 0 and not w.available then
    update wines set available = true where id = p_wine;
  end if;

  return p_quantity;
end;
$$;

revoke all on function stock_move(uuid, integer, text, text) from public, anon;
revoke all on function stock_count(uuid, integer, text) from public, anon;
grant execute on function stock_move(uuid, integer, text, text) to authenticated;
grant execute on function stock_count(uuid, integer, text) to authenticated;
grant execute on function is_inventory_user() to authenticated;

-- ── The order list knows which wine a line is ───────────────────────────────
-- Until now a wine on the order list was found by its label alone, so renaming
-- a bottle quietly cut it loose. The link is kept alongside the label, not
-- instead of it: the order screen still shows and prints the label.
alter table order_items add column if not exists wine_id uuid references wines (id) on delete set null;
create index if not exists order_items_wine_idx on order_items (wine_id);

update order_items o
set wine_id = w.id
from wines w
where o.category = 'wine'
  and o.wine_id is null
  and o.name = wine_label(w)
  -- Two cellar rows with the same label: leave it unlinked rather than guess.
  and (select count(*) from wines w2 where wine_label(w2) = o.name) = 1;

/**
 * Puts a wine on the wine order list: finds its catalogue row (by link, then
 * by label), makes one if there is none, and adds the bottles to the list the
 * way the Order page does (an existing line goes up, it is not doubled).
 * Runs as the caller, so the order list's own rights still decide.
 */
create or replace function order_wine(p_wine uuid, p_quantity numeric)
returns numeric
language plpgsql
security invoker
set search_path = public
as $$
declare
  w     wines;
  item  uuid;
  total numeric;
begin
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Give a number of bottles' using errcode = '22023';
  end if;
  select * into w from wines where id = p_wine;
  if not found then
    raise exception 'No such wine' using errcode = 'P0002';
  end if;

  select id into item from order_items
  where category = 'wine' and wine_id = p_wine and not archived
  order by position limit 1;

  if item is null then
    select id into item from order_items
    where category = 'wine' and name = wine_label(w) and not archived
    order by position limit 1;
    if item is not null then
      update order_items set wine_id = p_wine where id = item;
    end if;
  end if;

  if item is null then
    insert into order_items (category, name, unit, note, position, verified, wine_id)
    values ('wine', wine_label(w), 'bottle',
            nullif(concat_ws(' · ', w.vintage::text, nullif(w.region, ''), nullif(w.country, '')), ''),
            coalesce((select max(position) from order_items where category = 'wine'), 0) + 1,
            true, p_wine)
    returning id into item;
  end if;

  insert into order_list_items (order_item_id, quantity) values (item, p_quantity)
  on conflict (order_item_id) do update set quantity = order_list_items.quantity + excluded.quantity
  returning quantity into total;

  return total;
end;
$$;

revoke all on function order_wine(uuid, numeric) from public, anon;
grant execute on function order_wine(uuid, numeric) to authenticated;

-- ── Lightspeed by file, until the API ───────────────────────────────────────
-- Sacha (2026-12-06): L-Series cannot take a product file in, and its sales
-- only come out as files (Restaurant Manager > Export data). So for now:
--
--   * the Products CSV comes in here, each Lightspeed product is linked once to
--     what it sells on our menu (a wine by the bottle or the glass, a bar
--     drink, a dish), and the admin lists what to change by hand in Lightspeed:
--     prices that differ, products to hide or show, menu lines it lacks;
--   * the Receipt items CSV comes in here, and every bottle it lists comes off
--     the stock. A receipt line seen again changes nothing; a receipt that grew
--     (or was voided) moves the stock by the difference only.
--
-- The link by Lightspeed's Product ID is what the API sync will use later too.

create table if not exists pos_products (
  product_id   text primary key,
  name         text not null,
  category     text,
  price        numeric(8,2),
  visible      boolean,
  -- What it sells here. null: not linked yet. 'none': not on our menu.
  kind         text check (kind in ('bottle', 'glass', 'drink', 'food', 'none')),
  wine_id      uuid references wines (id) on delete set null,
  drink_id     uuid references drinks (id) on delete set null,
  menu_item_id uuid references menu_items (id) on delete set null,
  seen_at      timestamptz not null default now(),
  constraint pos_products_one_target check (
    num_nonnulls(wine_id, drink_id, menu_item_id) <= 1
    and (wine_id is null or kind in ('bottle', 'glass'))
    and (drink_id is null or kind = 'drink')
    and (menu_item_id is null or kind = 'food')
  )
);

create index if not exists pos_products_wine_idx on pos_products (wine_id);

-- What Lightspeed said was sold, per receipt and product, so a file imported
-- twice counts once.
create table if not exists pos_sales (
  ref         text primary key,
  receipt_id  text not null,
  product_id  text not null,
  wine_id     uuid references wines (id) on delete set null,
  quantity    integer not null,
  sold_at     timestamptz,
  imported_at timestamptz not null default now()
);

alter table pos_products enable row level security;
alter table pos_sales enable row level security;
drop policy if exists pos_products_read on pos_products;
create policy pos_products_read on pos_products for select to authenticated using (is_inventory_user());
drop policy if exists pos_sales_read on pos_sales;
create policy pos_sales_read on pos_sales for select to authenticated using (is_inventory_user());
revoke all on pos_products, pos_sales from anon, authenticated;
grant select on pos_products, pos_sales to authenticated;

select audit_enable('pos_products');
select audit_enable('pos_sales');

/**
 * Saves Lightspeed products as a file listed them: [{product_id, name,
 * category, price, visible}]. Links already made stay. A missing price or
 * visible (the sales file has neither) keeps what was there.
 */
create or replace function pos_products_save(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  r jsonb;
  n integer := 0;
begin
  if not is_inventory_user() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    continue when coalesce(trim(r ->> 'product_id'), '') = '' or coalesce(trim(r ->> 'name'), '') = '';
    insert into pos_products (product_id, name, category, price, visible, seen_at)
    values (trim(r ->> 'product_id'), trim(r ->> 'name'), nullif(trim(r ->> 'category'), ''),
            (r ->> 'price')::numeric, (r ->> 'visible')::boolean, now())
    on conflict (product_id) do update set
      name     = excluded.name,
      category = coalesce(excluded.category, pos_products.category),
      price    = coalesce(excluded.price, pos_products.price),
      visible  = coalesce(excluded.visible, pos_products.visible),
      seen_at  = now();
    n := n + 1;
  end loop;
  return n;
end;
$$;

/** Links a Lightspeed product to what it sells here; p_kind null unlinks it. */
create or replace function pos_link(p_product text, p_kind text, p_target uuid default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not is_inventory_user() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_kind is not null and p_kind not in ('bottle', 'glass', 'drink', 'food', 'none') then
    raise exception 'Unknown kind %', p_kind using errcode = '22023';
  end if;
  if p_kind in ('bottle', 'glass', 'drink', 'food') and p_target is null then
    raise exception 'Pick what it sells' using errcode = '22023';
  end if;
  update pos_products set
    kind         = p_kind,
    wine_id      = case when p_kind in ('bottle', 'glass') then p_target end,
    drink_id     = case when p_kind = 'drink' then p_target end,
    menu_item_id = case when p_kind = 'food' then p_target end
  where product_id = p_product;
  if not found then
    raise exception 'No such Lightspeed product' using errcode = 'P0002';
  end if;
end;
$$;

/**
 * Takes the bottles a Receipt items file lists off the stock.
 * p_lines: [{receipt, product, quantity, at}], one per receipt and product
 * (the admin adds a file's lines up that way). Only products linked to a wine
 * by the bottle count; glasses, food and unlinked products are skipped and
 * counted in the answer. A wine not counted yet is left alone, but its sale is
 * remembered, so counting the shelf later does not take it off a second time.
 * Stock does not go below zero: what is missing is noted on the log line.
 */
create or replace function pos_import_sales(p_lines jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  l          jsonb;
  p          pos_products;
  w          wines;
  v_ref      text;
  v_qty      integer;
  prev       integer;
  delta      integer;
  before     integer;
  after      integer;
  seen       integer;
  who        text;
  sold       integer := 0;
  returned   integer := 0;
  already    integer := 0;
  unlinked   integer := 0;
  other      integer := 0;
  uncounted  text[] := '{}';
  short      text[] := '{}';
begin
  if not is_inventory_user() then
    raise exception 'Not allowed to change stock' using errcode = '42501';
  end if;
  select coalesce(nullif(full_name, ''), email) into who from staff where user_id = auth.uid();

  for l in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    v_qty := round((l ->> 'quantity')::numeric);
    continue when coalesce(l ->> 'receipt', '') = '' or coalesce(l ->> 'product', '') = '' or v_qty is null;

    select * into p from pos_products where product_id = l ->> 'product';
    if not found or p.kind is null then
      unlinked := unlinked + 1;
      continue;
    end if;
    if p.kind <> 'bottle' or p.wine_id is null then
      other := other + 1;
      continue;
    end if;

    v_ref := 'ls:' || (l ->> 'receipt') || ':' || (l ->> 'product');
    select quantity into prev from pos_sales where ref = v_ref for update;
    delta := v_qty - coalesce(prev, 0);
    if delta = 0 then
      already := already + 1;
      continue;
    end if;

    insert into pos_sales (ref, receipt_id, product_id, wine_id, quantity, sold_at)
    values (v_ref, l ->> 'receipt', l ->> 'product', p.wine_id, v_qty, (l ->> 'at')::timestamptz)
    on conflict (ref) do update set quantity = excluded.quantity, wine_id = excluded.wine_id, imported_at = now();

    select * into w from wines where id = p.wine_id;
    select quantity into before from wine_stock where wine_id = p.wine_id for update;
    if before is null then
      uncounted := array_append(uncounted, wine_label(w));
      continue;
    end if;

    after := greatest(before - delta, 0);
    if after = before then
      short := array_append(short, wine_label(w));
      continue;
    end if;

    select count(*) into seen from stock_movements where external_ref = v_ref or external_ref like v_ref || '#%';
    update wine_stock set quantity = after, updated_at = now() where wine_id = p.wine_id;
    insert into stock_movements (wine_id, wine_label, reason, change, quantity_after, note, source, external_ref,
                                 created_by, created_by_name)
    values (p.wine_id, wine_label(w), case when delta > 0 then 'sale' else 'correction' end,
            after - before, after,
            'Lightspeed receipt ' || (l ->> 'receipt')
              || case when delta < 0 then ', taken back' else '' end
              || case when before - delta < 0 then ', ' || (delta - before) || ' more than were counted' else '' end,
            'lightspeed', v_ref || case when seen > 0 then '#' || seen else '' end,
            auth.uid(), who);
    if before - delta < 0 then
      short := array_append(short, wine_label(w));
    end if;

    if delta > 0 then sold := sold + (before - after); else returned := returned + (after - before); end if;

    if after = 0 and w.available then
      update wines set available = false where id = p.wine_id;
    elsif before = 0 and after > 0 and not w.available then
      update wines set available = true where id = p.wine_id;
    end if;
  end loop;

  return jsonb_build_object(
    'sold', sold, 'returned', returned, 'already', already, 'unlinked', unlinked, 'other', other,
    'uncounted', (select coalesce(jsonb_agg(distinct x), '[]'::jsonb) from unnest(uncounted) x),
    'short', (select coalesce(jsonb_agg(distinct x), '[]'::jsonb) from unnest(short) x));
end;
$$;

revoke all on function pos_products_save(jsonb) from public, anon;
revoke all on function pos_link(text, text, uuid) from public, anon;
revoke all on function pos_import_sales(jsonb) from public, anon;
grant execute on function pos_products_save(jsonb) to authenticated;
grant execute on function pos_link(text, text, uuid) to authenticated;
grant execute on function pos_import_sales(jsonb) to authenticated;
