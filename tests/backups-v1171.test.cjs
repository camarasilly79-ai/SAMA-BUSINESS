const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const source=fs.readFileSync("app.js","utf8");
const valid=new Function(source.slice(source.indexOf("function validShopArchive"),source.indexOf("function archivePreview"))+"return validShopArchive")();
const sections="categories products sales sale_items sale_returns expenses stock_movements cash_registers cash_movements customers suppliers stock_purchases stock_purchase_payments inventory_reports daily_reports weekly_reports business_periodic_reports commerce_records credit_receipts".split(" ");
function archive(){
 const data=Object.fromEntries(sections.map(k=>[k,[]]));
 data.sales.push({business_id:"A",id:"sale"});
 data.sale_items.push({sale_id:"sale"});
 return {format:"sama-1171",business_id:"A",id:"copy",data,counts:Object.fromEntries(sections.map(k=>[k,data[k].length]))};
}
test("archive verification enforces shop, reference and parent sale",()=>{
 const a=archive();
 assert.ok(valid(a,"A","copy"));
 assert.ok(!valid(a,"B","copy"));assert.ok(!valid(a,"A","other"));
 a.data.sale_items[0].sale_id="foreign";assert.ok(!valid(a,"A","copy"));
 a.data.sale_items[0].sale_id="sale";a.data.sales[0].business_id="B";assert.ok(!valid(a,"A","copy"));
});
test("partial and unexpected backup sections are rejected",()=>{
 for(const key of sections){
   const a=archive();delete a.data[key];assert.ok(!valid(a,"A","copy"));
 }
 const a=archive();a.counts.products=1;assert.ok(!valid(a,"A","copy"));
 a.counts.products=0;a.data.sessions=[];assert.ok(!valid(a,"A","copy"));
});
test("backup preview expires when changing profiles, shops or sessions",()=>{
 const profile={role:"owner"},ctx={profile,shop:"A",epoch:1};
 let active=profile,token="ok";
 const current=new Function("window","currentBusinessId","archiveEpoch",source.slice(source.indexOf("function archiveCurrent"),source.indexOf("function validShopArchive"))+"return archiveCurrent");
 const w={SamaStaffSession:{getActiveProfile:()=>active,getSessionToken:()=>token}};
 assert.ok(current(w,"A",1)(ctx));assert.ok(!current(w,"B",1)(ctx));assert.ok(!current(w,"A",2)(ctx));
 active={role:"owner"};assert.ok(!current(w,"A",1)(ctx));
 active=profile;token=null;assert.ok(!current(w,"A",1)(ctx));
});
