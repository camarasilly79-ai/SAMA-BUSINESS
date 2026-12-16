-- Keep the existing authenticated directory, onboarding and plan lookups.
-- Staff actions use the role-aware gateway. Service and function owners retain access.
revoke all privileges on table
 public.cash_registers,public.daily_reports,public.weekly_reports,public.business_periodic_reports,
 public.report_delivery_settings,public.weekly_report_recipients,public.business_staff,
 public.products,public.stock_movements,public.sales,public.sale_items,public.expenses,
 public.customers,public.categories,public.suppliers,public.sync_operations
 from anon,authenticated;
revoke insert,update,delete,truncate,references,trigger on table public.businesses,
 public.business_members,public.subscriptions from anon,authenticated;
revoke insert,delete on table public.profiles from anon,authenticated;
revoke select on public.business_members,public.businesses,public.subscriptions from anon,authenticated;
grant select(id,name) on public.businesses to authenticated;
grant select(business_id,plan,status,current_period_end,trial_ends_at,base_plan,promo_plan,
 promo_started_at,promo_ends_at,plan_started_at,upgrade_window_ends_at,billing_period,period_months)
 on public.subscriptions to authenticated;
-- One profile session per request, scoped to its authenticated account and shop.
create function app_private.end_sama_profile(p_business uuid,p_digest text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or p_business is null or p_digest is null or p_digest !~ '^[0-9a-f]{64}$' then
   raise insufficient_privilege;
 end if;
 update public.business_staff_sessions
 set revoked_at=clock_timestamp()
 where business_id=p_business and owner_user_id=auth.uid()
 and token_hash=p_digest and revoked_at is null;
end $$;
revoke all on function app_private.end_sama_profile(uuid,text) from public,anon;
grant execute on function app_private.end_sama_profile(uuid,text) to authenticated;
create function public.end_sama_profile(p_business uuid,p_digest text)
returns void language sql security invoker set search_path='' as $$
 select app_private.end_sama_profile(p_business,p_digest)
$$;
revoke all on function public.end_sama_profile(uuid,text) from public,anon;
grant execute on function public.end_sama_profile(uuid,text) to authenticated;

do $check$
declare rel text;
begin
 foreach rel in array array['sales','expenses','cash_registers','daily_reports','products','business_staff','report_delivery_settings'] loop
  if has_table_privilege('authenticated','public.'||rel,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
   or has_table_privilege('anon','public.'||rel,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
   or not has_table_privilege('service_role','public.'||rel,'SELECT') then raise exception 'Unexpected permissions on %',rel;end if;
 end loop;
 if not has_column_privilege('authenticated','public.businesses','name','SELECT')
  or not has_column_privilege('authenticated','public.subscriptions','plan','SELECT')
  or has_column_privilege('authenticated','public.businesses','phone','SELECT')
  or has_function_privilege('anon','public.end_sama_profile(uuid,text)','EXECUTE')
  or not has_function_privilege('authenticated','public.end_sama_profile(uuid,text)','EXECUTE') then raise exception 'Unexpected role grants';end if;
end $check$;
