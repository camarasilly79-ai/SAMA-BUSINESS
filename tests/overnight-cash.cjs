const assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
const source=fs.readFileSync("features.js","utf8");
function part(a,b){const i=source.indexOf(a),j=source.indexOf(b,i+1);assert(i>=0&&j>i);return source.slice(i,j)}
const today="2026-12-16", previous="2026-12-15";
const shift={id:"1",business_id:"a",business_date:previous,opened_at:previous+"T08:00:00Z",opening_amount:500,status:"open"};
let online=true,local=[],remote=[shift],report;
const sales=[["15T07:59",900],["15T23:59",200],["16T00:00",300],["16T01:30",400],["16T02:00",800],["16T08:01",100]].map(([t,total])=>({date:"2026-12-"+t+":00Z",total,payment:"cash",total_amount:total,payment_method:"cash"}));
const between=(rows,f)=>rows.filter(x=>Date.parse(x.date)>=Date.parse(f.from)&&Date.parse(x.date)<Date.parse(f.to));
const ctx=vm.createContext({
 Date:class extends Date{static now(){return Date.parse(today+"T02:00:00Z")}constructor(...args){super(...(args.length?args:[Date.parse(today+"T02:00:00Z")]))}},
 getBusinessId:()=>"a",businessDate:()=>today,reportContext:()=>()=>true,readCachedBusinessData:async()=>remote,
 db:{transaction:()=>({objectStore:()=>({getAll:()=>{const r={result:local.map(register=>({register}))};queueMicrotask(()=>r.onsuccess());return r}})})},
 IDBKeyRange:{bound:()=>null},supabaseClient:{rpc:async()=>({data:{}})},window:{SamaStaffSession:{getSessionToken:()=>"test"},samaOnline:()=>online,SamaGateway:{call:async(action,f)=>{
 assert(Date.parse(f.to)-Date.parse(f.from)<=86400000);
 return action==="get_sales"?between(sales,f):action==="get_cash_purchase_total"?{total:0}:[]}}},
 all:async k=>k==="sales"?sales:[],put:async()=>{},number:v=>Number(v)||0,PAYMENT_METHODS:["cash","other"],
 getLocalRecord:async()=>null,cashOperator:()=>{},subscriptionAllowsNewWrites:()=>true,currentSubscription:{},uuid:()=>"2",
 saveCashOperation:async(r,a,p,provisional)=>{local.push(r);if(provisional)report=provisional}
});
vm.runInContext('let currentRegister;\n'+part("function getPeriod(","function isSunday")+part("function selectCashRegister","async function getCashTotals")+part("async function getCashTotals","/* TOTAUX PAR MOYEN")+part("async function openRegister","/* ACTUALISATION")+part("async function closeRegister(","  const stillCurrent = reportContext();")+"}",ctx);
(async()=>{
 assert.equal((await ctx.getTodayRegister()).id,"1");
 await assert.rejects(ctx.openRegister(100),/Clôturez/);
 const totals=await ctx.getCashTotals({...shift,closed_at:today+"T02:00:00Z"});
 assert.equal(totals.expectedAmount,1400);
 assert.equal(totals.salesCount,3);
 assert.equal((await ctx.getCashTotals({...shift,opened_at:"2026-12-13T23:59:00Z",closed_at:today+"T02:00:00Z"})).salesTotal,1800);
 online=false;local=[{...shift,local_new:true,local_pending:true},{...shift,id:"x",business_id:"b"}];
 await ctx.closeRegister("1",1400);
 assert.equal(report.business_date,previous);assert.equal(report.cash_difference,0);
 assert.equal(await ctx.getTodayRegister(),null);
 assert.equal((await ctx.openRegister(100)).business_date,today);
 assert.equal((await ctx.getTodayRegister()).id,"2");
 assert.equal((await ctx.getCashTotals({...shift,opened_at:today+"T08:00:00Z",closed_at:today+"T09:00:00Z",local_new:true})).salesTotal,100);
 console.log("PASS overnight, midnight, >48h, isolation, offline closing and next opening");
})().catch(e=>{console.error(e);process.exitCode=1});
