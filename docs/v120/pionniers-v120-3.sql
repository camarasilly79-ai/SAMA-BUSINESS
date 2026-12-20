-- V120.2 | Projet hors migrations automatiques. Campagne suspendue par défaut.
create table sama_internal.pioneer_campaign (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 launched_at timestamptz,
 used integer not null default 0 check(used between 0 and 100),
 check(not enabled or launched_at is not null)
);
insert into sama_internal.pioneer_campaign default values;
create table sama_internal.pioneer_tests (uid uuid primary key);
create table sama_internal.pioneers (
 business_id uuid primary key, place integer unique not null check(place between 1 and 100),
 joined_at timestamptz not null, priority_until timestamptz not null,
 installed_at timestamptz, trained_at timestamptz
);
revoke all on sama_internal.pioneer_campaign,sama_internal.pioneer_tests,sama_internal.pioneers from public,anon,authenticated;

create function sama_internal.assign_pioneer() returns trigger language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if not exists(select from sama_internal.pioneer_campaign where enabled) then return new; end if;
 if new.status is distinct from 'trial' or new.plan is distinct from 'starter'
 or new.trial_started_at is distinct from now() then return new; end if;
 update sama_internal.pioneer_campaign c set used=used+1, enabled=(used<99)
 where enabled and used<100 and exists (
 select 1 from public.businesses b where b.id=new.business_id
 and b.created_at=now() and b.created_at>=c.launched_at and b.created_by is not null
 and not exists(select from sama_internal.pioneer_tests t where t.uid=b.created_by)
 and not exists(select from sama_internal.pilot_founder f where f.uid=b.created_by)
 and not exists(select from sama_internal.pilot_actions a join public.businesses old_shop on old_shop.id=a.business_id where old_shop.created_by=b.created_by)
 ) and not exists(select from sama_internal.pioneers p where p.business_id=new.business_id)
 returning used into n;
 if found then
 insert into sama_internal.pioneers values(new.business_id,n,now(),now()+interval '30 days',null,null);
 new.trial_ends_at:=now()+interval '14 days';
 end if;
 return new;
end $$;
revoke all on function sama_internal.assign_pioneer() from public,anon,authenticated;
create trigger assign_pioneer before insert on public.subscriptions for each row execute function sama_internal.assign_pioneer();

create function public.pioneer_availability_v120() returns integer
language sql stable security definer set search_path='' as $$
 select case when enabled then 100-used else 0 end from sama_internal.pioneer_campaign where singleton
$$;
revoke all on function public.pioneer_availability_v120() from public;
grant execute on function public.pioneer_availability_v120() to anon,authenticated;
