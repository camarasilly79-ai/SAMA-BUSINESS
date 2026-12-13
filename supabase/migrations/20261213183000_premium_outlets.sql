create table sama_internal.outlets(
 shop uuid primary key references public.businesses(id) on delete cascade,
 headquarters uuid not null references public.businesses(id) on delete restrict,
 managed boolean not null, linked_at timestamptz not null default now(),
 check(shop<>headquarters));
alter table sama_internal.outlets enable row level security;
revoke all on sama_internal.outlets from public,anon,authenticated;

create function sama_internal.refresh_outlets() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.subscriptions s set plan='premium',base_plan='premium',
 status=case when new.status='active' and new.plan='premium' and new.current_period_end>now()
 and not exists(select from sama_internal.pilot_paused where business_id=new.business_id)
 then 'active' else 'past_due' end,current_period_end=new.current_period_end
 from sama_internal.outlets o where o.headquarters=new.business_id and o.managed and s.business_id=o.shop
 and s.paid_since is null;
 return new;
end $$;
create trigger outlet_refresh after update of status,plan,current_period_end on public.subscriptions
for each row execute function sama_internal.refresh_outlets();
create function sama_internal.outlet_pause() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.subscriptions set status=status where business_id=coalesce(new.business_id,old.business_id)
 and exists(select from sama_internal.outlets where headquarters=coalesce(new.business_id,old.business_id) and managed);
 return null;
end $$;
create trigger outlet_pause after insert or delete on sama_internal.pilot_paused for each row execute function sama_internal.outlet_pause();

create function public.sama_outlets(p_root uuid,p_token text,p_action text default 'list',p_name text default null,p_shop uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); expiry timestamptz; dest uuid; title text:=btrim(p_name); result jsonb;
begin
 if u is null or not exists(select from public.business_staff_sessions s join public.business_members m on m.business_id=s.business_id and m.user_id=s.owner_user_id
 where s.business_id=p_root and s.owner_user_id=u and s.role='owner' and m.role='owner'
 and s.revoked_at is null and s.expires_at>now() and s.token_hash=encode(extensions.digest(p_token,'sha256'),'hex'))
 then raise exception 'Profil propriétaire requis.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(u::text,91));
 select current_period_end into expiry from public.subscriptions where business_id=p_root and status='active' and plan='premium'
 and current_period_end>now() and (promo_started_at is null or promo_started_at>now())
 and not exists(select from sama_internal.pilot_paused where business_id=p_root) for update;
 if expiry is null then raise exception 'Abonnement Premium actif requis.'; end if;
 if exists(select from sama_internal.outlets where shop=p_root) then
 if p_action is distinct from 'list' then raise exception 'Ouvrez la boutique principale.'; end if;
 return jsonb_build_object('parent',(select headquarters from sama_internal.outlets where shop=p_root));
 end if;
 if p_action='create' then
 if title is null or length(title) not between 2 and 80 or title ~ '[[:cntrl:]<>]' or exists(
 select from public.businesses b join public.business_members m on b.id=m.business_id where m.user_id=u and lower(btrim(b.name))=lower(title))
 then raise exception 'Choisissez un nom distinct de 2 à 80 caractères.'; end if;
 insert into public.businesses(name,created_by,country_code,currency) select title,u,country_code,currency from public.businesses where id=p_root returning id into dest;
 insert into public.business_members(business_id,user_id,role) values(dest,u,'owner');
 insert into public.business_owner_pin_credentials(business_id,owner_user_id,pin_hash)
 select dest,u,pin_hash from public.business_owner_pin_credentials where business_id=p_root and owner_user_id=u;
 if not found then raise exception 'Configurez votre code propriétaire.'; end if;
 insert into public.subscriptions(business_id,plan,base_plan,status,current_period_end,trial_ends_at) values(dest,'premium','premium','active',expiry,now());
 elsif p_action='link' then
 select b.id into dest from public.businesses b join public.business_members m on m.business_id=b.id
 where b.id=p_shop and b.id<>p_root and b.created_by=u and m.user_id=u and m.role='owner' for update;
 if dest is null or exists(select from sama_internal.outlets where shop=dest or headquarters=dest)
 then raise exception 'Rattachement impossible.'; end if;
 elsif p_action is distinct from 'list' then raise exception 'Action invalide.'; end if;
 if dest is not null then insert into sama_internal.outlets(shop,headquarters,managed) values(dest,p_root,p_action='create'); end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'name',b.name,'linked',o.shop is not null,'managed',o.managed) order by b.name),'[]') into result
 from public.businesses b join public.business_members m on m.business_id=b.id left join sama_internal.outlets o on o.shop=b.id
 where m.user_id=u and m.role='owner' and b.id<>p_root and (o.headquarters=p_root or (o.shop is null and b.created_by=u and not exists(select from sama_internal.outlets where headquarters=b.id)));
 return jsonb_build_object('shops',result,'changed',dest);
end $$;
revoke all on function public.sama_outlets(uuid,text,text,text,uuid) from public,anon;
grant execute on function public.sama_outlets(uuid,text,text,text,uuid) to authenticated;
create function sama_internal.prevent_outlet_checkout() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select from sama_internal.outlets where shop=new.business_id and managed) then raise exception 'Paiement depuis la boutique principale uniquement.'; end if;
 return new;
end $$;
create trigger outlet_checkout before insert on public.subscription_payments for each row execute function sama_internal.prevent_outlet_checkout();
create function public.sama_directory() returns table(business_id uuid,name text,managed boolean)
language sql stable security definer set search_path='' as $$
 select b.id,b.name,coalesce(o.managed,false) from public.business_members m
 join public.businesses b on b.id=m.business_id left join sama_internal.outlets o on o.shop=b.id
 where m.user_id=auth.uid() and (m.business_id=(select x.business_id from public.business_members x where x.user_id=auth.uid() order by x.created_at,x.business_id limit 1)
 or (m.role='owner' and (o.shop is not null or exists(select from sama_internal.outlets where headquarters=b.id))))
 order by m.created_at,b.id;
$$;
revoke all on function public.sama_directory() from public,anon;
grant execute on function public.sama_directory() to authenticated;