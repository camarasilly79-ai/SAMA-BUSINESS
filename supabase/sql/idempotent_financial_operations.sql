-- DRAFT ONLY — convert this script into a timestamped migration with:
--   supabase migration new idempotent_financial_operations
-- Then copy this file's contents into the generated migration.
-- Do not run against production before review and a dedicated test database.
--
-- The public wrappers are callable only by service_role. The Edge Gateway
-- authenticates the custom session and enforces business role permissions.

create or replace function app_private.gateway_create_sale_idempotent(
  p_token_hash text,
  p_sale_id uuid,
  p_product_id uuid,
  p_quantity numeric,
  p_payment_method text,
  p_occurred_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_session public.business_staff_sessions%rowtype;
  v_existing public.sales%rowtype;
  v_item public.sale_items%rowtype;
  v_product public.products%rowtype;
  v_staff_id uuid;
  v_total bigint;
  v_sale_number text;
  v_item_count integer;
begin
  if p_sale_id is null or p_product_id is null then
    raise exception 'Identifiant de vente ou produit invalide.';
  end if;

  -- Serialize retries that reuse the same client-generated ID, even across sessions.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('sama-business:sale:' || p_sale_id::text, 0)
  );
  if p_quantity is null or p_quantity <= 0 or p_quantity <> trunc(p_quantity) then
    raise exception 'Quantité entière invalide.';
  end if;
  if p_payment_method is null or p_payment_method not in ('cash','wave','orange_money','other') then
    raise exception 'Mode de paiement invalide.';
  end if;
  if p_occurred_at is null or p_occurred_at > pg_catalog.now() + interval '5 minutes' then
    raise exception 'Date de vente invalide.';
  end if;

  select * into v_session
  from public.business_staff_sessions
  where token_hash = p_token_hash
    and revoked_at is null
    and expires_at > pg_catalog.now()
  for update;

  if not found then raise exception 'Session invalide ou expirée.'; end if;
  if v_session.role not in ('owner','manager','cashier') then
    raise exception 'Droits insuffisants pour enregistrer une vente.';
  end if;

  if v_session.role = 'owner' then
    if not exists (
      select 1 from public.business_members
      where business_id = v_session.business_id
        and user_id = v_session.owner_user_id
        and role = 'owner'
    ) then raise exception 'Accès propriétaire révoqué.'; end if;
    v_staff_id := null;
  else
    if not exists (
      select 1 from public.business_staff
      where id = v_session.staff_id
        and business_id = v_session.business_id
        and role = v_session.role
        and is_active = true
    ) then raise exception 'Profil employé inactif ou modifié.'; end if;
    v_staff_id := v_session.staff_id;
  end if;

  -- A replay with the same ID and exact payload returns the original sale.
  select * into v_existing
  from public.sales
  where id = p_sale_id
  for update;

  if found then
    if v_existing.business_id <> v_session.business_id then
      raise exception 'Identifiant de vente déjà utilisé par un autre commerce.';
    end if;

    select pg_catalog.count(*) into v_item_count
    from public.sale_items
    where sale_id = p_sale_id;

    if v_item_count = 1 then
      select * into v_item
      from public.sale_items
      where sale_id = p_sale_id;
    end if;

    if v_item_count <> 1
       or v_existing.status <> 'completed'
       or v_existing.payment_method is distinct from p_payment_method
       or v_existing.occurred_at is distinct from p_occurred_at
       or v_item.product_id is distinct from p_product_id
       or v_item.quantity is distinct from p_quantity
       or v_existing.total_amount is distinct from v_item.line_total
       or v_item.line_total is distinct from (v_item.unit_price * v_item.quantity)::bigint then
      raise exception 'Conflit : cet identifiant de vente existe avec un contenu différent.';
    end if;

    update public.business_staff_sessions
    set last_seen_at = pg_catalog.now()
    where id = v_session.id;
    return p_sale_id;
  end if;

  -- Lock product row so simultaneous sales cannot oversell stock.
  select * into v_product
  from public.products
  where id = p_product_id
    and business_id = v_session.business_id
    and is_active = true
  for update;

  if not found then raise exception 'Produit introuvable ou inactif dans ce commerce.'; end if;
  if v_product.stock_quantity < p_quantity then raise exception 'Stock insuffisant.'; end if;

  v_total := (v_product.sale_price * p_quantity)::bigint;
  v_sale_number := 'S-' ||
    pg_catalog.to_char(p_occurred_at at time zone 'Africa/Dakar','YYYYMMDD') ||
    '-' || pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(p_sale_id::text,'-',''),1,8));

  update public.products
  set stock_quantity = stock_quantity - p_quantity,
      updated_at = pg_catalog.now()
  where id = p_product_id
    and business_id = v_session.business_id;

  insert into public.sales(
    id,business_id,sale_number,payment_method,total_amount,status,
    occurred_at,performed_by_staff_id
  ) values (
    p_sale_id,v_session.business_id,v_sale_number,p_payment_method,
    v_total,'completed',p_occurred_at,v_staff_id
  );

  insert into public.sale_items(
    sale_id,product_id,product_name_snapshot,quantity,unit_price,unit_cost,line_total
  ) values (
    p_sale_id,v_product.id,v_product.name,p_quantity,v_product.sale_price,
    coalesce(v_product.purchase_cost,0),v_total
  );

  insert into public.stock_movements(
    id,business_id,product_id,movement_type,quantity_delta,reference_id,
    occurred_at,performed_by_staff_id
  ) values (
    pg_catalog.gen_random_uuid(),v_session.business_id,v_product.id,'sale',
    -p_quantity,p_sale_id,p_occurred_at,v_staff_id
  );

  update public.business_staff_sessions
  set last_seen_at = pg_catalog.now()
  where id = v_session.id;

  return p_sale_id;
