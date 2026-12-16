const vm=require("node:vm"),assert=require("node:assert/strict"),src=require("node:fs").readFileSync("app.js","utf8");
const slice=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));
const memory=new Map(),localStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
let online=false,rev="one",writes=0,queue=[],lost=false;
const item={id:"p",name:"Mil",business_id:"A",stock:4,cost:20,price:40,updated_at:"one"};
function boot(id="owner",shop="A"){
 const fields={},profile={id,role:"owner"};
 const context={currentUser:{id:"account"},currentBusinessId:shop,localStorage,canViewBusinessAnalytics:()=>true,offlineCopy:f=>f,formatMoney:String,escapeHTML:String,
 $:id=>fields[id]??={value:"",closest:()=>({})},document:{querySelector:()=>null},confirm:()=>true,all:async k=>k==="products"?[item]:queue,
 syncProductsFromCloud:async()=>{},render:async()=>{},
 window:{samaOnline:()=>online,SamaStaffSession:{getActiveProfile:()=>profile,getSessionToken:()=>online?"token":null},
 SamaGateway:{call:async(action,payload)=>{
 assert.ok(online);
 const products=[{...item,stock_quantity:4,updated_at:rev}];
 if(action==="get_products")return products;
 if(action==="get_inventory_overview")return {products};
 assert.equal(action,"submit_inventory_count");writes++;
 assert.equal(payload.lines[0].counted,0);assert.equal(payload.lines[0].cause,"damage");assert.equal(payload.reason,"stock du soir");
 if(lost)throw Error("timeout");
 return {report_id:"report"};
 }}}};
 const run=code=>vm.runInNewContext(code,context);
 run(slice("let inventoryReportRequest","function refreshReportArchiveAccess")+slice("let inventoryRequest=","let transferVersion="));
 return run;
}
(async()=>{
 let run=boot();await run("loadAdvancedInventory()");
 const save='inventoryDraft.set("p","0");inventoryCauses.set("p","damage");$("inventoryReason").value="stock du soir";storeCount()';
 assert.ok(run(save));
 for(const peer of [boot("other"),boot("owner","B")]){
  await peer("loadAdvancedInventory()");assert.equal(peer("inventoryDraft.size"),0);
 }
 run=boot();await run("loadAdvancedInventory()");assert.equal(run("inventoryDraft.get('p')"),"0");
 online=true;await run("resumeCount()");assert.equal(writes,0);
 online=false;await run("submitAdvancedInventory()");assert.equal(run("inventoryData.mode"),"queued");
 online=true;queue=[{business_id:"A",entity:"sale"}];run=boot();await run("resumeCount()");assert.equal(writes,0);
 queue=[];rev="two";await run("resumeCount()");assert.equal(writes,0);assert.equal(run("inventoryData.mode"),"draft");
 assert.equal(run("countDraft()[0].expected_updated_at"),"one");
 online=false;rev="one";await run("submitAdvancedInventory()");online=true;
 run=boot();await run("resumeCount()");assert.equal(writes,1);assert.equal(memory.size,0);
 online=false;run(save);await run("submitAdvancedInventory()");online=true;lost=true;
 await run("resumeCount()");await boot()("resumeCount()");assert.equal(writes,2);
 assert.equal(JSON.parse([...memory.values()][0]).mode,"sending");
 console.log("PASS restart, isolation, offline approval, queue, stale stock, upload and lost response");
})().catch(e=>{console.error(e);process.exitCode=1});
