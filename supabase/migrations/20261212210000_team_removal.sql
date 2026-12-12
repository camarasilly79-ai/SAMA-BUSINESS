alter table public.business_staff add column if not exists removed_at timestamptz;
alter table public.business_staff add constraint removed_staff_inactive check (removed_at is null or is_active is false);
create or replace function public.remove_team_member(p_business uuid,p_staff uuid,p_owner uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  update public.business_owner_pin_credentials set failed_attempts=0,locked_until=null
    where business_id=p_business and owner_user_id=p_owner and (locked_until is null or locked_until<=now());
  if not found then raise exception 'owner unavailable'; end if;
  update public.business_staff set is_active=false,removed_at=now(),updated_at=now()
    where business_id=p_business and id=p_staff and role in ('manager','cashier','viewer') and removed_at is null;
  if not found then raise exception 'staff unavailable'; end if;
  update public.business_staff_sessions set revoked_at=now()
    where business_id=p_business and staff_id=p_staff and revoked_at is null;
  delete from public.business_staff_pin_credentials where staff_id=p_staff;
end $$;
revoke all on function public.remove_team_member(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.remove_team_member(uuid,uuid,uuid) to service_role;
