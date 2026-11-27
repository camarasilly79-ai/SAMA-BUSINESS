
-- ============================================================
-- SAMA BUSINESS V1
-- PostgreSQL / SUPABASE
-- Schéma principal : commerces, ventes, stocks, caisse, rapports
-- ============================================================

create extension if not exists pgcrypto;

create schema if not exists app_private;

-- ============================================================
-- 1. PROFILS
-- ============================================================

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  preferred_language text not null default 'fr'
    check (preferred_language in ('fr','wo','en')),
  created_at timestamptz not null default now()
);

-- ============================================================
-- 2. COMMERCES ET MEMBRES
-- ============================================================

create table if not exists public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  country_code char(2) not null default 'SN',
  currency char(3) not null default 'XOF',
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.business_members (
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'owner'
    check (role in ('owner','manager','cashier','viewer')),
  created_at timestamptz not null default now(),
  primary key (business_id,user_id)
);

-- ============================================================
-- 3. CATEGORIES ET PRODUITS
-- ============================================================

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  category_id uuid references public.categories(id) on delete set null,
  name text not null,
  sku text,
  sale_price bigint not null check (sale_price >= 0),
  purchase_cost bigint not null default 0 check (purchase_cost >= 0),
  stock_quantity numeric(14,3) not null default 0,
  low_stock_threshold numeric(14,3) not null default 5,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists products_business_idx
on public.products(business_id);

-- ============================================================
-- 4. CLIENTS ET FOURNISSEURS
-- ============================================================

create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  phone text,
  created_at timestamptz not null default now()
);

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  phone text,
  created_at timestamptz not null default now()
);

-- ============================================================
-- 5. VENTES
-- ============================================================

create table if not exists public.sales (
  id uuid primary key,
  business_id uuid not null references public.businesses(id) on delete cascade,
  sale_number text not null,
  payment_method text not null
    check (payment_method in ('cash','wave','orange_money','other')),
  total_amount bigint not null check (total_amount >= 0),
  status text not null default 'completed'
    check (status in ('completed','cancelled','refunded')),
  device_id uuid,
  occurred_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (business_id,sale_number)
);

create index if not exists sales_business_date_idx
on public.sales(business_id,occurred_at desc);

create table if not exists public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  product_name_snapshot text not null,
  quantity numeric(14,3) not null check (quantity > 0),
  unit_price bigint not null check (unit_price >= 0),
  unit_cost bigint not null default 0 check (unit_cost >= 0),
  line_total bigint not null check (line_total >= 0)
);

-- ============================================================
-- 6. MOUVEMENTS DE STOCK
-- ============================================================

create table if not exists public.stock_movements (
  id uuid primary key,
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid not null references public.products(id),
  movement_type text not null
    check (movement_type in ('opening','purchase','sale','adjustment','return')),
  quantity_delta numeric(14,3) not null,
  reference_id uuid,
  occurred_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists stock_business_product_idx
on public.stock_movements(business_id,product_id);

-- ============================================================
-- 7. DEPENSES
-- ============================================================

create table if not exists public.expenses (
  id uuid primary key,
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  amount bigint not null check (amount > 0),
  category text,
  occurred_at timestamptz not null,
  created_at timestamptz not null default now(),
  payment_method text not null default 'cash'
    check (payment_method in ('cash','wave','orange_money','other'))
);

-- Compatibilité avec une ancienne table expenses.
alter table public.expenses
add column if not exists payment_method text not null default 'cash';

-- ============================================================
-- 8. SYNCHRONISATION
-- ============================================================

create table if not exists public.sync_operations (
  id uuid primary key,
  business_id uuid not null references public.businesses(id) on delete cascade,
  device_id uuid not null,
  operation_type text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  processed_at timestamptz,
  error_message text
);

-- ============================================================
-- 9. ABONNEMENTS
-- ============================================================

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null unique references public.businesses(id) on delete cascade,
  plan text not null default 'starter'
    check (plan in ('starter','business','premium')),
  status text not null default 'trial'
    check (status in ('trial','active','past_due','cancelled')),
  current_period_end timestamptz,
  created_at timestamptz not null default now()
);

-- ============================================================
-- 10. CAISSES
-- ============================================================

create table if not exists public.cash_registers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  business_date date not null,
  opening_amount bigint not null check (opening_amount >= 0),
  opened_at timestamptz not null default now(),
  opened_by uuid not null references auth.users(id),
  closing_amount bigint,
  expected_amount bigint,
  difference bigint,
  sales_cash_total bigint not null default 0,
  expenses_cash_total bigint not null default 0,
  status text not null default 'open'
    check (status in ('open','closed')),
  closed_at timestamptz,
  closed_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create unique index if not exists cash_registers_business_day_unique
on public.cash_registers(business_id,business_date);

