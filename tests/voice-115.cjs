const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync("quick-sale.js","utf8");
const profile={role:"owner"},products=[{name:"Croissant",stock:3,price:2000,business_id:"A",id:"x"}];
let engine,starts=0;
class Speech{start(){engine=this;starts++}abort(){this.stopped=true}}
const nodes=[],d=Object.assign(new EventTarget(),{open:true,close(){this.open=false;this.dispatchEvent(new Event("close"))},classList:{add(){}}});
const ctx={plan:"premium",person:profile,same:()=>true,busy:false,posBusy:false,registerBusy:false,
 window:Object.assign(new EventTarget(),{webkitSpeechRecognition:Speech}),document:new EventTarget(),setTimeout,clearTimeout,
 lang:()=>"fr",t:x=>x,norm:s=>s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim(),catalog:()=>products,
 business:"A",money:String,posCart:new Map(),panel:null,sheet:()=>({live:()=>d.open,d,add:(tag,textContent)=>{let n={tag,textContent,setAttribute(){}};nodes.push(n);return n}})};
vm.runInNewContext(src.slice(src.indexOf('  function micAllowed'),src.indexOf('  function announce(')),ctx);
Object.assign(ctx,{currentBusinessId:"A",active:()=>profile,getEffectiveSubscriptionPlan:()=>ctx.plan,purchaseAllowed:()=>true,purchaseCatalog:products,editingProductId:null,productSaving:false,purchaseBusy:false,$:()=>({value:"",hidden:true})});
const check=ctx.voicePreview;
assert.match(check("Vend 1 croissant"),/2000/);
assert.match(check("Vends deux croissants."),/4000/);
assert.match(check("Sell one croissant"),/2000/);
assert.match(check("Jaayal benn croissant"),/2000/);
assert.match(check("Vends 4 croissants"),/stock/);
assert.equal(ctx.parseVoice("Vends 0 croissant"),null);
assert.equal(ctx.parseVoice("Vends un croissant et un pain"),null);
products.push({...products[0]});assert.match(check("Vends un croissant"),/Plusieurs/);products.pop();
const phrase="Ajouter un nouveau produit fromage prix d’achat 100 prix de vente 150";
assert.match(check(phrase),/fromage[\s\S]*100[\s\S]*150/);
assert.equal(ctx.parseVoice("Ajoute un fromage, achat 1 000, vente 1 500, stock 12").stock,12);
assert.equal(ctx.parseVoice("Yokkal mbir fromage njëgug jënd 100 njëgug jaay 150 stock 10").cost,100);
profile.role="cashier";assert.doesNotMatch(check(phrase),/100/);
for(const plan of ["starter","business"]){ctx.plan=plan;ctx.microphone();assert.equal(check(phrase),"")}
ctx.plan="premium";profile.role="viewer";ctx.microphone();assert.equal(nodes.length,0);
profile.role="manager";ctx.microphone();
const start=nodes.find(n=>n.tag==="button"),out=nodes.find(n=>n.tag==="output");
assert.equal(starts,0);start.onclick();assert.equal(engine.lang,"fr-FR");
const result=text=>({results:[Object.assign([{transcript:text}],{isFinal:true})]});
const fields={Query:{},Received:{value:"5000"},Message:{},Method:{value:"cash"},Pay:{disabled:false}};
const posReceived={value:"5000"};
Object.assign(ctx,{el:k=>fields[k],$:k=>k==="posReceived"?posReceived:{value:"",style:{},addEventListener(){},removeEventListener(){}},
 notice:(v="")=>fields.Message.textContent=v,drawPos(){},render(){},setMessage(){},multi:true,session:1});
engine.onresult(result(phrase));assert.match(out.textContent,/150/);assert.equal(ctx.posCart.size,0);
start.onclick();engine.onerror();assert.match(out.textContent,/clavier/);
start.onclick();ctx.same=()=>false;engine.onresult(result("Vends un croissant"));assert.equal(d.open,false);assert.ok(engine.stopped);
assert.equal(ctx.posCart.size,0);ctx.same=()=>true;d.open=true;nodes.length=0;ctx.microphone();
nodes.find(n=>n.tag==="button").onclick();
engine.onresult(result("Vends deux croissants"));assert.equal(ctx.posCart.get("x").quantity,2);
assert.equal(d.open,false);assert.equal(ctx.review,true);
engine.onresult(result("Vends deux croissants"));assert.equal(ctx.posCart.get("x").quantity,2);
assert.equal(fields.Received.value,"5000");
products.push({name:"Lait",price:400,id:"y",business_id:"A",stock:5});
for(const line of ["Vends un lait et deux croissants","Vends un lait et un fromage","Vends un lait et cinq laits"]){
 assert.ok(ctx.applyVoice(line).error);assert.equal(ctx.posCart.size,1);assert.equal(ctx.posCart.get("x").quantity,2);
}
products[0].price=3000;assert.ok(ctx.applyVoice("Vends un croissant").error);products[0].price=2000;
ctx.posCart.clear();
assert.match(ctx.applyVoice("Vends deux croissants et un lait").message,/4400/);
assert.equal(ctx.posCart.size,2);assert.equal(products[0].stock,3);
assert.equal(ctx.posCart.get("y").quantity,1);
const app=fs.readFileSync("app.js","utf8");
vm.runInNewContext(app.slice(app.indexOf("function posPaymentState("),app.indexOf("function posChange(")),ctx);
let submitted=0;
Object.assign(ctx,{document:{activeElement:null},payment:()=>({}),status:()=>"posStatus",cart:()=>[...ctx.posCart.values()],
 total:()=>ctx.cart().reduce((n,l)=>n+l.quantity*l.price,0),find:id=>products.find(p=>p.id===id),
 posChange(){},guardRegisterAction:fn=>fn,submitPos:async()=>{submitted++;ctx.posCart.clear()}});
vm.runInNewContext(src.slice(src.indexOf("  async function charge("),src.indexOf("  function open()")),ctx);
assert.equal(submitted,0);assert.equal(ctx.posPaymentState(ctx.total(),"cash","5000").change,600);
fields.Pay.disabled=true;
(async()=>{
 await ctx.charge({});assert.equal(submitted,0);
 fields.Pay.disabled=false;
 await Promise.all([ctx.charge({}),ctx.charge({})]);
 assert.equal(submitted,1);
 console.log("PASS Premium, voice basket, atomic multi-item, stale or duplicate results, price and stock, cash change, single submit");
})().catch(e=>{console.error(e);process.exitCode=1});
