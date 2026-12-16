CREATE OR REPLACE FUNCTION public.gateway_inventory_count(p_token_hash text, p_lines jsonb, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare s public.business_staff_sessions%rowtype; x record; v public.products%rowtype; n int:=0; changed int:=0; delta numeric; report_id uuid:=gen_random_uuid(); report_lines jsonb:='[]'::jsonb; losses numeric:=0; surpluses numeric:=0; missing int:=0; excess int:=0; actor_name text; cause text;
begin
if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 100 or length(btrim(coalesce(p_reason,''))) not between 5 and 200 then raise exception 'Inventaire invalide.'; end if;
select * into s from public.business_staff_sessions where token_hash=p_token_hash and revoked_at is null and expires_at>now() for update;
if not found or s.role not in ('owner','manager') then raise exception 'Session invalide.'; end if;
if s.role='owner' then if not exists(select 1 from public.business_members where business_id=s.business_id and user_id=s.owner_user_id and role='owner') then raise exception 'Accès révoqué.'; end if;
else if not exists(select 1 from public.business_staff where id=s.staff_id and business_id=s.business_id and role='manager' and is_active) then raise exception 'Accès révoqué.'; end if; end if;
if (select count(distinct product_id) from jsonb_to_recordset(p_lines) as t(product_id uuid))<>jsonb_array_length(p_lines) then raise exception 'Produits en double.'; end if;
for x in select * from jsonb_to_recordset(p_lines) as t(product_id uuid,counted numeric,expected_updated_at timestamptz,cause text) order by product_id loop
 if x.counted is null or x.counted<0 or x.counted<>trunc(x.counted) or x.counted>1000000000 or x.expected_updated_at is null then raise exception 'Quantité invalide.'; end if;
 select * into v from public.products where id=x.product_id and business_id=s.business_id and is_active for update;
 if not found or v.updated_at is distinct from x.expected_updated_at then raise exception 'Conflit de stock : recommencez le comptage après actualisation.'; end if;
 delta:=x.counted-v.stock_quantity;n:=n+1;
 if x.cause is not null and x.cause not in ('loss','damage','expired','variance','surplus','matched') then
   raise exception 'Motif invalide.';
 end if;
 cause:=case when delta<0 then coalesce(x.cause,'variance') when delta>0 then 'surplus' else 'matched' end;
 if (delta<0 and cause not in ('loss','damage','expired','variance')) or
    (x.cause is not null and x.cause<>cause) then raise exception 'Motif incompatible avec la quantité.'; end if;
 report_lines:=report_lines||jsonb_build_array(jsonb_build_object('cause',cause,'product_id',v.id,'name',v.name,'expected',v.stock_quantity,'counted',x.counted,'delta',delta,'unit_cost',v.purchase_cost,'value_delta',delta*coalesce(v.purchase_cost,0)));
 if delta<0 then missing:=missing+1;losses:=losses-delta*coalesce(v.purchase_cost,0); elsif delta>0 then excess:=excess+1;surpluses:=surpluses+delta*coalesce(v.purchase_cost,0); end if;
 if delta<>0 then
 update public.products set stock_quantity=x.counted,updated_at=now() where id=v.id and business_id=s.business_id;
 insert into public.stock_movements(id,business_id,product_id,movement_type,quantity_delta,occurred_at,performed_by_staff_id,reason,reference_id) values(gen_random_uuid(),s.business_id,v.id,'adjustment',delta,now(),s.staff_id,left('Inventaire · '||(case cause when 'loss' then 'Perte' when 'damage' then 'Casse' when 'expired' then 'Péremption' when 'surplus' then 'Excédent' else 'Écart' end)||' · '||btrim(p_reason),200),report_id);
 changed:=changed+1;
 end if;
end loop;
if s.role='manager' then select full_name into actor_name from public.business_staff where id=s.staff_id and business_id=s.business_id; else actor_name:='Propriétaire'; end if;
insert into public.inventory_reports(id,business_id,staff_id,actor_name,actor_role,reason,snapshot) values(report_id,s.business_id,s.staff_id,coalesce(actor_name,s.role),s.role,btrim(p_reason),jsonb_build_object('version',113,'lines',report_lines,'counted',n,'changed',changed,'matched',n-changed,'missing',missing,'excess',excess,'losses',losses,'surpluses',surpluses,'net',surpluses-losses));
return jsonb_build_object('counted',n,'changed',changed,'report_id',report_id);
end $function$
;
