CREATE OR REPLACE FUNCTION public.process_unitechpay_subscription_payment(p_order_reference text, p_amount integer, p_provider_reference text, p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_payment public.subscription_payments%rowtype;
  v_sub public.subscriptions%rowtype;
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_promo_plan text;
  v_promo_start timestamptz;
  v_promo_end timestamptz;
  v_starter_granted timestamptz;
  v_business_granted timestamptz;
  v_now timestamptz := pg_catalog.now();
begin
  select * into v_payment from public.subscription_payments
  where order_reference = p_order_reference for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'payment_not_found'); end if;
  if v_payment.amount <> p_amount then return jsonb_build_object('ok', false, 'reason', 'amount_mismatch'); end if;
  if v_payment.status = 'completed' then return jsonb_build_object('ok', true, 'already_processed', true); end if;
  if v_payment.status <> 'pending' then return jsonb_build_object('ok', false, 'reason', 'payment_not_pending'); end if;

  select * into v_sub from public.subscriptions
  where business_id = v_payment.business_id for update;

  if v_payment.is_upgrade then
    if v_sub.id is null or v_sub.status <> 'active'
       or v_sub.current_period_end <= v_now
       or ((v_sub.upgrade_window_ends_at is null or v_payment.created_at >= v_sub.upgrade_window_ends_at)
           and not (v_payment.upgrade_restarts_period is true and v_payment.credit_amount is not distinct from 0
                    and v_payment.coupon_discount = 0 and v_payment.amount = round(
                    (case v_payment.plan when 'business' then 5000 when 'premium' then 10000 else 0 end)
                    * v_payment.period_months * (case v_payment.billing_period when 'quarterly' then 0.95 when 'yearly' then 0.90 else 1 end))))
       or v_payment.previous_plan is distinct from v_sub.plan
       or (case v_payment.plan when 'starter' then 1 when 'business' then 2 when 'premium' then 3 else 0 end)
          <= (case v_sub.plan when 'starter' then 1 when 'business' then 2 when 'premium' then 3 else 0 end) then
      return jsonb_build_object('ok', false, 'reason', 'upgrade_window_closed_or_plan_changed');
    end if;
    if v_payment.upgrade_restarts_period then
      v_period_start := v_now;
      v_period_end := v_now + pg_catalog.make_interval(months => v_payment.period_months);
    else
      v_period_start := v_sub.plan_started_at;
      v_period_end := v_sub.current_period_end;
    end if;
    v_promo_plan := null; v_promo_start := null; v_promo_end := null;
    v_starter_granted := v_sub.starter_promo_granted_at;
    v_business_granted := v_sub.business_promo_granted_at;
  else
    if v_sub.id is not null and v_sub.status = 'active' and v_sub.current_period_end > v_now then
      if v_payment.plan <> v_sub.plan then
        return jsonb_build_object('ok', false, 'reason', 'plan_changed_since_checkout');
      end if;
      v_period_start := v_sub.current_period_end;
      v_period_end := v_sub.current_period_end + pg_catalog.make_interval(months => v_payment.period_months);
    else
      v_period_start := v_now;
      v_period_end := v_now + pg_catalog.make_interval(months => v_payment.period_months);
    end if;

    v_starter_granted := v_sub.starter_promo_granted_at;
    v_business_granted := v_sub.business_promo_granted_at;
    v_promo_plan := v_sub.promo_plan;
    v_promo_start := v_sub.promo_started_at;
    v_promo_end := v_sub.promo_ends_at;

    if v_promo_end is not null and v_promo_end <= v_now then
      v_promo_plan := null; v_promo_start := null; v_promo_end := null;
    elsif v_promo_start is not null and v_promo_end is not null and v_now >= v_promo_start and v_now < v_promo_end then
      v_promo_plan := null; v_promo_start := null; v_promo_end := null;
    elsif v_promo_start is not null and v_promo_start > v_now
          and coalesce(v_sub.base_plan, v_sub.plan) <> v_payment.plan then
      v_promo_plan := null; v_promo_start := null; v_promo_end := null;
    end if;

    if v_payment.plan = 'starter' and v_starter_granted is null then
      v_starter_granted := v_now;
      v_promo_plan := 'business'; v_promo_start := v_period_end; v_promo_end := v_period_end + interval '7 days';
    elsif v_payment.plan = 'business' and v_business_granted is null and v_promo_end is null then
      v_business_granted := v_now;
      v_promo_plan := 'premium'; v_promo_start := v_period_end; v_promo_end := v_period_end + interval '7 days';
    elsif v_promo_plan is not null and v_promo_start is not null and v_promo_start > v_now then
      v_promo_start := v_period_end; v_promo_end := v_period_end + interval '7 days';
    end if;
  end if;

  update public.subscription_payments
  set status = 'completed', provider_reference = p_provider_reference,
      provider_payload = p_payload, paid_at = v_now
  where id = v_payment.id;

  if v_sub.id is not null then
    update public.subscriptions
    set plan = v_payment.plan,
        base_plan = v_payment.plan,
        status = 'active',
        current_period_end = v_period_end,
        paid_since = coalesce(paid_since, v_now),
        plan_started_at = case when v_payment.is_upgrade and not v_payment.upgrade_restarts_period then plan_started_at else v_period_start end,
        upgrade_window_ends_at = case when v_payment.is_upgrade and not (v_payment.upgrade_restarts_period and v_payment.credit_amount=0) then upgrade_window_ends_at else v_now + interval '72 hours' end,
        billing_period = case when v_payment.is_upgrade and not v_payment.upgrade_restarts_period then billing_period else v_payment.billing_period end,
        period_months = case when v_payment.is_upgrade and not v_payment.upgrade_restarts_period then period_months else v_payment.period_months end,
        promo_plan = v_promo_plan, promo_started_at = v_promo_start, promo_ends_at = v_promo_end,
        starter_promo_granted_at = v_starter_granted,
        business_promo_granted_at = v_business_granted
    where id = v_sub.id;
  else
    insert into public.subscriptions (
      business_id, plan, base_plan, status, current_period_end, paid_since,
      plan_started_at, upgrade_window_ends_at, billing_period, period_months,
      promo_plan, promo_started_at, promo_ends_at,
      starter_promo_granted_at, business_promo_granted_at
    ) values (
      v_payment.business_id, v_payment.plan, v_payment.plan, 'active', v_period_end, v_now,
      v_period_start, v_now + interval '72 hours', v_payment.billing_period, v_payment.period_months,
      v_promo_plan, v_promo_start, v_promo_end, v_starter_granted, v_business_granted
    );
  end if;

  return jsonb_build_object('ok', true, 'already_processed', false,
    'current_period_end', v_period_end,
    'upgrade_window_ends_at', case when v_payment.is_upgrade and not (v_payment.upgrade_restarts_period and v_payment.credit_amount=0) then v_sub.upgrade_window_ends_at else v_now + interval '72 hours' end,
    'promo_plan', v_promo_plan, 'promo_started_at', v_promo_start, 'promo_ends_at', v_promo_end,
    'is_upgrade', v_payment.is_upgrade, 'upgrade_restarts_period', v_payment.upgrade_restarts_period);
end;
$function$;