const vm=require("node:vm"),assert=require("node:assert/strict"),src=require("node:fs").readFileSync("app.js","utf8");
const slice=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));
let calls=0,profile="owner",queue=[],pdf="",fields={};
const memory=new Map();const context={currentUser:{id:"account"},localStorage:{getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)},currentBusinessId:"A",canViewBusinessAnalytics:()=>true,offlineCopy:f=>f,formatMoney:String,escapeHTML:String,
 $:id=>fields[id]??={value:"audit"},confirm:()=>true,all:async()=>queue,
 window:{samaOnline:()=>true,SamaStaffSession:{getSessionToken:()=>"token",getActiveProfile:()=>({id:profile})},
 SamaGateway:{call:async(action,{lines})=>{calls++;assert.equal(action,"submit_inventory_count");assert.equal(lines[0].cause,"damage");throw Error("stale")}},
 open:()=>({print(){},focus(){},document:{open(){},write(t){pdf=t},close(){}}})}};
const run=code=>vm.runInNewContext(code,context);
run(slice("let inventoryReportRequest","function refreshReportArchiveAccess")+slice("let inventoryRequest=","let transferVersion=")+`
inventoryData={key:countKey(),saved:null,businessId:"A",profileId:"owner",products:[{id:"a",updated_at:"today",stock_quantity:3,purchase_cost:20},{id:"b",updated_at:"today",stock_quantity:1}]};
inventoryDraft.set("a","0");inventoryDraft.set("b","2");inventoryCauses.set("a","damage");`);
assert.match(run("countRecap(countDraft())"),/Casse · 3 unités · 60.*\nExcédent.*\nTotal partiel/);
assert.equal(run("countCause({delta:0})"),"matched");
for(const cause of ["loss","damage","expired",null]){
 context.cause=cause;
 run('exportInventoryReport({snapshot:{lines:[{cause,delta:-1,unit_cost:20,value_delta:-20}]}})');
 assert.ok(pdf.includes(run('countLabel(cause||"variance")')));
}
(async()=>{
 queue=[{entity:"sale",business_id:"A",status:"blocked"}];
 await run("submitAdvancedInventory()");assert.equal(calls,0);
 queue=[];const pending=run("submitAdvancedInventory()");profile="other";await pending;assert.equal(calls,0);
 profile="owner";await run("Promise.all([submitAdvancedInventory(),submitAdvancedInventory()])");
 assert.equal(calls,1);assert.equal(fields.inventoryStatus.textContent,"stale");assert.equal(run("inventoryDraft.size"),2);
 console.log("PASS inventory causes, totals, PDF, pending sync, profile switch, duplicate click, conflict");
})().catch(e=>{console.error(e);process.exitCode=1});
