-- M6.1 (SPEC-phone-calls 14.2): a buyer has many deals; a deal has one or more calls and
-- several documents (summary, bill). Additive and reversible (undo: ../down/20261210000000_deals.down.sql):
-- new tables and columns only, nothing dropped. The old deal_calls table and its rows stay as they
-- are; each of its rows is copied into one deal + one call with the same id, and turns now point
-- at calls (the only constraint moved). Money stays in integer paise; RLS stays on with no policies.

-- ---- New details for documents and the seller app (filled in M6.2–M6.6) ----

alter table sellers
  add column if not exists business_name text,
  add column if not exists city text,
  add column if not exists gstin text,
  add column if not exists certifications text,
  add column if not exists bill_type text not null default 'estimate',
  add column if not exists default_gst_rate numeric not null default 18,
  -- 'advance', 'on_delivery' or 'credit_<days>', e.g. 'credit_30'
  add column if not exists default_payment_terms text;
alter table sellers drop constraint if exists sellers_bill_type_check;
alter table sellers add constraint sellers_bill_type_check check (bill_type in ('tax_invoice', 'estimate'));

alter table buyers
  add column if not exists company text,
  add column if not exists city text;

alter table products
  add column if not exists hsn_code text,
  -- null: the seller's default_gst_rate
  add column if not exists gst_rate numeric;

-- ---- Deals ----

create table if not exists deals (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references sellers(id) on delete cascade,
  buyer_id uuid not null references buyers(id) on delete cascade,
  title text not null,
  status text not null default 'drafting'
    check (status in ('drafting', 'agreed_on_call', 'summary_sent', 'changes_asked', 'order_confirmed', 'bill_sent', 'paid')),
  terms jsonb,                 -- the agreed terms, from the deal engine (no floor prices)
  still_to_agree jsonb,        -- required terms not yet agreed (M6.2)
  credit_days integer check (credit_days >= 0),
  bill_date date,
  due_date date,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists deals_seller on deals (seller_id, updated_at desc);
create index if not exists deals_buyer on deals (buyer_id, updated_at desc);

create or replace function deals_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists deals_touch on deals;
create trigger deals_touch before update on deals for each row execute function deals_touch();

-- ---- Calls (was deal_calls) ----

create table if not exists calls (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references deals(id) on delete cascade,
  seller_id uuid not null references sellers(id) on delete cascade,
  buyer_id uuid not null references buyers(id) on delete cascade,
  path text check (path in ('phone', 'app')),   -- null: not recorded (calls before 10 Dec)
  session_id text,                              -- the call server's in-memory session
  status text not null default 'dialing_seller',
  end_reason text,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create index if not exists calls_deal on calls (deal_id, started_at desc);
create index if not exists calls_seller on calls (seller_id, started_at desc);

-- ---- Documents: the WhatsApp summary and the bill, versioned, one per language ----

create table if not exists documents (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references deals(id) on delete cascade,
  -- 'quotation': the M5 per-language PDF sent after a confirmed call, until M6.4 replaces it
  kind text not null check (kind in ('summary', 'proforma', 'estimate', 'quotation')),
  version integer not null default 1,
  recipient text check (recipient in ('seller', 'buyer')),
  lang text,
  text text,
  pdf_path text,               -- in the private 'quotations' bucket
  sent_at timestamptz,
  wa_message_id text,
  buyer_reply text check (buyer_reply in ('confirm', 'change')),
  replied_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists documents_deal on documents (deal_id, kind, version);

alter table deals enable row level security;
alter table calls enable row level security;
alter table documents enable row level security;

-- ---- Copy each old deal_calls row into one deal + one call (same id; safe to run twice) ----

insert into deals (id, seller_id, buyer_id, title, status, terms, credit_days, created_at, updated_at)
select
  dc.id,
  dc.seller_id,
  dc.buyer_id,
  coalesce(b.name, 'Buyer') || ' · ' || to_char(dc.started_at at time zone 'Asia/Kolkata', 'DD Mon YYYY'),
  case when dc.status = 'confirmed' then 'agreed_on_call' else 'drafting' end,
  dc.final_terms,
  nullif(dc.final_terms #>> '{terms,creditDays}', '')::integer,
  dc.started_at,
  coalesce(dc.ended_at, dc.started_at)
from deal_calls dc
left join buyers b on b.id = dc.buyer_id
on conflict (id) do nothing;

insert into calls (id, deal_id, seller_id, buyer_id, path, session_id, status, end_reason, started_at, ended_at)
select dc.id, dc.id, dc.seller_id, dc.buyer_id, null, dc.session_id, dc.status, dc.end_reason, dc.started_at, dc.ended_at
from deal_calls dc
on conflict (id) do nothing;

-- ---- Turns now belong to calls (every old call_id exists there, with the same id) ----

alter table turns drop constraint if exists turns_call_id_fkey;
alter table turns add constraint turns_call_id_fkey foreign key (call_id) references calls(id) on delete cascade;
