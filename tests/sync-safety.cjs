// Node 24. Exercise application functions in two isolated JS contexts sharing a
// transactional IndexedDB stand-in and the runtime's Web Locks implementation.
const assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
const source=fs.readFileSync("app.js","utf8");
function section(a,b){const i=source.indexOf(a),j=source.indexOf(b,i+1);assert(i>=0&&j>i);return source.slice(i,j)}
const script=section("function savePending","function belongsToCurrentBusiness")+
 section("function deferredReport","async function postponeReport")+
 section("function recoveryTransaction","async function showSyncRecovery");
let data=Object.fromEntries(["app_context","sync_queue","sales","expenses"].map(k=>[k,new Map()]));
let commits=Promise.resolve(),failCommit=false;
const db={transaction(names){
 const ops=[];let stopped=false;
 function request(fn){const r={};ops.push(snapshot=>{r.result=structuredClone(fn(snapshot));r.onsuccess?.()});return r}
 const tx={abort(){stopped=true},objectStore(name){
  assert(names.includes(name));
  return {get:k=>request(s=>s[name].get(k)),getAll:range=>request(s=>[...s[name].values()].filter(r=>!range||r.id>=range[0]&&r.id<=range[1])),
   add:r=>request(s=>{assert(!s[name].has(r.id));s[name].set(r.id,structuredClone(r))}),
   put:r=>request(s=>{s[name].set(r.id,structuredClone(r))}),delete:k=>request(s=>s[name].delete(k))};
 }};
 commits=commits.then(()=>{
  const snapshot=structuredClone(data);
  for(const fn of ops){if(stopped)break;fn(snapshot)}
  if(stopped||failCommit){failCommit=false;tx.onabort();return}
  data=snapshot;tx.oncomplete();
 });
 return tx;
}};
let calls=0,wrong=false;
const profile={role:"owner",id:"owner"};
function tab(locks=true){
 const window=new EventTarget();
 window.samaOnline=()=>true;
 window.SamaStaffSession={getActiveProfile:()=>profile,getSessionToken:()=>"mock"};
 window.SamaGateway={call:async(_,p)=>{calls++;await new Promise(r=>setTimeout(r,5));return {expense_id:wrong?"wrong":p.expense_id}}};
 const ctx=vm.createContext({window,db,navigator:locks?navigator:{},currentBusinessId:"A",
  console:{warn(){},error:e=>{throw e}},IDBKeyRange:{bound:(a,b)=>[a,b]},uuid:()=>crypto.randomUUID(),setInterval,clearInterval,
  all:async name=>[...data[name].values()],refreshConnectionStatus:async()=>{},getHttpStatus:()=>0,isPermanentSyncFailure:()=>false});
 vm.runInContext(script,ctx);return ctx;
}
(async()=>{
 const a=tab(),op={id:"q",entity:"expense",action:"create_expense_idempotent",business_id:"A",payload:{expense_id:"e"},status:"pending",attempts:0};
 const insert=()=>a.recoveryTransaction(["expenses"],tx=>{
  tx.objectStore("expenses").put({id:"e",business_id:"A",sync_status:"pending"});
  a.savePending(tx,op);
 });
 failCommit=true;await assert.rejects(insert());assert.equal(data.expenses.size+data.sync_queue.size+data.app_context.size,0);
 await insert();data.sync_queue.clear();
 await a.restorePending("B");assert.equal(data.sync_queue.size,0);
 const b=tab();await b.restorePending("A");assert.equal(data.sync_queue.size,1);
 wrong=true;await a.syncPendingOperations();
 assert.equal(data.sync_queue.get("q").attempts,1);assert.equal(data.expenses.get("e").sync_status,"pending");
 wrong=false;
 await Promise.all([a.syncPendingOperations(true),b.syncPendingOperations(true)]);
 assert.equal(calls,2);assert.equal(data.expenses.get("e").sync_status,"synced");
 await b.reschedulePending(op,{attempts:2});await b.restorePending("A");assert.equal(data.sync_queue.size,0);
 await insert();await Promise.all([tab(false).syncPendingOperations(),tab(false).syncPendingOperations()]);
 assert.equal(calls,3);
 const day="2026-12-15",cash={...op,id:"open",business_date:day,entity:"cash",action:"open_register_offline",payload:{register_id:"reg"}};
 const reg={id:"reg",business_id:"A",business_date:day,status:"open"},key="cash-local:A:"+day,cache="offline-read:A:owner:owner:get_cash_registers:{}";
 await a.recoveryTransaction([],(tx,ctx)=>{ctx.put({id:key,register:reg});a.savePending(tx,cash)});
 await assert.rejects(b.acknowledgeOperation(cash,{...reg,business_id:"B"},profile));
 assert(data.app_context.has(key)&&data.sync_queue.has("open"));
 await b.acknowledgeOperation(cash,reg,profile);
 assert.equal(data.app_context.get(cache).data[0].status,"open");
 assert(!data.app_context.has(key));
 const close={...cash,id:"close",action:"close_register_offline"};
 await a.recoveryTransaction([],tx=>a.savePending(tx,close));
 await b.acknowledgeOperation(close,{...reg,id:"report",register_id:"reg"},profile);
 assert.equal(data.app_context.get(cache).data[0].status,"closed");
 assert(data.sync_queue.has("report-send:report"));
 const blocked={...op,id:"conflict",status:"blocked"};
 data.sync_queue.set(blocked.id,blocked);await a.restorePending("A",true);data.sync_queue.delete(blocked.id);
 await b.restorePending("A");assert.equal(data.sync_queue.get(blocked.id).status,"blocked");
 console.log("PASS rollback, restart, wrong confirmation, two tabs, fallback lease, register cache, report and blocked recovery");
})().catch(e=>{console.error(e);process.exitCode=1});
