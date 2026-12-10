-- Undo for migrations/20261210010000_states_defaults.sql.
alter table buyers drop column if exists state;
alter table sellers drop constraint if exists sellers_default_validity_days_check;
alter table sellers drop constraint if exists sellers_default_freight_payer_check;
alter table sellers
  drop column if exists state,
  drop column if exists default_freight_payer,
  drop column if exists default_validity_days;
