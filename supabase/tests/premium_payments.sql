begin;
do $$
declare
 u uuid:=(select uid from sama_internal.pilot_founder limit 1);
 b uuid; ref text; r jsonb; m int; price int; expiry timestamptz;
begin
 foreach m in array array[1,3,12] loop
 ref:='test_v94_'||gen_random_uuid();
 price:=case m when 1 then 10000 when 3 then 28500 else 108000 end;
 insert into public.businesses(name,created_by) values(ref,u) returning id into b;
 insert into public.business_members(business_id,user_id,role) values(b,u,'owner');
 insert into public.subscriptions(business_id,plan,status) values(b,'starter','past_due');
 insert into public.subscription_payments(business_id,user_id,plan,amount,order_reference,billing_period,period_months,status)
 values(b,u,'premium',price,ref,case m when 1 then 'monthly' when 3 then 'quarterly' else 'yearly' end,m,'pending');
 r:=public.process_unitechpay_subscription_payment(ref,price-1,ref,'{}');
 assert r->>'reason'='amount_mismatch';
 assert exists(select from public.subscriptions where business_id=b and status='past_due');
 r:=public.process_unitechpay_subscription_payment(ref,price,ref,'{}');
 assert r->>'ok'='true' and r->>'already_processed'='false';
 select current_period_end into strict expiry from public.subscriptions where business_id=b and plan='premium' and status='active';
 assert expiry=now()+make_interval(months=>m);
 r:=public.process_unitechpay_subscription_payment(ref,price,ref,'{}');
 assert r->>'already_processed'='true';
 assert (select current_period_end from public.subscriptions where business_id=b)=expiry;
 end loop;
end $$;
select 'ok' tests;
rollback;