-- Barcodes on bottles and bar drinks.
--
-- Sacha (2026-12-06): scan a barcode with the phone or iPad camera when adding
-- or editing a wine or a bar drink, and keep it on the item, so Stock taking
-- can count bottles by scanning them (Scan bottles on the Stock page).
--
-- A list, not one value: a wine can come in with a new label or from another
-- supplier and carry a second code, and the same code can sit on two rows (two
-- vintages of one wine share a barcode; the scanner then asks which one). So
-- no unique index; the GIN index only makes "which items carry this code" fast.
--
-- Not secret: the code is printed on the bottle, so it can sit on `wines`,
-- which the website reads as anon.

alter table wines add column if not exists barcodes text[] not null default '{}';
alter table drinks add column if not exists barcodes text[] not null default '{}';

create index if not exists wines_barcodes_idx on wines using gin (barcodes);
create index if not exists drinks_barcodes_idx on drinks using gin (barcodes);

/**
 * Adds (p_on true) or removes (p_on false) one barcode on a wine or a bar
 * drink, without reading the list first, so two phones scanning at once never
 * drop each other's code. Spaces and dashes typed by hand are taken out.
 *
 * Runs as the caller: the same rights that let a login change a wine or a
 * drink decide whether it may change its barcodes.
 */
create or replace function set_barcode(p_table text, p_id uuid, p_code text, p_on boolean default true)
returns text[]
language plpgsql
security invoker
set search_path = public
as $$
declare
  code   text := regexp_replace(coalesce(p_code, ''), '[\s-]+', '', 'g');
  result text[];
begin
  if code = '' then
    raise exception 'Give a barcode' using errcode = '22023';
  end if;
  if length(code) > 64 then
    raise exception 'That barcode is too long' using errcode = '22023';
  end if;

  if p_table = 'wines' then
    update wines
    set barcodes = case when p_on then array_append(array_remove(barcodes, code), code)
                        else array_remove(barcodes, code) end
    where id = p_id
    returning barcodes into result;
  elsif p_table = 'drinks' then
    update drinks
    set barcodes = case when p_on then array_append(array_remove(barcodes, code), code)
                        else array_remove(barcodes, code) end
    where id = p_id
    returning barcodes into result;
  else
    raise exception 'Unknown table %', p_table using errcode = '22023';
  end if;

  if not found then
    raise exception 'Not found, or not allowed to change it' using errcode = 'P0002';
  end if;
  return result;
end;
$$;

revoke all on function set_barcode(text, uuid, text, boolean) from public, anon;
grant execute on function set_barcode(text, uuid, text, boolean) to authenticated;
