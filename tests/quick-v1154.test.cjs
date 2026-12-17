const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm");
const read=file=>require("node:fs").readFileSync(file,"utf8");
const quick=read("quick-sale.js"),commerce=read("commerce.js"),app=read("app.js");
function section(src,from,to){
 const start=src.indexOf(from),end=src.indexOf(to,start);
 assert.ok(start>=0&&end>start,from);
 return src.slice(start,end);
}
test("Continuous camera, repeated frames, unknown code, stock limit and next customer",async()=>{
 const nodes={},events={},frames=[],posCart=new Map();
 let watchdog,camera,stops=0,code="123",status="";
 const element=tag=>({tag,dataset:{},children:[],readyState:3,focus(){},play:async()=>{},append(n){this.children.push(n)},
  insertBefore(n,b){this.children.splice(this.children.indexOf(n),1);this.children.splice(this.children.indexOf(b),0,n)},
  showModal(){this.open=true},close(){this.open=false},setAttribute(){},remove(){},addEventListener(){},removeEventListener(){},
  getAttribute(){return "false"},click(){},classList:{contains:k=>k==="active"}});
 const $=id=>nodes[id]??=element(id);
 $("quickSale").open=true;
 const posCatalog=["Riz","Lait"].map(id=>({id,name:id,price:100,stock:2,business_id:"A"}));
 const ctx={$,posCart,posCatalog,currentBusinessId:"A",performance,scope:1,generation:1,identity:()=>1,
  setTimeout:(fn,ms)=>{if(ms===240)frames.push(fn);else watchdog=fn;return fn},clearTimeout(fn){if(fn===watchdog)watchdog=null;const i=frames.indexOf(fn);if(i>=0)frames.splice(i,1)},addEventListener:(k,f)=>events[k]=f,removeEventListener(){},
  document:{addEventListener(){},removeEventListener(){},body:{append:d=>camera=d},createElement:element,querySelectorAll:()=>camera?.open?[camera]:[]},
  navigator:{mediaDevices:{getUserMedia:async()=>({getTracks:()=>[{stop:()=>stops++}]})}},
  t:f=>f,tr:f=>f,formatMoney:String,posAllowed:()=>true,registerBusy:false,posBusy:false,
  validCode:Boolean,frameCode:async()=>code,local:async()=>[{id:"Riz",code:"123"},{id:"Lait",code:"456"}],
  fail:userMessage=>{throw {userMessage}},unavailable:()=>"Erreur",drawPos(){},setMessage(){},
  same:()=>true,multi:true,busy:false,find:id=>posCatalog.find(p=>p.id===id),el:id=>$("qs"+id),
  notice:(m="")=>{status=m;$("qsMessage").textContent=m},render(){},announce(){},cart:()=>[...posCart.values()],money:String};
 ctx.window=ctx;ctx.total=()=>ctx.posTotal();
 vm.runInNewContext(section(app,"function posTotal()","function posPaymentState")+section(app,"function changePos(","function drawPos(")+
   section(quick,"  function change(id,n)","  async function charge(")+section(commerce,"let stopQuickCamera","function scan(product")+
   section(commerce,"function lookupCode","bar.onsubmit"),ctx);
 const scan=async value=>{code=value;await frames.shift()()};
 await ctx.SamaScanPhone();await new Promise(setImmediate);
 assert.equal(ctx.posTotal(),100);assert.match(status,/Ajouté/);
 await scan("123");assert.equal(ctx.posTotal(),100);
 await scan("456");assert.equal(ctx.posTotal(),200);
 await scan("999");assert.match(status,/inconnu/);assert.equal(ctx.posTotal(),200);
 await scan("123");assert.equal(ctx.posTotal(),300);
 for(let i=0;i<4;i++)await scan("");
 await scan("123");assert.equal(ctx.posTotal(),300);assert.match(status,/stock/);
 camera.children.find(n=>n.textContent?.includes("Voir le panier")).onclick();
 assert.equal(stops,1);assert.equal(camera.open,false);
 posCart.clear();events["sama:sale-recorded"]();
 await ctx.SamaScanPhone();await new Promise(setImmediate);
 assert.equal(ctx.posTotal(),100);assert.equal(camera.open,true);
 const button=label=>camera.children.find(n=>n.textContent?.includes(label));
 const video=camera.children.find(n=>n.tag==="video");
 video.currentTime=1;
 await scan("123");
 const frozen=watchdog;
 await scan("456");
 assert.equal(ctx.posTotal(),100);assert.equal(watchdog,frozen);
 watchdog();
 assert.equal(stops,2);assert.equal(button("Relancer").hidden,false);
 assert.equal(frames.length,0);
 code="456";button("Relancer").onclick();await new Promise(setImmediate);
 assert.equal(ctx.posTotal(),200);
 button("Saisir").onclick();
 const field=camera.children.find(n=>n.tag==="input");
 field.value="123";await button("Ajouter").onclick();
 assert.equal(ctx.posTotal(),300);assert.equal(field.value,"");
 field.value="999";await button("Ajouter").onclick();
 assert.equal(ctx.posTotal(),300);assert.match(status,/inconnu/);
 events["sama:sale-recorded"]();posCart.clear();
 ctx.navigator.mediaDevices.getUserMedia=async()=>{throw {name:"NotAllowedError"}};
 await ctx.SamaScanPhone();
 assert.ok(button("Accès refusé"));assert.equal(button("Relancer").hidden,false);
 button("Fermer").onclick();
 let resolve;
 ctx.local=()=>new Promise(r=>resolve=r);
 const pending=ctx.addByCode("123");
 events["sama:sale-recorded"]();
 resolve([{id:"Riz",code:"123"}]);await pending;
 assert.equal(ctx.posTotal(),0);
});
test("Voice reports use the active shop, respect cashier access and preserve zero",async()=>{
 let calls=0;
 const ctx={norm:s=>s.toLowerCase().replaceAll("é","e"),t:f=>f,money:v=>v+" F",window:{SamaFeatures:{
  getPeriodicReports:async()=>{calls++;return [{business_id:"B",period_end:"2026-11-30",report_type:"monthly",sales_total:999},
   {business_id:"A",period_end:"2026-10-31",report_type:"monthly",snapshot:{totals:{sales_total:700,net_profit:0}}}]},
  getDailyReports:async()=>[{business_id:"A",business_date:"2026-10-31",sales_total:120,net_profit:55}]
 }}};
 vm.runInNewContext(section(quick,"function reportKind(","function microphone("),ctx);
 assert.equal(ctx.reportKind("Rapport mensuel"),"monthly");
 assert.equal(ctx.reportKind("Weekly report"),"weekly");
 assert.equal(ctx.reportKind("Rapooru bés bi"),"daily");
 assert.equal(ctx.reportKind("Vends deux pains"),null);
 const cashier={role:"cashier"};
 assert.match(await ctx.reportSummary("monthly",cashier,"A"),/Seuls/);assert.equal(calls,0);
 assert.doesNotMatch(await ctx.reportSummary("daily",cashier,"A"),/55/);
 const result=await ctx.reportSummary("monthly",{role:"owner"},"A");
 assert.match(result,/700 F/);assert.match(result,/net · 0 F/);assert.doesNotMatch(result,/999/);
});

test("V116.1 mobile optical fallback reads EAN-13 and EAN-8 in both directions, rejects bad checksums",()=>{
 const ctx={};
 vm.runInNewContext(section(commerce,"function decodeRetail(","async function photoCode("),ctx);
 const L=["0001101","0011001","0010011","0111101","0100011","0110001","0101111","0111011","0110111","0001011"];
 const invert=s=>s.replace(/[01]/g,c=>c==="1"?"0":"1");
 for(const [digits,mask] of [["4006381333931","LGLLGG"],["96385074","LLLL"]]){
  const left=digits.slice(-2*mask.length,-mask.length),right=digits.slice(-mask.length);
  const bits="101"+[...left].map((v,i)=>mask[i]==="L"?L[v]:invert([...L[v]].reverse().join(""))).join("")+"01010"+[...right].map(v=>invert(L[v])).join("")+"101";
  const line=[..."0000000000"+bits+"0000000000"].flatMap(c=>Array(3).fill(c==="0"?225:35));
  assert.equal(ctx.retailLine(line),digits);
  assert.equal(ctx.retailLine(line.reverse()),digits);
  assert.equal(ctx.decodeRetail(bits.slice(0,-10)+invert(L[0])+"101"),undefined);
 }
});
