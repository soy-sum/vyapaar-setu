-- M6.2 (SPEC-phone-calls 14.5, decided 10 Dec): the seller's and buyer's state decide IGST or
-- CGST + SGST; the seller's defaults fill freight and validity when nobody says them.
-- Additive (undo: ../down/20261210010000_states_defaults.down.sql).

alter table sellers
  add column if not exists state text,
  add column if not exists default_freight_payer text not null default 'buyer',
  add column if not exists default_validity_days integer not null default 7;
alter table sellers drop constraint if exists sellers_default_freight_payer_check;
alter table sellers add constraint sellers_default_freight_payer_check check (default_freight_payer in ('buyer', 'seller'));
alter table sellers drop constraint if exists sellers_default_validity_days_check;
alter table sellers add constraint sellers_default_validity_days_check check (default_validity_days > 0);

alter table buyers add column if not exists state text;
