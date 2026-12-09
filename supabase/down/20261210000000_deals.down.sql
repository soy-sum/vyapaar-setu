-- Undo for migrations/20261210000000_deals.sql. Run by hand only if M6 must be rolled back.
-- Nothing is lost: calls made after the migration are first copied back into deal_calls (with
-- their deal's terms), then turns point at deal_calls again, then the new tables and columns go.

insert into deal_calls (id, seller_id, buyer_id, session_id, status, end_reason, final_terms, started_at, ended_at)
select c.id, c.seller_id, c.buyer_id, c.session_id, c.status, c.end_reason, d.terms, c.started_at, c.ended_at
from calls c
join deals d on d.id = c.deal_id
on conflict (id) do nothing;

alter table turns drop constraint if exists turns_call_id_fkey;
alter table turns add constraint turns_call_id_fkey foreign key (call_id) references deal_calls(id) on delete cascade;

drop table if exists documents;
drop table if exists calls;
drop trigger if exists deals_touch on deals;
drop table if exists deals;
drop function if exists deals_touch();

alter table products drop column if exists hsn_code, drop column if exists gst_rate;
alter table buyers drop column if exists company, drop column if exists city;
alter table sellers drop constraint if exists sellers_bill_type_check;
alter table sellers
  drop column if exists business_name,
  drop column if exists city,
  drop column if exists gstin,
  drop column if exists certifications,
  drop column if exists bill_type,
  drop column if exists default_gst_rate,
  drop column if exists default_payment_terms;
