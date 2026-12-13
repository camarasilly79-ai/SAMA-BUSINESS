create table sama_internal.monthly_targets(
 business_id uuid not null references public.businesses(id) on delete cascade,
 month_start date not null, amount bigint not null check(amount between 1 and 999999999999),
 updated_by uuid not null, updated_at timestamptz not null default now(),
 primary key(business_id,month_start));
alter table sama_internal.monthly_targets enable row level security;
revoke all on sama_internal.monthly_targets from public,anon,authenticated;

create function public.sama_performance_v97(p_business uuid,p_token text,p_period text default 'month',
 p_target bigint default null,p_month date default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 today date:=(now() at time zone 'Africa/Dakar')::date;
 month_day date:=date_trunc('month',today::timestamp)::date;
 first_day date; a timestamptz; b timestamptz; root_info jsonb; metrics jsonb;
 products jsonb; sellers jsonb; ranking jsonb; month_net numeric; target bigint;
begin
 root_info:=public.sama_outlets(p_business,p_token,'list');
 first_day:=case p_period when 'month' then month_day when '7' then today-6 when '30' then today-29 when 'today' then today end;
 if first_day is null then raise exception 'Période invalide.';end if;
 a:=first_day::timestamp at time zone 'Africa/Dakar';
 b:=(today+1)::timestamp at time zone 'Africa/Dakar';
 if p_target is not null then
  if p_month is distinct from month_day or p_target not between 1 and 999999999999 then raise exception 'Vérifiez le mois et le montant.';end if;
  insert into sama_internal.monthly_targets(business_id,month_start,amount,updated_by)
  values(p_business,month_day,p_target,auth.uid())
  on conflict(business_id,month_start) do update set amount=excluded.amount,updated_by=excluded.updated_by,updated_at=now();
 end if;
 select amount into target from sama_internal.monthly_targets where business_id=p_business and month_start=month_day;
 metrics:=public.gateway_business_dashboard(p_business,a,b)->'periods';
 if first_day=month_day then month_net:=(metrics#>>'{current,net}')::numeric;
 else
 select coalesce((select sum(total_amount) from public.sales where business_id=p_business and status='completed' and occurred_at>=month_day::timestamp at time zone 'Africa/Dakar' and occurred_at<b),0)
 -coalesce((select sum(refund_amount) from public.sale_returns where business_id=p_business and created_at>=month_day::timestamp at time zone 'Africa/Dakar' and created_at<b),0) into month_net;
 end if;
 with lines as (
 select i.product_id pid,i.product_name_snapshot label,i.line_total revenue,i.unit_cost*i.quantity cost,i.quantity qty,i.quantity sold
 from public.sales s join public.sale_items i on i.sale_id=s.id where s.business_id=p_business and s.status='completed' and s.occurred_at>=a and s.occurred_at<b
 union all
 select i.product_id,i.product_name_snapshot,-r.refund_amount,case when r.restock then -i.unit_cost*r.quantity else 0 end,-r.quantity,0
 from public.sale_returns r join public.sale_items i on i.id=r.sale_item_id join public.sales s on s.id=i.sale_id
 where r.business_id=p_business and s.business_id=p_business and r.created_at>=a and r.created_at<b),
 totals as (select pid,max(label) label,sum(revenue) net,sum(revenue-cost) margin,sum(qty) qty,sum(sold) sold from lines group by pid,case when pid is null then label end),
 moves as (select product_id,sum(quantity_delta) delta,sum(case when movement_type='sale' then -quantity_delta else 0 end) sold
 from public.stock_movements where business_id=p_business and occurred_at>=a and occurred_at<b group by product_id),
 stats as (select coalesce(p.name,t.label) name,t.net,t.margin,t.qty,
 case when t.qty>=0 and t.sold>0 and m.sold=t.sold and p.stock_quantity-m.delta>=0 and p.stock_quantity*2-m.delta>0
 then round(2*t.qty/(2*p.stock_quantity-m.delta),3) end turns
 from totals t left join public.products p on p.id=t.pid and p.business_id=p_business left join moves m on m.product_id=t.pid)
 select coalesce(jsonb_agg(to_jsonb(x) order by margin desc,name),'[]') into products from stats x;
 with amounts as (
 select performed_by_staff_id who,total_amount net,1 n from public.sales where business_id=p_business and status='completed' and occurred_at>=a and occurred_at<b
 union all
 select s.performed_by_staff_id,-r.refund_amount,0 from public.sale_returns r join public.sales s on s.id=r.sale_id
 where s.business_id=p_business and r.business_id=p_business and r.created_at>=a and r.created_at<b),
 grouped as (select who,sum(net) net,sum(n) sales from amounts group by who)
 select coalesce(jsonb_agg(jsonb_build_object('name',coalesce(f.full_name,'Propriétaire ou non attribué'),'net',g.net,'sales',g.sales,'assigned',f.id is not null) order by g.net desc),'[]') into sellers
 from grouped g left join public.business_staff f on f.id=g.who and f.business_id=p_business;
 if not (root_info ? 'parent') and exists(select from sama_internal.outlets where headquarters=p_business) then
 select jsonb_agg(jsonb_build_object('name',v->>'name','excluded',v->>'excluded','net',v#>'{current,net}') order by (v#>>'{current,net}')::numeric desc nulls last)
 into ranking from jsonb_array_elements(public.sama_group_report(p_business,p_token,p_period)->'shops') v;
 end if;
 return jsonb_build_object('start',first_day,'end',today,'month',month_day,'monthNet',month_net,'target',target,
 'currency',(select currency from public.businesses where id=p_business),'metrics',metrics,'products',products,'sellers',sellers,'ranking',ranking);
end $$;
revoke all on function public.sama_performance_v97(uuid,text,text,bigint,date) from public,anon;
grant execute on function public.sama_performance_v97(uuid,text,text,bigint,date) to authenticated;