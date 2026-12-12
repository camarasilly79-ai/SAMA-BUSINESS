// Node 22.13+ depuis la racine. Aucun appel externe ni écriture réelle.
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const {stripTypeScriptTypes}=require("node:module");
const read=p=>readFileSync(p,"utf8");
const code=stripTypeScriptTypes(read("supabase/functions/unitechpay-create-checkout/index.ts").replace(/^import .*$/gm,""));
const app=read("app.js"),html=read("index.html");
let handler,subscription,valid=true,pending=null,remoteCalls=0;
const now=Date.parse("2026-12-12T12:00:00Z"),day=86400000;
const iso=days=>new Date(now+days*day).toISOString();
class Clock extends Date {static now(){return now}}
const business=crypto.randomUUID(),owner=crypto.randomUUID();
const profileToken="x".repeat(43);
const client={
  auth:{getUser:async()=>({data:{user:{id:owner}}})},
  from(table){
    const q={select(){return this},eq(){return this},is(){return this},gt(){return this},lt(){return this},
      gte(){return this},limit(){return this},update(){return this},
      insert(row){assert.equal(table,"subscription_payments");assert.equal(row.status,"pending");pending=row;return {}},
      maybeSingle:async()=>({data:({business_members:{role:"owner"},business_staff_sessions:valid?{id:"id"}:null,
        subscriptions:subscription,subscription_payments:pending})[table]})};
    return q;
  }
};
const provider=async(url,options)=>{
  remoteCalls++;
  const payload=JSON.parse(options.body);
  assert.equal(payload.amount,pending.amount);
  assert.equal(payload.order_reference,pending.order_reference);
  assert(!options.body.includes(profileToken));
  return Response.json({success:true,data:{checkout_url:"https://example.invalid/payment",sandbox:true}});
};
new Function("Deno","createClient","fetch","Date",code)({env:{get:()=>"fixture"},serve:fn=>handler=fn},()=>client,provider,Clock);
async function request(body){
  const reply=await handler(new Request("https://example.invalid",{method:"POST",headers:{Authorization:"Bearer test"},
    body:JSON.stringify({owner_session:profileToken,business_id:business,quote_only:true,plan:"starter",...body})}));
  return {status:reply.status,...await reply.json()};
}
const priceUI=new Function("currentSubscription","document","$","Date",
  app.slice(app.indexOf("function updateSubscriptionPricing()"),app.indexOf("let subscriptionQuoteSequence"))+"updateSubscriptionPricing();");
const expected={starter:[3000,8550,32400],business:[5000,14250,54000],premium:[10000,28500,108000]};
const cards=Array.from(html.matchAll(/data-monthly-price="(\d+)"[\s\S]*?data-unitech-plan="(\w+)"/g),
  ([,monthlyPrice,unitechPlan])=>({dataset:{monthlyPrice,unitechPlan},parts:{},querySelector(k){
    return k==="[data-unitech-plan]"?this:(this.parts[k]??={});
  }}));
assert.equal(cards.length,3);
(async()=>{
  subscription={status:"trial",plan:"starter"};
  for(const [i,billing_period] of ["monthly","quarterly","yearly"].entries()){
    priceUI(subscription,{querySelectorAll:()=>cards},()=>({value:billing_period}),Clock);
    for(const card of cards){
      const plan=card.dataset.unitechPlan,amount=expected[plan][i];
      assert.equal(Number(card.parts[".subscription-price strong"].textContent.replace(/\s/g,"")),amount);
      const quote=await request({plan,billing_period});
      assert.equal(quote.amount,amount);assert.equal(quote.currency,"XOF");
      assert.equal((await request({plan,billing_period,quote_only:false,confirmed_amount:amount+1})).status,409);
      const checkout=await request({plan,billing_period,quote_only:false,confirmed_amount:amount});
      assert.equal(checkout.amount,amount);assert.equal(checkout.sandbox,true);pending=null;
    }
  }
  assert.equal(remoteCalls,9);
  assert.equal((await request({owner_session:null})).status,403);
  valid=false;assert.equal((await request({})).status,403);valid=true;
  assert.equal((await request({quote_only:false})).status,409);
  for(const plan of Object.keys(expected)){
    subscription={status:"active",plan,current_period_end:iso(8),plan_started_at:iso(-22),upgrade_window_ends_at:iso(-19)};
    assert.equal((await request({plan})).status,409);
    subscription.current_period_end=iso(7);
    assert.equal((await request({plan})).amount,expected[plan][0]);
    if(plan!=="starter")assert.equal((await request({plan:"starter"})).status,409);
    if(plan!=="premium"){
      Object.assign(subscription,{plan_started_at:iso(-1),current_period_end:iso(29),upgrade_window_ends_at:iso(2)});
      const next=plan==="starter"?"business":"premium";
      assert.equal((await request({plan:next})).amount,Math.ceil((expected[next][0]-expected[plan][0])*29/30));
      subscription.upgrade_window_ends_at=iso(0);assert.equal((await request({plan:next})).status,409);
    }
  }
  assert.equal(remoteCalls,9);
  console.log("V87 OK : 9 tarifs, devis et paiements simulés, accès, renouvellements et prorata.");
})().catch(e=>{console.error(e);process.exitCode=1});
