const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('commerce.js','utf8'),html=fs.readFileSync('index.html','utf8');
const nodes={},el=()=>({before(){},after(){},value:"fr"});
const env={document:{createElement:el},$:id=>nodes[id]??=el(),translations:{en:{},wo:{}},applyLanguage(){},currentBusinessId:"one",currentBusinessName:"Shop",currentSubscription:{},role:"owner",plan:"starter",SamaStaffSession:{getActiveProfile:()=>({role:env.role})},getEffectiveSubscriptionPlan:()=>env.plan,subscriptionAllowsNewWrites:()=>true,posAllowed:()=>env.plan!=="starter"&&env.role!=="viewer",formatMoney:String,MutationObserver:class{observe(){}},posTicket:{id:'sale'},getLocalRecord:async()=>({sync_status:'pending',business_id:'one'})};
env.window=env;
vm.runInNewContext(src.replace(/\}\)\(\);\s*$/,'Object.assign(window,{refresh,panel,docs,bar,balance,late,receipt,action});})();'),env);
assert.equal(env.balance({amount:500,payments:[{amount:200},{amount:50}]}),250);
assert.ok(env.late({amount:500,payments:[],due:"2000-01-01"}));
assert.ok(!env.late({amount:500,payments:[{amount:500}],due:"2000-01-01"}));
assert.deepEqual([...html.matchAll(/data-monthly-price="(\d+)"/g)].map(x=>x[1]),["3000","5000","10000"]);
for(const key of Object.keys(env.translations.en))assert.ok(html.includes(key)&&env.translations.wo[key],key);
for(const plan of ['starter','business','premium'])for(const role of ['owner','manager','cashier','viewer']){
 Object.assign(env,{role,plan});env.refresh();
 const manage=['owner','manager'].includes(role);
 assert.equal(env.panel.hidden,!manage);
 assert.equal(env.docs.innerHTML.includes('"bill"'),manage&&plan!=='starter');
 assert.equal(env.bar.innerHTML.includes('scanForm'),role!=='viewer'&&plan!=='starter');
}
env.plan='business';env.role='owner';env.refresh();
(async()=>{
 await assert.rejects(env.action("share"),e=>!!e.userMessage);
 assert.match(env.receipt({items:[{productName:"Riz",quantity:2,lineTotal:500}],total:500}),/Riz × 2 · 500/);
 console.log('OK: plans, i18n, roles, balance, due dates, ticket and pending status');
})();
