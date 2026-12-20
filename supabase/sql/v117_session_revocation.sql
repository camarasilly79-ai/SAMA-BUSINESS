-- Session changes are scoped to the previous identity and shop.
create or replace function app_private.revoke_profile_v117() returns trigger
language plpgsql security definer set search_path='' as $$
declare staff uuid; owner_id uuid;
begin
 if tg_table_name='business_staff' then
   if tg_op='UPDATE' and (old.role,old.is_active,old.removed_at,old.business_id)
        is not distinct from (new.role,new.is_active,new.removed_at,new.business_id) then return null;end if;
   staff:=old.id;
 elsif tg_table_name='business_members' then
   if old.role<>'owner' then return null;end if;
   if tg_op='UPDATE' and (old.role,old.business_id,old.user_id) is not distinct from (new.role,new.business_id,new.user_id) then return null;end if;
   owner_id:=old.user_id;
 elsif tg_table_name='business_staff_pin_credentials' then
   if tg_op='UPDATE' and (old.pin_hash,old.business_id,old.staff_id) is not distinct from (new.pin_hash,new.business_id,new.staff_id) then return null;end if;
   staff:=old.staff_id;
 elsif tg_table_name='business_owner_pin_credentials' then
   if tg_op='UPDATE' and (old.pin_hash,old.business_id,old.owner_user_id) is not distinct from (new.pin_hash,new.business_id,new.owner_user_id) then return null;end if;
   owner_id:=old.owner_user_id;
 else raise exception 'Unexpected session event';
 end if;
 update public.business_staff_sessions set revoked_at=clock_timestamp()
 where business_id=old.business_id and revoked_at is null and expires_at>now()
 and (staff_id=staff or (role='owner' and owner_user_id=owner_id));
 return null;
end $$;
revoke all on function app_private.revoke_profile_v117() from public,anon,authenticated;
create trigger staff_revoke_v117 after update of role,is_active,removed_at,business_id or delete on public.business_staff for each row execute function app_private.revoke_profile_v117();
create trigger staff_pin_revoke_v117 after update of pin_hash,staff_id,business_id or delete on public.business_staff_pin_credentials for each row execute function app_private.revoke_profile_v117();
create trigger owner_pin_revoke_v117 after update of pin_hash,owner_user_id,business_id or delete on public.business_owner_pin_credentials for each row execute function app_private.revoke_profile_v117();
create trigger member_revoke_v117 after update of role,user_id,business_id or delete on public.business_members for each row execute function app_private.revoke_profile_v117();
