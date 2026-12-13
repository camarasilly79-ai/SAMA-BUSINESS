create table sama_internal.team_links(
 staff_id uuid primary key references public.business_staff(id) on delete cascade,
 root uuid not null references public.businesses(id), person uuid not null, shop uuid not null references public.businesses(id),
 unique(root,person,shop));
create table sama_internal.team_events(
 root uuid not null, shop uuid not null, staff_id uuid not null, actor uuid not null,
 action text not null, role text not null, happened timestamptz not null default clock_timestamp());
create index team_events_recent on sama_internal.team_events(root,staff_id,happened desc);
alter table sama_internal.team_links enable row level security;
alter table sama_internal.team_events enable row level security;
revoke all on sama_internal.team_links,sama_internal.team_events from public,anon,authenticated;

create function public.sama_team_v95(p_root uuid,p_token text,p_action text default 'list',p_staff uuid default null,p_shop uuid default null,p_role text default null,p_credential text default null,p_days int default 7)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); shops uuid[]; start_at timestamptz; finish timestamptz:=now();
 member public.business_staff%rowtype; person_id uuid; target uuid; result jsonb;
begin
 if public.sama_outlets(p_root,p_token,'list') ? 'parent' then raise exception 'Gestion réservée au siège.';end if;
 if p_days is null or p_days not in (1,7,30) then raise exception 'Période invalide.';end if;
 start_at:=(((now() at time zone 'Africa/Dakar')::date-(p_days-1))::timestamp at time zone 'Africa/Dakar');
 select array_agg(m.business_id) into shops from public.business_members m join public.subscriptions s using(business_id)
 where m.user_id=u and m.role='owner' and (m.business_id=p_root or exists(select from sama_internal.outlets o where o.headquarters=p_root and o.shop=m.business_id))
 and s.plan='premium' and s.status='active' and s.current_period_end>now() and not exists(select from sama_internal.pilot_paused where business_id=m.business_id);
 if (p_root=any(shops)) is not true then raise exception 'Accès Premium requis.';end if;
 if p_action is distinct from 'list' then
 select * into member from public.business_staff where id=p_staff and business_id=any(shops) and removed_at is null for update;
 if not found then raise exception 'Profil indisponible.'; end if;
 if p_action in ('assign','role') and (p_role is null or p_role not in ('manager','cashier','viewer')) then raise exception 'Rôle invalide.';end if;
 if p_action='assign' then
 if not member.is_active or (p_shop=any(shops)) is not true or p_shop=member.business_id then raise exception 'Affectation impossible.'; end if;
 if p_credential is null or p_credential !~ '^pbkdf2_sha256\$210000\$[0-9a-f]{32}\$[0-9a-f]{64}$' then raise exception 'PIN invalide.';end if;
 select l.person into person_id from sama_internal.team_links l where l.staff_id=p_staff and l.root=p_root;
 if person_id is null then
 person_id:=p_staff;
 insert into sama_internal.team_links values(p_staff,p_root,person_id,member.business_id);
 end if;
 if exists(select from public.business_staff f where f.business_id=p_shop and f.removed_at is null and lower(trim(f.full_name))=lower(trim(member.full_name)))
 or exists(select from sama_internal.team_links l join public.business_staff f on f.id=l.staff_id where l.root=p_root and l.person=person_id and l.shop=p_shop and f.removed_at is null)
 then raise exception 'Ce profil ou ce nom existe déjà dans cette boutique.';end if;
 delete from sama_internal.team_links l using public.business_staff f where l.staff_id=f.id and f.removed_at is not null and l.root=p_root and l.person=person_id and l.shop=p_shop;
 insert into public.business_staff(business_id,full_name,role,created_by,is_active) values(p_shop,member.full_name,p_role,u,true) returning id into target;
 insert into public.business_staff_pin_credentials(staff_id,business_id,pin_hash) values(target,p_shop,p_credential);
 insert into sama_internal.team_links values(target,p_root,person_id,p_shop);
 elsif p_action in ('pause','resume','role') then
 target:=p_staff;
 update public.business_staff set role=case when p_action='role' then p_role else role end,
 is_active=case when p_action='pause' then false when p_action='resume' then true else is_active end,updated_at=clock_timestamp()
 where id=target;
 update public.business_staff_sessions set revoked_at=clock_timestamp() where staff_id=target and business_id=member.business_id and revoked_at is null;
 else raise exception 'Action invalide.';end if;
 insert into sama_internal.team_events(root,shop,staff_id,actor,action,role) select p_root,business_id,id,u,p_action,role from public.business_staff where id=target;
 end if;
 with staff as materialized (
 select f.id,f.business_id shop,f.full_name as name,f.role,f.is_active active,coalesce(l.person,f.id) person
 from public.business_staff f left join sama_internal.team_links l on l.staff_id=f.id and l.root=p_root
 where f.business_id=any(shops) and f.removed_at is null),
 sales as (
 select s.performed_by_staff_id who,s.business_id shop,count(*) n,sum(s.total_amount) gross
 from public.sales s where s.business_id=any(shops) and s.status='completed' and s.occurred_at>=start_at and s.occurred_at<=finish group by 1,2),
 refunds as (
 select s.performed_by_staff_id who,s.business_id shop,sum(r.refund_amount) amount from public.sale_returns r join public.sales s on s.id=r.sale_id and s.business_id=r.business_id
 where r.business_id=any(shops) and r.created_at between start_at and finish group by 1,2),
 activity as (
 select performed_by_staff_id who,business_id shop,occurred_at stamp,'sale' kind,total_amount amount from public.sales where business_id=any(shops) and status='completed' and occurred_at between start_at and finish
 union all select processed_by_staff_id,business_id,created_at,'refund',refund_amount from public.sale_returns where business_id=any(shops) and created_at between start_at and finish
 union all select performed_by_staff_id,business_id,occurred_at,'expense',amount from public.expenses where business_id=any(shops) and occurred_at between start_at and finish
 union all select opened_by_staff_id,business_id,opened_at,'open',opening_amount from public.cash_registers where business_id=any(shops) and opened_at between start_at and finish
 union all select closed_by_staff_id,business_id,closed_at,'close',closing_amount from public.cash_registers where business_id=any(shops) and closed_at between start_at and finish
 union all select staff_id,shop,happened,action||'/'||role,null from sama_internal.team_events where root=p_root and shop=any(shops) and happened>=start_at),
 recent as (select *,row_number() over(partition by who,shop order by stamp desc) rn from activity where who is not null),
 history as (select who,shop,jsonb_agg(jsonb_build_object('at',stamp,'kind',kind,'amount',amount) order by stamp desc) events from recent where rn<=10 group by 1,2)
 select jsonb_build_object('shops',(select jsonb_agg(jsonb_build_object('id',id,'name',name,'currency',currency) order by (id=p_root) desc,name) from public.businesses where id=any(shops)),
 'staff',coalesce((select jsonb_agg(to_jsonb(f)||jsonb_build_object('count',coalesce(s.n,0),'net',coalesce(s.gross,0)-coalesce(r.amount,0),'events',coalesce(h.events,'[]')) order by f.name,f.shop)
 from staff f left join sales s on s.who=f.id and s.shop=f.shop left join refunds r on r.who=f.id and r.shop=f.shop left join history h on h.who=f.id and h.shop=f.shop),'[]')) into result;
 return result;
end $$;
revoke all on function public.sama_team_v95(uuid,text,text,uuid,uuid,text,text,int) from public,anon;
grant execute on function public.sama_team_v95(uuid,text,text,uuid,uuid,text,text,int) to authenticated;