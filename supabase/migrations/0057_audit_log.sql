-- The change log: every insert, update and delete, by whom and when.
--
-- Written by triggers, so nothing in the apps has to remember to log: a change
-- made from the admin, from the website, from a server route or straight in the
-- Supabase dashboard all land here the same way.
--
-- Who:
--   - a signed-in admin user           -> their user id and login
--   - a server route with the service  -> "server", or the admin user the route
--     key (Stripe webhook, People API)    acted for when it says so in the
--                                         x-audit-user header (only trusted
--                                         from the service role)
--   - a website visitor (anon key)     -> "website"
--   - anything else (SQL editor, cron) -> "database"
--
-- Only two logins read it: tawat and sacha (see is_log_viewer). Nobody can write to it
-- except these triggers, so nobody can tidy their own tracks.
--
-- New tables: add `select audit_enable('<table>');` to the migration that
-- creates them. A test fails if a public table is left out.

create table if not exists audit_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor_id    uuid,
  actor       text not null,
  actor_kind  text not null check (actor_kind in ('staff', 'server', 'website', 'database')),
  table_name  text not null,
  record_id   text,
  label       text,
  action      text not null check (action in ('insert', 'update', 'delete', 'pin')),
  -- update: { column: [old, new] } for the columns that changed.
  -- insert/delete: the whole row.
  changes     jsonb not null default '{}'::jsonb
);

create index if not exists audit_log_at_idx on audit_log (at desc);
create index if not exists audit_log_table_idx on audit_log (table_name, at desc);
create index if not exists audit_log_actor_idx on audit_log (actor_id, at desc);

/*
 * Never logged as values. Booking links carry a manage token; nothing here
 * should turn the log into a way to read one.
 */
create or replace function audit_redact(row_data jsonb)
returns jsonb
language plpgsql
immutable
as $$
declare
  k text;
  out jsonb := row_data;
begin
  for k in select jsonb_object_keys(row_data) loop
    if k ~* '(password|token|secret)' then
      out := jsonb_set(out, array[k], to_jsonb('(hidden)'::text));
    end if;
  end loop;
  return out;
end;
$$;

/* Who is making this change, and through what. */
create or replace function audit_actor(out actor_id uuid, out actor text, out actor_kind text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  claims  jsonb;
  headers jsonb;
  role_   text;
  via     text;
begin
  actor_id := auth.uid();

  begin
    claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  exception when others then claims := null;
  end;
  begin
    headers := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then headers := null;
  end;
  role_ := claims ->> 'role';

  if actor_id is null and role_ = 'service_role' then
    via := headers ->> 'x-audit-user';
    if via ~* '^[0-9a-f-]{36}$' then
      actor_id := via::uuid;
    end if;
  end if;

  if actor_id is not null then
    select coalesce(to_jsonb(u) ->> 'email', actor_id::text) into actor
    from auth.users u where u.id = actor_id;
    actor := coalesce(actor, actor_id::text);
    actor_kind := case when role_ = 'service_role' then 'server' else 'staff' end;
  elsif role_ = 'service_role' then
    actor := 'server';
    actor_kind := 'server';
  elsif role_ = 'anon' then
    actor := 'website';
    actor_kind := 'website';
  else
    actor := coalesce(session_user::text, 'database');
    actor_kind := 'database';
  end if;
end;
$$;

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

  select * into who from audit_actor();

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

/* Turn the log on for one table. Safe to call twice. */
create or replace function audit_enable(tbl text)
returns void
language plpgsql
as $$
begin
  execute format('drop trigger if exists audit_row on %I', tbl);
  execute format(
    'create trigger audit_row after insert or update or delete on %I for each row execute function audit_row()',
    tbl
  );
end;
$$;

/*
 * Every table in public, bar two: the log itself, and booking_throttle, which
 * is a rate-limit counter the website bumps on every booking attempt.
 */
do $$
declare
  t text;
begin
  for t in
    select tablename from pg_tables
    where schemaname = 'public' and tablename not in ('audit_log', 'booking_throttle')
  loop
    perform audit_enable(t);
  end loop;
end;
$$;

/*
 * PIN changes. Supabase Auth writes them, not the apps, so the trigger sits on
 * auth.users and fires only when the password hash changes (every sign-in also
 * updates that row; those are not changes). The hash itself is never copied.
 * Skipped where auth.users has no such column (the test database).
 */
create or replace function audit_pin_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  who record;
begin
  select * into who from audit_actor();
  insert into audit_log (actor_id, actor, actor_kind, table_name, record_id, label, action, changes)
  values (
    who.actor_id,
    -- Supabase Auth makes the change on its own connection, so it cannot say
    -- whether the person changed their own PIN or People set it for them.
    case when who.actor_kind = 'database' then 'auth' else who.actor end,
    who.actor_kind,
    'auth.users',
    new.id::text,
    to_jsonb(new) ->> 'email',
    'pin',
    '{}'::jsonb
  );
  return null;
end;
$$;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'auth' and table_name = 'users' and column_name = 'encrypted_password'
  ) then
    execute 'drop trigger if exists audit_pin_change on auth.users';
    execute 'create trigger audit_pin_change after update of encrypted_password on auth.users
             for each row when (old.encrypted_password is distinct from new.encrypted_password)
             execute function public.audit_pin_change()';
  end if;
end;
$$;

/*
 * Who may read the log: the logins `tawat` and `sacha`, and only while active on the staff
 * list. A named person rather than a permission on purpose: a permission is
 * something anyone with People could hand themselves.
 */
create or replace function is_log_viewer()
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
      and lower(to_jsonb(u) ->> 'email') in ('tawat@staff.ta-nnin.be', 'sacha@staff.ta-nnin.be')
  );
end;
$$;

alter table audit_log enable row level security;

drop policy if exists audit_log_read on audit_log;
create policy audit_log_read on audit_log for select to authenticated using (is_log_viewer());

revoke all on audit_log from anon, authenticated;
grant select on audit_log to authenticated;

revoke all on function audit_enable(text) from public, anon, authenticated;
revoke all on function audit_actor() from public, anon, authenticated;
grant execute on function is_log_viewer() to authenticated;
