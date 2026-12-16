alter table public.sales drop constraint sales_payment_method_check,
 add constraint sales_payment_method_check check(payment_method in ('cash','wave','orange_money','other','credit'));
create table sama_internal.credit_receipts(
 id uuid primary key, business_id uuid not null references public.businesses(id),
 register_id uuid not null references public.cash_registers(id),credit_id uuid not null,
 amount bigint not null check(amount>0),occurred_at timestamptz not null
);
create index credit_by_register on sama_internal.credit_receipts(register_id);
alter table sama_internal.credit_receipts enable row level security;
revoke all on sama_internal.credit_receipts from public,anon,authenticated;
CREATE OR REPLACE FUNCTION app_private.credit_cart(p_token_hash text, p_sale_id uuid, p_lines jsonb, p_payment text, p_occurred_at timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare s public.business_staff_sessions%rowtype; v public.products%rowtype; old public.sales%rowtype; x record; total bigint:=0; n int; snapshots jsonb:='[]'; 
begin
if p_sale_id is null or p_payment is null or p_payment <> 'credit' or p_occurred_at is null or p_occurred_at>now()+interval '5 minutes' or jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 100 then raise exception 'Vente invalide.';end if;
select * into s from public.business_staff_sessions where token_hash=p_token_hash and revoked_at is null and expires_at>now() for update;
if not found or s.role not in ('owner','manager','cashier') then raise exception 'Session invalide.';end if;
if s.role='owner' then if not exists(select 1 from public.business_members where business_id=s.business_id and user_id=s.owner_user_id and role='owner') then raise exception 'Accès révoqué.';end if;else if not exists(select 1 from public.business_staff where business_id=s.business_id and id=s.staff_id and role=s.role and is_active) then raise exception 'Accès révoqué.';end if;end if;
perform pg_advisory_xact_lock(hashtextextended('sama-business:sale:'||p_sale_id::text,0));
if (select count(distinct product_id) from jsonb_to_recordset(p_lines) as t(product_id uuid))<>jsonb_array_length(p_lines) then raise exception 'Produits en double.';end if;
select * into old from public.sales where id=p_sale_id;
if found then
if old.business_id<>s.business_id or old.payment_method<>p_payment or old.occurred_at<>p_occurred_at or old.status<>'completed' or (select count(*) from public.sale_items where sale_id=p_sale_id)<>jsonb_array_length(p_lines) or exists(select 1 from jsonb_to_recordset(p_lines) as t(product_id uuid,quantity numeric,expected_unit_price bigint) where not exists(select 1 from public.sale_items i where i.sale_id=p_sale_id and i.product_id=t.product_id and i.quantity=t.quantity and i.unit_price=t.expected_unit_price)) then raise exception 'Conflit de vente.';end if;return p_sale_id;end if;
for x in select * from jsonb_to_recordset(p_lines) as t(product_id uuid,quantity numeric,expected_unit_price bigint) order by product_id loop
if x.quantity is null or x.quantity<=0 or x.quantity<>trunc(x.quantity) or x.quantity>1000000 or x.expected_unit_price is null or x.expected_unit_price<=0 then raise exception 'Quantité ou prix invalide.';end if;
select * into v from public.products where id=x.product_id and business_id=s.business_id and is_active for update;
if not found or v.stock_quantity<x.quantity then raise exception 'Stock insuffisant ou produit indisponible.';end if;
if v.sale_price<>x.expected_unit_price then raise exception 'Conflit de prix : actualisez la vente.';end if;
total:=total+(v.sale_price*x.quantity)::bigint;
snapshots:=snapshots||jsonb_build_array(jsonb_build_object('product_id',v.id,'name',v.name,'quantity',x.quantity,'price',v.sale_price,'cost',coalesce(v.purchase_cost,0)));
end loop;
insert into public.sales(id,business_id,sale_number,payment_method,total_amount,status,occurred_at,performed_by_staff_id) values(p_sale_id,s.business_id,'S-'||to_char(p_occurred_at at time zone 'Africa/Dakar','YYYYMMDD')||'-'||upper(replace(p_sale_id::text,'-','')),p_payment,total,'completed',p_occurred_at,s.staff_id);
for x in select * from jsonb_to_recordset(snapshots) as t(product_id uuid,name text,quantity numeric,price bigint,cost bigint) loop
update public.products set stock_quantity=stock_quantity-x.quantity,updated_at=now() where id=x.product_id and business_id=s.business_id;
insert into public.sale_items(sale_id,product_id,product_name_snapshot,quantity,unit_price,unit_cost,line_total) values(p_sale_id,x.product_id,x.name,x.quantity,x.price,x.cost,x.price*x.quantity);
insert into public.stock_movements(id,business_id,product_id,movement_type,quantity_delta,reference_id,occurred_at,performed_by_staff_id) values(gen_random_uuid(),s.business_id,x.product_id,'sale',-x.quantity,p_sale_id,p_occurred_at,s.staff_id);
end loop;
return p_sale_id;
end $function$
;
revoke all on function app_private.credit_cart(text,uuid,jsonb,text,timestamptz) from public,anon,authenticated;

create function public.cash_credit_receipts(p_business uuid,p_token text,p_register uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.business_staff_sessions s
 join public.business_members m on m.business_id=s.business_id and m.user_id=s.owner_user_id and m.role='owner'
 where s.business_id=p_business and s.owner_user_id=auth.uid() and s.revoked_at is null and s.expires_at>now()
 and s.token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex')
 and (s.role='owner' or (s.role in ('manager','cashier') and exists(select 1 from public.business_staff f where f.business_id=p_business and f.id=s.staff_id and f.role=s.role and f.is_active and f.removed_at is null)))) then raise insufficient_privilege; end if;
 return (select coalesce(jsonb_object_agg(id,amount),'{}') from sama_internal.credit_receipts where business_id=p_business and register_id=p_register);
end $$;
revoke all on function public.cash_credit_receipts(uuid,text,uuid) from public,anon;
grant execute on function public.cash_credit_receipts(uuid,text,uuid) to authenticated;

create function app_private.guard_credit_return() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from public.sales where id=new.sale_id and payment_method='credit') then
  raise exception 'Retour à crédit indisponible. Ne remboursez pas en espèces.';
 end if;
 return new;
