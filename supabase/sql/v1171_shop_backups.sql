-- V117.1. Rolling recovery points, separate from the live ledger.
create table app_private.shop_backups_1171(
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete cascade,
 saved_at timestamptz not null default clock_timestamp(),
 kind text not null check(kind in ('daily','manual')),
 counts jsonb not null, payload jsonb not null, digest bytea not null
);
create index shop_backup_history_1171 on app_private.shop_backups_1171(business_id,kind,saved_at desc);
alter table app_private.shop_backups_1171 enable row level security;
revoke all on app_private.shop_backups_1171 from public,anon,authenticated,service_role;

create function app_private.capture_1171(b uuid,k text) returns uuid
language plpgsql security definer set search_path='' as $$
declare doc jsonb; ref uuid; stamp timestamptz;
begin
 perform pg_advisory_xact_lock(hashtextextended(b::text,1171));
 stamp:=clock_timestamp();
 if k='daily' then
   select id into ref from app_private.shop_backups_1171 where business_id=b and kind=k
    and (saved_at at time zone 'Africa/Dakar')::date=(stamp at time zone 'Africa/Dakar')::date limit 1;
   if found then return ref;end if;
 elsif k='manual' and exists(select 1 from app_private.shop_backups_1171 where business_id=b and kind=k and saved_at>stamp-interval '60 seconds') then
   raise exception 'Attendez une minute avant une nouvelle sauvegarde.';
 end if;
 -- A single statement provides one read snapshot across all sections.
 select jsonb_build_object(
  'categories',coalesce((select jsonb_agg(to_jsonb(t)) from public.categories t where t.business_id=b),'[]'::jsonb),
  'products',coalesce((select jsonb_agg(to_jsonb(t)) from public.products t where t.business_id=b),'[]'::jsonb),
  'sales',coalesce((select jsonb_agg(to_jsonb(t)-'device_id') from public.sales t where t.business_id=b),'[]'::jsonb),
  'sale_items',coalesce((select jsonb_agg(to_jsonb(t)) from public.sale_items t join public.sales s on s.id=t.sale_id where s.business_id=b),'[]'::jsonb),
  'sale_returns',coalesce((select jsonb_agg(to_jsonb(t)) from public.sale_returns t where t.business_id=b),'[]'::jsonb),
  'expenses',coalesce((select jsonb_agg(to_jsonb(t)) from public.expenses t where t.business_id=b),'[]'::jsonb),
  'stock_movements',coalesce((select jsonb_agg(to_jsonb(t)) from public.stock_movements t where t.business_id=b),'[]'::jsonb),
  'cash_registers',coalesce((select jsonb_agg(to_jsonb(t)) from public.cash_registers t where t.business_id=b),'[]'::jsonb),
  'cash_movements',coalesce((select jsonb_agg(to_jsonb(t)) from public.cash_movements t where t.business_id=b),'[]'::jsonb),
  'customers',coalesce((select jsonb_agg(to_jsonb(t)) from public.customers t where t.business_id=b),'[]'::jsonb),
  'suppliers',coalesce((select jsonb_agg(to_jsonb(t)) from public.suppliers t where t.business_id=b),'[]'::jsonb),
  'stock_purchases',coalesce((select jsonb_agg(to_jsonb(t)-'request_payload') from public.stock_purchases t where t.business_id=b),'[]'::jsonb),
  'stock_purchase_payments',coalesce((select jsonb_agg(to_jsonb(t)) from public.stock_purchase_payments t where t.business_id=b),'[]'::jsonb),
  'inventory_reports',coalesce((select jsonb_agg(to_jsonb(t)) from public.inventory_reports t where t.business_id=b),'[]'::jsonb),
  'daily_reports',coalesce((select jsonb_agg(to_jsonb(t)-'email_error') from public.daily_reports t where t.business_id=b),'[]'::jsonb),
  'weekly_reports',coalesce((select jsonb_agg(to_jsonb(t)-'email_error') from public.weekly_reports t where t.business_id=b),'[]'::jsonb),
  'business_periodic_reports',coalesce((select jsonb_agg(to_jsonb(t)-'email_error') from public.business_periodic_reports t where t.business_id=b),'[]'::jsonb),
  'commerce_records',coalesce((select jsonb_agg(to_jsonb(t)) from sama_internal.commerce_records t where t.business_id=b and t.kind in ('credits','documents','codes')),'[]'::jsonb),
  'credit_receipts',coalesce((select jsonb_agg(to_jsonb(t)) from sama_internal.credit_receipts t where t.business_id=b),'[]'::jsonb)
 ) into doc;
 insert into app_private.shop_backups_1171(business_id,kind,saved_at,counts,payload,digest)
 values(b,k,stamp,(select jsonb_object_agg(key,jsonb_array_length(value)) from jsonb_each(doc)),doc,sha256(convert_to(doc::text,'UTF8'))) returning id into ref;
 delete from app_private.shop_backups_1171 where id in (
  select id from app_private.shop_backups_1171 where business_id=b and kind=k order by saved_at desc,id offset (case when k='daily' then 7 else 3 end));
 return ref;
