-- Undo for migrations/20261210020000_call_live.sql.
alter table calls drop column if exists live;
