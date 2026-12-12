-- Demo safety (12 Dec): each inbound WhatsApp message is handled once, keyed by the provider's
-- own message id (Twilio MessageSid, Meta wamid). Service role only (RLS on, no policies).
-- Additive (undo: ../down/20261212000000_inbound_messages.down.sql).
create table if not exists inbound_messages (
  provider text not null check (provider in ('twilio', 'meta')),
  message_id text not null,
  received_at timestamptz not null default now(),
  primary key (provider, message_id)
);
alter table inbound_messages enable row level security;
