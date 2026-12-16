-- Product edits are recorded in the same transaction as the product change.
create table app_private.product_events_1129 (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete cascade,
 product_id uuid not null, staff_id uuid, event_at timestamptz not null default now(),
 kind text not null check(kind in ('create','edit','archive')),
 label text not null, amount bigint, old_price bigint, old_stock numeric, stock numeric
);
alter table app_private.product_events_1129 enable row level security;
revoke all on app_private.product_events_1129 from public,anon,authenticated;
create index product_events_1129_shop on app_private.product_events_1129(business_id,event_at desc,id desc);

create function public.gateway_product_event_1129(
 p_business_id uuid,p_product_id uuid,p_staff_id uuid,p_action text,
 p_name text default null,p_sale_price bigint default null,p_purchase_cost bigint default null,
 p_stock_quantity numeric default null,p_low_stock_threshold numeric default null,
 p_category_id uuid default null,p_expected_updated_at timestamptz default null
) returns public.products language plpgsql security definer set search_path='' as $$
declare
 prior public.products;
 item public.products;
begin
 if p_staff_id is not null and not exists(select 1 from public.business_staff where id=p_staff_id and business_id=p_business_id and is_active and role='manager') then
   raise exception 'Profil non autorisé';
 end if;
 if p_action not in ('create','edit','archive') or p_action is null then raise exception 'Action invalide';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_product_id::text,1129));
 select * into prior from public.products where business_id=p_business_id and id=p_product_id for update;
 if p_action='create' and found then return prior;end if;
 if p_action='archive' then
   if prior.id is null or not prior.is_active then return prior;end if;
   update public.products set is_active=false,updated_at=now() where id=p_product_id and business_id=p_business_id returning * into item;
 else
   if p_action='edit' and p_expected_updated_at is not null and prior.updated_at is distinct from p_expected_updated_at then
     raise exception 'Conflit de stock : actualisez le produit avant modification.';
   end if;
   item:=app_private.save_product_with_stock(p_product_id,p_business_id,p_name,p_sale_price,p_purchase_cost,p_stock_quantity,p_low_stock_threshold,p_category_id,p_staff_id,p_action='create');
 end if;
 insert into app_private.product_events_1129(business_id,product_id,staff_id,kind,label,amount,old_price,old_stock,stock)
 values(p_business_id,item.id,p_staff_id,p_action,item.name,item.sale_price,prior.sale_price,prior.stock_quantity,item.stock_quantity);
 return item;
end $$;
revoke all on function public.gateway_product_event_1129 from public,anon,authenticated;
grant execute on function public.gateway_product_event_1129 to service_role;

create function public.gateway_team_journal_1129(p_business_id uuid,p_from timestamptz,p_to timestamptz,
 p_kind text,p_actor text,p_cursor jsonb) returns jsonb
language sql stable security definer set search_path='' as $$
with events(kind,event_at,id,staff_id,label,amount,details) as (
 select 'sale',s.occurred_at,s.id,s.performed_by_staff_id,s.sale_number::text,s.total_amount,null::jsonb
 from public.sales s where s.business_id=p_business_id and s.status='completed'
 union all
 select 'expense',e.occurred_at,e.id,e.performed_by_staff_id,e.name,e.amount,null
 from public.expenses e where e.business_id=p_business_id
 union all
 select 'return',r.created_at,r.id,r.processed_by_staff_id,i.product_name_snapshot,r.refund_amount,null
 from public.sale_returns r left join public.sale_items i on i.id=r.sale_item_id and i.sale_id=r.sale_id
 where r.business_id=p_business_id
 union all
 select 'open',c.opened_at,c.id,c.opened_by_staff_id,null,c.opening_amount,null from public.cash_registers c where c.business_id=p_business_id
 union all
 select 'close',c.closed_at,c.id,c.closed_by_staff_id,null,c.closing_amount,null from public.cash_registers c where c.business_id=p_business_id
 union all
 select p.kind,p.event_at,p.id,p.staff_id,p.label,p.amount,jsonb_build_object('stock',p.stock,'before',p.old_stock,'price',p.old_price)
 from app_private.product_events_1129 p where p.business_id=p_business_id
), batch as (
 select e.* from events e where event_at>=p_from and event_at<p_to
 and p_to>p_from and p_to-p_from<=interval '32 days'
 and (p_kind='all' or e.kind=p_kind or (p_kind='product' and e.kind in ('create','edit','archive')))
 and (p_actor='all' or coalesce(e.staff_id::text,'none')=p_actor)
 and (p_cursor is null or (event_at,e.kind,e.id)<((p_cursor->>'event_at')::timestamptz,p_cursor->>'kind',(p_cursor->>'id')::uuid))
 order by event_at desc,e.kind desc,e.id desc limit 21
)
select coalesce(jsonb_agg(to_jsonb(b)||jsonb_build_object('person',a.full_name,
 'items',case when b.kind='sale' then (select string_agg(coalesce(i.product_name_snapshot,'—')||' × '||i.quantity::text,', ' order by i.id)
 from public.sale_items i where i.sale_id=b.id) end)
 order by b.event_at desc,b.kind desc,b.id desc),'[]'::jsonb)
from batch b left join public.business_staff a on a.business_id=p_business_id and a.id=b.staff_id
$$;
revoke all on function public.gateway_team_journal_1129 from public,anon,authenticated;
grant execute on function public.gateway_team_journal_1129 to service_role;
