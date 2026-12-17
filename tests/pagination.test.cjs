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
    if(h.table==="sales")assert.match(h.fields,/sale_returns\(id,sale_item_id,/);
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
