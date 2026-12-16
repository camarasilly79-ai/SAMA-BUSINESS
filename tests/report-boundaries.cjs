// Run from the repository root to generate rollback-only SQL for an isolated test database.
// Fixtures substitute a Premium entitlement and a 250 FCFA purchase.
const scenario=`do $test$
declare b uuid:=gen_random_uuid(); r uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); i uuid:=gen_random_uuid(); rep jsonb;
begin
 insert into pg_temp.cash_registers(id,business_id,business_date,opening_amount,opened_by,opened_at) values(r,b,'2025-08-30',100,gen_random_uuid(),'2025-08-30 08:00Z');
 perform pg_temp._generate_one_periodic_report(b,'monthly','2025-08-01','2025-08-31');
 if exists(select from pg_temp.business_periodic_reports) or not exists(select from pg_temp.report_waiting) then raise exception 'Premature report';end if;
 insert into pg_temp.sales(id,business_id,sale_number,payment_method,total_amount,occurred_at) values(s,b,'test','cash',2000,'2025-09-01 01:00Z'),(gen_random_uuid(),b,'next','wave',800,'2025-09-01 02:00Z');
 insert into pg_temp.sale_items(id,sale_id,product_name_snapshot,quantity,unit_price,unit_cost,line_total) values(i,s,'test',2,1000,600,2000);
 insert into pg_temp.sale_returns(id,business_id,sale_id,sale_item_id,quantity,refund_amount,refund_method,original_payment_method,reason,restock,created_at)
 values(gen_random_uuid(),b,s,i,1,1000,'cash','cash','test return',true,'2025-09-01 01:10Z');
 insert into pg_temp.expenses(id,business_id,name,amount,payment_method,occurred_at) values(gen_random_uuid(),b,'expense',100,'cash','2025-09-01 01:30Z');
 update pg_temp.cash_registers set status='closed',closed_at='2025-09-01 02:00Z',closing_amount=1050,expected_amount=1050,difference=0,closed_by=gen_random_uuid() where id=r;
 insert into pg_temp.daily_reports(business_id,business_date,register_id,created_by,snapshot,sales_count,sales_total,returns_total,cost_of_goods,gross_profit,net_profit,expenses_total,cash_expected,cash_counted,cash_difference,payment_totals,expense_payment_totals)
 values(b,'2025-08-30',r,gen_random_uuid(),'{"credit_collected":300}',1,2000,1000,600,400,300,100,1050,1050,0,'{"cash":1000}','{"cash":100}');
 perform pg_temp.run_report_queue();
 perform pg_temp.run_report_queue();
 select snapshot->'totals' into rep from pg_temp.business_periodic_reports where business_id=b and period_start='2025-08-01';
 if (rep->>'net_profit')::int is distinct from 300 or (rep->>'cash_purchases')::int is distinct from 250 or (rep->>'credit_collected')::int is distinct from 300 then raise exception 'month %',rep;end if;
 select snapshot->'totals' into rep from pg_temp.weekly_reports where business_id=b;
 if (rep->>'sales_count')::int is distinct from 1 or (rep->>'credit_collected')::int is distinct from 300 then raise exception 'week %',rep;end if;
 perform pg_temp._generate_one_periodic_report(b,'monthly','2025-09-01','2025-09-30');
 select snapshot->'totals' into rep from pg_temp.business_periodic_reports where business_id=b and period_start='2025-09-01';
 if (rep->>'sales_total')::int is distinct from 800 or (rep->>'expenses_total')::int is distinct from 0 then raise exception 'boundary %',rep;end if;
 if (select count(*) from pg_temp.weekly_reports)<>1 or (select count(*) from pg_temp.business_periodic_reports)<>5 then raise exception 'duplicates or missing periods'; end if;
 if exists(select from pg_temp.report_waiting) then raise exception 'retry not cleared';end if;
end $test$;
select count(*) from pg_temp.business_periodic_reports;`;
const s=require("node:fs").readFileSync("supabase/migrations/20261216135000_reports_dakar.sql","utf8").split("select cron.schedule")[0];
let t="cash_registers sales sale_items products expenses sale_returns business_periodic_reports weekly_reports daily_reports".split(" ");
const q="begin;\n"+t.map(n=>"create temporary table "+n+" (like public."+n+" including defaults including indexes including constraints);").join("\n")+"\n"+s
 .replace(/^(revoke|alter table sama_internal).*$/gm,'')
 .replace('create table sama_internal.report_waiting','create temporary table report_waiting')
 .replace(' references public.businesses(id) on delete cascade','')
 .replace(/(app_private|public|sama_internal)\./g,'pg_temp.')
 .replace('pg_temp.get_subscription_entitlement(r.business_id)',"'{}'::jsonb || jsonb_build_object('allowed',true,'plan','premium')")
 .replace("pg_temp.gateway_cash_purchase_total(new.business_id,r.opened_at,r.closed_at)","250")+scenario+"\nrollback;";
process.stdout.write(q);

