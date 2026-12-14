-- Wine list order saved in one go (2026-12-14). Tannin staff could move a
-- wine up or down only a few times before the admin needed a refresh.
--
-- Before: each Move up or Move down sent two separate updates (swap the two
-- positions). Quick taps, or two people reordering at the same time on two
-- devices, let those updates land out of order, which left two wines on the
-- same position. A swap between two equal positions changes nothing, so the
-- wine seemed stuck until a refresh. Live on 2026-12-14: Rose, Sparkling and
-- Spanish reds had such doubles.
--
-- reorder_wines(p_ids) takes the whole order of one section, first wine
-- first, and gives them positions 1, 2, 3... in one transaction. Only rows
-- whose position really changes are written (so the change log stays short).
-- The rows are locked in id order first, so two devices saving at once wait
-- for each other instead of deadlocking; the last save wins, with no doubles.
--
-- security invoker: the caller's own row-level security applies, so only a
-- login with the drinks permission ("drinks write wines") can change order.
--
-- Safe to run again. Safe with the current live admin (it does not call this
-- yet) and the website (it only reads position).

create or replace function reorder_wines(p_ids uuid[])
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
    raise exception 'reorder_wines: too many wines (%).', array_length(p_ids, 1);
  end if;
  if (select count(distinct x) from unnest(p_ids) x) <> array_length(p_ids, 1) then
    raise exception 'reorder_wines: a wine is listed twice.';
  end if;

  perform 1 from wines where id = any (p_ids) order by id for update;

  update wines w
     set position = o.ord::int
    from unnest(p_ids) with ordinality as o (id, ord)
   where w.id = o.id
     and w.position is distinct from o.ord::int;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function reorder_wines(uuid[]) from public, anon;
grant execute on function reorder_wines(uuid[]) to authenticated;
