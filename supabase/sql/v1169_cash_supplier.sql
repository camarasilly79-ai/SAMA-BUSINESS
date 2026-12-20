-- V116.9. No rewrite of historical closures.
create index if not exists cash_movements_shop_time on public.cash_movements(business_id,occurred_at);
grant select,insert on public.cash_movements to service_role;
create or replace function public.gateway_cash_move_v1169(p_token text,p_id uuid,p_register uuid,p_at timestamptz,p_direction text,p_amount bigint,p_reason text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare s public.business_staff_sessions%rowtype; m public.cash_movements%rowtype;
begin
 select * into s from public.business_staff_sessions where token_hash=p_token and revoked_at is null and expires_at>now() for update;
 if not found or s.role not in ('owner','manager') then raise exception 'Session invalide.'; end if;
 if s.role='owner' then
   if not exists(select 1 from public.business_members where business_id=s.business_id and user_id=s.owner_user_id and role='owner') then raise exception 'Accès révoqué.'; end if;
 elsif not exists(select 1 from public.business_staff where business_id=s.business_id and id=s.staff_id and role='manager' and is_active and removed_at is null) then raise exception 'Accès révoqué.'; end if;
 if p_id is null or p_register is null or p_at is null or p_direction is null or p_direction not in ('in','out') or coalesce(p_amount,0) not between 1 and 9007199254740991 or coalesce(length(btrim(p_reason)),0) not between 1 and 200 then raise exception 'Mouvement invalide.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,1169));
 select * into m from public.cash_movements where id=p_id;
 if found then
   if (m.business_id,m.cash_register_id,m.direction,m.amount,m.reason,m.occurred_at,m.actor_user_id,m.actor_staff_id)
    is distinct from (s.business_id,p_register,p_direction,p_amount,btrim(p_reason),p_at,s.owner_user_id,s.staff_id) then raise exception 'Référence en conflit.';end if;
 else
   perform 1 from public.cash_registers where id=p_register and business_id=s.business_id and status='open' and opened_at<=p_at for update;
   if not found or p_at>now()+interval '5 minutes' then raise exception 'Vérifiez la date et la caisse ouverte.';end if;
   insert into public.cash_movements(id,business_id,cash_register_id,direction,amount,reason,actor_user_id,actor_staff_id,occurred_at)
   values(p_id,s.business_id,p_register,p_direction,p_amount,btrim(p_reason),s.owner_user_id,s.staff_id,p_at);
 end if;
 return jsonb_build_object('id',p_id,'business_id',s.business_id,'register_id',p_register);
end $$;
revoke all on function public.gateway_cash_move_v1169 from public,anon,authenticated;
grant execute on function public.gateway_cash_move_v1169 to service_role;

create or replace function app_private.cash_delta_v1169(b uuid,r uuid,until_time timestamptz)
returns bigint language plpgsql stable set search_path='' as $$
declare delta bigint; latest timestamptz;
begin
 select coalesce(sum(case when direction='in' then amount else -amount end),0),max(occurred_at)
 into delta,latest from public.cash_movements where business_id=b and cash_register_id=r;
 if latest>=until_time then raise exception 'Un mouvement est postérieur à la clôture. Vérifiez la date.';end if;
 return delta;
end $$;
revoke all on function app_private.cash_delta_v1169 from public,anon,authenticated;
do $patch$
declare f record; n int:=0; old text:='public.gateway_cash_purchase_total(v_reg.business_id,v_start,v_end);';
begin
 for f in select pg_get_functiondef(oid) src from pg_proc where pronamespace='app_private'::regnamespace and proname in ('gateway_close_cash_register','gateway_close_cash_register_offline','close_cash_register_impl') loop
  if position(old in f.src)=0 then raise exception 'Version de clôture inattendue';end if;
  execute replace(f.src,old,'public.gateway_cash_purchase_total(v_reg.business_id,v_start,v_end) + app_private.cash_delta_v1169(v_reg.business_id,v_reg.id,v_end);');
  n:=n+1;
 end loop;
 if n<>3 then raise exception 'Clôtures manquantes';end if;
end $patch$;

create or replace function app_private.supplier_rows_v1169(b uuid,lo timestamptz,hi timestamptz)
returns jsonb language plpgsql stable set search_path='' as $$
declare p record; x jsonb; rows_ jsonb:='[]'; label text; orders bigint:=0; paid bigint:=0; credit bigint:=0; due bigint;
 modes jsonb:='{"cash":"Espèces","wave":"Wave","orange_money":"Orange Money","credit":"Crédit","other":"Autre"}';
begin
 for p in
  select a.id,a.created_at,a.total,a.supplier_name,a.invoice_reference,a.payment_method,a.lines,false as settlement
  from public.stock_purchases a where a.business_id=b and a.created_at>=lo and a.created_at<hi
  union all
  select a.id,t.created_at,t.amount,a.supplier_name,a.invoice_reference,t.payment_method,null,true
  from public.stock_purchase_payments t join public.stock_purchases a on a.id=t.purchase_id and a.business_id=t.business_id
  where t.business_id=b and t.created_at>=lo and t.created_at<hi order by 2,1
 loop
  label:=coalesce(nullif(p.supplier_name,''),'Fournisseur')||' · '||coalesce(nullif(p.invoice_reference,''),left(p.id::text,8));
  rows_:=rows_||jsonb_build_array(jsonb_build_array((case when p.settlement then 'Règlement · ' else 'Commande · ' end)||label||' · '||coalesce(modes->>p.payment_method,p.payment_method)||' · '||to_char(p.created_at at time zone 'Africa/Dakar','DD/MM HH24:MI'),p.total));
  if p.settlement then paid:=paid+p.total;
  else
   orders:=orders+p.total;
   if p.payment_method='credit' then credit:=credit+p.total;end if;
   for x in select value from jsonb_array_elements(case when jsonb_typeof(p.lines)='array' then p.lines else '[]'::jsonb end) loop
    rows_:=rows_||jsonb_build_array(jsonb_build_array(concat(x->>'name',' · ',x->>'quantity',' × ',x->>'unit_cost',' FCFA'),x->'subtotal'));
   end loop;
  end if;
 end loop;
 if rows_='[]' then return rows_;end if;
 if orders>0 then rows_:=rows_||jsonb_build_array(jsonb_build_array('Total des commandes',orders),jsonb_build_array('Dont à crédit',credit));end if;
 if paid>0 then rows_:=rows_||jsonb_build_array(jsonb_build_array('Règlements de dettes',paid));end if;
 due:=0;
 for p in
   select a.supplier_name,sum(a.total-coalesce(t.settled,0)) as balance
   from public.stock_purchases a left join (
     select purchase_id,sum(amount) settled from public.stock_purchase_payments
     where business_id=b and created_at<hi group by purchase_id
   ) t on t.purchase_id=a.id
   where a.business_id=b and a.payment_method='credit' and a.created_at<hi
   group by a.supplier_name order by a.supplier_name
 loop
   due:=due+p.balance;
   if p.balance>0 then
     rows_:=rows_||jsonb_build_array(jsonb_build_array('Reste dû · '||coalesce(p.supplier_name,'Fournisseur'),p.balance));
   end if;
 end loop;
 return rows_||jsonb_build_array(jsonb_build_array('Total versé aux fournisseurs',orders-credit+paid),jsonb_build_array('Dettes fournisseurs à la clôture',due));
end $$;
revoke all on function app_private.supplier_rows_v1169 from public,anon,authenticated;
create or replace function app_private.daily_details_v1169() returns trigger language plpgsql security definer set search_path='' as $$
declare r public.cash_registers%rowtype; lo timestamptz; suppliers jsonb; moves jsonb;
begin
 select * into r from public.cash_registers where id=new.register_id and business_id=new.business_id;
 if r.closed_at is null then return new;end if;
 select coalesce(max(closed_at),least(r.opened_at,r.business_date::timestamp at time zone 'Africa/Dakar')) into lo
 from public.cash_registers where business_id=new.business_id and closed_at<=r.opened_at and id<>r.id;
 suppliers:=app_private.supplier_rows_v1169(new.business_id,lo,r.closed_at);
 select jsonb_agg(jsonb_build_object('direction',direction,'amount',amount,'reason',reason,'occurred_at',occurred_at) order by occurred_at,id)
 into moves from public.cash_movements where business_id=new.business_id and cash_register_id=r.id;
 if suppliers<>'[]' then new.snapshot:=coalesce(new.snapshot,'{}')||jsonb_build_object('supplier_rows',suppliers);end if;
 if moves is not null then new.snapshot:=coalesce(new.snapshot,'{}')||jsonb_build_object('cash_movements',moves);end if;
 return new;
end $$;
revoke all on function app_private.daily_details_v1169 from public,anon,authenticated;
create trigger report_details_v1169 before insert on public.daily_reports for each row execute function app_private.daily_details_v1169();
