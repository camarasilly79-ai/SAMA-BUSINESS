const {test}=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm");
const src=require("node:fs").readFileSync("quick-sale.js","utf8");
function slice(start,end){
 const a=src.indexOf(start),b=src.indexOf(end,a);
 assert.ok(a>=0&&b>a,start);return src.slice(a,b);
}
function fixture(){
 const catalog=()=>["mburu","meew"].map(name=>({id:name,name,stock:30,price:100,business_id:"A"}));
 const ctx={window:{},navigator:{onLine:false},posCart:new Map(),catalog,business:"A",t:f=>f,micAllowed:()=>true,money:String};
 vm.runInNewContext(slice("const norm =","const art =")+slice("const wolofNumbers","function applyVoice(")+slice("function reportKind(","async function reportSummary"),ctx);
 return ctx;
}
test("Wolof quantities, hyphenated forms and multi-item orders",()=>{
 const c=fixture();
 const numbers=["benn","ñaar","ñett","ñeent","juróom","juróom-benn","juróom ñaar","juróom-ñett","juróom ñeent","fukk","fukk ak benn","fukk ak ñaar","fukk ak ñett","fukk ak ñeent","fukk ak juróom","fukk ak juróom benn","fukk ak juróom ñaar","fukk ak juróom-ñett","fukk ak juróom ñeent"];
 numbers.forEach((word,i)=>assert.equal(c.parseVoice("Jaayal "+word+" mburu")?.qty,i+1,word));
 const order=c.voiceBasket("Jaayal fukk ak ñaar mburu ak juróom-benn meew");
 assert.equal(order.draft.get("mburu").quantity,12);assert.equal(order.draft.get("meew").quantity,6);
 assert.ok(c.voiceBasket("Jaayal ñaar mburu ak 40 meew").error);
 assert.ok(c.voiceBasket("Jaayal 0 mburu").error);
 assert.equal(c.posCart.size,0);
 assert.equal(c.voiceBasket("Sell two mburu and one meew").draft.size,2);
 assert.equal(c.voiceBasket("Vends deux mburu et un meew").draft.size,2);
});
test("Wolof restocking, product, expense, credit, repayment and report",()=>{
 const c=fixture();
 assert.equal(c.parseVoice("Yokkal juróom-ñaar meew ci stok bi").qty,7);
 assert.equal(c.parseVoice("Yokkal mbir meew njëgug jënd 100 njëgug jaay 150 stok 10").stock,10);
 assert.equal(c.financeVoice("Génne 2 000 faraŋ ci transport").amount,2000);
 const credit=c.financeVoice("Jaayal ñetti mburu ci bor ngir Moussa");
 assert.equal(credit.name,"Moussa");assert.equal(c.voiceBasket(credit.basket).draft.get("mburu").quantity,3);
 assert.equal(c.financeVoice("Moussa fay na 5 000").amount,5000);
 assert.equal(c.reportKind("Rapooru tey"),"today");
 assert.equal(c.reportKind("Rapooru démb"),"yesterday");
 assert.equal(c.reportKind("Rapooru ayu-bés bi"),"weekly");
 assert.equal(c.reportKind("Rapooru juróom-benni weer"),"semiannual");
});
test("Offline speech never selects network-only recognition",()=>{
 const c=fixture();
 class Remote{} class Local{get processLocally(){return true}}
 assert.equal(c.speechMode(Remote),"keyboard");
 assert.equal(c.speechMode(Local),"local");
 assert.equal(c.speechMode(undefined),"keyboard");
 c.navigator.onLine=true;assert.equal(c.speechMode(Remote),"browser");
 c.window.samaOnline=()=>false;assert.equal(c.speechMode(Remote),"keyboard");
});
test("Mic aborts on disconnection, ignores late results and can restart locally",()=>{
 const c=fixture(),nodes=[],events={},user={role:"owner"};
 let recognition,aborted=0;
 class Speech {
   get processLocally(){return this.local===true}
   set processLocally(v){this.local=v}
   start(){recognition=this}
   abort(){aborted++}
 }
 const node=(tag,textContent)=>{const el={tag,textContent,dataset:{},classList:{add(){}},setAttribute(){},insertBefore(){},addEventListener(){},focus(){},value:""};nodes.push(el);return el};
 Object.assign(c,{panel:null,active:()=>user,currentBusinessId:"A",lang:()=>"wo",document:{addEventListener(){},hidden:false},
   sheet:()=>({d:node("dialog"),add:node,live:()=>true}),setTimeout(){},clearTimeout(){}});
 Object.assign(c.window,{SpeechRecognition:Speech,addEventListener:(key,handler)=>events[key]=handler});
 c.navigator.onLine=true;
 vm.runInNewContext(slice("function microphone(","function announce("),c);
 c.microphone();
 const mic=nodes.find(n=>n.textContent==="🎙️ Parler"),field=nodes.find(n=>n.tag==="textarea");
 field.value="Jaayal ";mic.onclick();assert.equal(recognition.lang,"wo-SN");assert.equal(field.disabled,true);
 const old=recognition;c.navigator.onLine=false;events.offline();
 assert.equal(aborted,1);assert.equal(field.disabled,false);
 old.onresult({results:[{isFinal:true,0:{transcript:"Jaayal 12 mburu"}}]});
 assert.equal(field.value,"Jaayal ");
 mic.onclick();assert.equal(recognition.processLocally,true);
 recognition.onerror();assert.equal(field.disabled,false);assert.equal(field.value,"Jaayal ");
 c.navigator.onLine=true;events.online();mic.onclick();assert.equal(recognition.processLocally,false);
});
