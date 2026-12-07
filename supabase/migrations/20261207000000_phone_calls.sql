-- Vyapaar Setu phone calls (SPEC-phone-calls section 5). Money is integer paise.
-- Only the servers (web app API routes and the call server) read and write, with the
-- service-role key. RLS is on with no policies, so the public (anon) key can read nothing:
-- products hold the seller's floor prices, and turns hold seller-only notes.

create table if not exists sellers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text,
  language text not null default 'hi-IN',
  created_at timestamptz not null default now()
);

create table if not exists buyers (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references sellers(id) on delete cascade,
  name text not null,
  phone text not null,
  language text not null default 'bn-IN',
  language_confirmed boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists products (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references sellers(id) on delete cascade,
  name text not null,                 -- grade, e.g. E6013
  size_grade text not null,           -- size in mm, e.g. 2.5
  unit text not null default 'box' check (unit in ('box', 'kg')),
  box_weight_kg numeric,
  floor_price_paise integer not null check (floor_price_paise > 0),
  list_price_paise integer check (list_price_paise > 0),
  created_at timestamptz not null default now(),
  unique (seller_id, name, size_grade, unit)
);

create table if not exists deal_calls (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references sellers(id) on delete cascade,
  buyer_id uuid not null references buyers(id) on delete cascade,
  session_id text,                    -- the call server's in-memory session
  status text not null default 'dialing_seller',
  end_reason text,
  final_terms jsonb,
  quotation jsonb,                    -- storage paths and WhatsApp results
  started_at timestamptz not null default now(),
  ended_at timestamptz
);

create table if not exists turns (
  id bigint generated always as identity primary key,
  call_id uuid not null references deal_calls(id) on delete cascade,
  seq integer not null,
  speaker text not null check (speaker in ('seller', 'buyer', 'agent1', 'agent2')),
  visibility text not null check (visibility in ('shared', 'seller_only')),
  lang text,
  original_text text,
  translated_text text,
  terms jsonb,
  created_at timestamptz not null default now(),
  unique (call_id, seq)
);

create index if not exists buyers_seller on buyers (seller_id);
create index if not exists products_seller on products (seller_id);
create index if not exists deal_calls_seller on deal_calls (seller_id, started_at desc);
create index if not exists turns_call on turns (call_id, seq);

alter table sellers enable row level security;
alter table buyers enable row level security;
alter table products enable row level security;
alter table deal_calls enable row level security;
alter table turns enable row level security;

-- Realtime on turns, for a future signed-in view. Today the app polls its own API instead.
do $$ begin
  alter publication supabase_realtime add table turns;
exception when others then null;
end $$;

-- Quotation PDFs: a private bucket; the app links to them with short-lived signed URLs.
insert into storage.buckets (id, name, public) values ('quotations', 'quotations', false)
on conflict (id) do nothing;
