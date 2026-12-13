grant usage on schema sama_internal to service_role;
grant select on sama_internal.pilot_paused to service_role;
create or replace function public.sama_recover_subscription_notices_v992() returns integer language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 update public.sama_subscription_notice_outbox set status='review',last_error='dispatch_interrupted' where status='sending' and coalesce(claimed_at,created_at)<now()-interval '15 minutes';
 get diagnostics n=row_count;
 return n;
end;$$;
revoke all on function public.sama_recover_subscription_notices_v992() from public,anon,authenticated;
grant execute on function public.sama_recover_subscription_notices_v992() to service_role;