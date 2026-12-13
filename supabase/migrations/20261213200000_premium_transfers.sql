create table sama_internal.transfers(
 id uuid primary key, sender uuid not null references public.businesses, recipient uuid not null references public.businesses,
 sent_by uuid not null, sent_at timestamptz not null default now(), lines jsonb not null,
 received_by uuid, received_at timestamptz, receipt jsonb, note text, check(sender<>recipient));
create index transfers_sent on sama_internal.transfers(sender,sent_at desc);
create index transfers_received on sama_internal.transfers(recipient,sent_at desc);
alter table sama_internal.transfers enable row level security;
revoke all on sama_internal.transfers from public,anon,authenticated;
create function public.sama_transfer(p_business uuid,p_token text,p_action text default 'list',p_id uuid default null,p_target uuid default null,p_items jsonb default null,p_note text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); root uuid; other uuid; x sama_internal.transfers%rowtype;
 item jsonb; line jsonb; result jsonb:='[]'; prod public.products%rowtype;
 qty int; diff boolean:=false; sending boolean:=p_action='send'; peers uuid[];
begin
 if not exists(select from public.business_staff_sessions s join public.business_members m on m.business_id=s.business_id and m.user_id=s.owner_user_id
 where s.business_id=p_business and m.user_id=u and m.role='owner' and s.role='owner' and s.revoked_at is null and s.expires_at>now()
 and s.token_hash=encode(extensions.digest(p_token,'sha256'),'hex')) then raise exception 'Session propriétaire requise.'; end if;
 select coalesce((select headquarters from sama_internal.outlets where shop=p_business),p_business) into root;
 if not exists(select from public.subscriptions s join public.business_members m on m.business_id=s.business_id where s.business_id=root and m.user_id=u and m.role='owner'
 and s.status='active' and s.plan='premium' and s.current_period_end>now() and (s.promo_started_at is null or s.promo_started_at>now())
 and not exists(select from sama_internal.pilot_paused where business_id=root)) then raise exception 'Premium actif requis au siège.'; end if;
 select array_agg(m.business_id) into peers from public.business_members m join public.subscriptions s using(business_id)
 where m.user_id=u and m.role='owner' and (m.business_id=root or exists(select from sama_internal.outlets where shop=m.business_id and headquarters=root))
 and s.plan='premium' and s.status='active' and s.current_period_end>now() and not exists(select from sama_internal.pilot_paused where business_id=m.business_id);
 if (p_business=any(peers)) is not true then raise exception 'Boutique Premium inactive.'; end if;
 if p_action='list' then
 return jsonb_build_object('peers',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name) order by name) from public.businesses where id=any(peers) and id<>p_business),'[]'),
 'products',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'stock',stock_quantity,'sku',sku) order by name) from public.products where business_id=p_business and is_active),'[]'),
 'history',coalesce((select jsonb_agg(to_jsonb(h) order by (h.received_at is null) desc,h.sent_at desc) from
 (select t.id,t.sent_at,t.received_at,t.lines,t.receipt,t.note,t.recipient=p_business incoming,b.name partner
 from sama_internal.transfers t join public.businesses b on b.id=case when t.sender=p_business then t.recipient else t.sender end
 where p_business in (t.sender,t.recipient) order by (t.received_at is null) desc,t.sent_at desc limit 100) h),'[]'));
 end if;
 if p_id is null or p_action is null or p_action not in ('send','receive') or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 50 then raise exception 'Transfert invalide.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,93));
 select * into x from sama_internal.transfers where id=p_id for update;
 if sending then
 if found then
 if x.sender=p_business and x.recipient=p_target and (select jsonb_agg(e-'name') from jsonb_array_elements(x.lines) e)=p_items then return jsonb_build_object('id',p_id);end if;
 raise exception 'Référence déjà utilisée.';end if;
 if p_target=p_business or (p_target=any(peers)) is not true then raise exception 'Destination non autorisée.';end if;
 else
 if not found or x.recipient<>p_business or x.received_at is not null then raise exception 'Réception indisponible ou déjà confirmée.';end if;
 if jsonb_array_length(x.lines)<>jsonb_array_length(p_items) then raise exception 'Réception incomplète.';end if;
 end if;
 if (select count(distinct (e->>'id')::uuid) from jsonb_array_elements(p_items) e)<>jsonb_array_length(p_items) or
 (not sending and (select count(distinct (e->>'source')::uuid) from jsonb_array_elements(p_items) e)<>jsonb_array_length(p_items)) then raise exception 'Produit manquant ou en double.';end if;
 perform 1 from public.products where business_id=p_business and id in (select (e->>'id')::uuid from jsonb_array_elements(p_items) e) order by id for update;
 for item in select value from jsonb_array_elements(p_items) loop
 if coalesce(item->>'qty','') !~ '^[0-9]{1,8}$' then raise exception 'Quantité entière requise.';end if;
 qty:=(item->>'qty')::int;
 select * into prod from public.products where id=(item->>'id')::uuid and business_id=p_business and is_active;
 if not found then raise exception 'Produit indisponible dans cette boutique.';end if;
 if sending then
 if qty<1 or qty>coalesce(prod.stock_quantity,0) then raise exception 'Stock insuffisant ou quantité invalide pour %.',prod.name;end if;
 else
 select e into line from jsonb_array_elements(x.lines) e where e->>'id'=item->>'source';
 if not found or qty>(line->>'qty')::int then raise exception 'Quantité supérieure à l’envoi ou produit inconnu.';end if;
 diff:=diff or qty<(line->>'qty')::int;
 end if;
 result:=result||jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('id',prod.id,'name',prod.name,'qty',qty,'source',case when not sending then item->>'source' end)));
 if sending then qty:=-qty; end if;
 if qty<>0 then
 update public.products set stock_quantity=coalesce(stock_quantity,0)+qty,updated_at=now() where id=prod.id;
 insert into public.stock_movements(id,business_id,product_id,movement_type,quantity_delta,reference_id,occurred_at,reason)
 values(gen_random_uuid(),p_business,prod.id,'adjustment',qty,p_id,now(),case when sending then 'Transfert sortant' else 'Transfert entrant' end);
 end if;
 end loop;
 if sending then insert into sama_internal.transfers(id,sender,recipient,sent_by,lines) values(p_id,p_business,p_target,u,result);
 else
 if diff and length(btrim(coalesce(p_note,'')))<3 then raise exception 'Précisez la raison de l’écart.';end if;
 update sama_internal.transfers set received_at=now(),received_by=u,receipt=result,note=left(btrim(p_note),300) where id=p_id;
 end if;
 return jsonb_build_object('id',p_id);
end $$;
revoke all on function public.sama_transfer(uuid,text,text,uuid,uuid,jsonb,text) from public,anon;
grant execute on function public.sama_transfer(uuid,text,text,uuid,uuid,jsonb,text) to authenticated;