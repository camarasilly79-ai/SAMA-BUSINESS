begin;
do $$
declare
 u uuid:=(select uid from sama_internal.pilot_founder limit 1);
 b uuid; ref text; r jsonb; m int; price int; expiry timestamptz;
begin

 ref:='test_v94_'||gen_random_uuid();
 insert into public.businesses(name,created_by) values(ref,u) returning id into b;
 insert into public.business_members(business_id,user_id,role) values(b,u,'owner');
 expiry:=now()+interval '28 days';
 insert into public.subscriptions(business_id,plan,base_plan,status,plan_started_at,current_period_end,upgrade_window_ends_at)
 values(b,'business','business','active',now()-interval '4 days',expiry,now()-interval '1 day');
 insert into public.subscription_payments(business_id,user_id,plan,amount,order_reference,billing_period,period_months,status,is_upgrade,previous_plan,credit_amount)
 values(b,u,'premium',4600,ref,'monthly',1,'pending',true,'business',5000);
 r:=public.process_unitechpay_subscription_payment(ref,4600,ref,'{}');
 assert r->>'ok'='false';
 assert exists(select from public.subscriptions where business_id=b and plan='business' and current_period_end=expiry);

 update public.subscription_payments set status='expired' where order_reference=ref;
 ref:='test_v96_'||gen_random_uuid();
 insert into public.subscription_payments(business_id,user_id,plan,amount,order_reference,billing_period,period_months,status,is_upgrade,previous_plan,credit_amount,upgrade_restarts_period)
 values(b,u,'premium',10000,ref,'monthly',1,'pending',true,'business',0,true);
 r:=public.process_unitechpay_subscription_payment(ref,10000,ref,'{}');
 assert r->>'ok'='true';
 assert exists(select from public.subscriptions where business_id=b and plan='premium' and current_period_end=now()+interval '1 month' and plan_started_at=now());
 r:=public.process_unitechpay_subscription_payment(ref,10000,ref,'{}');
 assert r->>'already_processed'='true';
end $$;select 'ok' tests;rollback;