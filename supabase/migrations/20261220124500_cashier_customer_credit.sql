CREATE OR REPLACE FUNCTION public.sync_commerce_v110(p_business uuid, p_token text, p_kind text, p_after bigint, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_role text; entitlement jsonb; item jsonb; k text; old_row jsonb; merged jsonb;
 payment jsonb; previous jsonb; result jsonb; conflicts jsonb:='[]'; advanced boolean;
begin
 if auth.uid() is null or length(coalesce(p_token,'')) not between 32 and 1024 then
  raise insufficient_privilege;
 end if;
 select s.role into v_role from public.business_staff_sessions s
 join public.business_members m on m.business_id=s.business_id and m.user_id=s.owner_user_id and m.role='owner'
 where s.business_id=p_business and s.owner_user_id=auth.uid()
 and s.token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex')
 and s.revoked_at is null and s.expires_at>now()
 and (s.role='owner' or exists(select 1 from public.business_staff f
 where f.business_id=p_business and f.id=s.staff_id and f.role=s.role and f.is_active and f.removed_at is null));
 if v_role is null or v_role not in ('owner','manager','cashier') or
 (v_role='cashier' and p_kind is distinct from 'credits' and (p_kind is distinct from 'codes' or p_items is distinct from '[]'::jsonb)) then
  raise insufficient_privilege;
 end if;
 if p_kind is null or p_kind not in ('credits','documents','codes') or p_after is null or p_after<0
 or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)>40 or octet_length(p_items::text)>2000000
 then raise exception 'invalid_batch'; end if;
 -- Entitlement locks the subscription row, serializing each shop's updates.
 entitlement:=public.get_subscription_entitlement(p_business);
 advanced:=coalesce(entitlement->>'plan' in ('business','premium'),false);
 if entitlement->>'allowed' is distinct from 'true' or ((v_role='cashier' or p_kind<>'credits') and not advanced) then raise insufficient_privilege; end if;
 for item in select value from jsonb_array_elements(p_items) loop
  k:=case when p_kind='codes' then item->>'code' else item->>'id' end;
  if item ?| array['_saved','_conflict'] or k is null or length(k) not between 1 and 80 or octet_length(item::text)>250000
    or jsonb_typeof(item->'id') is distinct from 'string' then raise exception 'invalid_record'; end if;
  select payload into old_row from sama_internal.commerce_records
    where business_id=p_business and kind=p_kind and item_key=k for update;
  if old_row=item then continue; end if;
  merged:=item;
  if p_kind='credits' then
   if not coalesce(k=(k::uuid)::text and jsonb_typeof(item->'client')='string'
     and length(trim(item->>'client')) between 1 and 90 and jsonb_typeof(item->'amount')='number'
     and item->>'amount' ~ '^[1-9][0-9]{0,11}$' and jsonb_typeof(item->'payments')='array'
     and (item->>'date')::date is not null,false) then raise exception 'invalid_credit';end if;
   if not advanced and item->>'due' is not null and old_row is null then raise insufficient_privilege; end if;
   if old_row is not null and (old_row-'payments')<>(item-'payments') then
    conflicts:=conflicts||jsonb_build_array(old_row);continue;
   end if;
   merged:=jsonb_set(item,'{payments}',coalesce(old_row->'payments','[]'));
   for payment in select value from jsonb_array_elements(item->'payments') loop
    if not coalesce((payment->>'id')::uuid is not null and jsonb_typeof(payment->'amount')='number'
      and payment->>'amount' ~ '^[1-9][0-9]{0,11}$' and (payment->>'date')::date is not null,false)
      then raise exception 'invalid_payment';end if;
    select value into previous from jsonb_array_elements(merged->'payments') where value->>'id'=payment->>'id';
    if previous is null then merged:=jsonb_insert(merged,'{payments,-1}',payment,true);
    elsif previous<>payment then raise exception 'payment_collision';end if;
   end loop;
   if (select sum((value->>'amount')::bigint) from jsonb_array_elements(merged->'payments'))>(item->>'amount')::bigint then
    conflicts:=conflicts||jsonb_build_array(old_row);continue;
   end if;
  elsif old_row is not null then
   conflicts:=conflicts||jsonb_build_array(old_row);continue;
  elsif p_kind='codes' then
   if k !~ '^[A-Za-z0-9._-]{1,64}$' or not exists(select 1 from public.products where business_id=p_business and id=(item->>'id')::uuid)
   then raise exception 'invalid_product';end if;
   merged:=jsonb_build_object('code',k,'id',item->>'id');
  else
   if not coalesce(k ~ '^[DF]-[0-9a-f-]{36}$' and jsonb_typeof(item->'items')='array'
    and jsonb_array_length(item->'items') between 1 and 500 and jsonb_typeof(item->'client')='string'
    and item->>'total' ~ '^[1-9][0-9]{0,14}$' and (item->>'total')::numeric=
      (select sum((value->>'lineTotal')::numeric) from jsonb_array_elements(item->'items')),false)
   then raise exception 'invalid_document';end if;
   if left(k,2)='F-' and not exists(select 1 from public.sales where business_id=p_business
     and status='completed' and id::text=substr(k,3) and total_amount=(item->>'total')::numeric) then raise exception 'invalid_sale';end if;
  end if;
  if p_kind='credits' and merged is distinct from old_row then
   if old_row is null and item ? 'register_id' then
    if jsonb_typeof(item->'lines') is distinct from 'array' or exists(
     select from jsonb_array_elements(item->'lines') l where jsonb_typeof(l->'quantity') is distinct from 'number'
     or jsonb_typeof(l->'price') is distinct from 'number' or not(l ? 'id')) then raise exception 'invalid_cart';end if;
    perform app_private.credit_cart(encode(sha256(convert_to(p_token,'UTF8')),'hex'),k::uuid,
     (select jsonb_agg(jsonb_build_object('product_id',l->'id','quantity',l->'quantity','expected_unit_price',l->'price')) from jsonb_array_elements(item->'lines') l),
     'credit',(item->>'occurred_at')::timestamptz);
    if not exists(select 1 from public.sales s where s.id=k::uuid and s.business_id=p_business and s.register_id=(item->>'register_id')::uuid
      and s.total_amount=(item->>'amount')::bigint and s.payment_method='credit') then raise exception 'credit_sale_mismatch'; end if;
   end if;
   for payment in select value from jsonb_array_elements(merged->'payments') loop
    if exists(select 1 from jsonb_array_elements(old_row->'payments') p where p->>'id'=payment->>'id') then continue; end if;
    if payment ? 'register_id' then
     perform 1 from public.cash_registers where id=(payment->>'register_id')::uuid and business_id=p_business and status='open'
      and opened_at<=(payment->>'occurred_at')::timestamptz and (payment->>'occurred_at')::timestamptz<=clock_timestamp()+interval '5 minutes' for update;
     if not found then raise exception 'Caisse de remboursement indisponible.';end if;
     insert into sama_internal.credit_receipts(id,business_id,register_id,credit_id,amount,occurred_at)
     values((payment->>'id')::uuid,p_business,(payment->>'register_id')::uuid,k::uuid,(payment->>'amount')::bigint,(payment->>'occurred_at')::timestamptz);
    elsif v_role='cashier' or item ? 'register_id' then raise exception 'Caisse obligatoire pour ce crédit.';
    end if;
   end loop;
  end if;
  if merged is distinct from old_row then
   insert into sama_internal.commerce_records(business_id,kind,item_key,payload)
    values(p_business,p_kind,k,merged) on conflict(business_id,kind,item_key)
    do update set payload=excluded.payload,revision=excluded.revision,updated_at=now();
  end if;
 end loop;
 if p_kind='credits' and conflicts<>'[]'::jsonb and exists(select 1 from jsonb_array_elements(p_items) i
  where i ? 'register_id' or exists(select 1 from jsonb_array_elements(i->'payments') p where p ? 'register_id')) then raise exception 'Conflit de règlement. Vérifiez le carnet.'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('row',payload,'rev',revision) order by revision),'[]') into result
 from (select payload,revision from sama_internal.commerce_records
 where business_id=p_business and kind=p_kind and revision>p_after order by revision limit 40) r;
 return jsonb_build_object('updates',result,'conflicts',conflicts);
end;
$function$
;
