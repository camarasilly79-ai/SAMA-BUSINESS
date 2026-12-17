const fs=require("node:fs"),vm=require("node:vm"),assert=require("node:assert/strict");
const qs=fs.readFileSync("quick-sale.js","utf8"),commerce=fs.readFileSync("commerce.js","utf8");
const ctx={norm:s=>s.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase(),t:x=>x,tr:x=>x,money:String,
 micAllowed:()=>true,active:()=>({role:"manager"}),cart:()=>[],$:()=>({value:""}),clientKey:s=>s.toLowerCase(),
 business:"A",catalog:()=>[{business_id:"A",name:"Croissant",stock:3,price:150,id:"c"}],posCart:new Map()};
vm.createContext(ctx);
for(const [src,a,b] of [[qs,"function financeVoice","function voicePreview"],[qs,"function voiceBasket","function applyVoice"],[commerce,"function voiceClients","async function fastCredit"]])vm.runInContext(src.slice(src.indexOf(a),src.indexOf(b)),ctx);
const draft=s=>ctx.financeDraft(ctx.financeVoice(s));
assert.match(draft("Enregistre une dépense de 2 000 francs pour le transport").summary,/transport · 2000/);
assert.match(draft("Donne trois croissants à crédit à Moussa").summary,/Moussa.*450/);
assert.ok(draft("Donne quatre croissants à crédit à Moussa").error);
assert.match(draft("Moussa vient de rembourser 5 000 francs").summary,/Moussa · 5000/);
assert.equal(ctx.financeVoice("Moussa a remboursé -500"),null);
assert.equal(ctx.financeVoice("Génne 2000 ci transport").amount,2000);
assert.equal(ctx.financeVoice("Moussa repaid 500").amount,500);
ctx.active=()=>({role:"cashier"});
assert.ok(draft("Moussa a remboursé 100").error);
const check=vm.runInContext('(function(rows,voice){let selected,month;const host={};'+commerce.slice(commerce.indexOf(' if(voice){\n if(!voice.check'),commerce.indexOf(' const groups=new Map();',commerce.indexOf('async function monthly(')))+'return month})',ctx);
ctx.monthlyKey=r=>r.month;ctx.balance=r=>r.amount;
const row={client:"Moussa",amount:500,month:"2026-12"},test=(rows,amount=200)=>check(rows,{name:"Moussa",amount,check:()=>true});
assert.equal(test([row]),row.month);
assert.equal(test([row],501),undefined);
assert.equal(test([row,{...row,month:"2026-11"}]),undefined);
assert.equal(test([row,{...row,client:"Moussa 77"}]),undefined);
assert.equal(test([{...row,_conflict:true}]),undefined);
console.log("PASS finance voice");
