create table public.sama_subscription_notice_outbox (
 id uuid primary key default gen_random_uuid(),
 subscription_id uuid not null references public.subscriptions(id),
 business_id uuid not null,
 user_id uuid not null,
 kind text not null check(kind in ('j7','j3','j1','expired','promotion')),
 milestone timestamptz not null,
 plan text not null,
 status text not null default 'pending' check(status in ('pending','sending','sent','review','cancelled')),
 created_at timestamptz not null default now(),
 claimed_at timestamptz, sent_at timestamptz, provider_email_id text,last_error text,
 unique(subscription_id,user_id,kind,milestone)
);
alter table public.sama_subscription_notice_outbox enable row level security;
revoke all on public.sama_subscription_notice_outbox from public,anon,authenticated;
grant select,insert,update on public.sama_subscription_notice_outbox to service_role;
create index on public.sama_subscription_notice_outbox(created_at) where status='pending';
create view public.sama_subscription_notice_candidates with (security_invoker=true) as
with effective as (
 select s.id,s.business_id,coalesce(s.base_plan,s.plan) as plan,s.status,
 case when s.promo_plan is not null and s.promo_started_at is not null and s.promo_ends_at is not null and s.promo_ends_at>s.promo_started_at and s.promo_ends_at>=coalesce(s.current_period_end,s.trial_ends_at) then s.promo_ends_at
 when s.status='trial' then s.trial_ends_at
 when s.paid_since is null and s.trial_ends_at is not null and s.status='past_due' then s.trial_ends_at
 else s.current_period_end end as deadline,
 s.promo_plan,s.promo_started_at,s.promo_ends_at
 from public.subscriptions s where s.status in ('active','trial','past_due') and not exists(select 1 from sama_internal.pilot_paused x where x.business_id=s.business_id)
), due as (
 select e.*, ((deadline at time zone 'Africa/Dakar')::date-(now() at time zone 'Africa/Dakar')::date) as days_left from effective e
), events as (
 select id,business_id,plan,deadline as milestone,case when days_left=7 and deadline>now() then 'j7' when days_left=3 and deadline>now() then 'j3' when days_left=1 and deadline>now() then 'j1' when days_left=0 and deadline<=now() then 'expired' end as kind from due
 union all
 select id,business_id,promo_plan,promo_started_at,'promotion' from due where promo_plan is not null and promo_started_at<=now() and promo_ends_at>now() and (promo_started_at at time zone 'Africa/Dakar')::date=(now() at time zone 'Africa/Dakar')::date
)
select e.id as subscription_id,e.business_id,m.user_id,e.kind,e.milestone,e.plan from events e join public.business_members m on m.business_id=e.business_id and m.role='owner' where e.kind is not null and e.milestone is not null;
revoke all on public.sama_subscription_notice_candidates from public,anon,authenticated;
grant select on public.sama_subscription_notice_candidates to service_role;
create function public.sama_enqueue_subscription_notices_v992() returns integer language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 insert into public.sama_subscription_notice_outbox(subscription_id,business_id,user_id,kind,milestone,plan)
 select subscription_id,business_id,user_id,kind,milestone,plan from public.sama_subscription_notice_candidates
 on conflict(subscription_id,user_id,kind,milestone) do nothing;
 get diagnostics n=row_count;
 return n;
end;$$;
revoke all on function public.sama_enqueue_subscription_notices_v992() from public,anon,authenticated;
grant execute on function public.sama_enqueue_subscription_notices_v992() to service_role;
