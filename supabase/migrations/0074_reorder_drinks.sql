-- Bar list order saved in one go (2026-12-22). Sacha asked to move drinks up
-- and down in Admin > Bar with a drag grip on the right, the same way as the
-- wine list (0072).
--
-- reorder_drinks(p_ids) takes the whole order of one bar section, first drink
-- first, and gives them positions 1, 2, 3... in one transaction. Only rows
-- whose position really changes are written (so the change log stays short).
-- The rows are locked in id order first, so two devices saving at once wait
-- for each other; the last save wins, with no two drinks on one position.
--
-- security invoker: the caller's own row-level security applies, so only a
-- staff login that may update drinks can change the order.
--
-- Safe to run again. The admin works before this has run: it then writes the
-- changed rows one by one. The website only reads position.

create or replace function reorder_drinks(p_ids uuid[])
returns int
language plpgsql
security invoker
set search_path = public
as $$
declare
  n int;
begin
  if p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0 then
    return 0;
  end if;
  if array_length(p_ids, 1) > 1000 then
    raise exception 'reorder_drinks: too many drinks (%).', array_length(p_ids, 1);
  end if;
  if (select count(distinct x) from unnest(p_ids) x) <> array_length(p_ids, 1) then
    raise exception 'reorder_drinks: a drink is listed twice.';
  end if;

  perform 1 from drinks where id = any (p_ids) order by id for update;

  update drinks d
     set position = o.ord::int
    from unnest(p_ids) with ordinality as o (id, ord)
   where d.id = o.id
     and d.position is distinct from o.ord::int;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function reorder_drinks(uuid[]) from public, anon;
grant execute on function reorder_drinks(uuid[]) to authenticated;
