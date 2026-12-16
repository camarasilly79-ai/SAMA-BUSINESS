-- Periods use Dakar trading days. Deferred requests are local to the server.
create table sama_internal.report_waiting(
 business_id uuid not null references public.businesses(id) on delete cascade,
 report_type text not null, period_start date not null, period_end date not null,
 primary key(business_id,report_type,period_start)
);
alter table sama_internal.report_waiting enable row level security;
revoke all on sama_internal.report_waiting from public,anon,authenticated;

-- Keep cash purchases and debt collections distinct from operating expenses and turnover.
create function app_private.report_cash_details() returns trigger
language plpgsql security definer set search_path='' as $$
declare purchases bigint; collected bigint;
begin
 if tg_table_name='daily_reports' then
  select public.gateway_cash_purchase_total(new.business_id,r.opened_at,r.closed_at) into purchases
   from public.cash_registers r where r.business_id=new.business_id and r.id=new.register_id and r.closed_at is not null;
  if purchases is not null then new.snapshot:=new.snapshot||jsonb_build_object('cash_purchases',purchases); end if;
 else
  select sum((snapshot->>'credit_collected')::bigint),
   case when count(*)=count(snapshot->>'cash_purchases') then sum((snapshot->>'cash_purchases')::bigint) end
   into collected,purchases from public.daily_reports
   where business_id=new.business_id and business_date between new.week_start and new.week_end;
  new.snapshot:=jsonb_set(new.snapshot,'{totals}',coalesce(new.snapshot->'totals','{}')||
   jsonb_strip_nulls(jsonb_build_object('credit_collected',collected,'cash_purchases',purchases)));
 end if;
 return new;
