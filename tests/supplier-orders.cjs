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
const deliver=(id,revision,qty,product="x")=>save("purchase",{id,supplier:"S",payment:"wave",lines:[{product_id:product,quantity:qty,unit_cost:100}]},profile,"A",{id:"o",revision});
(async()=>{
 await deliver("p1",0,2);
 assert.equal(records.products.x.stock,3);assert.equal(records.app_context.o.closed,false);
 assert.equal(records.app_context.o.lines[0].received,2);assert.equal(records.sync_queue.p1.amount,200);
 await assert.rejects(deliver("p1",1,2));await assert.rejects(deliver("p2",0,2));await assert.rejects(deliver("p2",1,5));
 await assert.rejects(deliver("p2",1,1,"absent"));
 records.app_context.o.business_id="B";await assert.rejects(deliver("p2",1,1));records.app_context.o.business_id="A";
 assert.equal(records.products.x.stock,3);assert.equal(Object.keys(records.sync_queue).length,1);
 await deliver("p2",1,4);assert.equal(records.app_context.o.closed,true);assert.equal(records.products.x.stock,7);
 await assert.rejects(deliver("p3",2,1));assert.equal(records.app_context.o.receipts.length,2);
 const mobile=read("mobile-tools.js"),items=Array.from({length:23},()=>({classList:{contains:()=>true,toggle(k,on){this.skip=on}}}));
 const pager={firstElementChild:{},lastElementChild:{},querySelector:()=>({})},context={pager,key:"catalog",page:0};
 const paginate=vm.runInNewContext(mobile.slice(mobile.indexOf("function paginate("),mobile.indexOf("function size("))+";paginate",{context,$:()=>({children:items,clientHeight:400})});
 for(const [i,n] of [10,10,3].entries()){context.page=i;paginate();assert.equal(items.filter(x=>!x.classList.skip).length,n)}
 items.forEach((x,i)=>x.hidden=i>=4);paginate(true);assert.equal(context.page,0);assert.ok(pager.hidden);
 assert.ok(read("commerce.js").includes('papers.append(paperLabel,$("posLastTicket"),docs)'));
 assert.ok(read("index.html").includes('<details class="panel" id="posHistoryPanel">'));
 console.log("PASS partial and full receipts, duplicate, isolation, rollback, 10/10/3 pagination, search and grouped sales tools");
})().catch(e=>{console.error(e);process.exitCode=1});
