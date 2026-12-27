const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const read=p=>fs.readFileSync(p,"utf8");
const part=(p,a,b)=>{const s=read(p),i=s.indexOf(a),j=s.indexOf(b,i+1);assert.ok(i>=0&&j>i,a);return s.slice(i,j)};
test("V124.9 • ressources de la PWA et version mobile",()=>{
 const html=read("index.html"),files=JSON.parse(read("sw.js").match(/const CORE_FILES\s*=\s*(\[[^;]+\]);/)[1]);
 for(const [,ref] of html.matchAll(/(?:href|src)="([\w.-]+\.(?:js|css|webmanifest)(?:\?[^"]+)?)"/g)){
  assert.ok(files.includes("./"+ref),ref);assert.ok(fs.existsSync(ref.split("?")[0]),ref);
 }
 assert.ok(files.includes("./demo-guidee.html"));
 assert.match(read("scripts/build-mobile.cjs"),/CORE_FILES/);
});
test("V124.9 • catalogue et libellés des sept secteurs en trois langues",()=>{
 const code=part("catalog1243.js","const sectors=","const items=")+part("catalog1243.js","function validate","async function saveBatch");
 const {group,sectors,validate}=new Function("document",code+";return {group,sectors,validate}")({getElementById:()=>null});
 assert.equal(sectors.length,7);
 sectors.forEach((r,i)=>r.slice(0,3).forEach(label=>assert.equal(group(label),i,label)));
 const p={name:"Café",price:"500",cost:"300",stock:"2"};
 assert.equal(validate([p],[]),"");assert.ok(validate([p,{...p,name:"cafe"}],[]));assert.ok(validate([{...p,price:"0"}],[]));
});
test("V124.9 • catalogue dans Produits, sans recouvrir un autre dialogue",()=>{
 const code=part("catalog1243.js","const sheet=launcher.closest","const c=ctx=");
 const sheet={},canOpen=new Function("launcher","document","const p={},shop=1,permitted=()=>true,dialog={},busy=false;"+code+"return true");
 const check=dialogs=>canOpen({closest:()=>sheet},{querySelectorAll:()=>dialogs});
 assert.ok(check([]));assert.ok(check([sheet]));assert.ok(!check([sheet,{}]));
 assert.match(read("mobile-tools.js"),/modal\.querySelector\("#catalogSearch"\)\.before\(node\)/);
 assert.match(read("mobile-tools.js"),/marker.replaceWith\(old.catalogEntry.node\)/);
});
test("V124.9 • textes et destinations des relances",()=>{
 const copy=new Function(part("relances1244.js","function reminderCopy","(()=>{")+"return reminderCopy")();
 for(const kind of ["account","setup","catalog","idle","trial","ended","expired"])for(const lang of ["fr","wo","en"]){
  const r=copy({kind,at:"2026-12-27T10:00:00Z"},lang);
  assert.ok(r.body&&r.title&&r.cta&&r.target);
 }
});
test("V124.9 • origine préservée sans stockage de session",()=>{
 const origin="https://sama.elcamorgroup.com/";
 for(const source of ["tiktok","facebook","instagram","whatsapp"]){
  const a={href:origin+"index.html?inscription=1"},context={URL,window:{},document:{referrer:"",querySelectorAll:()=>[a]},history:{replaceState(){}},location:{href:origin+"vitrine.html?utm_source="+source+"&utm_campaign=test_2027"}};
  const run=()=>vm.runInNewContext(read("acquisition1245.js"),context);
  run();context.location.href=a.href;run();
  const m=context.window.SamaAcquisition1245.metadata().sb_origin_1245;
  assert.equal(m.source,source);assert.equal(m.campaign,"test_2027");assert.ok(a.href.includes("inscription=1"));
 }
});
test("V124.9 • activation réservée au fondateur, calcul avec et sans inscription",async()=>{
 const code=part("crm-fondateur.html","async function validation1249","function retention1248");
 const check=new Function("callDesk","metrics","const generation=1,el=()=>({}),section=()=>({isConnected:true,append(){}}),button=()=>{},date=()=>{},line=()=>{};"+code+"return validation1249()");
 for(const registered of [0,4]){
  let rows;await check(async name=>{assert.equal(name,"founder_validation_1249");return {registered,sold:1}},(_,x)=>rows=x);
  assert.equal(rows.at(-1)[1],registered?"25 %":"—");
 }
});