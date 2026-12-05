-- Change log: leave out changes made straight in the database.
--
-- Sacha (2026-12-05): entries shown as "Database (postgres)" are noise. They
-- come from the Supabase SQL editor (migrations, a voucher reset, a menu
-- update pasted in by hand), not from anyone using the admin or the website.
-- From now on the trigger skips them, and the ones already in the log go.
--
-- Still logged: staff in the admin, server routes (Stripe, People, crons) and
-- website visitors. PIN changes stay too: Supabase Auth writes those on its own
-- connection and the Logs list shows them as "Login system" (audit_pin_change).
--
-- Safe to run again.

create or replace function audit_row()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  old_j   jsonb;
  new_j   jsonb;
  row_j   jsonb;
  diff    jsonb := '{}'::jsonb;
  k       text;
  who     record;
begin
  select * into who from audit_actor();
  -- Straight in the database (SQL editor, migrations): not logged.
  if who.actor_kind = 'database' then return null; end if;

  if tg_op in ('UPDATE', 'DELETE') then old_j := audit_redact(to_jsonb(old)); end if;
  if tg_op in ('UPDATE', 'INSERT') then new_j := audit_redact(to_jsonb(new)); end if;
  row_j := coalesce(new_j, old_j);

  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(new_j) loop
      continue when k = 'updated_at';
      if (old_j -> k) is distinct from (new_j -> k) then
        diff := diff || jsonb_build_object(k, jsonb_build_array(old_j -> k, new_j -> k));
      end if;
    end loop;
    -- A save that changed nothing is not a change.
    if diff = '{}'::jsonb then return null; end if;
  else
    diff := row_j;
  end if;

  insert into audit_log (actor_id, actor, actor_kind, table_name, record_id, label, action, changes)
  values (
    who.actor_id,
    who.actor,
    who.actor_kind,
    tg_table_name,
    coalesce(row_j ->> 'id', row_j ->> 'user_id', row_j ->> 'key', row_j ->> 'slug', row_j ->> 'code'),
    left(coalesce(
      row_j ->> 'name', row_j ->> 'title', row_j ->> 'full_name', row_j ->> 'label',
      row_j ->> 'key', row_j ->> 'slug', row_j ->> 'code', row_j ->> 'email', row_j ->> 'guest_name'
    ), 200),
    lower(tg_op),
    diff
  );
  return null;
end;
$$;

-- The ones already logged, bar PIN changes ("Login system").
delete from audit_log
where actor_kind = 'database'
  and action <> 'pin';
