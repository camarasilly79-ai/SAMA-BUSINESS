alter table public.report_delivery_settings
 drop constraint report_delivery_settings_channel_check,
 drop constraint report_delivery_settings_recipient_check,
 add constraint report_delivery_settings_channel_check check(channel in ('email','whatsapp','both')),
 add constraint report_delivery_settings_recipient_check check(
 (channel='email' or nullif(trim(recipient_phone),'') is not null)
 and (channel='whatsapp' or nullif(trim(recipient_email),'') is not null));
create table public.sama_report_checks(
 business_id uuid primary key references public.businesses(id) on delete cascade,
 verified_phone text, verified_at timestamptz, pending_phone text,
 digest text, requested_at timestamptz, attempts int default 0, requests int default 0, window_start timestamptz);
alter table public.sama_report_checks enable row level security;
revoke all on public.sama_report_checks from public,anon,authenticated;
grant select,insert,update on public.sama_report_checks to service_role;

create function public.sama_report_check(p_business uuid,p_phone text,p_digest text,p_start boolean)
returns text language plpgsql security invoker set search_path='' as $$
declare c public.sama_report_checks%rowtype;
begin
 if p_phone !~ '^\+[1-9][0-9]{9,14}$' or length(p_digest)<>64 then return 'invalid'; end if;
 perform pg_advisory_xact_lock(hashtext(p_phone));
 insert into public.sama_report_checks(business_id) values(p_business) on conflict do nothing;
 select * into c from public.sama_report_checks where business_id=p_business for update;
 if p_start then
   if c.requested_at>now()-interval '60 seconds' or (c.window_start>now()-interval '1 hour' and c.requests>=4)
    or exists(select 1 from public.sama_report_checks where pending_phone=p_phone and requested_at>now()-interval '60 seconds') then return 'limit'; end if;
   update public.sama_report_checks set pending_phone=p_phone,digest=p_digest,requested_at=now(),attempts=0,
    requests=case when window_start>now()-interval '1 hour' then requests+1 else 1 end,
    window_start=case when window_start>now()-interval '1 hour' then window_start else now() end where business_id=p_business;
   return 'ready';
 end if;
 if c.digest is null or c.pending_phone is distinct from p_phone or c.requested_at<now()-interval '10 minutes' or c.attempts>=5 then return 'expired'; end if;
 if c.digest is distinct from p_digest then
   update public.sama_report_checks set attempts=attempts+1 where business_id=p_business;
   return 'invalid';
 end if;
 update public.sama_report_checks set verified_phone=p_phone,verified_at=now(),digest=null,pending_phone=null where business_id=p_business;
 return 'verified';
end;$$;
revoke all on function public.sama_report_check(uuid,text,text,boolean) from public,anon,authenticated;
grant execute on function public.sama_report_check(uuid,text,text,boolean) to service_role;

create function public.sama_guard_report_contact() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.enabled and new.channel in ('both','whatsapp') and not exists(
 select 1 from public.sama_report_checks where business_id=new.business_id and verified_phone=new.recipient_phone and verified_at is not null)
 then raise exception 'Numéro WhatsApp non vérifié'; end if;
 new.updated_at=clock_timestamp();
 return new;
end;$$;
revoke all on function public.sama_guard_report_contact() from public,anon,authenticated;
create trigger guard_report_contact before insert or update on public.report_delivery_settings for each row execute function public.sama_guard_report_contact();
alter table public.sama_wa_reports add column retry_at timestamptz, add column first_queued_at timestamptz default now();
create or replace function public.sama_queue_wa_report() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.sama_wa_reports(source,report_id,business_id,settings_id,settings_updated)
 select tg_table_name,new.id,new.business_id,s.id,s.updated_at from public.report_delivery_settings s

 where s.business_id=new.business_id and s.channel in ('whatsapp','both') and s.enabled and s.updated_at is not null
 on conflict do nothing;
 return new;
exception when others then raise warning 'WhatsApp report queue failed %',SQLSTATE; return new;
end;$$;