-- M6.3 (SPEC-phone-calls 14.6): the live quotation card while a call runs, written by the call
-- server and polled by the seller's app. Seller only (it has her floors); RLS stays on with no
-- policies, so only the service role reads it. Additive (undo: ../down/20261210020000_call_live.down.sql).
alter table calls add column if not exists live jsonb;
