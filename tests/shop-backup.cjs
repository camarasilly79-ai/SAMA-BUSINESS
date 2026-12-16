// Node 24, no external network or customer data.
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm")
const app=fs.readFileSync("app.js","utf8")
const gw=fs.readFileSync("supabase/functions/sama-data-gateway/index.ts","utf8")
const slice=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);assert(i>=0&&j>i);return s.slice(i,j)}
const page=vm.runInNewContext('(async(body,admin,businessId)=>{let result;const session={owner_user_id:"user"},role="owner",json=(value,status=200)=>({value,status});'+
 slice(gw,'} else if (action === "get_products") {','} else if (action === "get_categories") {').split('{').slice(1).join('{')+'return json({success:true,data:result})})')
const products=Array.from({length:751},(_,id)=>({id:String(id),business_id:"A",is_active:true}))
const offsets=[]
const admin={from(name){assert.equal(name,'products');return this},select(){return this},
 eq(k,v){assert.equal(v,k==="business_id"?"A":true);return this},order(){return this},
 range(a,b){offsets.push(a);return {data:products.slice(a,b+1),count:products.length}}}
let actor={role:"owner"},mode="",ops=[],steps=0,online=true,book=true
const elements={},$=id=>elements[id]??={addEventListener(){}}
const session={getActiveProfile:()=>actor,getSessionToken:()=>"test"}
const ctx=vm.createContext({window:{SamaStaffSession:session,addEventListener(){},samaOnline:()=>online,samaOwnerBookSync:async()=>book},
 SUPABASE_URL:"https://fixture.invalid",SUPABASE_KEY:"fixture",recordReachability(){},navigator:{onLine:true},
 currentBusinessId:"A",currentBusinessName:"shop",$,offlineCopy:f=>f,restorePending:async()=>{},all:async()=>ops,
 getLocalRecord:async()=>({version:1}),syncPendingOperations:async()=>{},render:async()=>{},
 syncProductsFromCloud:async()=>{steps++;return true},syncSalesFromCloud:async()=>true,syncExpensesFromCloud:async()=>true,
 verifyConnection:async()=>online,samaOnline:()=>online,
 fetch:async(_,options)=>{
  const body=JSON.parse(options.body),r=await page(body,admin,"A")
  if(body.page_offset===250){
   if(mode==="switch")ctx.currentBusinessId="B"
   if(mode==="lost")throw Error("offline")
   if(mode==="duplicate")r.value.data[0]=products[0]
   if(mode==="other")r.value.data[0]={id:"x",business_id:"B"}
   if(mode==="total")r.value.page.total++
  }
  return {ok:true,json:async()=>r.value}
 }})
vm.runInContext(slice(app,'window.SamaGateway = (function () {','  return {\n    call: call,')+'return {call}})();'+slice(app,'let backupEpoch=0;','function setupSettingsNavigation()'),ctx)
;(async()=>{
 assert.equal((await page({},admin,"A")).value.data.length,500)
 assert.equal((await page({page_offset:-1},admin,"A")).status,400)
 offsets.length=0
 const run=()=>ctx.window.SamaGateway.call("get_products")
 assert.equal((await run()).length,751)
 assert.deepEqual(offsets,[0,250,500,750])
 for(mode of ["lost","other","duplicate","total","switch"])await assert.rejects(run)
 ctx.currentBusinessId="A"
 const check=()=>ctx.checkShopBackup(true),status=()=>$("backupState").textContent
 actor={role:"manager"};await check();assert.equal(steps,0)
 actor={role:"owner"};online=false;await check();assert.equal(steps,0)
 online=true;ops=[{business_id:"A",status:"blocked"}];await check()
 assert.equal(steps,0);assert.equal($("backupReview").hidden,false)
 ops=[{business_id:"B",status:"blocked"}];book=false;await check();assert.match(status(),/incomplète/)
 book=true;await check();assert.match(status(),/synchronisés/)
 ctx.syncSalesFromCloud=async()=>{ctx.currentBusinessId="B";return true}
 await check();assert.equal(status(),"");assert.equal($("backupShop").textContent,"")
 console.log("PASS owner backup, 751 products, legacy client, network interruption, isolation, queue and conflicts")
})()
