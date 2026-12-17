const assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
const read=f=>fs.readFileSync(f,"utf8"),src=read("app.js");
const section=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));
const profile={id:"manager",role:"manager"};
let records={products:{x:{id:"x",business_id:"A",stock:1,cost:50}},app_context:{o:{id:"o",supplier:"S",business_id:"A",kind:"supplier-order",revision:0,lines:[{product_id:"x",quantity:6,received:0,unit_cost:100}],receipts:[]}},sync_queue:{}};
// Execute saveTrade against isolated stores. Commit only after all queued reads succeed.
const db={transaction(){
 const data=structuredClone(records),ops=[];
 const tx={abort(){tx.failed=true},objectStore(name){return {
  put(value){data[name][value.id]=structuredClone(value)},
  get(id){const req={};ops.push(()=>{req.result=structuredClone(data[name][id]);req.onsuccess()});return req}
 }}};
 queueMicrotask(()=>{while(ops.length&&!tx.failed)ops.shift()();if(tx.failed)return tx.onabort();records=data;tx.oncomplete()});
 return tx;
}};
const context={db,offlineCopy:f=>f,window:{SamaStaffSession:{getActiveProfile:()=>profile}},currentBusinessId:"A",getDakarDateKey:()=>"2026-12-16",currentSubscription:{},subscriptionAllowsNewWrites:()=>true,purchaseAllowed:()=>true};
const save=vm.runInNewContext(section("function savePending(","function belongsToCurrentBusiness")+section("async function saveTrade(","async function refreshTradeStatus")+section("function receiveOrder(","let orderEpoch")+";saveTrade",context);
(async()=>{
 const reg={id:"r",business_id:"A",business_date:"2026-12-16",opened_at:"2020-01-01",status:"open",local_new:true};
 context.canOperateRegister=role=>role==="manager";
 context.window.SamaFeatures={getTodayRegister:async()=>reg};
 records.sales={s:{id:"s",business_id:"A",status:"completed",payment:"cash",items:[{id:"i",productId:"x",quantity:2,unitPrice:100}]}};
 const cancel=id=>save("return",{return_id:id,sale_id:"s",sale_item_id:"i",quantity:2,restock:true,refund_method:"cash",reason:"Erreur de vente"},profile,"A");
 reg.status="closed";await assert.rejects(cancel("1"));reg.status="open";
 profile.role="viewer";await assert.rejects(cancel("1"));profile.role="manager";
 records.sales.s.payment="credit";await assert.rejects(cancel("1"));records.sales.s.payment="cash";
 await cancel("1");await assert.rejects(cancel("1"));await assert.rejects(cancel("2"));
 assert.equal(records.products.x.stock,3);assert.equal(records.sales.s.returnedAmount,200);
 assert.equal(Object.keys(records.sync_queue).length,1);
 const commerce=read("commerce.js");
 const ctx={currentBusinessId:"A",posTicket:{id:"gone"},manage:()=>true,getLocalRecord:async()=>null,
 all:async()=>[{id:"other",business_id:"B"}, {id:"bad",business_id:"A",sync_status:"rejected"},{id:"ok",business_id:"A"}],
 tr:v=>v,fail:v=>{throw Error(v)}};
 const last=vm.runInNewContext(commerce.slice(commerce.indexOf("async function lastSale"),commerce.indexOf("async function action(type"))+";lastSale",ctx);
 assert.equal((await last()).id,"ok");await assert.rejects(last("gone"));ctx.manage=()=>false;await assert.rejects(last());
 let played=0;
 const script=read("sale-receipt.js");
 vm.runInNewContext(script.slice(script.indexOf("  let audio"),script.indexOf("  let current"))+
 'audio=mock;chime("s");chime("s");enabled=false;chime("b");',{document:{addEventListener(){}},mock:{state:"running",createOscillator:()=>({frequency:{setValueAtTime(){}},connect(){},start(){played++},stop(){}}),createGain:()=>({gain:{exponentialRampToValueAtTime(){}},connect(){}})}});
 assert.equal(played,1);
 console.log("PASS receipt fallback, scope, sound, return ledger, stock, duplicates and permissions");
})().catch(e=>{console.error(e);process.exitCode=1});
