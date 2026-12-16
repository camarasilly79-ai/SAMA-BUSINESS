-- Serialize new sessions against a concurrent block for this shop and browser.
create function app_private.guard_device_session_1128() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.device_id is not null then
    perform 1 from public.business_devices d
      where d.business_id=new.business_id and d.device_id=new.device_id
        and d.revoked_at is null for share;
    if not found then raise exception 'Device unavailable' using errcode='42501'; end if;
  end if;
  return new;
end $$;
revoke all on function app_private.guard_device_session_1128() from public,anon,authenticated;
create trigger guard_device_session_1128 before insert on public.business_staff_sessions
for each row execute function app_private.guard_device_session_1128();

create function app_private.end_device_sessions_1128() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.business_staff_sessions
     set revoked_at=new.revoked_at
   where business_id=new.business_id and device_id=new.device_id and revoked_at is null;
  return new;
end $$;
revoke all on function app_private.end_device_sessions_1128() from public,anon,authenticated;
create trigger end_device_sessions_1128 after update of revoked_at on public.business_devices
for each row when (new.revoked_at is not null)
execute function app_private.end_device_sessions_1128();
