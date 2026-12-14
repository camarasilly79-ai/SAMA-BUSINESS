-- One counter per shop, no questions or answers stored.
create table sama_internal.assistant_usage (
 shop uuid primary key references public.businesses(id) on delete cascade,
 usage_day date not null, calls integer not null, last_call timestamptz not null
);
alter table sama_internal.assistant_usage enable row level security;
revoke all on sama_internal.assistant_usage from public,anon,authenticated;
create function public.sama_assistant_reserve(p_shop uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare d date := (now() at time zone 'Africa/Dakar')::date;
begin
 insert into sama_internal.assistant_usage as u(shop,usage_day,calls,last_call)
 values(p_shop,d,1,now())
 on conflict(shop) do update set usage_day=d,
 calls=case when u.usage_day=d then u.calls+1 else 1 end,last_call=now()
 where (u.usage_day<>d or u.calls<20) and u.last_call<=now()-interval '5 seconds';
 return found;
end;
$$;
revoke all on function public.sama_assistant_reserve(uuid) from public,anon,authenticated;
grant execute on function public.sama_assistant_reserve(uuid) to service_role;