end;
$function$;


create or replace function app_private.gateway_create_expense_idempotent(
  p_token_hash text,
  p_expense_id uuid,
  p_name text,
  p_amount bigint,
  p_category text,
  p_payment_method text,
  p_occurred_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_session public.business_staff_sessions%rowtype;
  v_existing public.expenses%rowtype;
  v_staff_id uuid;
  v_category text := nullif(pg_catalog.btrim(coalesce(p_category,'')),'');
  v_name text := pg_catalog.btrim(coalesce(p_name,''));
begin
  if p_expense_id is null then raise exception 'Identifiant de dépense invalide.'; end if;

  -- Serialize retries that reuse the same client-generated ID.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('sama-business:expense:' || p_expense_id::text, 0)
  );
  if v_name = '' or pg_catalog.length(v_name) > 120 then
    raise exception 'Libellé de dépense invalide.';
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Montant invalide.'; end if;
  if p_payment_method is null or p_payment_method not in ('cash','wave','orange_money','other') then
    raise exception 'Mode de paiement invalide.';
  end if;
  if p_occurred_at is null or p_occurred_at > pg_catalog.now() + interval '5 minutes' then
    raise exception 'Date de dépense invalide.';
  end if;

  select * into v_session
  from public.business_staff_sessions
  where token_hash = p_token_hash
    and revoked_at is null
    and expires_at > pg_catalog.now()
  for update;

  if not found then raise exception 'Session invalide ou expirée.'; end if;
  if v_session.role not in ('owner','manager') then
    raise exception 'Droits insuffisants pour enregistrer une dépense.';
  end if;

  if v_session.role = 'owner' then
    if not exists (
      select 1 from public.business_members
      where business_id = v_session.business_id
        and user_id = v_session.owner_user_id
        and role = 'owner'
    ) then raise exception 'Accès propriétaire révoqué.'; end if;
    v_staff_id := null;
  else
    if not exists (
      select 1 from public.business_staff
      where id = v_session.staff_id
        and business_id = v_session.business_id
        and role = 'manager'
        and is_active = true
    ) then raise exception 'Profil responsable inactif ou modifié.'; end if;
    v_staff_id := v_session.staff_id;
  end if;

  select * into v_existing
  from public.expenses
  where id = p_expense_id
  for update;

  if found then
    if v_existing.business_id <> v_session.business_id then
      raise exception 'Identifiant de dépense déjà utilisé par un autre commerce.';
    end if;
    if v_existing.name is distinct from v_name
       or v_existing.amount is distinct from p_amount
       or v_existing.category is distinct from v_category
       or v_existing.payment_method is distinct from p_payment_method
       or v_existing.occurred_at is distinct from p_occurred_at then
      raise exception 'Conflit : cet identifiant de dépense existe avec un contenu différent.';
    end if;

    update public.business_staff_sessions
    set last_seen_at = pg_catalog.now()
    where id = v_session.id;
    return p_expense_id;
  end if;

  insert into public.expenses(
    id,business_id,name,amount,category,occurred_at,payment_method,performed_by_staff_id
  ) values (
    p_expense_id,v_session.business_id,v_name,p_amount,v_category,
    p_occurred_at,p_payment_method,v_staff_id
  );

  update public.business_staff_sessions
  set last_seen_at = pg_catalog.now()
  where id = v_session.id;

  return p_expense_id;
end;
$function$;


-- Thin Data API wrappers used only by the service-role Edge Gateway.
create or replace function public.gateway_create_sale_idempotent(
  p_token_hash text,p_sale_id uuid,p_product_id uuid,p_quantity numeric,
  p_payment_method text,p_occurred_at timestamptz
)
returns uuid
language sql
security definer
set search_path = ''
as $function$
  select app_private.gateway_create_sale_idempotent($1,$2,$3,$4,$5,$6);
$function$;

create or replace function public.gateway_create_expense_idempotent(
  p_token_hash text,p_expense_id uuid,p_name text,p_amount bigint,
  p_category text,p_payment_method text,p_occurred_at timestamptz
)
returns uuid
language sql
security definer
set search_path = ''
as $function$
  select app_private.gateway_create_expense_idempotent($1,$2,$3,$4,$5,$6,$7);
$function$;

revoke all on function public.gateway_create_sale_idempotent(text,uuid,uuid,numeric,text,timestamptz) from public, anon, authenticated;
revoke all on function public.gateway_create_expense_idempotent(text,uuid,text,bigint,text,text,timestamptz) from public, anon, authenticated;
grant execute on function public.gateway_create_sale_idempotent(text,uuid,uuid,numeric,text,timestamptz) to service_role;
grant execute on function public.gateway_create_expense_idempotent(text,uuid,text,bigint,text,text,timestamptz) to service_role;

revoke all on function app_private.gateway_create_sale_idempotent(text,uuid,uuid,numeric,text,timestamptz) from public, anon, authenticated;
revoke all on function app_private.gateway_create_expense_idempotent(text,uuid,text,bigint,text,text,timestamptz) from public, anon, authenticated;
