// Run from project root with Node 24. No network or real sessions.
const fs=require("node:fs"),vm=require("node:vm"),assert=require("node:assert/strict")
const read=p=>fs.readFileSync(p,"utf8")
const app=read("app.js"),features=read("features.js"),gateway=read("supabase/functions/sama-data-gateway/index.ts")
function fn(name,src=app){
 const i=src.indexOf("function "+name+"(")
 assert(i>=0,name)
 let level=0
 for(let j=src.indexOf("{",i);j<src.length;j++){
  if(src[j]==="{") level++
  if(src[j]==="}"&&!--level)return src.slice(i,j+1)
 }
 throw Error(name)
}
let profile
const ctx=vm.createContext({currentBusinessId:"shop",outletDirectory:[{},{}],window:{SamaStaffSession:{getActiveProfile:()=>profile}}})
vm.runInContext(["getEffectiveSubscriptionPlan","isStarterSubscription","subscriptionAllowsNewWrites","canOperateRegister","canCurrentProfileViewReports","posAllowed","canViewBusinessAnalytics","transferAllowed","groupAllowed","quickShopAllowed"].map(n=>fn(n)).join("\n")+"\n"+fn("periodicAllowed",features),ctx)
function block(a,b){
 const i=gateway.indexOf(a),j=gateway.indexOf(b,i)
 assert(i>=0&&j>i)
 return gateway.slice(i,j)
}
const gate=vm.runInNewContext('(async(role,effectivePlan,action,admin)=>{const json=(_,status)=>status,session={id:"fixture"},planEntitlement={allowed:true};'+
 block('const allowedActions','Deno.serve')+'if(!allowedActions.has(action))return 403;'+
 block('if (effectivePlan === "starter"','await admin.from("business_staff_sessions").update({ last_seen_at')+'return 200})')
const mock={from:()=>({update:()=>({eq:()=>null})})}
;(async()=>{
let count=0
for(const plan of ["starter","business","premium"])for(const role of ["owner","manager","cashier","viewer","unknown"]){
 profile={role}
 ctx.currentSubscription={plan,status:"active",current_period_end:"2099-01-01"}
 const lead=["owner","manager"].includes(role),advanced=plan!=="starter",sell=lead||role==="cashier"&&advanced
 const readDaily=sell||role==="viewer"&&advanced,owner=role==="owner"
 const rules={create_sale_idempotent:sell,open_register:sell,close_register:sell,process_sale_return:sell,create_cart_sale:sell&&advanced,get_daily_reports:readDaily,get_weekly_reports:lead,create_expense:lead,update_product:lead,submit_purchase:lead&&advanced,get_team_activity:owner&&advanced,get_business_dashboard:lead&&advanced,save_report_settings:owner}
 for(const [action,allowed] of Object.entries(rules)){
  assert.equal(await gate(role,plan,action,mock),allowed?200:403,[plan,role,action].join("/"));count++
 }
 assert.equal(ctx.canOperateRegister(role),sell)
 assert.equal(ctx.canCurrentProfileViewReports(),readDaily)
 assert.equal(ctx.posAllowed(),sell&&advanced)
 assert.equal(ctx.canViewBusinessAnalytics(),lead&&advanced)
 for(const check of ["quickShopAllowed","transferAllowed","groupAllowed"])assert.equal(ctx[check](),owner&&plan==="premium",check)
 for(const type of ["monthly","quarterly","semiannual","annual"])assert.equal(ctx.periodicAllowed(type),plan==="premium"||advanced&&["monthly","quarterly"].includes(type))
 ctx.currentSubscription.current_period_end="2001-01-01"
 assert(!ctx.posAllowed()&&!ctx.canViewBusinessAnalytics()&&!ctx.transferAllowed())
}
profile={role:"cashier"}
ctx.currentSubscription={status:"active",plan:"starter",current_period_end:"2099-01-01",promo_plan:"business",promo_started_at:"2020-01-01",promo_ends_at:"2098-01-01"}
assert(ctx.posAllowed())
ctx.currentSubscription.promo_ends_at="2021-01-01"
assert(!ctx.posAllowed()&&!ctx.canOperateRegister(profile.role))
const product={business_id:"shop",id:"item",stock:2,price:500,name:"Test"}
let writes=0,aborts=0,message=""
ctx.window.SamaGateway={}
Object.assign(ctx,{
 $:key=>({value:({saleProduct:"item",saleQty:1,salePayment:"cash"})[key]}),
 all:async()=>[product],uuid:()=>"fixture",setMessage:(_,m)=>message=m,
 offlineCopy:f=>f,console:{error(){}},db:{transaction(){
  const req={result:product}
  const tx={objectStore:()=>({get:()=>req,put:()=>writes++}),abort(){aborts++;tx.onabort()}}
  queueMicrotask(()=>{ctx.currentSubscription.promo_ends_at="2021-01-01";req.onsuccess()})
  return tx
 }}
})
vm.runInContext(fn("requireCurrentSubscriptionWrite")+"\nasync "+fn("addSale"),ctx)
ctx.currentSubscription.promo_ends_at="2098-01-01"
await ctx.addSale({preventDefault(){}})
assert.equal(aborts,1);assert.equal(writes,0);assert.match(message,/Accès modifié/)
await ctx.addSale({preventDefault(){}})
assert.equal(aborts,1);assert.equal(writes,0);assert.match(message,/profil/)
console.log("PASS",count,"gateway decisions, UI roles, plans, expiry and promotion")
})()
