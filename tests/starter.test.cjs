// Node 24, no customer data, network or browser storage.
const test=require("node:test"), assert=require("node:assert/strict"), vm=require("node:vm");
const read=p=>require("node:fs").readFileSync(p,"utf8");
function app(role="manager",plan="starter") {
 const nodes={}, events={}, calls=[], prints=[];
 for(const key of ["reportsList","weeklyReportsList","periodicReportsList","reportDateFilter","reportStatusFilter","clearReportFilters","language","reportsMessage","reportsLatestActions","reportsLatestDescription"]) {
   nodes[key]={dataset:{},style:{},innerHTML:"",value:"",querySelector:()=>null,
     addEventListener(type,fn){this[type]=fn},replaceChildren(){this.innerHTML=""},
     insertAdjacentHTML(_,html){this.innerHTML+=html}};
 }
 const doc={readyState:"loading",getElementById:id=>nodes[id],querySelectorAll:()=>[],addEventListener(k,fn){events[k]=fn}};
 const ctx={Date,Intl,console,document:doc,navigator:{onLine:true},setInterval(){},addEventListener(k,fn){const prev=events[k];events[k]=prev?(...args)=>{prev(...args);return fn(...args)}:fn},
   open:()=>({document:{open(){},write(html){prints.push(html)},close(){}}})};
 ctx.window=ctx;vm.createContext(ctx);
 vm.runInContext(read("app.js").split("/* DÉMARRAGE APRÈS CHARGEMENT DU HTML")[0],ctx);
 // Dispatch profile changes only to the report module in this minimal DOM.
 delete events["sama:profile-changed"];
 vm.runInContext(read("features.js"),ctx);
 vm.runInContext('currentBusinessId="A";currentBusinessName="Chez A & B";currentSubscription={plan:"'+plan+'",status:"active",current_period_end:"2099-01-01"};',ctx);
 const profile={role,id:"u"};
 ctx.SamaStaffSession={getActiveProfile:()=>profile,hasRole:r=>r===role};
 ctx.getLocalRecord=async()=>null;
 ctx.recoveryTransaction=async(_,work)=>{
   const req={result:undefined};
   work(null,{get:()=>req,put(){}});
   req.onsuccess();
 };
 ctx.all=async()=>[];ctx.put=async()=>{};
 const rows={
 get_daily_reports:[{id:"d",business_id:"A",register_id:"k",business_date:"2026-12-10",sales_total:200,net_sales_total:0,email_status:"sent"},{id:"e",business_id:"A",business_date:"2026-12-11",email_status:"failed"}],
 get_cash_registers:[{id:"k",business_id:"A",opening_amount:123,opened_at:"2026-12-10T09:00Z"}],
 get_weekly_reports:[{business_id:"A",id:"w",week_start:"2026-12-07",week_end:"2026-12-13",snapshot:{totals:{closed_days:1,cash_difference:-25},cash_closures:[{date:"2026-12-10",expected:875,counted:850,difference:-25},{date:"2026-12-11",cash_expected:601,cash_counted:0,cash_difference:-601}]}}]};
 ctx.SamaGateway={call:async action=>{calls.push(action);return rows[action]||[]}};
 events.DOMContentLoaded();
 const pdf=(name,id)=>events.click({target:{closest:key=>key==="[data-export-"+name+"]"?{dataset:{["export"+name[0].toUpperCase()+name.slice(1)]:id}}:null}});
 return {ctx,events,nodes,calls,prints,pdf,rows,load:()=>ctx.SamaFeatures.loadReports()};
}
test("Starter manager sees weekly and daily reports without paid archives or owner addresses",async()=>{
 const b=app();await b.load();
 assert.ok(b.calls.includes("get_weekly_reports"));assert.ok(b.calls.includes("get_daily_reports"));
 assert.ok(!b.calls.includes("get_periodic_reports"));assert.ok(!b.calls.includes("get_weekly_recipients"));
});
test("owner and upgraded plan retain relevant access",async()=>{
 const b=app("owner");await b.load();assert.ok(b.calls.includes("get_weekly_recipients"));
 const p=app("manager","business");await p.load();assert.ok(p.calls.includes("get_periodic_reports"));
});
test("changing filters and resetting keeps the complete history",async()=>{
 const b=app();await b.load();const n=b.nodes;
 n.reportStatusFilter.value="failed";n.reportStatusFilter.change();assert.doesNotMatch(n.reportsList.innerHTML,/2026-12-10/);
 n.reportStatusFilter.value="sent";n.reportStatusFilter.change();assert.match(n.reportsList.innerHTML,/2026-12-10/);
 n.reportDateFilter.value="2026-12-11";n.reportDateFilter.change();assert.match(n.reportsList.innerHTML,/Aucun rapport pour/);
 n.clearReportFilters.click();assert.match(n.reportsList.innerHTML,/2026-12-10/);assert.match(n.reportsList.innerHTML,/2026-12-11/);
});
test("weekly print uses both closure formats, including negative and zero amounts",async()=>{
 const b=app();await b.load();await b.pdf("weekly","w");
 assert.match(b.prints[0],/875 FCFA.*850 FCFA.*-25 FCFA/);assert.match(b.prints[0],/601 FCFA.*0 FCFA.*-601 FCFA/);
});
test("daily print preserves opening amount, zero net, business name and language",async()=>{
 const b=app();await b.load();b.nodes.language.value="en";await b.pdf("daily","d");
 assert.match(b.prints[0],/Chez A &amp; B/);assert.match(b.prints[0],/Opening cash.*123 FCFA/);assert.match(b.prints[0],/Net revenue<\/td><td>0 FCFA/);
 b.nodes.language.value="wo";await b.pdf("daily","d");assert.match(b.prints[1],/Rapooru bés bi/);
});
test("provisional report cannot be printed",async()=>{
 const b=app();b.rows.get_daily_reports[0].local_pending=true;await b.load();await b.pdf("daily","d");assert.equal(b.prints.length,0);
});
test("a late weekly response cannot populate a different session",async()=>{
 const b=app();let finish;
 b.ctx.SamaGateway.call=()=>new Promise(resolve=>finish=resolve);
 const request=b.ctx.SamaFeatures.getWeeklyReports();
 b.events["sama:profile-changed"]();finish(b.rows.get_weekly_reports);
 assert.equal((await request).length,0);assert.equal(b.nodes.weeklyReportsList.innerHTML,"");
});

