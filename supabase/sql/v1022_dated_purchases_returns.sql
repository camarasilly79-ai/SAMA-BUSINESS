CREATE OR REPLACE FUNCTION public.gateway_submit_purchase_v1022(p_occurred_at timestamptz, p_register_id uuid, p_token_hash text, p_id uuid, p_supplier text, p_invoice text, p_payment text, p_lines jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.business_staff_sessions%rowtype; v public.products%rowtype; x record; old public.stock_purchases%rowtype; payload jsonb; lines jsonb:='[]'; total numeric:=0; newcost bigint; reg uuid;
begin
if p_id is null or length(btrim(coalesce(p_supplier,''))) not between 1 and 120 or length(coalesce(p_invoice,''))>100 or p_payment is null or p_payment not in ('cash','wave','orange_money','other','credit') or jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 100 then raise exception 'Approvisionnement invalide.'; end if;
select * into s from public.business_staff_sessions where token_hash=p_token_hash and revoked_at is null and expires_at>now() for update;
if not found or s.role not in ('owner','manager') then raise exception 'Session invalide.';end if;
if s.role='owner' then if not exists(select 1 from public.business_members where business_id=s.business_id and user_id=s.owner_user_id and role='owner') then raise exception 'Accès révoqué.';end if;else if not exists(select 1 from public.business_staff where business_id=s.business_id and id=s.staff_id and role='manager' and is_active) then raise exception 'Accès révoqué.';end if;end if;
perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
payload:=jsonb_build_object('supplier',btrim(p_supplier),'invoice',coalesce(p_invoice,''),'payment',p_payment,'lines',p_lines,'occurred_at',p_occurred_at,'register_id',p_register_id);
select * into old from public.stock_purchases where id=p_id;
if found then if old.business_id<>s.business_id or old.request_payload<>payload then raise exception 'Référence déjà utilisée.';end if;return jsonb_build_object('id',old.id,'total',old.total,'replayed',true);end if;
if p_occurred_at is null or p_occurred_at>now()+interval '5 minutes' or p_occurred_at<now()-interval '8 days' then raise exception 'Date de bon invalide.';end if;
if p_payment='cash' then select id into reg from public.cash_registers where business_id=s.business_id and id=p_register_id and opened_at<=p_occurred_at and business_date=(p_occurred_at at time zone 'Africa/Dakar')::date and status='open' for update;if not found then raise exception 'Ouvrez la caisse avant un achat en espèces.';end if;end if;
if (select count(distinct product_id) from jsonb_to_recordset(p_lines) as t(product_id uuid))<>jsonb_array_length(p_lines) then raise exception 'Produits en double.';end if;
for x in select * from jsonb_to_recordset(p_lines) as t(product_id uuid,quantity numeric,unit_cost numeric) order by product_id loop
if x.quantity is null or x.quantity<=0 or x.quantity<>trunc(x.quantity) or x.quantity>1000000 or x.unit_cost is null or x.unit_cost<0 or x.unit_cost<>trunc(x.unit_cost) or x.unit_cost>1000000000 then raise exception 'Quantité ou prix invalide.';end if;
select * into v from public.products where id=x.product_id and business_id=s.business_id and is_active for update;
if not found then raise exception 'Produit introuvable.';end if;
newcost:=round((v.stock_quantity*coalesce(v.purchase_cost,0)+x.quantity*x.unit_cost)/(v.stock_quantity+x.quantity));
total:=total+x.quantity*x.unit_cost;
lines:=lines||jsonb_build_array(jsonb_build_object('product_id',v.id,'name',v.name,'quantity',x.quantity,'unit_cost',x.unit_cost,'subtotal',x.quantity*x.unit_cost,'stock_before',v.stock_quantity,'stock_after',v.stock_quantity+x.quantity,'average_cost',newcost));
update public.products set stock_quantity=stock_quantity+x.quantity,purchase_cost=newcost,updated_at=now() where id=v.id;
insert into public.stock_movements(id,business_id,product_id,movement_type,quantity_delta,reference_id,occurred_at,performed_by_staff_id,reason) values(gen_random_uuid(),s.business_id,v.id,'purchase',x.quantity,p_id,p_occurred_at,s.staff_id,'Approvisionnement');
end loop;
insert into public.stock_purchases(id,business_id,supplier_name,invoice_reference,payment_method,total,staff_id,lines,request_payload,created_at) values(p_id,s.business_id,btrim(p_supplier),coalesce(p_invoice,''),p_payment,total,s.staff_id,lines,payload,p_occurred_at);
return jsonb_build_object('id',p_id,'total',total);
end $function$
;
CREATE OR REPLACE FUNCTION public.gateway_process_sale_return_v1022(p_occurred_at timestamptz, p_register_id uuid, p_token_hash text, p_return_id uuid, p_sale_id uuid, p_sale_item_id uuid, p_quantity numeric, p_refund_method text, p_restock boolean, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_session public.business_staff_sessions%rowtype;
  v_sale public.sales%rowtype;
  v_item public.sale_items%rowtype;
  v_product public.products%rowtype;
  v_plan text;
  v_return public.sale_returns%rowtype;
  v_already numeric;
  v_refund bigint;
  v_today date := (p_occurred_at at time zone 'Africa/Dakar')::date;
  v_register_id uuid;
begin
  if p_return_id is null or p_sale_id is null or p_sale_item_id is null
     or p_quantity is null or p_quantity <= 0 or p_quantity <> trunc(p_quantity)
     or p_refund_method not in ('cash','wave','orange_money','other')
     or p_restock is null
     or p_reason is null or pg_catalog.char_length(pg_catalog.btrim(p_reason)) < 5
     or pg_catalog.char_length(p_reason) > 240 then
    raise exception 'Informations de retour invalides.';
  end if;

  select * into v_session
  from public.business_staff_sessions
  where token_hash=p_token_hash and revoked_at is null and expires_at>pg_catalog.now()
  for update;
  if not found then raise exception 'Session invalide ou expirée.'; end if;

  if v_session.role not in ('owner','manager','cashier') then
    raise exception 'Droits insuffisants pour traiter un retour.';
  end if;

  if v_session.role='owner' then
    if not exists(select 1 from public.business_members
      where business_id=v_session.business_id and user_id=v_session.owner_user_id and role='owner') then
      raise exception 'Accès propriétaire révoqué.';
    end if;
  else
    if not exists(select 1 from public.business_staff
      where id=v_session.staff_id and business_id=v_session.business_id
        and role=v_session.role and is_active=true) then
      raise exception 'Profil employé inactif ou modifié.';
    end if;
  end if;

  -- Sérialiser les reprises réseau utilisant le même identifiant de retour.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('sama-business:return:' || p_return_id::text, 0)
  );

  -- L'idempotence est vérifiée avant tout effet comptable ou mouvement de stock.
  select * into v_return from public.sale_returns
  where id=p_return_id for update;
  if found then
    if v_return.created_at=p_occurred_at and v_return.business_id=v_session.business_id
       and v_return.sale_id=p_sale_id
       and v_return.sale_item_id=p_sale_item_id
       and v_return.quantity=p_quantity
       and v_return.refund_method=p_refund_method
       and v_return.restock=p_restock
       and v_return.reason=pg_catalog.btrim(p_reason) then
      return pg_catalog.to_jsonb(v_return);
    end if;
    raise exception 'Identifiant de retour déjà utilisé avec des données différentes.';
  end if;

  -- Lock de la vente : deux retours simultanés ne peuvent dépasser la quantité vendue.
  select * into v_sale from public.sales
  where id=p_sale_id and business_id=v_session.business_id
  for update;
  if not found or p_occurred_at is null or p_occurred_at<pg_catalog.now()-interval '8 days' or p_occurred_at>pg_catalog.now()+interval '5 minutes' or p_occurred_at<v_sale.occurred_at or v_sale.status <> 'completed' then
    raise exception 'Vente introuvable ou non éligible à un retour.';
  end if;

  select * into v_item from public.sale_items
  where id=p_sale_item_id and sale_id=v_sale.id
  for update;
  if not found then raise exception 'Ligne de vente introuvable.'; end if;

  select coalesce(sum(quantity),0) into v_already
  from public.sale_returns
  where sale_id=v_sale.id and sale_item_id=v_item.id;

  if v_already + p_quantity > v_item.quantity then
    raise exception 'La quantité retournée dépasse la quantité initialement vendue.';
  end if;

  v_refund := (v_item.unit_price * p_quantity)::bigint;
  if v_refund <= 0 then raise exception 'Montant de remboursement invalide.'; end if;

  if p_restock then
    if v_item.product_id is null then
      raise exception 'Ce produit ne peut pas être remis en stock automatiquement.';
    end if;
    select * into v_product from public.products
    where id=v_item.product_id and business_id=v_session.business_id
    for update;
    if not found then raise exception 'Produit d’origine introuvable.'; end if;
    update public.products set stock_quantity=stock_quantity+p_quantity, updated_at=pg_catalog.now()
    where id=v_product.id;
    insert into public.stock_movements(
      id,business_id,product_id,movement_type,quantity_delta,reference_id,occurred_at,performed_by_staff_id,reason
    ) values (
      pg_catalog.gen_random_uuid(),v_session.business_id,v_product.id,'return',p_quantity,p_return_id,
      p_occurred_at,v_session.staff_id,'Retour vente: '||pg_catalog.btrim(p_reason)
    );
  end if;

  -- Tous les retours sont rattachés à la journée de caisse courante afin
  -- que les rapports quotidiens et hebdomadaires restent exhaustifs.
  select id into v_register_id from public.cash_registers
  where business_id=v_session.business_id and id=p_register_id and opened_at<=p_occurred_at and business_date=v_today and status='open'
  for update;
  if v_register_id is null then
    raise exception 'Ouvrez la caisse du jour avant de traiter un retour ou remboursement.';
  end if;

  insert into public.sale_returns(
    id,business_id,sale_id,sale_item_id,product_id,quantity,refund_amount,
    refund_method,original_payment_method,restock,reason,processed_by_staff_id,created_at
  ) values (
    p_return_id,v_session.business_id,v_sale.id,v_item.id,v_item.product_id,p_quantity,v_refund,
    p_refund_method,v_sale.payment_method,p_restock,pg_catalog.btrim(p_reason),v_session.staff_id,p_occurred_at
  ) returning * into v_return;

  update public.business_staff_sessions set last_seen_at=pg_catalog.now()
  where id=v_session.id;

  return pg_catalog.to_jsonb(v_return);
end;
$function$
;
revoke all on function public.gateway_submit_purchase_v1022(timestamptz,uuid,text,uuid,text,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.gateway_submit_purchase_v1022(timestamptz,uuid,text,uuid,text,text,text,jsonb) to service_role;
revoke all on function public.gateway_process_sale_return_v1022(timestamptz,uuid,text,uuid,uuid,uuid,numeric,text,boolean,text) from public,anon,authenticated;
grant execute on function public.gateway_process_sale_return_v1022(timestamptz,uuid,text,uuid,uuid,uuid,numeric,text,boolean,text) to service_role;
