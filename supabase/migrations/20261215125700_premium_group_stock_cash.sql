create or replace function public.sama_group_report(p_root uuid,p_token text,p_period text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 d date := (now() at time zone 'Africa/Dakar')::date;
 first_day date; report jsonb;
begin
 if public.sama_outlets(p_root,p_token,'list') ? 'parent' then return jsonb_build_object('child',true); end if;
 first_day:=case p_period when 'today' then d when '7' then d-6 when '30' then d-29 when 'month' then date_trunc('month',d::timestamp)::date end;
 if first_day is null then raise exception 'Période invalide.'; end if;
 with shops as materialized (
 select b.id,b.name,b.currency,
 case when b.currency is distinct from h.currency then 'Devise différente'
 when exists(select from sama_internal.pilot_paused where business_id=b.id) then 'Accès suspendu'
 when b.id<>p_root and not coalesce((s.status='active' and s.current_period_end>now()) or (s.status='trial' and s.trial_ends_at>now()) or (now()>=s.promo_started_at and now()<s.promo_ends_at),false) then 'Abonnement inactif' end reason
 from public.businesses b join public.business_members m on m.business_id=b.id and m.user_id=auth.uid() and m.role='owner'
 join public.businesses h on h.id=p_root left join public.subscriptions s on s.business_id=b.id
 where b.id=p_root or exists(select from sama_internal.outlets o where o.headquarters=p_root and o.shop=b.id)
 ), stats as materialized (
 select shops.*,case when reason is null then public.gateway_business_dashboard(id,first_day::timestamp at time zone 'Africa/Dakar',(d+1)::timestamp at time zone 'Africa/Dakar')->'periods' end metrics,
 case when reason is null then (select count(*) from public.products p where p.business_id=shops.id and p.is_active and p.stock_quantity<=coalesce(p.low_stock_threshold,0)) end alerts,
 case when reason is null then (select count(*) from public.products p where p.business_id=shops.id and p.is_active and p.stock_quantity>0) end stock_products,
 case when reason is null then (select coalesce(sum(p.stock_quantity),0) from public.products p where p.business_id=shops.id and p.is_active) end stock_units,
 case when reason is null then (select c.status from public.cash_registers c where c.business_id=shops.id and c.business_date=d) end cash_status,
 case when reason is null then (select c.closing_amount from public.cash_registers c where c.business_id=shops.id and c.business_date=d and c.status='closed') end cash_counted
 from shops)
 select jsonb_build_object('start',first_day,'end',d,'currency',(select currency from shops where id=p_root),
 'shops',jsonb_agg(jsonb_build_object('name',name,'main',id=p_root,'excluded',reason,'current',metrics->'current','previous',metrics->'previous','alerts',alerts,'stock_products',stock_products,'stock_units',stock_units,'cash_status',cash_status,'cash_counted',cash_counted,'items',case when alerts>0 then (select jsonb_agg(to_jsonb(z)) from (select p.name,p.stock_quantity as qty from public.products p where p.business_id=stats.id and p.is_active and p.stock_quantity<=coalesce(p.low_stock_threshold,0) order by p.stock_quantity,p.name limit 5) z) end) order by (id=p_root) desc,name),
 'totals',jsonb_build_object('net',sum((metrics#>>'{current,net}')::numeric),'previous',sum((metrics#>>'{previous,net}')::numeric),'profit',sum((metrics#>>'{current,profit}')::numeric),'expenses',sum((metrics#>>'{current,expenses}')::numeric),'alerts',sum(alerts),'stock_products',sum(stock_products),'stock_units',sum(stock_units),'open_registers',count(*) filter(where reason is null and cash_status='open'),'closed_registers',count(*) filter(where reason is null and cash_status='closed'),'unopened_registers',count(*) filter(where reason is null and cash_status is null),'cash_counted',sum(cash_counted),'sales',sum((metrics#>>'{current,sales_count}')::bigint))) into report from stats;
 return report;
end $$;
revoke all on function public.sama_group_report(uuid,text,text) from public,anon;
grant execute on function public.sama_group_report(uuid,text,text) to authenticated;