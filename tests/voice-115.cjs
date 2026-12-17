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
const start=nodes.find(n=>n.tag==="button"),out=nodes.at(-1);
assert.equal(starts,0);start.onclick();assert.equal(engine.lang,"fr-FR");
const result=text=>({results:[Object.assign([{transcript:text}],{isFinal:true})]});
engine.onresult(result("Vends un croissant"));assert.match(out.textContent,/2000/);
engine.onresult(result(phrase));assert.match(out.textContent,/2000/);
start.onclick();engine.onerror();assert.match(out.textContent,/clavier/);
start.onclick();ctx.same=()=>false;engine.onresult(result(phrase));assert.equal(d.open,false);assert.ok(engine.stopped);
assert.equal(ctx.posCart.size,0);assert.equal(products[0].stock,3);
console.log("PASS Premium gating, read-only FR/EN/WO, permissions, errors, stale and duplicate results");