-- ============================================================
-- 11. RAPPORTS JOURNALIERS
-- ============================================================

create table if not exists public.daily_reports (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  business_date date not null,
  register_id uuid not null unique references public.cash_registers(id),
  sales_count integer not null default 0,
  sales_total bigint not null default 0,
  expenses_total bigint not null default 0,
  cost_of_goods bigint not null default 0,
  gross_profit bigint not null default 0,
  net_profit bigint not null default 0,
  payment_totals jsonb not null default '{}'::jsonb,
  expense_payment_totals jsonb not null default '{}'::jsonb,
  top_products jsonb not null default '[]'::jsonb,
  cash_expected bigint not null default 0,
  cash_counted bigint not null default 0,
  cash_difference bigint not null default 0,
  snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id)
);

create unique index if not exists daily_reports_business_day_unique
on public.daily_reports(business_id,business_date);

-- ============================================================
-- 12. FONCTION DE SÉCURITÉ : MEMBRE DU COMMERCE
-- ============================================================

create or replace function public.is_business_member(target_business uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.business_members bm
    where bm.business_id = target_business
      and bm.user_id = auth.uid()
  );
$$;

-- ============================================================
-- 13. CRÉATION D'UN COMMERCE
-- ============================================================

create or replace function public.create_business(
  p_business_name text,
  p_full_name text default ''
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_business_id uuid;
begin
  if v_uid is null then
    raise exception 'Authentification requise';
  end if;

  if nullif(pg_catalog.btrim(p_business_name), '') is null then
    raise exception 'Nom du commerce obligatoire';
  end if;

  insert into public.profiles (id, full_name)
  values (v_uid, coalesce(p_full_name, ''))
  on conflict (id) do update
    set full_name = case
      when pg_catalog.btrim(coalesce(excluded.full_name, '')) <> ''
      then excluded.full_name
      else profiles.full_name
    end;

  insert into public.businesses (name, created_by)
  values (pg_catalog.btrim(p_business_name), v_uid)
  returning id into v_business_id;

  insert into public.business_members (business_id, user_id, role)
  values (v_business_id, v_uid, 'owner');

  insert into public.subscriptions (business_id, plan, status)
  values (v_business_id, 'starter', 'trial');

  return v_business_id;
end;
$function$;

-- ============================================================
-- 14. OUVERTURE DE CAISSE : FONCTION INTERNE
-- ============================================================

create or replace function app_private.open_cash_register_impl(
  p_business_id uuid,
  p_opening_amount bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_date date := (now() at time zone 'Africa/Dakar')::date;
  v_register public.cash_registers%rowtype;
begin
  if v_user_id is null then
    raise exception 'Connexion requise.';
  end if;

  if p_business_id is null
     or p_opening_amount is null
     or p_opening_amount < 0 then
    raise exception 'Montant initial invalide.';
  end if;

  if not public.is_business_member(p_business_id) then
    raise exception 'Accès refusé à cette entreprise.';
  end if;

  insert into public.cash_registers (
    business_id,
    business_date,
    opening_amount,
    opened_by
  )
  values (
    p_business_id,
    v_date,
    p_opening_amount,
    v_user_id
  )
  returning * into v_register;

  return to_jsonb(v_register);

exception
  when unique_violation then
    raise exception 'La caisse de cette journée est déjà ouverte ou clôturée.';
end;
$function$;

-- ============================================================
-- 15. OUVERTURE DE CAISSE : FONCTION PUBLIQUE
-- ============================================================

create or replace function public.open_cash_register(
  p_business_id uuid,
  p_opening_amount bigint
)
returns jsonb
language sql
set search_path = ''
as $function$
  select app_private.open_cash_register_impl($1,$2);
$function$;

-- ============================================================
-- 16. FERMETURE DE CAISSE ET CALCUL DU RAPPORT
-- ============================================================

create or replace function app_private.close_cash_register_impl(
  p_register_id uuid,
  p_counted_amount bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_reg public.cash_registers%rowtype;
  v_start timestamptz;
  v_end timestamptz;
  v_sales_count integer := 0;
  v_sales_total bigint := 0;
  v_expenses_total bigint := 0;
  v_cogs bigint := 0;
  v_cash_sales bigint := 0;
  v_cash_expenses bigint := 0;
  v_expected bigint := 0;
  v_payments jsonb := '{}'::jsonb;
  v_expense_payments jsonb := '{}'::jsonb;
  v_top jsonb := '[]'::jsonb;
  v_report public.daily_reports%rowtype;
begin
  if v_user_id is null then
    raise exception 'Connexion requise.';
  end if;

  if p_register_id is null
     or p_counted_amount is null
     or p_counted_amount < 0 then
    raise exception 'Montant compté invalide.';
  end if;

  select *
  into v_reg
  from public.cash_registers
  where id = p_register_id
  for update;

  if not found then
    raise exception 'Caisse introuvable.';
  end if;

  if not public.is_business_member(v_reg.business_id) then
    raise exception 'Accès refusé à cette entreprise.';
  end if;

  if v_reg.status <> 'open' then
    raise exception 'Cette caisse est déjà clôturée.';
  end if;

  v_start := v_reg.business_date::timestamp
    at time zone 'Africa/Dakar';

  v_end := (v_reg.business_date + 1)::timestamp
    at time zone 'Africa/Dakar';

  -- Total des ventes.
  select
    count(*)::integer,
    coalesce(sum(s.total_amount),0)::bigint,
    coalesce(sum(
      case when s.payment_method = 'cash'
      then s.total_amount else 0 end
    ),0)::bigint
  into v_sales_count, v_sales_total, v_cash_sales
  from public.sales s
  where s.business_id = v_reg.business_id
    and s.status = 'completed'
    and s.occurred_at >= v_start
    and s.occurred_at < v_end;

  -- Total des dépenses.
  select
    coalesce(sum(e.amount),0)::bigint,
    coalesce(sum(
      case when e.payment_method = 'cash'
      then e.amount else 0 end
    ),0)::bigint
  into v_expenses_total, v_cash_expenses
  from public.expenses e
  where e.business_id = v_reg.business_id
    and e.occurred_at >= v_start
    and e.occurred_at < v_end;

  -- Coût des marchandises vendues.
  select coalesce(sum(si.quantity * si.unit_cost),0)::bigint
  into v_cogs
  from public.sale_items si
  join public.sales s on s.id = si.sale_id
  where s.business_id = v_reg.business_id
    and s.status = 'completed'
    and s.occurred_at >= v_start
    and s.occurred_at < v_end;

  -- Répartition des paiements des ventes.
  select coalesce(
    jsonb_object_agg(x.payment_method,x.amount),
    '{}'::jsonb
  )
  into v_payments
  from (
    select payment_method, sum(total_amount)::bigint as amount
    from public.sales
    where business_id = v_reg.business_id
      and status = 'completed'
      and occurred_at >= v_start
      and occurred_at < v_end
    group by payment_method
  ) x;

  -- Répartition des paiements des dépenses.
  select coalesce(
    jsonb_object_agg(x.payment_method,x.amount),
    '{}'::jsonb
  )
  into v_expense_payments
  from (
    select payment_method, sum(amount)::bigint as amount
    from public.expenses
    where business_id = v_reg.business_id
      and occurred_at >= v_start
      and occurred_at < v_end
    group by payment_method
  ) x;

  -- Top 5 des produits vendus.
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'product_name',q.product_name_snapshot,
        'quantity',q.qty,
        'total',q.total
      )
      order by q.qty desc
    ),
    '[]'::jsonb
  )
  into v_top
  from (
    select
      si.product_name_snapshot,
      sum(si.quantity) as qty,
      sum(si.line_total)::bigint as total
    from public.sale_items si
    join public.sales s on s.id = si.sale_id
    where s.business_id = v_reg.business_id
      and s.status = 'completed'
      and s.occurred_at >= v_start
      and s.occurred_at < v_end
    group by si.product_name_snapshot
    order by sum(si.quantity) desc
    limit 5
  ) q;

  -- Solde théorique de la caisse.
  v_expected := v_reg.opening_amount
    + v_cash_sales
    - v_cash_expenses;

  -- Clôture de la caisse.
  update public.cash_registers
  set
    status = 'closed',
    closing_amount = p_counted_amount,
    expected_amount = v_expected,
    difference = p_counted_amount - v_expected,
    sales_cash_total = v_cash_sales,
    expenses_cash_total = v_cash_expenses,
    closed_at = now(),
    closed_by = v_user_id
  where id = v_reg.id;

  -- Conservation du rapport journalier.
  insert into public.daily_reports (
    business_id,
    business_date,
    register_id,
    sales_count,
    sales_total,
    expenses_total,
    cost_of_goods,
    gross_profit,
    net_profit,
    payment_totals,
    expense_payment_totals,
    top_products,
    cash_expected,
    cash_counted,
    cash_difference,
    snapshot,
    created_by
  )
  values (
    v_reg.business_id,
    v_reg.business_date,
    v_reg.id,
    v_sales_count,
    v_sales_total,
    v_expenses_total,
    v_cogs,
    v_sales_total - v_cogs,
    v_sales_total - v_cogs - v_expenses_total,
    v_payments,
    v_expense_payments,
    v_top,
    v_expected,
    p_counted_amount,
    p_counted_amount - v_expected,
    jsonb_build_object(
      'business_date',v_reg.business_date,
      'opening_amount',v_reg.opening_amount,
      'sales_count',v_sales_count,
      'sales_total',v_sales_total,
      'cash_sales',v_cash_sales,
      'expenses_total',v_expenses_total,
      'cash_expenses',v_cash_expenses,
      'cost_of_goods',v_cogs,
      'gross_profit',v_sales_total - v_cogs,
      'net_profit',v_sales_total - v_cogs - v_expenses_total,
      'payment_totals',v_payments,
      'expense_payment_totals',v_expense_payments,
      'top_products',v_top,
      'cash_expected',v_expected,
      'cash_counted',p_counted_amount,
      'cash_difference',p_counted_amount - v_expected
    ),
    v_user_id
  )
  returning * into v_report;

  return to_jsonb(v_report);
