-- "Behind the call" (13 Dec): each turn's trace (what Setu heard, what the AI proposed, what our
-- code checked, held back or changed). Seller only: it may hold her floor; RLS stays on, service
-- role only. Additive (undo: ../down/20261213000000_turn_trace.down.sql).
alter table turns add column if not exists trace jsonb;