test("Starter blocks a stale cashier profile before requesting reports",async()=>{
 const b=app("cashier");await b.load();assert.equal(b.calls.length,0);
});
test("offline manager can read daily and weekly data without remote calls",async()=>{
 const b=app();b.ctx.navigator.onLine=false;
 b.ctx.getLocalRecord=async(store,key)=>{assert.equal(store,'app_context');const action=Object.keys(b.rows).find(a=>key==='offline-read:A:manager:u:'+a+':{}');return action?{id:key,data:b.rows[action]}:null;};
 b.ctx.all=async()=>[];
 await b.load();assert.equal(b.calls.length,0);assert.match(b.nodes.reportsList.innerHTML,/2026-12-10/);
 assert.match(b.nodes.weeklyReportsList.innerHTML,/2026-12-07/);
});
test("only a durable manager copy permits removing the provisional summary",async()=>{
 for(const [role,failed,expected] of [["owner",false,0],["manager",true,0],["manager",false,1]]){
  const b=app(role);const deleted=[];
  b.ctx.console={warn(){},error(){}};
  b.ctx.all=async()=>[{id:"daily-local:A:k",business_id:"A",report:{register_id:"k",business_id:"A",local_pending:true}}];
  b.ctx.put=async()=>{if(failed)throw Error("full")};
  b.ctx.deleteLocal=async(_,id)=>deleted.push(id);
  const result=await b.ctx.SamaFeatures.getDailyReports();
  assert.equal(result.length,2);assert.equal(deleted.length,expected);
 }
});
test("Starter promotion grants and then removes periodic reports",async()=>{
 const b=app();
 vm.runInContext('Object.assign(currentSubscription,{promo_plan:"business",promo_started_at:"2020-01-01",promo_ends_at:"2098-01-01"})',b.ctx);
 await b.load();assert.ok(b.calls.includes("get_periodic_reports"));b.calls.length=0;
 vm.runInContext('currentSubscription.promo_ends_at="2021-01-01"',b.ctx);
 await b.load();assert.ok(!b.calls.includes("get_periodic_reports"));assert.equal(b.nodes.periodicReportsList.innerHTML,"");
});
test("V116.4 only the owner can confirm a weekly retry and only for a failed report",async()=>{
 for(const role of ["owner","manager"]){
  const b=app(role);
  b.ctx.SamaStaffSession.getSessionToken=()=>"test";
  let calls=0;
  b.ctx.stub={functions:{invoke:async(endpoint,options)=>{
    assert.equal(endpoint,"generate-weekly-report");
    assert.equal(options.body.week_end,"2026-12-13");
    calls++;return {data:{success:true,email_status:"sent"}};
  }}};
  vm.runInContext("supabaseClient=stub",b.ctx);
  const row=b.rows.get_weekly_reports[0];
  row.email_status="failed";
  await b.load();
  const retry={dataset:{retryWeekly:row.id}};
  const click=()=>b.events.click({target:{closest:key=>key==="[data-retry-weekly]"?retry:null}});
  b.ctx.confirm=()=>false;await click();assert.equal(calls,0);
  b.ctx.confirm=()=>true;await click();assert.equal(calls,role==="owner"?1:0);
  row.email_status="sent";await click();assert.equal(calls,role==="owner"?1:0);
 }
});