end;
$function$;

-- ============================================================
-- 17. FERMETURE DE CAISSE : FONCTION PUBLIQUE
-- ============================================================

create or replace function public.close_cash_register(
  p_register_id uuid,
  p_counted_amount bigint
)
returns jsonb
language sql
set search_path = ''
as $function$
  select app_private.close_cash_register_impl($1,$2);
$function$;

-- ============================================================
-- 18. ACTIVATION DE LA SÉCURITÉ RLS
-- ============================================================

alter table public.profiles enable row level security;
alter table public.businesses enable row level security;
alter table public.business_members enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.customers enable row level security;
alter table public.suppliers enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.stock_movements enable row level security;
alter table public.expenses enable row level security;
alter table public.sync_operations enable row level security;
alter table public.subscriptions enable row level security;
alter table public.cash_registers enable row level security;
alter table public.daily_reports enable row level security;

-- ============================================================
-- 19. POLITIQUES DE SÉCURITÉ
-- ============================================================

drop policy if exists "profile own read" on public.profiles;
create policy "profile own read"
on public.profiles
for select
using (id = auth.uid());

drop policy if exists "profile own update" on public.profiles;
create policy "profile own update"
on public.profiles
for update
using (id = auth.uid())
with check (id = auth.uid());

drop policy if exists "members read own businesses" on public.businesses;
create policy "members read own businesses"
on public.businesses
for select
using (public.is_business_member(id));

