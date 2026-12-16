// Print a rollback-only PostgreSQL test with empty temporary tables.
// Run from the repository root against a test database with the SAMA schema.
// Auth, entitlements and purchase totals are isolated for these fixtures.
const migration=name=>require("node:fs").readFileSync("supabase/migrations/"+name,"utf8");
const scenario=`do $test$
declare
 b uuid:=gen_random_uuid(); u uuid:='00000000-0000-4000-8000-000000000111'; r uuid:=gen_random_uuid();
 p uuid:=gen_random_uuid(); k uuid:=gen_random_uuid(); tok text:=gen_random_uuid()::text;
 h text:=encode(sha256(convert_to(tok,'UTF8')),'hex'); item jsonb; rep jsonb; paid jsonb;
begin
 insert into pg_temp.business_members(business_id,user_id,role) values(b,u,'owner');
 insert into pg_temp.business_staff_sessions(business_id,owner_user_id,role,token_hash,expires_at) values(b,u,'owner',h,now()+interval '1 hour');
 insert into pg_temp.products(id,business_id,name,sale_price,purchase_cost,stock_quantity) values(p,b,'Sample',1000,600,10);
 insert into pg_temp.cash_registers(id,business_id,business_date,opening_amount,opened_by,opened_at) values(r,b,current_date-1,500,u,now()-interval '26 hours');
 item:=jsonb_build_object('id',k,'client','Example','date',current_date,'amount',2000,'lines',jsonb_build_array(jsonb_build_object('id',p,'price',1000,'quantity',2)),'payments','[]'::jsonb,'register_id',r,'occurred_at',now()-interval '23 hours');
 perform pg_temp.sync_commerce_v110(b,tok,'credits',0,jsonb_build_array(item));
 perform pg_temp.sync_commerce_v110(b,tok,'credits',0,jsonb_build_array(item));
 if (select stock_quantity from pg_temp.products where id=p)<>8 or (select count(*) from pg_temp.sales where register_id=r)<>1 then raise exception 'stock or register';end if;
 paid:=jsonb_build_object('id',gen_random_uuid(),'date',current_date,'amount',700,'register_id',r,'occurred_at',now()-interval '1 hour');
 item:=jsonb_set(item,'{payments}',jsonb_build_array(paid));
 perform pg_temp.sync_commerce_v110(b,tok,'credits',0,jsonb_build_array(item));
 perform pg_temp.sync_commerce_v110(b,tok,'credits',0,jsonb_build_array(item));
 if pg_temp.cash_credit_receipts(b,tok,r) is distinct from jsonb_build_object(paid->>'id',700) then raise exception 'duplicate receipt';end if;
 rep:=pg_temp.gateway_close_cash_register_offline(h,r,1200,now()-interval '20 minutes');
 if (rep->>'cash_expected')::int is distinct from 1200 or (rep->>'gross_profit')::int is distinct from 800 or (rep->>'sales_total')::int is distinct from 2000 then raise exception 'report mismatch %',rep;end if;
 begin
 insert into pg_temp.sales(id,business_id,sale_number,payment_method,total_amount,occurred_at) values(gen_random_uuid(),b,'TEST','cash',400,now());
 raise exception 'no register check';
 exception when raise_exception then if sqlerrm not like 'Vente hors caisse%' then raise;end if;end;
 r:=gen_random_uuid();
 insert into pg_temp.cash_registers(id,business_id,business_date,opening_amount,opened_by,opened_at) values(r,b,current_date,0,u,now()-interval '15 minutes');
 paid:=jsonb_build_object('id',gen_random_uuid(),'date',current_date,'amount',1300,'register_id',r,'occurred_at',now()-interval '10 minutes');
 item:=jsonb_insert(item,'{payments,-1}',paid,true);
 perform pg_temp.sync_commerce_v110(b,tok,'credits',0,jsonb_build_array(item));
 begin
  perform pg_temp.sync_commerce_v110(b,tok,'credits',0,jsonb_build_array(jsonb_insert(item,'{payments,-1}',paid||jsonb_build_object('id',gen_random_uuid()),true)));
  raise exception 'overpayment accepted';
 exception when raise_exception then if sqlerrm not like 'Conflit de règlement%' then raise;end if;end;
 rep:=pg_temp.gateway_close_cash_register_offline(h,r,1300,now()-interval '3 minutes');
 if (rep->>'cash_expected')::int is distinct from 1300 or (rep->>'sales_count')::int is distinct from 0 or (rep->>'gross_profit')::int is distinct from 0 then raise exception 'second report mismatch %',rep;end if;
 if (select count(*) from pg_temp.stock_movements)<>1 then raise exception 'stock replay';end if;
 if pg_temp.cash_review_summary(b,tok) is distinct from '[]'::jsonb then raise exception 'audit mismatch';end if;
 begin
  perform pg_temp.cash_review_summary(b,gen_random_uuid()::text);
  raise exception 'wrong token accepted';
 exception when insufficient_privilege then null;end;
end;$test$;
select count(*) from pg_temp.daily_reports;`;
const a=migration("20261216030000_cash_register_links.sql")+migration("20261216030100_credit_stock_receipts.sql");
let tables='sales products cash_registers businesses business_members business_staff business_staff_sessions sale_items stock_movements sale_returns expenses daily_reports commerce_records'.split(' ');
const q="begin;\n"+tables.map(t=>"create temporary table "+t+" (like "+(t==='commerce_records'?'sama_internal.':'public.')+t+" including defaults including identity including indexes);").join('\n')+"\n"+a
 .replace('add column register_id','add column if not exists register_id')
 .replace(/^(revoke|grant|alter table sama_internal.credit_receipts enable).*$/gm,'')
 .replaceAll('create view pg_temp.', 'create temporary view pg_temp.')
 .replace('drop constraint sales_payment_method_check,','')
 .replace('create table sama_internal.credit_receipts','create temporary table credit_receipts')
 .replace(/ references public\.\w+\(id\)/g,'')
 .replace(/(public|sama_internal|app_private)\./g,'pg_temp.')
 .replaceAll('auth.uid()',"'00000000-0000-4000-8000-000000000111'::uuid")
 .replace('pg_temp.get_subscription_entitlement(p_business)',"'\u007b\"allowed\":true,\"plan\":\"business\"\u007d'::jsonb")
 .replaceAll("pg_temp.gateway_cash_purchase_total(v_reg.business_id,v_start,v_end)","0")+"\n"+scenario+"\nrollback;";
process.stdout.write(q);

