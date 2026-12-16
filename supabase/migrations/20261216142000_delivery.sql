alter table public.sama_wa_reports add column provider_message_id text;
create unique index sama_wa_message_idx on public.sama_wa_reports(provider_message_id) where provider_message_id is not null;