end $$;
revoke all on function app_private.report_cash_details() from public,anon,authenticated;
create trigger report_cash_details before insert on public.daily_reports for each row execute function app_private.report_cash_details();
create trigger report_week_details before insert or update of snapshot on public.weekly_reports for each row execute function app_private.report_cash_details();
CREATE OR REPLACE FUNCTION public._generate_one_periodic_report(p_business_id uuid, p_type text, p_start date, p_end date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_from timestamptz:=p_start::timestamp at time zone 'Africa/Dakar';
  v_to timestamptz:=(p_end+1)::timestamp at time zone 'Africa/Dakar';
  v_week jsonb;
  v_sales_count bigint;
  v_sales_total bigint;
  v_return_count bigint;
  v_returns bigint;
  v_cash_refunds bigint;
  v_restocked_cogs bigint;
  v_cogs bigint;
  v_expenses bigint;
  v_gross bigint;
  v_net bigint;
  v_payments jsonb;
  v_expense_payments jsonb;
  v_top_products jsonb;
  v_stock jsonb;
  v_cash jsonb;
  v_snapshot jsonb;
begin
  if p_type not in ('weekly','monthly','quarterly','semiannual','annual') or p_type is null then raise exception 'Type invalide'; end if;
  if p_end >= (now() at time zone 'Africa/Dakar')::date or p_start > p_end then raise exception 'Période non terminée ou invalide'; end if;

  if exists(select 1 from public.cash_registers where business_id=p_business_id and status='open' and business_date<=p_end) then
    insert into sama_internal.report_waiting values(p_business_id,p_type,p_start,p_end) on conflict do nothing;
    return;
  end if;
  -- A shift spanning the boundary belongs entirely to the opening period.
  select greatest(v_from,max(closed_at)) into v_from from public.cash_registers where business_id=p_business_id and business_date<p_start and closed_at>v_from;
  select greatest(v_to,max(closed_at)) into v_to from public.cash_registers where business_id=p_business_id and business_date<=p_end and closed_at>v_to;
  delete from sama_internal.report_waiting where business_id=p_business_id and report_type=p_type and period_start=p_start;

  select count(*), coalesce(sum(total_amount),0)
    into v_sales_count, v_sales_total
  from public.sales
  where business_id=p_business_id and status='completed'
    and occurred_at >= v_from
    and occurred_at < v_to;

  select count(*),coalesce(sum(refund_amount),0),
    coalesce(sum(case when refund_method='cash' then refund_amount else 0 end),0),
    coalesce(sum(case when restock then r.quantity*si.unit_cost else 0 end),0)
    into v_return_count,v_returns,v_cash_refunds,v_restocked_cogs
  from public.sale_returns r
  join public.sale_items si on si.id=r.sale_item_id
  where r.business_id=p_business_id
    and r.created_at >= v_from
    and r.created_at < v_to;

  select coalesce(sum(si.quantity * si.unit_cost),0)-v_restocked_cogs
    into v_cogs
  from public.sale_items si
  join public.sales s on s.id=si.sale_id
  where s.business_id=p_business_id and s.status='completed'
    and s.occurred_at >= v_from
    and s.occurred_at < v_to;

  select coalesce(sum(amount),0)
    into v_expenses
  from public.expenses
  where business_id=p_business_id
    and occurred_at >= v_from
    and occurred_at < v_to;

  v_gross := (v_sales_total - v_returns) - v_cogs;
  v_net := v_gross - v_expenses;

  select coalesce(jsonb_object_agg(method,total), '{}'::jsonb)
    into v_payments
  from (
    select method, sum(amount)::bigint as total
    from (
      select payment_method as method, total_amount as amount
      from public.sales
      where business_id=p_business_id and status='completed'
        and occurred_at >= v_from and occurred_at < v_to
      union all
      select refund_method, -refund_amount
      from public.sale_returns
      where business_id=p_business_id
        and created_at >= v_from and created_at < v_to
    ) net_payments
    group by method
  ) q;

  select coalesce(jsonb_object_agg(method,total), '{}'::jsonb)
    into v_expense_payments
  from (
    select coalesce(payment_method,'other') as method, sum(amount)::bigint as total
    from public.expenses
    where business_id=p_business_id
      and occurred_at >= v_from and occurred_at < v_to
    group by payment_method
  ) q;

  select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb)
    into v_top_products
  from (
    select coalesce(si.product_name_snapshot, p.name, 'Produit') as name,
      sum(si.quantity) as quantity,
      sum(si.line_total)::bigint as revenue
    from public.sale_items si
    join public.sales s on s.id=si.sale_id
    left join public.products p on p.id=si.product_id
    where s.business_id=p_business_id and s.status='completed'
      and s.occurred_at >= v_from and s.occurred_at < v_to
    group by coalesce(si.product_name_snapshot, p.name, 'Produit')
    order by sum(si.quantity) desc
    limit 10
  ) q;

  select jsonb_build_object(
    'products_count', count(*),
    'stock_units', coalesce(sum(stock_quantity),0),
    'stock_value_cost', coalesce(sum(stock_quantity * purchase_cost),0),
    'low_stock', coalesce(jsonb_agg(jsonb_build_object(
      'name',name,'current',stock_quantity,'threshold',low_stock_threshold,
      'out_of_stock',stock_quantity <= 0
    )) filter (where stock_quantity <= coalesce(low_stock_threshold,5)), '[]'::jsonb)
  ) into v_stock
  from public.products
  where business_id=p_business_id and is_active=true;

  select jsonb_build_object(
    'closures_count', count(*),
    'expected_total',coalesce(sum(cash_expected),0),'counted_total',coalesce(sum(cash_counted),0),
    'collected',coalesce(sum((snapshot->>'credit_collected')::bigint),0),
    'purchases',case when count(*)=count(snapshot->>'cash_purchases') then coalesce(sum((snapshot->>'cash_purchases')::bigint),0) end,
    'cash_difference_total', coalesce(sum(coalesce(cash_difference,0)),0),
    'closures', coalesce(jsonb_agg(jsonb_build_object(
      'date',business_date,'cash_expected',cash_expected,
      'cash_counted',cash_counted,'difference',cash_difference
    ) order by business_date), '[]'::jsonb)
  ) into v_cash
  from public.daily_reports
  where business_id=p_business_id and business_date between p_start and p_end;

  v_snapshot := jsonb_build_object(
    'period', jsonb_build_object('type',p_type,'start',p_start,'end',p_end),
    'totals', jsonb_build_object(
      'credit_collected',v_cash->'collected','cash_purchases',v_cash->'purchases','cash_expected',v_cash->'expected_total','cash_counted',v_cash->'counted_total',
      'sales_count',v_sales_count,'sales_total',v_sales_total,
      'returns_count',v_return_count,'returns_total',v_returns,
      'net_sales_total',v_sales_total-v_returns,'cash_refunds_total',v_cash_refunds,
      'cost_of_goods',v_cogs,'gross_profit',v_gross,
      'expenses_total',v_expenses,'net_profit',v_net
    ),
    'payments',v_payments,
    'expense_payments',v_expense_payments,
    'expense_payment_totals',v_expense_payments,
    'top_products',v_top_products,
    'stock',v_stock || jsonb_build_object('observed_at',now()),
    'cash_closures',v_cash
  );

  if p_type='weekly' then
    -- Archive the week even if no till opened on Sunday. Do not overwrite a sent report.
    if not exists(select 1 from public.daily_reports where business_id=p_business_id and business_date between p_start and p_end) then return; end if;
    select jsonb_build_object('sales_count',sum(sales_count),'sales_total',sum(sales_total),
      'returns_count',sum(coalesce(returns_count,0)),'returns_total',sum(coalesce(returns_total,0)),
      'net_sales_total',sum(sales_total-coalesce(returns_total,0)),'cash_refunds_total',sum(coalesce(cash_refunds_total,0)),
      'cost_of_goods',sum(cost_of_goods),'expenses_total',sum(expenses_total),
      'gross_profit',sum(gross_profit),'net_profit',sum(net_profit),'cash_expected',sum(cash_expected),
      'cash_counted',sum(cash_counted),'cash_difference',sum(cash_difference),'closed_days',count(*))
      into v_week from public.daily_reports where business_id=p_business_id and business_date between p_start and p_end;
    select coalesce(jsonb_object_agg(method,total),'{}') into v_payments from (
     select x.key method,sum(x.value::numeric) total from public.daily_reports d cross join lateral jsonb_each_text(d.payment_totals) x
     where d.business_id=p_business_id and d.business_date between p_start and p_end group by x.key) m;
    select coalesce(jsonb_object_agg(method,total),'{}') into v_expense_payments from (
     select x.key method,sum(x.value::numeric) total from public.daily_reports d cross join lateral jsonb_each_text(d.expense_payment_totals) x
     where d.business_id=p_business_id and d.business_date between p_start and p_end group by x.key) m;
    select coalesce(jsonb_agg(to_jsonb(q)), '[]') into v_top_products from (
      select si.product_name_snapshot as name,sum(si.quantity) as quantity,sum(si.line_total)::bigint as revenue
      from public.daily_reports d join public.cash_registers c on c.id=d.register_id and c.business_id=d.business_id
       join public.sales s on s.business_id=c.business_id and s.status='completed' and s.occurred_at>=c.opened_at and s.occurred_at<c.closed_at
       join public.sale_items si on si.sale_id=s.id
      where d.business_id=p_business_id and d.business_date between p_start and p_end
      group by si.product_name_snapshot order by sum(si.quantity) desc,si.product_name_snapshot limit 10
    ) q;
    v_snapshot:=v_snapshot||jsonb_build_object('top_products',v_top_products,'totals',v_week,'payments',jsonb_build_object('sales',v_payments,'expenses',v_expense_payments),
      'cash_closures',v_cash->'closures','archive_only',true,'expense_payment_totals',v_expense_payments,'expense_payments',v_expense_payments);
    insert into public.weekly_reports(business_id,week_start,week_end,status,snapshot)
     values(p_business_id,p_start,p_end,case when (v_week->>'closed_days')::int=7 then 'complete' else 'incomplete' end,v_snapshot)
     on conflict (business_id,week_start) do update set status=excluded.status,updated_at=now(),
      snapshot=excluded.snapshot||jsonb_build_object('stock',weekly_reports.snapshot->'stock')
      where weekly_reports.snapshot->>'archive_only'='true' and weekly_reports.email_status is null
       and (weekly_reports.snapshot-'stock') is distinct from (excluded.snapshot-'stock');
    return;
  end if;
  insert into public.business_periodic_reports
    (business_id,report_type,period_start,period_end,status,snapshot,email_status)
  values
    (p_business_id,p_type,p_start,p_end,'complete',v_snapshot,'not_configured')
  on conflict (business_id,report_type,period_start) do update set snapshot=excluded.snapshot || jsonb_build_object('stock',coalesce(business_periodic_reports.snapshot->'stock',excluded.snapshot->'stock')),updated_at=now() where (business_periodic_reports.snapshot - 'stock') is distinct from (excluded.snapshot - 'stock');
