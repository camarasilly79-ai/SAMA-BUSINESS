// node --test tests/upgrade-window.test.cjs (Node 24)
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const source=read('supabase/functions/unitechpay-create-checkout/index.ts');
const app=read('app.js');
const now=Date.UTC(2026,11,13,20),day=86400000;
const sub={plan:'business',status:'active',plan_started_at:now-4*day,current_period_end:now+26*day,upgrade_window_ends_at:now-day,billing_period:'monthly',period_months:1};
function quote(subscription,period='monthly',plan='premium'){
 const code=source.slice(source.indexOf('const PLAN_PRICES'),source.indexOf('Deno.serve'))+
 'function calculate(){'+source.slice(source.indexOf('const periodEnd'),source.indexOf('if (body.quote_only'))+'return quote;}calculate()';
 return vm.runInNewContext(require('node:module').stripTypeScriptTypes(code),{sub:subscription,plan,billingPeriod:period,now,json:(obj,status)=>({status})});
}
test('Prorata avant 72 h, tarif normal dès la limite',()=>{
 const early=quote({...sub,upgrade_window_ends_at:now+1});
 assert.equal(early.amount,4334);assert.equal(early.upgrade_restarts_period,false);
 for(const deadline of [now,now-1,null]){
  for(const [period,price] of Object.entries({monthly:10000,quarterly:28500,yearly:108000})){
   const q=quote({...sub,upgrade_window_ends_at:deadline},period);
   assert.equal(q.amount,price);assert.equal(q.credit_amount,0);assert.equal(q.is_upgrade,true);assert.equal(q.upgrade_restarts_period,true);
  }
 }
 assert.equal(quote({...sub,plan:'starter'},'monthly','business').amount,5000);
});
test('Renouvellement à J-7 et baisse de formule',()=>{
 assert.equal(quote(sub,'monthly','business').status,409);
 assert.equal(quote({...sub,current_period_end:now+7*day},'monthly','business').amount,5000);
 assert.equal(quote(sub,'monthly','starter').status,409);
});
test('Bouton Premium accessible après la période de prorata',()=>{
 const buttons=['starter','business','premium'].map(unitechPlan=>({dataset:{unitechPlan}}));
 const elements={}, $=key=>elements[key]??={dataset:{},classList:{remove(){}}};
 const ctx={currentSubscription:sub,Date:class extends Date{static now(){return now}},$,document:{querySelectorAll:()=>buttons},window:{SamaStaffSession:{getActiveProfile:()=>({role:'owner'})}},renderTrialReminder(){},updateSubscriptionPricing(){},getEffectiveSubscriptionPlan:()=>sub.plan};
 vm.runInNewContext(app.slice(app.indexOf('function renderSubscription()'),app.indexOf('function checkoutOwnerSession()'))+'renderSubscription()',ctx);
 assert.deepEqual(buttons.map(b=>b.disabled),[true,true,false]);assert.equal(buttons[2].textContent,'Passer à Premium →');
});