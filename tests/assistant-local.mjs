import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";
const src=fs.readFileSync("performance.js","utf8");
test("Assistant sans appel génératif ni clé",()=>{
 for(const path of ["index.html","performance.js","sw.js"])
   assert.doesNotMatch(fs.readFileSync(path,"utf8"),/openai|sama-assistant|functions\.invoke/i);
});
test("Questions locales, refus hors sujet, réponse ignorée après changement de boutique",async()=>{
 const nodes=[];
 let valid=true,calls=0;
 const element=()=>({style:{},prepend(){},setAttribute(){},replaceChildren(){},querySelectorAll(){return []}});
 const node=(parent,tag,textContent)=>{const n={...element(),tag,textContent};nodes.push(n);return n};
 const ctx={node,validFn:()=>valid,document:{createElement:element,getElementById:()=>({})},getDakarDateKey:()=>"2026-12-14",cash:String,
 window:{SamaStaffSession:{getSessionToken:()=>"owner"},SamaGateway:{getSales:async()=>{if(++calls===2)valid=false;return []}}}};
 vm.runInNewContext(src.slice(src.indexOf(" function normalizeQuery"),src.indexOf(" const owner="))+';assistantPanel({prepend(){}},validFn,"A")',ctx);
 const form=nodes.find(x=>x.tag==="form"),input=nodes.find(x=>x.tag==="input");
 const ask=async q=>{input.value=q;await form.onsubmit({preventDefault(){}})};
 await ask("Bonjour");assert.equal(calls,0);
 await ask("Ventes du jour");await ask("Ventes du jour");
 assert.equal(calls,2);
 assert.equal(nodes.filter(x=>x.textContent?.includes("Ventes brutes synchronisées")).length,1);
});
