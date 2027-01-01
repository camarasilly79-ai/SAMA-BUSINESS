const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const demo=fs.readFileSync("demo-guidee.html","utf8"),pilot=fs.readFileSync("pilot.js","utf8");
function part(s,a,b){const i=s.indexOf(a),j=s.indexOf(b,i);assert.ok(i>=0&&j>i,a);return s.slice(i,j)}
test("V125.1 • reprise sans répéter les opérations déjà terminées",()=>{
 const resume=new Function("pref","let stage;"+part(pilot,"stage=Math.max(0,Math.min(3,","paintDemo();")+"return stage");
 for(const [i,n] of [[0,0],[1,1],[2,2],[3,3],[4,3],[5,3],["",0]])assert.equal(resume(()=>i),n);
});
test("V125.1 • bénéfice et absence de dépense dans le parcours court",()=>{
 const totals=new Function("stage","$","amount","status","milk","t","transport",part(demo,"const sample=","function usable()")+part(demo,"function totals()","function checkpoint(")+"totals()");
 const nodes={},el=k=>nodes[k]??={};
 for(const [stage,value] of [[3,150],[5,-50]]){
  totals(stage,el,x=>x,()=>{},"lait",x=>x,"transport");
  assert.equal(nodes.profit.textContent,value);
  assert.equal(nodes.revenue.textContent,500);
  assert.equal(nodes.expenses.textContent,stage===3?0:200);
 }
 const guide=new Function("stage","express","showProfit","teach","nav","t",part(demo,"function guide(){","function sale(){")+"guide()");
 for(const short of [true,false]){
  const reached=[];guide(3,short,()=>reached.push("profit"),n=>reached.push(n),x=>x,x=>x);
  assert.deepEqual(reached,[short?"profit":"expenses"]);
 }
});
test("V125.1 • seules les étapes successives de la bonne démo terminent le guide",()=>{
 const handler=part(pilot,'window.addEventListener("message",e=>{','modal.oncancel=');
 const setup=new Function("window","mandatory","checkGuide","demoWindow","stop",'let stage=0;const currentRun=()=>true,pref=()=>{},checkpoint1250=()=>{},logout=()=>{};'+handler);
 for(const [required,count] of [[true,4],[true,6],[false,6]]){
  let listener,finish=0,exit=0;const source={},w={frame:{contentWindow:source,isConnected:true}};
  setup({addEventListener:(k,cb)=>listener=cb},required,()=>finish++,w,()=>exit++);
  const send=(event,value,from=source)=>listener({source:from,data:{tour:"sama12431",event,value}});
  send("ready",count);send("progress",count-1);send("finish");assert.equal(finish+exit,0);
  for(let i=1;i<count;i++)send("progress",i);
  send("finish",0,{});assert.equal(finish+exit,0);send("finish");
  assert.equal(finish,Number(required));assert.equal(exit,Number(!required));
 }
});
test("V125.1 • le bénéfice est distingué des dépenses dans le suivi",()=>{
 for(const file of ["journey1250.js","crm-fondateur.html"])assert.ok(fs.readFileSync(file,"utf8").includes('"d3_profit"'));
 assert.match(demo,/profitFinish"\?"_profit"/);
 assert.match(pilot,/if\(mandatory\).*params.set\("express","1"\)/);
});
test("V125.3 • saisie libre et exemples sans clavier",()=>{
 const code=part(demo,"const sample=","function updateNext()")+part(demo,"function commitField()","nextField.onclick=");
 const run=new Function("id","value","expected","type","min",`let milk,transport,steps=0,moving=false;
 const target={id,value,type,min,get valueAsNumber(){return this.value===""?NaN:Number(this.value)},blur(){}},proceed=()=>steps++;
 `+code+"commitField();return {milk,transport,steps,sample}");
 for(const name of ["Riz","Lait caillé","🍌","Xale & fils"]){
  const r=run("productName",name,"Lait","text");
  assert.equal(r.milk,name);assert.equal(r.steps,1);
 }
 assert.equal(run("expenseName","Taxi","Transport","text").transport,"Taxi");
 assert.equal(run("productName","  ","Meew","text").milk,"Meew");
 assert.equal(run("productPrice","1250","500","number","1").sample.productPrice,1250);
 assert.equal(run("productCost","0","350","number","0").sample.productCost,0);
 assert.equal(run("productStock","0","10","number","0").sample.productStock,10);
});
