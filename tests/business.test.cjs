// Node 24. Isolated client, in-memory forms and synthetic gateway responses.
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm");
const read=p=>require("node:fs").readFileSync(p,"utf8");
function make(role="manager",plan="business"){
 const elements={},events={},prints=[];
 function node(id){return elements[id]??={id,hidden:false,disabled:false,value:"",textContent:"",dataset:{},style:{},elements:[],
   classList:{contains:()=>false,toggle(){}},replaceChildren(){this.innerHTML=""},reset(){this.value=""},closest:()=>null,
   querySelector:key=>id==="cashAudit"&&key==="div"?node("auditBody"):null,querySelectorAll:()=>[],addEventListener(k,fn){this[k]=fn}}}
 const ctx={Date,Intl,crypto,console,Event,HTMLInputElement:class {},dispatchEvent(){},confirm:()=>true,navigator:{onLine:true},setInterval(){},
  document:{readyState:"loading",getElementById:node,querySelector:()=>null,querySelectorAll:()=>[],addEventListener(k,fn){events[k]=fn}},
  addEventListener(k,fn){events[k]=fn},open:()=>({document:{open(){},write(html){prints.push(html)},close(){}},print(){}})};
 ctx.window=ctx;vm.createContext(ctx);
 const run=code=>vm.runInContext(code,ctx);
 run(read("app.js").split("/* DÉMARRAGE APRÈS CHARGEMENT DU HTML")[0]);run(read("features.js"));
 run('currentBusinessId="A";currentBusinessName="Boutique & Fils";currentSubscription={plan:"'+plan+'",status:"active",current_period_end:"2099-12-31"};db={}');
 const profile={role,id:'u'};ctx.SamaStaffSession={getActiveProfile:()=>profile,hasRole:r=>r===role,getSessionToken:()=> 'fixture'};
 ctx.getLocalRecord=async()=>null;
 ctx.recoveryTransaction=async(_,work)=>{
   const req={result:undefined};
   work(null,{get:()=>req,put(){}});
   req.onsuccess();
 };
 ctx.IDBKeyRange={bound:(lower,upper)=>({lower,upper})};
 ctx.emptyStore={getAll(){const req={result:[]};queueMicrotask(()=>req.onsuccess());return req}};
 run("db.transaction=()=>({objectStore:()=>emptyStore})");
 ctx.put=async()=>{};ctx.all=async()=>[];events.DOMContentLoaded();
 return {ctx,node,run,events,profile,prints};
}
test("Business and Premium POS access, purchases restricted to management",()=>{
 for(const plan of ["starter","business","premium"])for(const role of ["owner","manager","cashier","viewer"]){
  const {ctx}=make(role,plan);assert.equal(ctx.posAllowed(),plan!=="starter"&&role!=="viewer");
  assert.equal(ctx.purchaseAllowed(),plan!=="starter"&&["owner","manager"].includes(role));
 }
});
test("cash change, insufficient funds, exact amount and mobile payment",()=>{
 const {ctx}=make("cashier");const state=ctx.posPaymentState;
 assert.equal(state(1400,"cash","2000").change,600);assert.equal(state(1400,"cash","1300").valid,false);
 assert.equal(state(1400,"cash","").received,1400);assert.equal(state(1400,"cash","1400.5").valid,false);
 assert.equal(state(1400,"wave","2").received,null);assert.equal(state(1400,"unknown","").valid,false);
});
test("basket updates price, caps stock, removes missing item",()=>{
 const {ctx,run,node}=make("cashier");
 run('posCatalog=[{id:"p",price:250,stock:3,name:"A"},{id:"q",price:100,stock:4,name:"B"}]');
 ctx.changePos("p",2);ctx.changePos("q",3);assert.equal(ctx.posTotal(),800);
 ctx.changePos("p",4);assert.equal(ctx.posTotal(),800);
 run("posCatalog[0].price=300");ctx.changePos("p",3);assert.equal(ctx.posTotal(),1200);
 run("posCatalog=[]");ctx.changePos("q",0);assert.equal(ctx.posTotal(),900);
 node("posPayment").value="cash";node("posReceived").value="400";ctx.posChange();assert.equal(node("posSubmit").disabled,true);
});
test("receipt includes shop, tender and change, never prints rejected sales",async()=>{
 const {ctx,run,prints}=make("cashier");
 run('posTicket={business_id:"A",id:"s",date:"2026-12-12",items:[],payment:"cash",total:400,received:500,change:100}');
 ctx.getLocalRecord=async()=>({business_id:"A",sync_status:"synced"});await ctx.printLastPosTicket();
 assert.match(prints[0],/Boutique &amp; Fils/);assert.match(prints[0],/500 FCFA.*100 FCFA/);
 ctx.getLocalRecord=async()=>({business_id:"A",sync_status:"rejected"});await ctx.printLastPosTicket();assert.equal(prints.length,1);
});
test("cashier does not read another profile's expense cache",async()=>{
 const {ctx,node}=make("cashier");const reads=[];
 ctx.all=async name=>{reads.push(name);return []};
 for(const fn of ["renderSamaDashboardVisuals","loadBusinessAnalytics","renderProducts","renderSales","renderExpenses","renderAlerts","renderRecent","renderSaleProductResults","drawPos"])ctx[fn]=()=>{};
 await ctx.render();assert.ok(!reads.includes("expenses"));assert.equal(node("profit").textContent,"—");
});
test("supplier purchases reject duplicates, blank costs and unsafe totals",()=>{
 const {ctx}=make();const p={product_id:"p",quantity:"2",unit_cost:"10"};
 const submit=lines=>ctx.purchasePayload(lines,"Fournisseur","","credit");
 assert.equal(submit([p,{...p,product_id:"b"}]).lines.length,2);
 assert.throws(()=>submit([p,p]));assert.throws(()=>submit([{...p,unit_cost:""}]));
 assert.throws(()=>submit(Array.from({length:10},(_,i)=>({product_id:String(i),quantity:1000000,unit_cost:1000000000}))));
});
test("purchase retries keep the same reference and separate success from refresh failure",async()=>{
 const {ctx,run,node}=make();node("purchaseSupplier").value="S";node("purchasePayment").value="wave";
 run('purchaseRows=[{product_id:"p",quantity:2,unit_cost:4}]');
 const ids=[];let durable=false;
 ctx.saveTrade=async(entity,payload)=>{assert.equal(entity,"purchase");ids.push(payload.id);if(ids.length===1)throw Error("local write failed");durable=true;return {id:payload.id};};
 ctx.refreshConnectionStatus=async()=>{};ctx.syncPendingOperations=async()=>{};
 ctx.getLocalRecord=async()=>null;
 ctx.syncProductsFromCloud=async()=>{throw Error("offline")};
 const e={preventDefault(){}};await ctx.submitPurchase(e);assert.equal(durable,false);await ctx.submitPurchase(e);
 assert.equal(ids.length,2);assert.equal(ids[0],ids[1]);assert.equal(durable,true);assert.equal(run("purchaseRows.length"),0);
 assert.match(node("purchaseStatus").textContent,/Achat enregistré/);
});
test("purchase acknowledgment cannot clear the next profile's form",async()=>{
 const {ctx,run,node}=make();node("purchaseSupplier").value="S";node("purchasePayment").value="cash";
 run('purchaseRows=[{product_id:"p",quantity:1,unit_cost:1}]');
 ctx.saveTrade=async(_,data)=>{ctx.SamaStaffSession.getActiveProfile=()=>({role:"owner",id:"next"});node("purchaseStatus").textContent="new";return {id:data.id}};
 ctx.refreshConnectionStatus=async()=>{};
 await ctx.submitPurchase({preventDefault(){}});assert.equal(node("purchaseStatus").textContent,"new");
});
test("monthly and quarterly only for Business, PDF includes closure count and difference",async()=>{
 const {ctx,events,prints}=make();
 ctx.SamaGateway.call=async()=>["monthly","quarterly","semiannual","annual"].map(type=>({id:type,report_type:type,business_id:"A",snapshot:{cash_closures:{closures_count:23,cash_difference_total:-45}}}));
 const rows=await ctx.SamaFeatures.getPeriodicReports();assert.equal(rows.map(r=>r.id).join(","),"monthly,quarterly");
 await events.click({target:{closest:s=>s==="[data-export-periodic]"?{dataset:{exportPeriodic:"monthly"}}:null}});
 assert.match(prints[0],/Jours clôturés<\/td><td>23/);assert.match(prints[0],/Écart de caisse<\/td><td>-45 FCFA/);
});

test("viewer can see open register status without querying restricted purchase data",async()=>{
 const {ctx,node}=make("viewer");
 const calls=[];
 ctx.SamaGateway.call=async name=>{calls.push(name);return [{business_id:"A",business_date:ctx.SamaFeatures.businessDate(),status:"open",opening_amount:1000}]};
 await ctx.refreshCashInterface();
 assert.deepEqual(calls,["get_cash_registers"]);
 assert.equal(node("expectedCash").textContent,"—");
 assert.ok(node("closeCashForm").hidden && node("openCashForm").hidden);
});
test("cashier has daily reports only, without PDF or sharing",async()=>{
 const {ctx,node}=make("cashier");const calls=[];
 ctx.SamaGateway.call=async name=>{calls.push(name);return name==="get_daily_reports"?[{id:"d",business_id:"A",business_date:"2026-12-12",sales_total:300}]:[]};
 await ctx.SamaFeatures.loadReports();
 assert.deepEqual(calls,["get_daily_reports","get_cash_registers"]);
 assert.doesNotMatch(node("reportsList").innerHTML,/data-export-daily|data-share-report|data-retry-report/);
});