drop policy if exists "members read membership" on public.business_members;
create policy "members read membership"
on public.business_members
for select
using (
  user_id = auth.uid()
  or public.is_business_member(business_id)
);

drop policy if exists "members manage categories" on public.categories;
create policy "members manage categories"
on public.categories
for all
using (public.is_business_member(business_id))
with check (public.is_business_member(business_id));

drop policy if exists "members manage products" on public.products;
create policy "members manage products"
on public.products
for all
using (public.is_business_member(business_id))
with check (public.is_business_member(business_id));

drop policy if exists "members manage customers" on public.customers;
create policy "members manage customers"
on public.customers
for all
using (public.is_business_member(business_id))
with check (public.is_business_member(business_id));

drop policy if exists "members manage suppliers" on public.suppliers;
create policy "members manage suppliers"
on public.suppliers
for all
using (public.is_business_member(business_id))
with check (public.is_business_member(business_id));

drop policy if exists "members manage sales" on public.sales;
create policy "members manage sales"
on public.sales
for all
using (public.is_business_member(business_id))
with check (public.is_business_member(business_id));

drop policy if exists "members read sale items" on public.sale_items;
create policy "members read sale items"
on public.sale_items
for all
using (
  exists (
    select 1
    from public.sales s
    where s.id = sale_id
      and public.is_business_member(s.business_id)
  )
)
with check (
  exists (
    select 1
    from public.sales s
    where s.id = sale_id
      and public.is_business_member(s.business_id)
  )
);

drop policy if exists "members manage stock movements" on public.stock_movements;
create policy "members manage stock movements"
on public.stock_movements
for all
using (public.is_business_member(business_id))
with check (public.is_business_member(business_id));

drop policy if exists "members manage expenses" on public.expenses;
create policy "members manage expenses"
on public.expenses
for all
using (public.is_business_member(business_id))
with check (public.is_business_member(business_id));

drop policy if exists "members manage sync operations" on public.sync_operations;
create policy "members manage sync operations"
on public.sync_operations
for all
using (public.is_business_member(business_id))
with check (public.is_business_member(business_id));

drop policy if exists "members read subscriptions" on public.subscriptions;
create policy "members read subscriptions"
on public.subscriptions
for select
using (public.is_business_member(business_id));

drop policy if exists "Business members can read cash registers"
on public.cash_registers;

create policy "Business members can read cash registers"
on public.cash_registers
for select
to authenticated
using (public.is_business_member(business_id));

drop policy if exists "Business members can read daily reports"
on public.daily_reports;

create policy "Business members can read daily reports"
on public.daily_reports
for select
to authenticated
using (public.is_business_member(business_id));

-- ============================================================
-- FIN DU SCHÉMA PRINCIPAL SAMA BUSINESS V1
-- ============================================================
