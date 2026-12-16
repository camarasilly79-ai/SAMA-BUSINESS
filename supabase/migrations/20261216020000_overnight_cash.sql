-- A cash session spans [opened_at, closed_at). Keep the opening day for reports.
create unique index if not exists cash_registers_one_open_per_business
on public.cash_registers (business_id) where status='open';

CREATE OR REPLACE FUNCTION app_private.gateway_open_cash_register(p_token_hash text, p_opening_amount bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_session public.business_staff_sessions%rowtype;
  v_user_id uuid;
  v_staff_id uuid;
  v_date date := (now() at time zone 'Africa/Dakar')::date;
  v_register public.cash_registers%rowtype;
begin
  select * into v_session from public.business_staff_sessions
  where token_hash=p_token_hash and revoked_at is null and expires_at>now() for update;
  if not found then raise exception 'Session invalide ou expirée.'; end if;
  if v_session.role not in ('owner','manager','cashier') then raise exception 'Droits insuffisants.'; end if;
  if p_opening_amount is null or p_opening_amount<0 then raise exception 'Montant initial invalide.'; end if;
  if v_session.role='owner' then
    select user_id into v_user_id from public.business_members
    where business_id=v_session.business_id and user_id=v_session.owner_user_id and role='owner';
  else
    if not exists(select 1 from public.business_staff where id=v_session.staff_id and business_id=v_session.business_id and role=v_session.role and is_active=true) then
      raise exception 'Profil employé inactif.';
    end if;
    select user_id into v_user_id from public.business_members
    where business_id=v_session.business_id and role='owner' limit 1;
    v_staff_id:=v_session.staff_id;
  end if;
  if v_user_id is null then raise exception 'Propriétaire du commerce introuvable.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_session.business_id::text, 0));
  if exists(select 1 from public.cash_registers where business_id=v_session.business_id
            and (status='open' or closed_at>now())) then
    raise exception 'Une caisse est encore ouverte ou cette période est déjà clôturée.';
  end if;
  insert into public.cash_registers(business_id,business_date,opening_amount,opened_by,opened_by_staff_id)
  values(v_session.business_id,v_date,p_opening_amount,v_user_id,v_staff_id)
  returning * into v_register;
  update public.business_staff_sessions set last_seen_at=now() where id=v_session.id;
  return to_jsonb(v_register);
exception when unique_violation then
  raise exception 'La caisse de cette journée est déjà ouverte ou clôturée.';
end;
$function$
;

CREATE OR REPLACE FUNCTION app_private.gateway_open_cash_register_offline(p_token_hash text, p_opening_amount bigint, p_register_id uuid, p_occurred_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_session public.business_staff_sessions%rowtype;
  v_user_id uuid;
  v_staff_id uuid;
  v_date date := (p_occurred_at at time zone 'Africa/Dakar')::date;
  v_register public.cash_registers%rowtype;
begin
  select * into v_session from public.business_staff_sessions
  where token_hash=p_token_hash and revoked_at is null and expires_at>now() for update;
  if not found then raise exception 'Session invalide ou expirée.'; end if;
  if v_session.role not in ('owner','manager','cashier') then raise exception 'Droits insuffisants.'; end if;
  if p_opening_amount is null or p_opening_amount<0 then raise exception 'Montant initial invalide.'; end if;
  if v_session.role='owner' then
    select user_id into v_user_id from public.business_members
    where business_id=v_session.business_id and user_id=v_session.owner_user_id and role='owner';
  else
    if not exists(select 1 from public.business_staff where id=v_session.staff_id and business_id=v_session.business_id and role=v_session.role and is_active=true) then
      raise exception 'Profil employé inactif.';
    end if;
    select user_id into v_user_id from public.business_members
    where business_id=v_session.business_id and role='owner' limit 1;
    v_staff_id:=v_session.staff_id;
  end if;
  if v_user_id is null then raise exception 'Propriétaire du commerce introuvable.'; end if;
  if p_register_id is null or p_occurred_at is null or p_occurred_at > now()+interval '5 minutes' or p_occurred_at < now()-interval '8 days' then raise exception 'Date ou identifiant de caisse invalide.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('cash:'||v_session.business_id::text||':'||v_date::text,0));
  select * into v_register from public.cash_registers where id=p_register_id;
  if found then
    if v_register.business_id=v_session.business_id and v_register.business_date=v_date and v_register.opening_amount=p_opening_amount and v_register.opened_at=p_occurred_at then return to_jsonb(v_register); end if;
    raise exception 'Conflit de caisse.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_session.business_id::text, 0));
  if exists(select 1 from public.cash_registers where business_id=v_session.business_id
            and (status='open' or closed_at>p_occurred_at)) then
    raise exception 'Une caisse est encore ouverte ou cette période est déjà clôturée.';
  end if;
  insert into public.cash_registers(id,business_id,business_date,opening_amount,opened_by,opened_by_staff_id,opened_at)
  values(p_register_id,v_session.business_id,v_date,p_opening_amount,v_user_id,v_staff_id,p_occurred_at)
  returning * into v_register;
  update public.business_staff_sessions set last_seen_at=now() where id=v_session.id;
  return to_jsonb(v_register);
exception when unique_violation then
  raise exception 'La caisse de cette journée est déjà ouverte ou clôturée.';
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

  v_expected:=v_reg.opening_amount+v_cash_sales-v_cash_expenses-v_cash_refunds - public.gateway_cash_purchase_total(v_reg.business_id,v_start,v_end);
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
      'cash_sales',v_cash_sales,'cash_refunds_total',v_cash_refunds,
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

  v_expected:=v_reg.opening_amount+v_cash_sales-v_cash_expenses-v_cash_refunds - public.gateway_cash_purchase_total(v_reg.business_id,v_start,v_end);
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
      'cash_sales',v_cash_sales,'cash_refunds_total',v_cash_refunds,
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

CREATE OR REPLACE FUNCTION app_private.gateway_process_sale_return(p_token_hash text, p_return_id uuid, p_sale_id uuid, p_sale_item_id uuid, p_quantity numeric, p_refund_method text, p_restock boolean, p_reason text)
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
  v_today date := (pg_catalog.now() at time zone 'Africa/Dakar')::date;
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
    if v_return.business_id=v_session.business_id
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
  if not found or v_sale.status <> 'completed' then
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
      pg_catalog.now(),v_session.staff_id,'Retour vente: '||pg_catalog.btrim(p_reason)
    );
  end if;

  -- Tous les retours sont rattachés à la journée de caisse courante afin
  -- que les rapports quotidiens et hebdomadaires restent exhaustifs.
  select id into v_register_id from public.cash_registers
  where business_id=v_session.business_id and opened_at<=now() and status='open'
  for update;
  if v_register_id is null then
    raise exception 'Ouvrez la caisse du jour avant de traiter un retour ou remboursement.';
  end if;

  insert into public.sale_returns(
    id,business_id,sale_id,sale_item_id,product_id,quantity,refund_amount,
    refund_method,original_payment_method,restock,reason,processed_by_staff_id
  ) values (
    p_return_id,v_session.business_id,v_sale.id,v_item.id,v_item.product_id,p_quantity,v_refund,
    p_refund_method,v_sale.payment_method,p_restock,pg_catalog.btrim(p_reason),v_session.staff_id
  ) returning * into v_return;

  update public.business_staff_sessions set last_seen_at=pg_catalog.now()
  where id=v_session.id;

  return pg_catalog.to_jsonb(v_return);
end;
$function$
;

CREATE OR REPLACE FUNCTION public.gateway_submit_purchase(p_token_hash text, p_id uuid, p_supplier text, p_invoice text, p_payment text, p_lines jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare s public.business_staff_sessions%rowtype; v public.products%rowtype; x record; old public.stock_purchases%rowtype; payload jsonb; lines jsonb:='[]'; total numeric:=0; newcost bigint; reg uuid;
begin
if p_id is null or length(btrim(coalesce(p_supplier,''))) not between 1 and 120 or length(coalesce(p_invoice,''))>100 or p_payment is null or p_payment not in ('cash','wave','orange_money','other','credit') or jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 100 then raise exception 'Approvisionnement invalide.'; end if;
select * into s from public.business_staff_sessions where token_hash=p_token_hash and revoked_at is null and expires_at>now() for update;
if not found or s.role not in ('owner','manager') then raise exception 'Session invalide.';end if;
if s.role='owner' then if not exists(select 1 from public.business_members where business_id=s.business_id and user_id=s.owner_user_id and role='owner') then raise exception 'Accès révoqué.';end if;else if not exists(select 1 from public.business_staff where business_id=s.business_id and id=s.staff_id and role='manager' and is_active) then raise exception 'Accès révoqué.';end if;end if;
perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
payload:=jsonb_build_object('supplier',btrim(p_supplier),'invoice',coalesce(p_invoice,''),'payment',p_payment,'lines',p_lines);
select * into old from public.stock_purchases where id=p_id;
if found then if old.business_id<>s.business_id or old.request_payload<>payload then raise exception 'Référence déjà utilisée.';end if;return jsonb_build_object('id',old.id,'total',old.total,'replayed',true);end if;
if p_payment='cash' then select id into reg from public.cash_registers where business_id=s.business_id and opened_at<=now() and status='open' for update;if not found then raise exception 'Ouvrez la caisse avant un achat en espèces.';end if;end if;
if (select count(distinct product_id) from jsonb_to_recordset(p_lines) as t(product_id uuid))<>jsonb_array_length(p_lines) then raise exception 'Produits en double.';end if;
for x in select * from jsonb_to_recordset(p_lines) as t(product_id uuid,quantity numeric,unit_cost numeric) order by product_id loop
if x.quantity is null or x.quantity<=0 or x.quantity<>trunc(x.quantity) or x.quantity>1000000 or x.unit_cost is null or x.unit_cost<0 or x.unit_cost<>trunc(x.unit_cost) or x.unit_cost>1000000000 then raise exception 'Quantité ou prix invalide.';end if;
select * into v from public.products where id=x.product_id and business_id=s.business_id and is_active for update;
if not found then raise exception 'Produit introuvable.';end if;
newcost:=round((v.stock_quantity*coalesce(v.purchase_cost,0)+x.quantity*x.unit_cost)/(v.stock_quantity+x.quantity));
total:=total+x.quantity*x.unit_cost;
lines:=lines||jsonb_build_array(jsonb_build_object('product_id',v.id,'name',v.name,'quantity',x.quantity,'unit_cost',x.unit_cost,'subtotal',x.quantity*x.unit_cost,'stock_before',v.stock_quantity,'stock_after',v.stock_quantity+x.quantity,'average_cost',newcost));
update public.products set stock_quantity=stock_quantity+x.quantity,purchase_cost=newcost,updated_at=now() where id=v.id;
insert into public.stock_movements(id,business_id,product_id,movement_type,quantity_delta,reference_id,occurred_at,performed_by_staff_id,reason) values(gen_random_uuid(),s.business_id,v.id,'purchase',x.quantity,p_id,now(),s.staff_id,'Approvisionnement');
end loop;
insert into public.stock_purchases(id,business_id,supplier_name,invoice_reference,payment_method,total,staff_id,lines,request_payload) values(p_id,s.business_id,btrim(p_supplier),coalesce(p_invoice,''),p_payment,total,s.staff_id,lines,payload);
return jsonb_build_object('id',p_id,'total',total);
end $function$
;

CREATE OR REPLACE FUNCTION public.gateway_pay_supplier(p_token_hash text, p_id uuid, p_purchase_id uuid, p_amount bigint, p_method text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare s public.business_staff_sessions%rowtype; p public.stock_purchases%rowtype; old public.stock_purchase_payments%rowtype; remaining bigint; reg uuid;
begin
if p_id is null or p_amount is null or p_amount<=0 or p_method is null or p_method not in ('cash','wave','orange_money','other') then raise exception 'Paiement invalide.';end if;
select * into s from public.business_staff_sessions where token_hash=p_token_hash and revoked_at is null and expires_at>now() for update;
if not found or s.role not in ('owner','manager') then raise exception 'Session invalide.';end if;
if s.role='owner' then if not exists(select 1 from public.business_members where business_id=s.business_id and user_id=s.owner_user_id and role='owner') then raise exception 'Accès révoqué.';end if;else if not exists(select 1 from public.business_staff where business_id=s.business_id and id=s.staff_id and role='manager' and is_active) then raise exception 'Accès révoqué.';end if;end if;
perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
select * into old from public.stock_purchase_payments where id=p_id;
if found then if old.business_id<>s.business_id or old.purchase_id<>p_purchase_id or old.amount<>p_amount or old.payment_method<>p_method then raise exception 'Référence déjà utilisée.';end if;return jsonb_build_object('id',old.id,'replayed',true);end if;
if p_method='cash' then select id into reg from public.cash_registers where business_id=s.business_id and opened_at<=now() and status='open' for update;if not found then raise exception 'Ouvrez la caisse avant un paiement en espèces.';end if;end if;
select * into p from public.stock_purchases where id=p_purchase_id and business_id=s.business_id and payment_method='credit' for update;
if not found then raise exception 'Dette introuvable.';end if;
select p.total-coalesce(sum(amount),0) into remaining from public.stock_purchase_payments where purchase_id=p.id and business_id=s.business_id;
if p_amount>remaining then raise exception 'Le montant dépasse la dette restante.';end if;
insert into public.stock_purchase_payments(id,business_id,purchase_id,amount,payment_method,staff_id) values(p_id,s.business_id,p.id,p_amount,p_method,s.staff_id);
return jsonb_build_object('id',p_id,'remaining',remaining-p_amount);
end $function$
;

CREATE OR REPLACE FUNCTION public.gateway_submit_purchase_v1022(p_occurred_at timestamp with time zone, p_register_id uuid, p_token_hash text, p_id uuid, p_supplier text, p_invoice text, p_payment text, p_lines jsonb)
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
if p_payment='cash' then select id into reg from public.cash_registers where business_id=s.business_id and id=p_register_id and opened_at<=p_occurred_at and status='open' for update;if not found then raise exception 'Ouvrez la caisse avant un achat en espèces.';end if;end if;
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

CREATE OR REPLACE FUNCTION public.gateway_process_sale_return_v1022(p_occurred_at timestamp with time zone, p_register_id uuid, p_token_hash text, p_return_id uuid, p_sale_id uuid, p_sale_item_id uuid, p_quantity numeric, p_refund_method text, p_restock boolean, p_reason text)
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
  where business_id=v_session.business_id and id=p_register_id and opened_at<=p_occurred_at and status='open'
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


