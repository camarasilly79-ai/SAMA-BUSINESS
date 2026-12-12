// node tests/pilot.cjs — fixtures locales, aucune requête réseau.
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const source=fs.readFileSync("pilot.js","utf8"),html=fs.readFileSync("index.html","utf8");
const ids={},events={},saved=new Map(),tabs=[];
for(const [,id] of html.matchAll(/ id="([^"]+)"/g)){
  assert(!ids[id],"ID en double "+id);
  ids[id]={dataset:{},focus(){},scrollIntoView(){},addEventListener(k,fn){events[id+k]=fn}};
}
const link={};
let profile={id:"one",role:"owner"};
const window={addEventListener(k,fn){events[k]=fn},SamaStaffSession:{getActiveProfile:()=>profile}};
const context={window,document:{getElementById:id=>ids[id],querySelectorAll:()=>[link],
  querySelector:sel=>({click:()=>tabs.push(sel)}),addEventListener(k,fn){events[k]=fn}},
  currentBusinessId:"b",currentSubscription:true,subscriptionAllowsNewWrites:v=>v,
  localStorage:{setItem:(k,v)=>saved.set(k,v),getItem:k=>saved.get(k),removeItem:k=>saved.delete(k)}};
vm.runInNewContext(source,context);
const pilot=window.SamaPilot;
const inventory=(stock,sold=false)=>pilot.inventory(context.currentBusinessId,profile,stock===null?[]:[{stock}],sold?[{}]:[]);
const cash=status=>pilot.cash(context.currentBusinessId,profile,status);
function target(name){assert.equal(ids.pilotBody.hidden,false);ids.pilotNext.onclick();assert.equal(tabs.at(-1),'[data-view="'+name+'"]')}
inventory(null);target("products");inventory(0);target("products");inventory(1);target("cash");cash("none");target("cash");
cash("open");target("sales");assert.equal(ids.pilotMeter.value,2);
ids.pilotLater.onclick();assert(ids.pilotBody.hidden);
events["sama:profile-changed"]();inventory(2);assert(!ids.pilotResume.hidden);
ids.pilotResume.onclick();cash("closed");target("reports");
cash("open");inventory(1,true);assert(ids.pilotBody.hidden);
const old=profile;
for(const role of ["viewer","cashier","manager","owner"]){
  events["sama:profile-changed"]();profile={role,id:role};
  inventory(null);assert.equal(ids.pilotBody.hidden,["viewer","cashier"].includes(role));
}
pilot.inventory("b",old,[{stock:2}],[]);target("products");
context.currentSubscription=false;inventory(1);target("subscription");context.currentSubscription=true;
ids.pilotLater.onclick();context.currentBusinessId="other";inventory(1);target("cash");
for(const lang of ["en","wo","fr"]){ids.language.value=lang;events.languagechange();assert.equal(link.href,"guide.html#"+lang)}
assert(!tabs.includes('[data-view="settings"]'));
console.log("V88 OK · parcours, droits, stock, caisse, langues et reprise");
