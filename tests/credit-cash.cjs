// Run from the repository root with node tests/credit-cash.cjs
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
function part(path,a,b){
 const s=fs.readFileSync(path,"utf8"),i=s.indexOf(a),j=s.indexOf(b,i+1);
 assert(i>=0&&j>i);return s.slice(i,j);
}
let seq=0, synced=false;
const record={id:"sale",client:"A",amount:2000,lines:[{id:"p",name:"Rice",quantity:2,price:1000}],payments:[]};
const product={id:"p",name:"Rice",price:1000,cost:600,stock:10,business_id:"shop"};
const tables={app_context:[],sales:[],products:[product],sync_queue:[]};
const tx={objectStore:name=>({
 get(id){const r={result:tables[name].find(x=>x.id===id)};queueMicrotask(()=>r.onsuccess());return r},
 put(r){tables[name]=[r]},add(r){tables[name].push(r)}
}),abort(){throw Error("unexpected abort")}};
const ctx=vm.createContext({uuid:()=>String(++seq),wire:x=>structuredClone(x),day:()=>"2026-12-16",creditTime:()=>"01:00",
 balance:r=>r.amount-r.payments.reduce((a,p)=>a+p.amount,0),getBusinessId:()=>"shop",reportContext:()=>()=>true,
 number:Number,window:{samaOnline:()=>synced,SamaStaffSession:{getSessionToken:()=>"mock"}},
 supabaseClient:{rpc:async()=>({data:Object.fromEntries(record.payments.map(p=>[p.id,p.amount]))})},
 getLocalRecord:async(_,id)=>id.startsWith("ledger-")?{rows:[record]}:null,put:async()=>{}});
vm.runInContext(part("app.js","function savePending","function belongsToCurrentBusiness")+part("commerce.js","function stageCredit","async function creditWrite")+
 part("commerce.js","function allocateCash","function legacyLocal")+
 part("features.js","async function creditCashTotal","async function getCashTotals")+
 part("app.js","function blocksClosing","let registerBusy"),ctx);
(async()=>{
 const stamp={register_id:"r",occurred_at:"2026-12-16T01:00:00Z"};
 ctx.stageCredit(tx,"shop",{role:"owner",id:"A"},{...stamp,sale:true},[record]);
 await Promise.resolve();
 assert.equal(tables.products[0].stock,8);
 assert.equal(tables.sales[0].items[0].unitCost,600);
 assert.equal(tables.sales[0].received,0);
 assert.equal(tables.sync_queue[0].payload.sale_id,"sale");
 assert.equal(await ctx.creditCashTotal({id:"r"}),0);
 ctx.allocateCash([record],700,stamp);
 assert.equal(await ctx.creditCashTotal({id:"r"}),700);
 synced=true;
 assert.equal(await ctx.creditCashTotal({id:"r"}),700);
 assert.throws(()=>ctx.allocateCash([record],1301,stamp));
 ctx.allocateCash([record],1300,{...stamp,register_id:"next"});
 synced=false;
 assert.equal(await ctx.creditCashTotal({id:"next"}),1300);
 assert.equal(await ctx.creditCashTotal({id:"r"}),700);
 assert.equal(ctx.balance(record),0);
 assert.equal(tables.sales.length,1);
 const old={amount:400,payments:[]},newer={amount:500,payments:[]};
 ctx.allocateCash([newer,old],600,stamp);
 assert.equal(ctx.balance(old),0);assert.equal(ctx.balance(newer),300);
 assert(ctx.blocksClosing(tables.sync_queue[0],"shop","2026-12-15",false));
 assert(ctx.blocksClosing({...tables.sync_queue[0],status:"blocked"},"shop","2026-12-15",true));
 console.log("PASS credit stock, cost, cash allocation, replay, isolation and closing guard");
})().catch(e=>{console.error(e);process.exitCode=1});