end;
$function$
;
-- An offline closing can arrive after the scheduled cutoff.
create function app_private.recheck_closed_period() returns trigger language plpgsql security definer set search_path='' as $$
declare today date:=(now() at time zone 'Africa/Dakar')::date;
 d date:=new.business_date; w date:=date_trunc('week',d::timestamp)::date;
 m date:=date_trunc('month',d::timestamp)::date; q date:=date_trunc('quarter',d::timestamp)::date;
 y date:=date_trunc('year',d::timestamp)::date;
 h date:=make_date(extract(year from d)::int,case when extract(month from d)<=6 then 1 else 7 end,1);
begin
 insert into sama_internal.report_waiting
 select new.business_id,t,a,z from (values
  ('weekly',w,w+6),('monthly',m,(m+interval '1 month')::date-1),
  ('quarterly',q,(q+interval '3 months')::date-1),
  ('semiannual',h,(h+interval '6 months')::date-1),
  ('annual',y,(y+interval '1 year')::date-1)) as p(t,a,z)
 where z<today on conflict do nothing;
 return new;
end $$;
revoke all on function app_private.recheck_closed_period() from public,anon,authenticated;
create trigger report_after_late_close after insert on public.daily_reports for each row execute function app_private.recheck_closed_period();
create function app_private.run_report_queue() returns void language plpgsql security definer set search_path='' as $$
declare r record; entitlement jsonb; today date:=(now() at time zone 'Africa/Dakar')::date;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('sama-report-1121',0)) then return;end if;
 -- Enqueue prior week once, including shops closed on Sunday.
 if extract(isodow from today)=1 and extract(hour from now() at time zone 'Africa/Dakar')=1 then
  insert into sama_internal.report_waiting
   select distinct d.business_id,'weekly',today-7,today-1 from public.daily_reports d
    where d.business_date between today-7 and today-1
    and not exists(select 1 from public.weekly_reports w where w.business_id=d.business_id and w.week_start=today-7)
    on conflict do nothing;
 end if;
 for r in select q.* from sama_internal.report_waiting q where q.period_end<today and not exists
  (select from public.cash_registers c where c.business_id=q.business_id and c.business_date<=q.period_end and c.status='open')
  order by q.period_end,q.business_id limit 100 for update skip locked loop
  begin
   entitlement:=public.get_subscription_entitlement(r.business_id);
   if coalesce((entitlement->>'allowed')::boolean,false) and
     (r.report_type='weekly' or entitlement->>'plan'='premium' or
      (r.report_type in ('monthly','quarterly') and entitlement->>'plan'='business')) then
    perform public._generate_one_periodic_report(r.business_id,r.report_type,r.period_start,r.period_end);
   else
    delete from sama_internal.report_waiting where business_id=r.business_id and report_type=r.report_type and period_start=r.period_start;
   end if;
  exception when others then raise warning 'Report retry deferred %',sqlstate;
  end;
 end loop;
end $$;
revoke all on function app_private.run_report_queue() from public,anon,authenticated;
select cron.schedule('sama-report-retry-v1121','17,47 * * * *','select app_private.run_report_queue()');

