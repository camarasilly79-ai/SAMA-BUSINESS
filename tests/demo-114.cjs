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
for(const lang of ["fr","en","wo"]){
 const session=setup("speech-"+lang,0,lang);
 const spoken=[];let stops=0;
 session.window.SpeechSynthesisUtterance=class{constructor(text){this.text=text}};
 session.window.speechSynthesis={getVoices:()=>[{lang:lang+"-SN",localService:true}],speak:u=>spoken.push(u),cancel:()=>stops++};
 session.buttons()[0].onclick();
 const sound=()=>session.d.children.find(n=>n.className==="practiceAudio").children;
 const go=()=>session.buttons().find(n=>n.className==="go");
 assert.equal(spoken.length,0);sound()[0].onclick();
 assert.equal(spoken[0].lang,lang+"-SN");
 sound()[1].onclick();assert.equal(spoken[1].text,spoken[0].text);
 sound()[0].onclick();assert.equal(stops,2);
 go().onclick();assert.equal(spoken.length,2);
 sound()[0].onclick();
 for(let i=1;i<11;i++){
   assert.ok(go().children.some(n=>n.className==="practiceHand"));
   go().onclick();
 }
 assert.equal(spoken.length,13);assert.equal(stops,12);
 go().onclick();assert.equal(stops,13);assert.ok(!session.d.open);
}
const fallback=setup("fallback",0,"wo");
let heard;
fallback.window.SpeechSynthesisUtterance=class{constructor(text){this.text=text}};
fallback.window.speechSynthesis={getVoices:()=>[{lang:"wo",localService:false},{lang:"fr-FR",localService:true}],speak:u=>heard=u,cancel(){}};
fallback.buttons()[0].onclick();
const listen=fallback.d.children.find(n=>n.className==="practiceAudio").children[0];
assert.match(listen.textContent,/Français/);assert.ok(!heard);listen.onclick();
assert.match(heard.text,/produits/);heard.onerror();
assert.match(fs.readFileSync("index.html","utf8"),/prefers-reduced-motion:no-preference/);
console.log("PASS narration, animation, opt-in, replay, mute, exit, offline fallback and error");
