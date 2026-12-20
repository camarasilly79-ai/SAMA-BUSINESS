// Node 24. The actual Edge handler and browser client run against synthetic rows only.
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm");
const read=p=>require("node:fs").readFileSync(p,"utf8");
const edge=require("node:module").stripTypeScriptTypes(read("supabase/functions/sama-data-gateway/index.ts").replace(/^import .*$/m,""));
const date="2026-12-12T10:00:00.000Z";
const period={from:"2026-12-12T09:00:00.000Z",to:"2026-12-12T12:00:00.000Z"};
function setup(role="manager",fault=""){
  let handle;
  const history=[];
  const admin={
    rpc:async name=>({data:name==="get_subscription_entitlement"?{plan:"business",allowed:true}:100}),
    from(table){
      let fields,lower,upper,shop,orders=[];
      return {
        select(columns){fields=columns;return this},
        eq(key,value){if(key==="business_id")shop=value;return this},
        update(){return this},
        async maybeSingle(){return {data:{id:"staff",role,is_active:true,business_id:"A",staff_id:"staff",expires_at:"2099-01-01"}}},
        order(col,opts){orders.push([col,opts.ascending]);return this},
        gte(col,value){lower=value;return this},lt(col,value){upper=value;return this},
        async range(start,end){
          const stamp=table==="sale_returns"?"created_at":"occurred_at";
          history.push({table,start,end,shop,orders,lower,upper,fields});
          const total=fault==="empty"?0:table==="sales"?751:table==="expenses"?302:501;
          const rows=Array.from({length:total},(_,i)=>({id:String(i),business_id:"A",[stamp]:date,amount:10,total_amount:100,refund_amount:5,payment_method:"cash",refund_method:"cash"}));
          const data=rows.slice(start,Math.min(end+1,start+200));
          if(start && fault==="lost")data.length=0;
          if(start && fault==="duplicate")data[0].id="0";
          if(start && fault==="shop")data[0].business_id="B";
          if(start && fault==="interrupted")return {error:Error("simulated")};
          return {data,count:total+(start&&fault==="changed"?1:0)};
        }
      };
    }
  };
  vm.runInNewContext(edge,{Deno:{serve:fn=>handle=fn,env:{get:()=>"stub"}},createClient:()=>admin,console:{error(){}},TextEncoder,crypto,Response,Request,Date});
  const dispatch=body=>handle(new Request("https://example.invalid/",{method:"POST",headers:{Authorization:"Bearer "+"x".repeat(48)},body:JSON.stringify(body)}));
  const ctx={console,Date,Intl,navigator:{onLine:true},setInterval(){},addEventListener(){},document:{addEventListener(){},querySelectorAll:()=>[],getElementById:()=>null},fetch:(_,opts)=>dispatch(JSON.parse(opts.body))};
  ctx.window=ctx;
  vm.createContext(ctx);
  vm.runInContext(read("features.js"),ctx);
  vm.runInContext(read("app.js").split("/* DÉMARRAGE APRÈS CHARGEMENT DU HTML")[0],ctx);
  vm.runInContext('currentBusinessId="A";put=async()=>{};all=async()=>[];',ctx);
  const profile={role,id:"staff"};
  ctx.getLocalRecord=async()=>null;
  vm.runInContext('supabaseClient={rpc:async()=>({data:{}})}',ctx);
  ctx.SamaStaffSession={getSessionToken:()=>"x".repeat(48),getActiveProfile:()=>profile};
  return {ctx,history,dispatch};
}
test("cash totals across capped pages and equal timestamps",async()=>{
  const {ctx,history}=setup();
  const totals=await ctx.SamaFeatures.getCashTotals({opened_at:period.from,closed_at:period.to,business_date:"2026-12-12",opening_amount:500});
  assert.equal(totals.salesCount,751);
  assert.equal(totals.expensesTotal,3020);
  assert.equal(totals.returnsCount,501);
  assert.equal(totals.expectedAmount,500+75100-3020-2505-100);
  assert.equal(history.length,9);
  for(const h of history){
    assert.equal(h.shop,"A");assert.equal(h.lower,period.from);assert.equal(h.upper,period.to);
    assert.deepEqual(h.orders,[[h.table==="sale_returns"?"created_at":"occurred_at",false],["id",false]]);
    assert.equal(h.end-h.start,249);
    assert.doesNotMatch(h.fields,/sale_items|sale_returns|reason|category/);
  }
});
test("V117.6 history retains item and return details",async()=>{
  const {ctx,history}=setup();
  await ctx.SamaGateway.call("get_sales",period);
  assert.ok(history.length);
  for(const h of history){
    assert.match(h.fields,/sale_items\(/);
    assert.match(h.fields,/sale_returns\(id,sale_item_id,/);
  }
});
test("cashier reads only bounded expense totals",async()=>{
  const {ctx,history}=setup("cashier");
  await assert.rejects(ctx.SamaGateway.call("get_expenses"),e=>e.status===400);
  assert.equal((await ctx.SamaGateway.call("get_expenses",period)).length,302);
  for(const h of history)assert.equal(h.fields,"business_id,amount,occurred_at,payment_method");
});
test("old clients and invalid offsets",async()=>{
  const {dispatch,history}=setup();
  const legacy=await (await dispatch({action:"get_sales"})).json();
  assert.ok(legacy.success && Array.isArray(legacy.data) && !legacy.page);
  assert.equal(history[0].end,299);
  assert.equal((await dispatch({action:"get_sales",page_offset:-1})).status,400);
});
test("no transactions",async()=>assert.equal((await setup("manager","empty").ctx.SamaGateway.call("get_sales")).length,0));
for(const fault of ["lost","duplicate","changed","interrupted","shop"]){
  test("no partial result on "+fault,async()=>{
    await assert.rejects(setup("manager",fault).ctx.SamaGateway.call("get_sales",period));
  });
}

test("V116 preserves genuine zero net sales and repairs only proven legacy rows in memory",async()=>{
 const {ctx}=setup();
 const legacy={business_id:"A",sales_total:6600,net_sales_total:0,returns_total:0,cost_of_goods:3800,gross_profit:2800,expenses_total:2500,net_profit:300};
 const rows=[legacy,{...legacy,returns_total:6600},{...legacy,snapshot:{net_sales_total:0}},{...legacy,net_profit:12}];
 const part=read("app.js").split("getDailyReports: async function () {")[1].split("\n    }")[0];
 const fetchReports=vm.runInNewContext("(async function(){"+part+"})",{window:ctx,call:async()=>rows});
 const result=await fetchReports();
 assert.equal(result[0].net_sales_total,6600);assert.equal(result[0].net_recalculated,true);
 assert.equal(legacy.net_sales_total,0);
 assert.deepEqual(result.slice(1).map(r=>r.net_sales_total),[0,0,0]);
});
test("V116 prompts on cash differences and old registers",()=>{
 const {ctx}=setup();
 const prompt=(day,gap)=>ctx.cashClosingPrompt({business_date:day,expected_amount:30400},30400+gap,String);
 const today=ctx.getDakarDateKey();
 assert.equal(prompt(today,0),"");
 assert.match(prompt(today,-400),/30400.*30000.*-400/s);
 assert.match(prompt(today,100),/\+100/);
 assert.match(prompt("2026-01-01",0),/01\/01\/2026/);
});
const register116={id:"reg",business_id:"A",business_date:"2026-12-12",opened_at:period.from,closed_at:period.to,opening_amount:5000};
test("V116 discards a late register response before writing snapshots under a different shop",async()=>{
 const {ctx}=setup();const writes=[];
 ctx.put=async(_,record)=>writes.push(record);
 ctx.SamaGateway.call=async action=>{if(action==="get_sales")vm.runInContext('currentBusinessId="B"',ctx);return []};
 await assert.rejects(ctx.SamaFeatures.getCashTotals(register116),/Espace modifié/);
 assert.deepEqual(writes,[]);
});
test("V116 offline cash excludes void, rejected and foreign rows and requires snapshots",async()=>{
 const {ctx}=setup();
 ctx.navigator.onLine=false;
 const sale={business_id:"A",date,total:23900,payment:"cash",status:"completed"};
 ctx.all=async store=>store==="sales"?[sale,{...sale,status:"cancelled"},{...sale,business_id:"B"},{...sale,sync_status:"rejected"}]:[];
 const saved={"cash-returns:A:2026-12-12":{data:[]}};
 ctx.getLocalRecord=async(_,id)=>saved[id];
 const calculate=()=>ctx.SamaFeatures.getCashTotals(register116);
 await assert.rejects(calculate(),/achats/);
 saved["cash-purchases:A:2026-12-12"]={total:0};
 await assert.rejects(calculate(),/crédits/);
 saved["cash-credit:A:reg"]={amounts:{payment:1500}};
 const result=await calculate();
 assert.equal(result.salesCount,1);assert.equal(result.expectedAmount,30400);
});

test("V116.2 cash counts one receipt per ID and refuses inconsistent copies",async()=>{
 const {ctx}=setup("manager","empty");
 const payments=[{id:"same",amount:1000,register_id:"reg"},{id:"pending",amount:500,register_id:"reg"},{id:"other",amount:3000,register_id:"another"}];
 const row={payments};
 ctx.getLocalRecord=async(_,id)=>id==="ledger-v118:A"?{business_id:"A",rows:[row]}:null;
 vm.runInContext('supabaseClient={rpc:async()=>({data:{same:1000}})}',ctx);
 const calculate=()=>ctx.SamaFeatures.getCashTotals(register116);
 assert.equal((await calculate()).creditCollected,1500);
 payments[0].amount=1200;
 await assert.rejects(calculate(),/incohérents/);
 payments[0].amount=1000;payments[1].amount=-1;
 await assert.rejects(calculate(),/incohérents/);
 payments[1].amount=500;row._conflict={};
 await assert.rejects(calculate(),/incohérents/);
});
test("V116.2 outstanding expenses merge by ID and only cash changes the till",async()=>{
 const {ctx}=setup("manager","empty");
 const op=(id,method="cash",amount=500)=>({entity:"expense",business_id:"A",payload:{expense_id:id,amount,payment_method:method,occurred_at:date}});
 const pending=op("pending");
 const queue=[op("received"),pending,pending,op("wave","wave",200),{...op("foreign"),business_id:"B"},{...op("failed"),status:"blocked"}];
 ctx.all=async name=>name==="sync_queue"?queue:[];
 ctx.SamaGateway.call=async action=>action==="get_expenses"?[{id:"received",payment_method:"cash",amount:500}]:action==="get_cash_purchase_total"?{total:0}:[];
 const totals=await ctx.SamaFeatures.getCashTotals(register116);
 assert.equal(totals.expensesTotal,1200);assert.equal(totals.cashExpenses,1000);assert.equal(totals.expectedAmount,4000);
});
test("V116.2 an offline credit sale records revenue but no cash until repayment",async()=>{
 const {ctx}=setup();ctx.navigator.onLine=false;
 ctx.all=async name=>name==="sales"?[{business_id:"A",payment:"credit",total:3000,date,status:"completed"}]:[];
 const totals=await ctx.SamaFeatures.getCashTotals({...register116,local_new:true});
 assert.equal(totals.salesTotal,3000);assert.equal(totals.paymentTotals.credit,3000);
 assert.equal(totals.expectedAmount,5000);
});

test("V116.9 cash movements count once across pending, cached and confirmed rows",async()=>{
 const {ctx}=setup("manager","empty");
 const entry={id:"i",register_id:"reg",amount:2000,direction:"in",reason:"Apport",occurred_at:date};
 const exit={...entry,id:"o",direction:"out",amount:700,reason:"Banque"};
 const op=payload=>({business_id:"A",action:"cash_move",entity:"cash",payload});
 ctx.all=async n=>n==="sync_queue"?[op(entry),op(exit),op({...exit,id:"other",register_id:"other"}),{...op({...exit,id:"blocked"}),status:"blocked"}]:[];
 ctx.getLocalRecord=async(_,key)=>key==="moves:A:reg"?{items:{i:entry}}:null;
 ctx.SamaGateway.call=async a=>a==="get_cash_purchase_total"?{total:500,movements:[entry]}:[];
 let totals=await ctx.SamaFeatures.getCashTotals(register116);
 assert.equal(totals.expectedAmount,5800);assert.equal(totals.cashMovements.length,2);
 assert.equal(totals.salesTotal,0);assert.equal(totals.expensesTotal,0);
 ctx.navigator.onLine=false;
 totals=await ctx.SamaFeatures.getCashTotals({...register116,local_new:true});
 assert.equal(totals.expectedAmount,6300);
});
test("V116.9 empty daily sections stay hidden and supplier labels are escaped",()=>{
 const s=read("features.js");
 const render=new Function("money","escapeHTML",s.slice(s.indexOf("function dailySections("),s.indexOf("function exportReportPdf("))+"return dailySectionsHtml")(String,v=>String(v).replaceAll("<","&lt;"));
 assert.equal(render({snapshot:{}}),"");
 const html=render({snapshot:{supplier_rows:[["Commande <test>",4500]],cash_movements:[{direction:"out",amount:100,reason:"Retrait"}]}});
 assert.match(html,/Fournisseurs.*Commande &lt;test>.*4500.*Sortie.*Retrait.*100/);
});

for(const change of [false,true])test("V117.6 parallel startup after writes, profile change="+change,async()=>{
  const {ctx}=setup();
  vm.runInContext("db={}",ctx);
  for(const fn of ["renderActiveProfile","showApp","updateProfileAccessUI","updateReportsNavigation","refreshLegacyRecoveryPanel","renderSubscription","initUnitechPayUI","refreshCashInterface","refreshConnectionStatus","canCurrentProfileViewReports"])ctx[fn]=()=>{};
  const events=[];
  ctx.syncPendingOperations=async()=>{await Promise.resolve();events.push("writes")};
  let release;
  const gate=new Promise(resolve=>release=resolve);
  for(const name of ["Products","Sales","Expenses"])ctx["sync"+name+"FromCloud"]=async()=>{
    events.push(name);await gate;
    if(name==="Sales")throw Error("simulated offline");
  };
  ctx.console={...console,warn(){}};
  ctx.render=()=>events.push("render");
  ctx.loadReportSettings=()=>events.push("settings");
  const startup=ctx.startApplication();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(events,["writes","Products","Sales","Expenses"]);
  if(change)vm.runInContext('currentBusinessId="B"',ctx);
  release();await startup;
  assert.deepEqual(events.slice(4),change?[]:["render"]);
});

for(const barcode of [true,false])test("V118.1 product Enter and numeric next, barcode="+barcode,()=>{
  const {ctx}=setup();
  let focus="",saved=0,press,click;
  const fields={};
  for(const id of ["productName","productPrice","productCost","productStock","productBarcode","productSubmit"]){
    fields[id]={id,value:"1",disabled:id==="productBarcode"&&!barcode,closest:()=>null,
      reportValidity(){return id==="productBarcode"||!!this.value},focus(){focus=id},addEventListener(){}};
  }
  ctx.document.getElementById=id=>fields[id];
  const button={dataset:{advance:"productCost"},setAttribute(){},addEventListener(k,f){if(k==="click")click=f}};
  ctx.setupProductSteps({querySelectorAll:()=>[button],addEventListener(k,f){press=f},
    requestSubmit(b){assert.equal(b,fields.productSubmit);saved++}});
  const enter=(id,flags={})=>press({target:fields[id],key:"Enter",preventDefault(){},stopPropagation(){},...flags});
  enter("productName",{isComposing:true});assert.equal(focus,"");
  enter("productName");assert.equal(focus,"productPrice");
  fields.productPrice.value="";enter("productPrice");assert.equal(focus,"productPrice");
  fields.productPrice.value="250";enter("productPrice");assert.equal(focus,"productCost");
  click();assert.equal(focus,"productStock");
  enter("productStock",{repeat:true});assert.equal(saved,0);
  enter("productStock");
  if(barcode){
    assert.equal(focus,"productBarcode");enter("productBarcode");
    assert.equal(focus,"productSubmit");assert.equal(saved,0);
    fields.productBarcode.value="";enter("productBarcode");
  }
  assert.equal(saved,1);
});
