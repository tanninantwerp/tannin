-- Erase from the Logs list, without destroying the record.
--
-- Tawat and Sacha swipe an entry away to tidy the list. The row stays in the
-- table, marked hidden, so nobody can remove the trace of a change for good
-- from the admin (Sacha did not want a list of erased entries). Only the log viewers
-- (is_log_viewer) can do this, and only these two columns can change.

alter table audit_log add column if not exists hidden_at timestamptz;
alter table audit_log add column if not exists hidden_by uuid;

drop policy if exists audit_log_hide on audit_log;
create policy audit_log_hide on audit_log for update to authenticated
  using (is_log_viewer()) with check (is_log_viewer());

revoke update on audit_log from authenticated;
grant update (hidden_at, hidden_by) on audit_log to authenticated;
