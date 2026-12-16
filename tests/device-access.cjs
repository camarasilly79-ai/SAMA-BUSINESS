// Node 24. Use an in-memory Supabase double, never a live account.
const vm=require('node:vm'),assert=require('node:assert/strict'),fs=require('node:fs')
const read=p=>fs.readFileSync(p,'utf8')
const source=read("supabase/functions/manage-business-staff/index.ts").replace(/^import .*$/gm,"")
const here=crypto.randomUUID(),remote=crypto.randomUUID(),owner="o",token="t".repeat(43)
let handler,authenticated=true,loggedOut=0
const devices=[{device_id:here,business_id:"A"},{device_id:remote,business_id:"A"},{device_id:remote,business_id:"B"}]
const admin={
 auth:{getUser:async()=>({data:{user:{id:owner}}})},rpc:async()=>({data:{plan:"starter"}}),
 from(table){
  const filters={}
  let patch
  return {
   select(){return this},eq(k,v){filters[k]=v;return this},gt(){return this},is(k,v){filters[k]=v;return this},
   update(data){patch=data;return this},
   upsert(data,opts){assert(opts.ignoreDuplicates);assert(!("revoked_at" in data));return {}},
   async maybeSingle(){
    if(table==="business_members")return {data:{role:"owner"}}
    if(table==="business_owner_pin_credentials")return {data:{pin_hash:await env.hashPin("1234")}}
    if(table==="business_staff_sessions"){
     assert.equal(filters.role,"owner");assert.equal(filters.owner_user_id,owner)
     assert.equal(filters.business_id,"A");assert.equal(filters.revoked_at,null)
     return {data:authenticated?{id:"session",device_id:here}:null}
    }
    assert.equal(table,"business_devices")
    const row=devices.find(d=>Object.entries(filters).every(([k,v])=>(d[k]??null)===v))
    if(row&&patch)Object.assign(row,patch)
    return {data:row}
   }
  }
 }
}
const env=vm.createContext({crypto,TextEncoder,Request,Response,console,createClient:()=>admin,
 Deno:{serve:f=>handler=f,env:{get:()=>"fixture"}}})
vm.runInContext(require("node:module").stripTypeScriptTypes(source),env)
async function send(action,device_id=remote,options={}){
 const response=await handler(new Request("https://fixture.invalid",{method:"POST",headers:{Authorization:"Bearer test"},body:JSON.stringify({business_id:"A",owner_session:token,device_id,action,...options})}))
 return [response.status,await response.json()]
}
const app=read("app.js")
const keys=["pin102:o:A:d:owner","pin102:o:A:d:staff","pin102:o:B:d:staff","pin102:o:A:other:staff","outbox:A:1"]
const db={transaction(store){
 assert.equal(store,"app_context")
 const tx={objectStore:()=>({delete:([a,b])=>{
  for(let i=keys.length-1;i>=0;i--)if(keys[i]>=a&&keys[i]<=b)keys.splice(i,1)
  queueMicrotask(()=>tx.oncomplete())
 }})}
 return tx
}}
const context=vm.createContext({db,currentBusinessId:"A",currentUser:{id:"o"},document:{hidden:false},navigator:{onLine:true},
 IDBKeyRange:{bound:(a,b)=>[a,b]},showProfileSelection:async()=>{},offlineCopy:f=>f,setMessage(){},
 window:{SamaStaffSession:{getDeviceId:()=>"d",getActiveProfile:()=>loggedOut?null:{role:"cashier"},logoutProfile:()=>loggedOut++},SamaStaff:{}}})
vm.runInContext(app.slice(app.indexOf("function eraseDeviceGrants"),app.indexOf('window.addEventListener("online",checkRemoteDevice')),context)
;(async()=>{
 authenticated=false
 for(const action of ["list_devices","revoke_device","restore_device"])assert.equal((await send(action))[0],403)
 authenticated=true
 assert.equal((await send("revoke_device",here.toUpperCase()))[0],403)
 assert.equal((await send("revoke_device",crypto.randomUUID()))[0],404)
 assert.equal((await send("revoke_device"))[0],200)
 assert(devices[1].revoked_at);assert(!devices[0].revoked_at&&!devices[2].revoked_at)
 assert.equal((await send("verify_pin",remote,{identity:"owner",pin:"1234"}))[1].code,"DEVICE_BLOCKED")
 assert.equal((await send("device_status"))[1].blocked,true)
 const staff=context.window.SamaStaff
 staff.deviceStatus=async()=>{throw Error("offline")}
 await context.checkRemoteDevice();assert.equal(loggedOut,0)
 staff.deviceStatus=async()=>{context.currentBusinessId="B";return {blocked:true,success:true}}
 await context.checkRemoteDevice();assert.equal(loggedOut,0)
 context.currentBusinessId="A"
 staff.deviceStatus=async()=>(await send("device_status"))[1]
 await context.checkRemoteDevice()
 assert.equal(loggedOut,1)
 assert.deepEqual(keys,["pin102:o:B:d:staff","pin102:o:A:other:staff","outbox:A:1"])
 assert.equal((await send("restore_device"))[0],200)
 assert.equal((await send("device_status"))[1].blocked,false)
 console.log("PASS owner session, self-block, isolation, PIN refusal, network failure, grant cleanup, restore")
})()
