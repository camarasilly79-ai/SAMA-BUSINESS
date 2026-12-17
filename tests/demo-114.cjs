const fs=require("node:fs"),vm=require("node:vm"),assert=require("node:assert/strict");
const source=fs.readFileSync("pilot.js","utf8");
const store=new Map();
let now=Date.parse("2026-12-17T10:00:00Z");
class Node extends EventTarget{
 constructor(tag){super();this.tag=tag;this.dataset={};this.children=[];this.classList={contains:k=>k==="active"}}
 append(n){this.children.push(n);n.isConnected=true}
 setAttribute(){}
 replaceChildren(){this.children.forEach(n=>n.isConnected=false);this.children=[]}
 focus(){}
 showModal(){this.open=true}
 close(){this.open=false}
}
function setup(id,age,lang="fr"){
 const nodes={},get=k=>nodes[k]??=new Node(k),profile={role:"owner",id,created_at:new Date(now-age).toISOString()};
 const window=new EventTarget(),document=new EventTarget();
 const guide=new Node("a");get("language").value=lang;
 Object.assign(document,{body:new Node("body"),getElementById:get,createElement:k=>new Node(k),querySelectorAll:()=>[guide],querySelector:()=>null});
 window.SamaStaffSession={getActiveProfile:()=>profile};
 const ctx={window,document,currentBusinessId:"A",currentSubscription:{},subscriptionAllowsNewWrites:()=>true,
 localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},Date:class extends Date{static now(){return now}},
 setTimeout(){},clearTimeout(){},MutationObserver:class{observe(){}}};
 vm.runInNewContext(source,ctx);
 const load=()=>window.SamaPilot.inventory("A",profile,[],[]);
 load();
 const d=document.body.children[0];
 return {window,get,load,d,guide,buttons:()=>d.children.filter(n=>n.tag==="button")};
}
const day=86400000;
let u=setup("new",day);
assert.ok(u.d.open);u.buttons()[1].onclick();u.load();assert.equal(u.d.open,false);
assert.ok(!setup("new",day).d.open);
for(const lang of ["fr","wo","en"]){
 u=setup("user"+lang,0,lang);u.buttons()[0].onclick();
 for(let i=0;i<11;i++){
  const next=u.buttons().find(n=>n.className==="go");
  assert.ok(next);for(const wrong of u.buttons().filter(n=>n.disabled)){wrong.onclick();assert.ok(next.isConnected)}
  next.onclick();next.onclick();
 }
 assert.ok(u.d.children.some(n=>n.tag==="strong"&&n.textContent.replace(/\s/g,"").includes("5300F")));
 u.buttons()[1].onclick();assert.ok(u.d.children.some(n=>n.tag==="h2"&&n.textContent.includes("1 / 11")));
 u.window.dispatchEvent(new Event("sama:profile-changed"));assert.equal(u.d.open,false);
}
u=setup("old",7*day);assert.ok(u.get("sbPilot").hidden&&!u.d.open);assert.equal(u.guide.href,"guide.html#fr");
u.get("demoLaunch").onclick();assert.ok(u.d.open);u.d.oncancel({preventDefault(){}});assert.ok(!u.d.open);
u=setup("at",7*day-1);assert.ok(!u.get("sbPilot").hidden);u.buttons()[1].onclick();now++;u.load();assert.ok(u.get("sbPilot").hidden);
assert.ok([...store.keys()].every(k=>k.startsWith("sb114:")));
console.log("PASS 11 guided actions, wrong clicks, replay, refusal, exit, profile switch, 7 days, FR/WO/EN");
