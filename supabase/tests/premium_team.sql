begin;
do $$
declare u uuid:=(select id from auth.users limit 1); a uuid; b uuid; c uuid; t text:=gen_random_uuid()::text; r jsonb; v jsonb; k uuid:=gen_random_uuid(); pin text:='pbkdf2_sha256$210000$'||repeat('a',32)||'$'||repeat('b',64); i uuid; j uuid; f uuid; g uuid; z text:=gen_random_uuid()::text; denied boolean:=false;
begin
perform set_config('request.jwt.claim.sub',u::text,true);
insert into public.businesses(name,created_by) values(t,u) returning id into a;
insert into public.business_members(business_id,user_id,role) values(a,u,'owner');
insert into public.business_owner_pin_credentials(business_id,owner_user_id,pin_hash) values(a,u,t);
insert into public.business_staff_sessions(business_id,owner_user_id,role,token_hash,expires_at) values(a,u,'owner',encode(extensions.digest(t,'sha256'),'hex'),now()+interval '1 hour');
insert into public.subscriptions(business_id,plan,status,current_period_end) values(a,'premium','active',now()+interval '1 day');
begin perform public.sama_group_report(a,'wrong','7'); exception when raise_exception then denied:=true; end;
assert denied; denied:=false;
b:=(public.sama_outlets(a,t,'create',t||' B')->>'changed')::uuid;

insert into public.business_staff_sessions(business_id,owner_user_id,role,token_hash,expires_at) values(b,u,'owner',encode(extensions.digest(z,'sha256'),'hex'),now()+interval '1 hour');
insert into public.business_staff(business_id,full_name,role,created_by,is_active) values(a,'Test V95','manager',u,true) returning id into i;
begin perform public.sama_team_v95(b,z);exception when raise_exception then denied:=true;end;assert denied;denied:=false;
begin perform public.sama_team_v95(a,t,'assign',i,gen_random_uuid(),'cashier',pin);exception when raise_exception then denied:=true;end;assert denied;denied:=false;
r:=public.sama_team_v95(a,t,'assign',i,b,'cashier',pin);
assert jsonb_array_length(r->'staff')=2;
assert r#>>'{staff,0,person}'=r#>>'{staff,1,person}';
assert position(pin in r::text)=0;
select id into strict j from public.business_staff where business_id=b;
begin perform public.sama_team_v95(a,t,'assign',i,b,'manager',pin);exception when raise_exception then denied:=true;end;assert denied;denied:=false;
insert into public.sales(id,business_id,sale_number,payment_method,total_amount,occurred_at,performed_by_staff_id) values(gen_random_uuid(),b,'V95','cash',3500,now(),j);
insert into public.business_staff_sessions(business_id,staff_id,role,token_hash,expires_at) values(b,j,'cashier',encode(extensions.digest(k::text,'sha256'),'hex'),now()+interval '1 hour');
begin perform public.sama_team_v95(a,k::text);exception when raise_exception then denied:=true;end;assert denied;denied:=false;
r:=public.sama_team_v95(a,t,'pause',j);
assert (select bool_and(revoked_at is not null) from public.business_staff_sessions where staff_id=j);
assert (select is_active from public.business_staff where id=i);
assert not (select is_active from public.business_staff where id=j);
perform public.sama_team_v95(a,t,'role',j,null,'viewer');
assert not (select is_active from public.business_staff where id=j);
r:=public.sama_team_v95(a,t,'resume',j);
assert exists(select from jsonb_array_elements(r->'staff') x where x->>'id'=j::text and x->>'role'='viewer' and x->>'active'='true' and (x->>'net')::numeric=3500 and jsonb_array_length(x->'events')>=5);
update public.subscriptions set plan='business' where business_id=a;
begin perform public.sama_team_v95(a,t);exception when raise_exception then denied:=true;end;assert denied;
end $$;
select 'ok' tests; rollback;