end $$;
revoke all on function app_private.guard_credit_return() from public,anon,authenticated;
create trigger guard_credit_return before insert on public.sale_returns for each row execute function app_private.guard_credit_return();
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
 (v_role='cashier' and (p_kind is distinct from 'codes' or p_items is distinct from '[]'::jsonb)) then
  raise insufficient_privilege;
 end if;
 if p_kind is null or p_kind not in ('credits','documents','codes') or p_after is null or p_after<0
 or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)>40 or octet_length(p_items::text)>2000000
 then raise exception 'invalid_batch'; end if;
 -- Entitlement locks the subscription row, serializing each shop's updates.
 entitlement:=public.get_subscription_entitlement(p_business);
 advanced:=coalesce(entitlement->>'plan' in ('business','premium'),false);
 if entitlement->>'allowed' is distinct from 'true' or (p_kind<>'credits' and not advanced) then raise insufficient_privilege; end if;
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
    elsif item ? 'register_id' then raise exception 'Caisse obligatoire pour ce crédit.';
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
CREATE OR REPLACE FUNCTION app_private.gateway_close_cash_register(p_token_hash text, p_register_id uuid, p_counted_amount bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_session public.business_staff_sessions%rowtype;
  v_reg public.cash_registers%rowtype;
  v_collected bigint:=0;
  v_start timestamptz; v_end timestamptz;
  v_sales_count integer:=0; v_sales_total bigint:=0; v_expenses_total bigint:=0;
  v_cogs bigint:=0; v_cash_sales bigint:=0; v_cash_expenses bigint:=0;
  v_return_count integer:=0; v_returns bigint:=0; v_cash_refunds bigint:=0;
  v_restocked_cogs bigint:=0; v_expected bigint:=0;
  v_payments jsonb:='{}'::jsonb; v_expense_payments jsonb:='{}'::jsonb;
  v_top jsonb:='[]'::jsonb; v_report public.daily_reports%rowtype;
  v_user_id uuid; v_staff_id uuid;
begin
  select * into v_session from public.business_staff_sessions
  where token_hash=p_token_hash and revoked_at is null and expires_at>now() for update;
  if not found then raise exception 'Session invalide ou expirée.'; end if;
  if v_session.role not in ('owner','manager','cashier') then raise exception 'Droits insuffisants.'; end if;
  if p_register_id is null or p_counted_amount is null or p_counted_amount<0 then raise exception 'Montant compté invalide.'; end if;

  if v_session.role='owner' then
    select user_id into v_user_id from public.business_members
    where business_id=v_session.business_id and user_id=v_session.owner_user_id and role='owner';
  else
    if not exists(select 1 from public.business_staff where id=v_session.staff_id
      and business_id=v_session.business_id and role=v_session.role and is_active=true) then
      raise exception 'Profil employé inactif.';
    end if;
    select user_id into v_user_id from public.business_members
    where business_id=v_session.business_id and role='owner' limit 1;
    v_staff_id:=v_session.staff_id;
  end if;
  if v_user_id is null then raise exception 'Propriétaire du commerce introuvable.'; end if;

  select * into v_reg from public.cash_registers
  where id=p_register_id and business_id=v_session.business_id for update;
  if not found then raise exception 'Caisse introuvable.'; end if;
  if v_reg.status<>'open' then raise exception 'Cette caisse est déjà clôturée.'; end if;

  v_start:=v_reg.opened_at;
  v_end:=now();
  if v_end<=v_start then raise exception 'Date de clôture invalide.'; end if;

  if exists(select 1 from public.sales where register_id=v_reg.id and occurred_at>=v_end) then
    raise exception 'Clôture antérieure à une vente. Vérifiez la date et les appareils.';
  end if;
  select count(*)::integer,coalesce(sum(s.total_amount),0)::bigint,
    coalesce(sum(case when s.payment_method='cash' then s.total_amount else 0 end),0)::bigint
  into v_sales_count,v_sales_total,v_cash_sales from public.sales s
  where s.business_id=v_reg.business_id and s.status='completed' and s.occurred_at>=v_start and s.occurred_at<v_end;

  select coalesce(sum(e.amount),0)::bigint,
    coalesce(sum(case when e.payment_method='cash' then e.amount else 0 end),0)::bigint
  into v_expenses_total,v_cash_expenses from public.expenses e
  where e.business_id=v_reg.business_id and e.occurred_at>=v_start and e.occurred_at<v_end;

  select coalesce(sum(si.quantity*si.unit_cost),0)::bigint into v_cogs
  from public.sale_items si join public.sales s on s.id=si.sale_id
  where s.business_id=v_reg.business_id and s.status='completed' and s.occurred_at>=v_start and s.occurred_at<v_end;

  select count(*)::integer,coalesce(sum(r.refund_amount),0)::bigint,
    coalesce(sum(case when r.refund_method='cash' then r.refund_amount else 0 end),0)::bigint,
    coalesce(sum(case when r.restock then r.quantity*si.unit_cost else 0 end),0)::bigint
  into v_return_count,v_returns,v_cash_refunds,v_restocked_cogs
  from public.sale_returns r join public.sale_items si on si.id=r.sale_item_id
  where r.business_id=v_reg.business_id and r.created_at>=v_start and r.created_at<v_end;

  select coalesce(jsonb_object_agg(x.payment_method,x.amount),'{}'::jsonb) into v_payments
  from (
    select payment_method,sum(amount)::bigint amount from (
      select payment_method,total_amount amount from public.sales
      where business_id=v_reg.business_id and status='completed' and occurred_at>=v_start and occurred_at<v_end
      union all
      select refund_method,-refund_amount from public.sale_returns
      where business_id=v_reg.business_id and created_at>=v_start and created_at<v_end
    ) p group by payment_method
  ) x;

  select coalesce(jsonb_object_agg(x.payment_method,x.amount),'{}'::jsonb) into v_expense_payments
  from (select payment_method,sum(amount)::bigint amount from public.expenses
    where business_id=v_reg.business_id and occurred_at>=v_start and occurred_at<v_end group by payment_method) x;

  select coalesce(jsonb_agg(jsonb_build_object('product_name',q.product_name_snapshot,'quantity',q.qty,'total',q.total)
    order by q.qty desc),'[]'::jsonb) into v_top
  from (select si.product_name_snapshot,sum(si.quantity) qty,sum(si.line_total)::bigint total
    from public.sale_items si join public.sales s on s.id=si.sale_id
    where s.business_id=v_reg.business_id and s.status='completed' and s.occurred_at>=v_start and s.occurred_at<v_end
    group by si.product_name_snapshot order by sum(si.quantity) desc limit 5) q;

  if exists(select 1 from sama_internal.credit_receipts where register_id=v_reg.id and occurred_at>=v_end) then
    raise exception 'Clôture antérieure à un remboursement.';
  end if;
  select coalesce(sum(amount),0) into v_collected from sama_internal.credit_receipts where register_id=v_reg.id and business_id=v_reg.business_id;
  v_expected:=v_reg.opening_amount+v_collected+v_cash_sales-v_cash_expenses-v_cash_refunds - public.gateway_cash_purchase_total(v_reg.business_id,v_start,v_end);
  update public.cash_registers set status='closed',closing_amount=p_counted_amount,
    expected_amount=v_expected,difference=p_counted_amount-v_expected,
    sales_cash_total=v_cash_sales,expenses_cash_total=v_cash_expenses,cash_refunds_total=v_cash_refunds,
    closed_at=now(),closed_by=v_user_id,closed_by_staff_id=v_staff_id where id=v_reg.id;

  insert into public.daily_reports(
    business_id,business_date,register_id,sales_count,sales_total,expenses_total,cost_of_goods,
    gross_profit,net_profit,payment_totals,expense_payment_totals,top_products,cash_expected,
    cash_counted,cash_difference,snapshot,created_by,generated_by_staff_id,
    returns_count,returns_total,net_sales_total,cash_refunds_total
  ) values (
    v_reg.business_id,v_reg.business_date,v_reg.id,v_sales_count,v_sales_total,v_expenses_total,
    v_cogs-v_restocked_cogs,(v_sales_total-v_returns)-(v_cogs-v_restocked_cogs),
    (v_sales_total-v_returns)-(v_cogs-v_restocked_cogs)-v_expenses_total,
    v_payments,v_expense_payments,v_top,v_expected,p_counted_amount,p_counted_amount-v_expected,
    jsonb_build_object('business_date',v_reg.business_date,'opened_at',v_start,'closed_at',v_end,'opening_amount',v_reg.opening_amount,
      'sales_count',v_sales_count,'sales_total',v_sales_total,'returns_count',v_return_count,
      'returns_total',v_returns,'net_sales_total',v_sales_total-v_returns,
      'credit_collected',v_collected,'cash_sales',v_cash_sales,'cash_refunds_total',v_cash_refunds,
      'expenses_total',v_expenses_total,'cash_expenses',v_cash_expenses,
      'cost_of_goods',v_cogs-v_restocked_cogs,
      'gross_profit',(v_sales_total-v_returns)-(v_cogs-v_restocked_cogs),
      'net_profit',(v_sales_total-v_returns)-(v_cogs-v_restocked_cogs)-v_expenses_total,
      'payment_totals',v_payments,'expense_payment_totals',v_expense_payments,'top_products',v_top,
      'cash_expected',v_expected,'cash_counted',p_counted_amount,'cash_difference',p_counted_amount-v_expected),
    v_user_id,v_staff_id,v_return_count,v_returns,v_sales_total-v_returns,v_cash_refunds
  ) returning * into v_report;

  update public.business_staff_sessions set last_seen_at=now() where id=v_session.id;
  return to_jsonb(v_report);
end;
$function$
;
CREATE OR REPLACE FUNCTION app_private.gateway_close_cash_register_offline(p_token_hash text, p_register_id uuid, p_counted_amount bigint, p_occurred_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_session public.business_staff_sessions%rowtype;
  v_reg public.cash_registers%rowtype;
  v_collected bigint:=0;
  v_start timestamptz; v_end timestamptz;
  v_sales_count integer:=0; v_sales_total bigint:=0; v_expenses_total bigint:=0;
  v_cogs bigint:=0; v_cash_sales bigint:=0; v_cash_expenses bigint:=0;
  v_return_count integer:=0; v_returns bigint:=0; v_cash_refunds bigint:=0;
  v_restocked_cogs bigint:=0; v_expected bigint:=0;
  v_payments jsonb:='{}'::jsonb; v_expense_payments jsonb:='{}'::jsonb;
  v_top jsonb:='[]'::jsonb; v_report public.daily_reports%rowtype;
  v_user_id uuid; v_staff_id uuid;
begin
  select * into v_session from public.business_staff_sessions
  where token_hash=p_token_hash and revoked_at is null and expires_at>now() for update;
  if not found then raise exception 'Session invalide ou expirée.'; end if;
  if v_session.role not in ('owner','manager','cashier') then raise exception 'Droits insuffisants.'; end if;
  if p_register_id is null or p_counted_amount is null or p_counted_amount<0 then raise exception 'Montant compté invalide.'; end if;

  if v_session.role='owner' then
    select user_id into v_user_id from public.business_members
    where business_id=v_session.business_id and user_id=v_session.owner_user_id and role='owner';
  else
    if not exists(select 1 from public.business_staff where id=v_session.staff_id
      and business_id=v_session.business_id and role=v_session.role and is_active=true) then
      raise exception 'Profil employé inactif.';
    end if;
    select user_id into v_user_id from public.business_members
    where business_id=v_session.business_id and role='owner' limit 1;
    v_staff_id:=v_session.staff_id;
  end if;
  if v_user_id is null then raise exception 'Propriétaire du commerce introuvable.'; end if;

  select * into v_reg from public.cash_registers
  where id=p_register_id and business_id=v_session.business_id for update;
  if not found then raise exception 'Caisse introuvable.'; end if;
  if p_occurred_at is null or p_occurred_at > now()+interval '5 minutes' or p_occurred_at < v_reg.opened_at then raise exception 'Date de clôture invalide.'; end if;
  if v_reg.status<>'open' then
    if v_reg.closing_amount=p_counted_amount and v_reg.closed_at=p_occurred_at then
      select * into v_report from public.daily_reports where register_id=v_reg.id;
      if found then return to_jsonb(v_report); end if;
    end if;
    raise exception 'Conflit : caisse déjà clôturée.';
  end if;

  v_start:=v_reg.opened_at;
  v_end:=p_occurred_at;
  if v_end<=v_start then raise exception 'Date de clôture invalide.'; end if;

  if exists(select 1 from public.sales where register_id=v_reg.id and occurred_at>=v_end) then
    raise exception 'Clôture antérieure à une vente. Vérifiez la date et les appareils.';
  end if;
  select count(*)::integer,coalesce(sum(s.total_amount),0)::bigint,
    coalesce(sum(case when s.payment_method='cash' then s.total_amount else 0 end),0)::bigint
  into v_sales_count,v_sales_total,v_cash_sales from public.sales s
  where s.business_id=v_reg.business_id and s.status='completed' and s.occurred_at>=v_start and s.occurred_at<v_end;

  select coalesce(sum(e.amount),0)::bigint,
    coalesce(sum(case when e.payment_method='cash' then e.amount else 0 end),0)::bigint
  into v_expenses_total,v_cash_expenses from public.expenses e
  where e.business_id=v_reg.business_id and e.occurred_at>=v_start and e.occurred_at<v_end;

  select coalesce(sum(si.quantity*si.unit_cost),0)::bigint into v_cogs
  from public.sale_items si join public.sales s on s.id=si.sale_id
  where s.business_id=v_reg.business_id and s.status='completed' and s.occurred_at>=v_start and s.occurred_at<v_end;

  select count(*)::integer,coalesce(sum(r.refund_amount),0)::bigint,
    coalesce(sum(case when r.refund_method='cash' then r.refund_amount else 0 end),0)::bigint,
    coalesce(sum(case when r.restock then r.quantity*si.unit_cost else 0 end),0)::bigint
  into v_return_count,v_returns,v_cash_refunds,v_restocked_cogs
  from public.sale_returns r join public.sale_items si on si.id=r.sale_item_id
  where r.business_id=v_reg.business_id and r.created_at>=v_start and r.created_at<v_end;

  select coalesce(jsonb_object_agg(x.payment_method,x.amount),'{}'::jsonb) into v_payments
  from (
    select payment_method,sum(amount)::bigint amount from (
      select payment_method,total_amount amount from public.sales
      where business_id=v_reg.business_id and status='completed' and occurred_at>=v_start and occurred_at<v_end
      union all
      select refund_method,-refund_amount from public.sale_returns
      where business_id=v_reg.business_id and created_at>=v_start and created_at<v_end
    ) p group by payment_method
  ) x;

  select coalesce(jsonb_object_agg(x.payment_method,x.amount),'{}'::jsonb) into v_expense_payments
  from (select payment_method,sum(amount)::bigint amount from public.expenses
    where business_id=v_reg.business_id and occurred_at>=v_start and occurred_at<v_end group by payment_method) x;

  select coalesce(jsonb_agg(jsonb_build_object('product_name',q.product_name_snapshot,'quantity',q.qty,'total',q.total)
    order by q.qty desc),'[]'::jsonb) into v_top
  from (select si.product_name_snapshot,sum(si.quantity) qty,sum(si.line_total)::bigint total
    from public.sale_items si join public.sales s on s.id=si.sale_id
    where s.business_id=v_reg.business_id and s.status='completed' and s.occurred_at>=v_start and s.occurred_at<v_end
    group by si.product_name_snapshot order by sum(si.quantity) desc limit 5) q;

  if exists(select 1 from sama_internal.credit_receipts where register_id=v_reg.id and occurred_at>=v_end) then
    raise exception 'Clôture antérieure à un remboursement.';
  end if;
  select coalesce(sum(amount),0) into v_collected from sama_internal.credit_receipts where register_id=v_reg.id and business_id=v_reg.business_id;
  v_expected:=v_reg.opening_amount+v_collected+v_cash_sales-v_cash_expenses-v_cash_refunds - public.gateway_cash_purchase_total(v_reg.business_id,v_start,v_end);
  update public.cash_registers set status='closed',closing_amount=p_counted_amount,
    expected_amount=v_expected,difference=p_counted_amount-v_expected,
    sales_cash_total=v_cash_sales,expenses_cash_total=v_cash_expenses,cash_refunds_total=v_cash_refunds,
    closed_at=p_occurred_at,closed_by=v_user_id,closed_by_staff_id=v_staff_id where id=v_reg.id;

  insert into public.daily_reports(
    business_id,business_date,register_id,sales_count,sales_total,expenses_total,cost_of_goods,
    gross_profit,net_profit,payment_totals,expense_payment_totals,top_products,cash_expected,
    cash_counted,cash_difference,snapshot,created_by,generated_by_staff_id,
    returns_count,returns_total,net_sales_total,cash_refunds_total
  ) values (
    v_reg.business_id,v_reg.business_date,v_reg.id,v_sales_count,v_sales_total,v_expenses_total,
    v_cogs-v_restocked_cogs,(v_sales_total-v_returns)-(v_cogs-v_restocked_cogs),
    (v_sales_total-v_returns)-(v_cogs-v_restocked_cogs)-v_expenses_total,
    v_payments,v_expense_payments,v_top,v_expected,p_counted_amount,p_counted_amount-v_expected,
    jsonb_build_object('business_date',v_reg.business_date,'opened_at',v_reg.opened_at,'closed_at',p_occurred_at,'opening_amount',v_reg.opening_amount,
      'sales_count',v_sales_count,'sales_total',v_sales_total,'returns_count',v_return_count,
      'returns_total',v_returns,'net_sales_total',v_sales_total-v_returns,
      'credit_collected',v_collected,'cash_sales',v_cash_sales,'cash_refunds_total',v_cash_refunds,
      'expenses_total',v_expenses_total,'cash_expenses',v_cash_expenses,
      'cost_of_goods',v_cogs-v_restocked_cogs,
      'gross_profit',(v_sales_total-v_returns)-(v_cogs-v_restocked_cogs),
      'net_profit',(v_sales_total-v_returns)-(v_cogs-v_restocked_cogs)-v_expenses_total,
      'payment_totals',v_payments,'expense_payment_totals',v_expense_payments,'top_products',v_top,
      'cash_expected',v_expected,'cash_counted',p_counted_amount,'cash_difference',p_counted_amount-v_expected),
    v_user_id,v_staff_id,v_return_count,v_returns,v_sales_total-v_returns,v_cash_refunds
  ) returning * into v_report;

  update public.business_staff_sessions set last_seen_at=now() where id=v_session.id;
  return to_jsonb(v_report);
end;
$function$
;

