-- Only new closures. Store references, not financial details or recipient addresses.
create table app_private.report_recovery_1173(
 report_id uuid references public.daily_reports(id) on delete cascade,
 business_id uuid not null references public.businesses(id) on delete cascade,
 weekly boolean not null,
 settings_stamp timestamptz,
 registered_at timestamptz not null default clock_timestamp(),
 due_at timestamptz not null default (clock_timestamp()+interval '3 minutes'),
 attempts smallint not null default 0,
 primary key(report_id,weekly)
);
alter table app_private.report_recovery_1173 enable row level security;
revoke all on app_private.report_recovery_1173 from public,anon,authenticated,service_role;
create index recovery_due_1173 on app_private.report_recovery_1173(business_id,due_at);
create function app_private.track_closure_1173() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into app_private.report_recovery_1173(report_id,business_id,weekly,settings_stamp)
 select new.id,new.business_id,false,s.updated_at from public.report_delivery_settings s
 where s.business_id=new.business_id and s.enabled and s.channel in ('email','both')
 on conflict do nothing;
 if extract(isodow from new.business_date)=7 then
  insert into app_private.report_recovery_1173(report_id,business_id,weekly)
   values(new.id,new.business_id,true) on conflict do nothing;
 end if;
 return null;
end $$;
revoke all on function app_private.track_closure_1173 from public,anon,authenticated;
create trigger track_closure_1173 after insert on public.daily_reports for each row execute function app_private.track_closure_1173();

create function public.claim_reports_1173(p_token text) returns jsonb language plpgsql security definer set search_path='' as $$
declare b uuid; rows_ jsonb;
begin
 select s.business_id into b from public.business_staff_sessions s join public.business_members m
 on m.business_id=s.business_id and m.user_id=s.owner_user_id and m.role='owner'
 where s.token_hash=p_token and s.role='owner' and s.revoked_at is null and s.expires_at>now();
 if b is null then raise exception 'Session propriétaire requise.';end if;
 delete from app_private.report_recovery_1173 where business_id=b and registered_at<=now()-interval '23 hours';
 with due as (
  select q.report_id,q.weekly,d.business_date
  from app_private.report_recovery_1173 q
  join public.daily_reports d on d.id=q.report_id and d.business_id=q.business_id
  join public.cash_registers c on c.id=d.register_id and c.business_id=b and c.status='closed'
  left join public.weekly_reports w on q.weekly and w.business_id=b and w.week_end=d.business_date
  where q.business_id=b and q.due_at<=now() and q.attempts<6
  and (case when q.weekly then w.email_status is distinct from 'sent' and w.email_sent_at is null
    else d.email_status is distinct from 'sent' and d.email_sent_at is null and exists(
      select 1 from public.report_delivery_settings s where s.business_id=b and s.enabled
      and s.channel in ('email','both') and s.updated_at is not distinct from q.settings_stamp) end)
  order by d.business_date,q.weekly limit 12 for update of q skip locked
 ), reserved as (
  update app_private.report_recovery_1173 q set attempts=q.attempts+1,
    due_at=now()+interval '5 minutes'*(1<<q.attempts)
  from due where q.report_id=due.report_id and q.weekly=due.weekly
  returning q.report_id,q.weekly,due.business_date
 )
 select coalesce(jsonb_agg(to_jsonb(r) order by business_date,weekly),'[]'::jsonb) into rows_ from reserved r;
 return jsonb_build_object('business_id',b,'reports',rows_);
end $$;
revoke all on function public.claim_reports_1173 from public,anon,authenticated;
grant execute on function public.claim_reports_1173 to service_role;
