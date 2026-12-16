-- Link new sales only. Historical discrepancies require reconciliation by the shop.
alter table public.sales add column register_id uuid references public.cash_registers(id);
create index sales_by_register on public.sales(register_id);
create function app_private.attach_open_register() returns trigger language plpgsql security definer set search_path='' as $$
declare rid uuid;
begin
 select id into rid from public.cash_registers
 where business_id=new.business_id and status='open' and opened_at<=new.occurred_at
 and new.occurred_at<=clock_timestamp()+interval '5 minutes' for update;
 if rid is null or (new.register_id is not null and new.register_id<>rid) then
  raise exception 'Vente hors caisse ouverte. Vérifiez les horaires et la synchronisation.';
 end if;
 new.register_id:=rid;
 return new;
end $$;
revoke all on function app_private.attach_open_register() from public, anon, authenticated;
create trigger attach_open_register before insert on public.sales for each row execute function app_private.attach_open_register();

create view sama_internal.cash_reconciliation with (security_invoker=true) as
select s.business_id,s.id as sale_id,s.occurred_at from public.sales s where s.status='completed'
and not exists(select 1 from public.cash_registers c where c.business_id=s.business_id
and (s.register_id is null or s.register_id=c.id)
and s.occurred_at>=c.opened_at and (c.closed_at is null or s.occurred_at<c.closed_at));
revoke all on sama_internal.cash_reconciliation from public, anon, authenticated;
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

create view sama_internal.cash_report_review with (security_invoker=true) as
 select c.business_id,c.id register_id,c.business_date,d.sales_count,d.sales_total,
        actual.n actual_count,actual.total actual_total
 from public.cash_registers c left join public.daily_reports d on d.register_id=c.id
 cross join lateral (select count(*) n,coalesce(sum(s.total_amount),0) total from public.sales s
   where s.business_id=c.business_id and s.status='completed' and (s.register_id is null or s.register_id=c.id)
   and s.occurred_at>=c.opened_at and s.occurred_at<c.closed_at) actual
 where c.status='closed' and (d.sales_count is distinct from actual.n or d.sales_total is distinct from actual.total);
revoke all on sama_internal.cash_report_review from public,anon,authenticated;

create function public.cash_review_summary(p_business uuid,p_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.business_staff_sessions s
 join public.business_members m on m.business_id=s.business_id and m.user_id=s.owner_user_id and m.role='owner'
 where s.business_id=p_business and s.owner_user_id=auth.uid() and s.role='owner' and s.revoked_at is null and s.expires_at>now()
 and s.token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex')) then raise insufficient_privilege; end if;
 return (select coalesce(jsonb_agg(x order by x.day desc),'[]') from (
  select (occurred_at at time zone 'Africa/Dakar')::date as day, count(*) n,'sales' kind from sama_internal.cash_reconciliation where business_id=p_business group by 1
  union all select business_date,1,'report' from sama_internal.cash_report_review where business_id=p_business
  order by 1 desc limit 30) x);
end $$;
revoke all on function public.cash_review_summary(uuid,text) from public,anon;
grant execute on function public.cash_review_summary(uuid,text) to authenticated;

