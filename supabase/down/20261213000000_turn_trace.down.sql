-- Undo for migrations/20261213000000_turn_trace.sql.
alter table turns drop column if exists trace;