end $$;
revoke all on function app_private.capture_1171 from public,anon,authenticated,service_role;

create function app_private.nightly_1171() returns integer language plpgsql security definer set search_path='' as $$
declare b uuid; n int:=0;
begin
 for b in select id from public.businesses order by id loop
  perform app_private.capture_1171(b,'daily');n:=n+1;
 end loop;
 return n;
end $$;
revoke all on function app_private.nightly_1171 from public,anon,authenticated,service_role;

create function public.owner_backups_1171(p_token text,p_action text,p_ref uuid default null,p_item uuid default null,p_version timestamptz default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare b uuid; ref uuid; a app_private.shop_backups_1171%rowtype; prior public.products%rowtype; live public.products%rowtype; result jsonb;
begin
 select s.business_id into b from public.business_staff_sessions s join public.business_members m
 on m.business_id=s.business_id and m.user_id=s.owner_user_id and m.role='owner'
 where s.token_hash=p_token and s.role='owner' and s.revoked_at is null and s.expires_at>clock_timestamp();
 if b is null then raise exception 'Session propriétaire requise.';end if;
 if p_action='backup_create' then ref:=app_private.capture_1171(b,'manual');end if;
 if p_action in ('backup_create','backup_list') then
   return jsonb_build_object('business_id',b,'created',ref,'history',coalesce((
    select jsonb_agg(jsonb_build_object('id',id,'saved_at',saved_at,'kind',kind,'counts',counts) order by saved_at desc)
    from app_private.shop_backups_1171 where business_id=b),'[]'::jsonb));
 end if;
 select * into a from app_private.shop_backups_1171 where business_id=b and id=p_ref;
 if not found or a.digest<>sha256(convert_to(a.payload::text,'UTF8')) then raise exception 'Copie indisponible ou endommagée.';end if;
 if p_action='backup_read' then
  return jsonb_build_object('format','sama-1171','id',a.id,'business_id',b,'saved_at',a.saved_at,'counts',a.counts,'data',a.payload);
 elsif p_action='backup_restore' then
  select * into prior from jsonb_populate_recordset(null::public.products,a.payload->'products') where id=p_item and business_id=b and is_active;
  if not found or p_version is null then raise exception 'Produit absent de cette copie.';end if;
  select * into live from public.products where business_id=b and id=p_item and is_active for update;
  if not found or live.updated_at is distinct from p_version then raise exception 'Produit modifié. Actualisez avant de réessayer.';end if;
  -- Preserve today's stock, average cost and category. Use the standard audited product edit.
  select to_jsonb(public.gateway_product_event_1129(b,live.id,null,'edit',prior.name,prior.sale_price,live.purchase_cost,live.stock_quantity,prior.low_stock_threshold,live.category_id,live.updated_at)) into result;
  if result->>'id' is distinct from p_item::text then raise exception 'Restauration non confirmée.';end if;
  return jsonb_build_object('business_id',b,'product',result);
 end if;
 raise exception 'Action inconnue.';
end $$;
revoke all on function public.owner_backups_1171 from public,anon,authenticated;
grant execute on function public.owner_backups_1171 to service_role;
select cron.schedule('sama-shop-backups-1171','0 2 * * *','select app_private.nightly_1171()');
