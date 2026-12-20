-- Accept late uploads, not longer sessions. Preserve every other validation.
do $migration$
declare f record; n integer:=0;
begin
 for f in select pg_get_functiondef(oid) as src from pg_proc where
 (pronamespace='public'::regnamespace and proname in ('gateway_submit_purchase_v1022','gateway_process_sale_return_v1022'))
 or (pronamespace='app_private'::regnamespace and proname='gateway_open_cash_register_offline')
 loop
  if array_length(string_to_array(f.src, 'interval ''8 days'''),1)<>2 then raise exception 'Unexpected upload window'; end if;
  execute replace(f.src,'interval ''8 days''','interval ''35 days''');
  n:=n+1;
 end loop;
 if n<>3 then raise exception 'Incomplete offline migration'; end if;
end $migration$;
