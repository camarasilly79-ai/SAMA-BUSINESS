const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('commerce.js','utf8'),html=fs.readFileSync('index.html','utf8');
let sharedUrl;
const nodes={},el=()=>({
 click(){sharedUrl=this.href},
 style:{setProperty(){}},add(){},append(){},replaceChildren(){},close(){},remove(){},addEventListener(){},setAttribute(){},classList:{toggle(){},add(){},remove(){}},dataset:{},querySelector:()=>el(),querySelectorAll:()=>[],before(){},after(){},value:"fr"});
const env={
 all:async()=>[],Option:class {},setInterval(){},setTimeout(){},clearTimeout(){},navigator:{onLine:true},addEventListener(){},
 document:{head:el(),body:el(),createElement:el,addEventListener(){},querySelector:()=>el(),querySelectorAll:()=>[]},
 $:id=>nodes[id]??=el(),translations:{en:{},wo:{}},applyLanguage(){},currentBusinessId:"one",currentBusinessName:"Shop",currentSubscription:{},role:"owner",plan:"starter",SamaStaffSession:{getActiveProfile:()=>({role:env.role})},getEffectiveSubscriptionPlan:()=>env.plan,subscriptionAllowsNewWrites:()=>true,posAllowed:()=>env.plan!=="starter"&&env.role!=="viewer",formatMoney:String,MutationObserver:class{observe(){}},posTicket:{id:'sale'},getLocalRecord:async()=>({id:'sale',items:[],total:500,sync_status:'pending',business_id:'one'})};
env.window=env;
vm.runInNewContext(src.replace(/\}\)\(\);\s*$/,'Object.assign(window,{refresh,panel,docs,bar,launches,balance,late,receipt,action,allocateCash});})();'),env);
assert.equal(env.balance({amount:500,payments:[{amount:200},{amount:50}]}),250);
assert.ok(env.late({amount:500,payments:[],due:"2000-01-01"}));
assert.ok(!env.late({amount:500,payments:[{amount:500}],due:"2000-01-01"}));
assert.deepEqual([...html.matchAll(/data-monthly-price="(\d+)"/g)].map(x=>x[1]),["3000","5000","10000"]);
for(const key of Object.keys(env.translations.en))assert.ok(html.includes(key)&&env.translations.wo[key],key);
for(const plan of ['starter','business','premium'])for(const role of ['owner','manager','cashier','viewer']){
 Object.assign(env,{role,plan});env.refresh();
 const manage=['owner','manager'].includes(role);
 const credit=manage||(role==="cashier"&&plan!=="starter");
 assert.equal(env.panel.hidden,!credit);
 assert.equal(env.launches.length,2);
 for(const b of env.launches)assert.equal(b.hidden,!credit);
 assert.equal(env.docs.innerHTML.includes('"bill"'),manage&&plan!=='starter');
 assert.equal(env.bar.innerHTML.includes('scanForm'),role!=='viewer'&&plan!=='starter');
}
env.plan='business';env.role='owner';env.refresh();
(async()=>{
 await assert.rejects(env.action("bill"),e=>/Vente hors ligne/.test(e.userMessage));
 await env.action("share");
 assert.equal(new URL(sharedUrl).origin,"https://wa.me");
 assert.match(new URL(sharedUrl).searchParams.get("text"),/Ticket provisoire · en attente/);
 assert.match(env.receipt({items:[{productName:"Riz",quantity:2,lineTotal:500}],total:500}),/Riz × 2 · 500/);
 console.log('OK: plans, i18n, roles, balance, due dates, ticket and pending status');
})();
// Simulate the transport and snapshot boundary, exercising the production merge.
let state={rows:[],cursor:0},calls=[];
env.fakeLocal=async(store,fn,mode)=>{
 if(mode==='snapshot')return structuredClone(state);
 fn(state.rows,state);
};
env.supabaseClient={rpc:async(name,args)=>{
 assert.equal(name,'sync_commerce_v110');
 calls.push(args);
 return {data:{updates:[],conflicts:[]}};
}};
vm.runInNewContext(src.replace(/\}\)\(\);\s*$/,'local=window.fakeLocal;Object.assign(window,{exchange,upgradePayments});})();'),env);
(async()=>{
 const row={id:'12345678-1234-4321-a001-012345678901',amount:500,payments:[{amount:200}]};
 state.rows=[structuredClone(row)];
 const run=(check=()=>{})=>env.exchange('credits',check,'shop','fake',false);
 await run();
 assert.equal(calls[0].p_items.length,1);
 env.upgradePayments([row]);
 assert.equal(calls[0].p_items[0].payments[0].id,row.payments[0].id);
 await run();
 assert.equal(calls[1].p_items.length,0);
 const other={...row,payments:[{amount:450,id:'other'}]};
 state.rows=[structuredClone(row)];
 env.supabaseClient.rpc=async()=>({data:{updates:[{row:other,rev:3}],conflicts:[other]}});
 assert.equal(await run(),1);
 assert.equal(state.rows[0].payments[0].amount,200);
 assert.equal(state.rows[0]._conflict.payments[0].amount,450);
 assert.equal(state.cursor,3);
 let n=0;
 await assert.rejects(run(()=>{if(++n>1)throw Error("changed session")}),/changed session/);
 state={rows:[row],cursor:0};
 env.supabaseClient.rpc=async()=>{throw Error('offline')};
 await assert.rejects(run(),/offline/);
 assert.equal(state.cursor,0);assert.ok(!state.rows[0]._saved);
 env.supabaseClient.rpc=async()=>({data:{updates:[{row:other,rev:7}],conflicts:[]}});
 await run();
 assert.equal(state.cursor,7);assert.equal(state.rows[0].payments[0].amount,450);
 console.log('OK: migration, retry, conflict, session change, offline and recovery');
})();

{
 let seq=0;
 env.uuid=()=>"receipt-"+(++seq);
 const rows=[{id:"new",amount:800,payments:[]},{id:"old",amount:600,payments:[{amount:100}]}];
 const stamp={register_id:"reg",occurred_at:new Date().toISOString()};
 env.allocateCash(rows,700,stamp);
 assert.equal(env.balance(rows[1]),0);
 assert.equal(env.balance(rows[0]),600);
 assert.equal(rows[1].payments[1].register_id,"reg");
 assert.notEqual(rows[1].payments[1].id,rows[0].payments[0].id);
 const before=JSON.stringify(rows);
 for(const n of [601,0,-1,0.1])assert.throws(()=>env.allocateCash(rows,n,stamp));
 assert.throws(()=>env.allocateCash([rows[0],rows[0]],100,stamp));
 assert.throws(()=>env.allocateCash(rows,100,{}));
 assert.equal(JSON.stringify(rows),before);
 env.allocateCash(rows,600,stamp);
 assert.equal(env.balance(rows[0]),0);
 console.log("OK: partial settlement, full settlement, overpayment, duplicate debts and register");
}
