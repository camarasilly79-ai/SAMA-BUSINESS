const assert=require('node:assert/strict');
const src=require('node:fs').readFileSync('performance.js','utf8');
const predict=require('node:vm').runInNewContext(src.slice(src.indexOf('function predictWeek'),src.indexOf(' const owner='))+';predictWeek');
const day='2026-12-14';
const rows=Array.from({length:42},(_,i)=>({business_id:'A',business_date:new Date(Date.parse(day)-(i+1)*86400000).toISOString().slice(0,10),net_sales_total:i%7===6?20000:10000}));
const run=r=>predict(r,'A',day);
assert.equal(run(rows).days[0].value,20000);
assert.equal(run(rows).errorRate,0);
assert.ok(run(rows.slice(0,27)).error);
assert.ok(run(rows.slice(4)).error);
assert.ok(run([...rows,rows[0]]).error);
assert.equal(run(rows.filter((_,i)=>i%7!==6)).days.length,6);
assert.equal(run([...rows,{...rows[0],business_id:'B'}]).days.length,7);
assert.ok(run(rows.map((r,i)=>i<7?{...r,net_sales_total:100}:r)).error);
assert.ok(run(rows.map(r=>({...r,net_sales_total:0}))).error);

const analyse=require('node:vm').runInNewContext(src.slice(src.indexOf('function analyseOperations'),src.indexOf(' function operationsPanel'))+';analyseOperations',{getDakarDateKey:d=>d.toISOString().slice(0,10)});
const product={business_id:'A',id:'p',name:'Pain',stock_quantity:4,low_stock_threshold:2,created_at:'2026-01-01'};
const sales=rows.slice(0,14).map(r=>({business_id:'A',status:'completed',occurred_at:r.business_date,sale_items:[{id:'i',product_id:'p',quantity:3}],sale_returns:[{sale_item_id:'i',quantity:1,restock:true}]}));
const spend=rows.slice(0,5).map(r=>({business_id:'A',category:'transport',amount:1000,occurred_at:r.business_date}));
const high={...spend[0],occurred_at:day,amount:3000};
const check=(p=product,r=rows.slice(0,14),s=sales,e=[...spend,high])=>analyse('A',day,r,[p],s,e);
assert.equal(check().stock[0].days,2);
assert.equal(check().stock[0].order,10);
assert.equal(check().alerts[0].typical,1000);
assert.equal(check({...product,stock_quantity:15}).stock.length,0);
assert.equal(check({...product,stock_quantity:0},rows.slice(0,6)).stock[0].order,null);
assert.equal(check({...product,created_at:day}).stock.length,0);
assert.equal(check(product,undefined,[...sales,{...sales[0],business_id:'B'}]).stock[0].order,10);
assert.equal(check(product,undefined,[],[...spend,{...high,business_id:'B'}]).alerts.length,0);
assert.equal(check(product,undefined,[],[...spend.slice(1),high]).skipped,1);
assert.equal(check(product,undefined,[],[...spend,{...high,amount:1999}]).alerts.length,0);
assert.equal(check(product,undefined,sales.map(s=>({...s,sale_returns:[]}))).stock[0].order,17);
assert.equal(check(product,undefined,sales.map(s=>({...s,status:'cancelled'}))).stock.length,0);


const chat=require('node:vm').runInNewContext(src.slice(src.indexOf('function predictWeek'),src.indexOf(' const owner='))+';({questionType,profitAnswer,answerQuestion})',{getDakarDateKey:d=>d.toISOString().slice(0,10),date:d=>d});
assert.equal(chat.questionType("Pourquoi mon bénéfice a-t-il baissé cette semaine ?"),"profit");
assert.equal(chat.questionType("Quels produits dois-je commander demain ?"),"stock");
assert.equal(chat.questionType("Dépenses atypiques ?"),"expense");
assert.equal(chat.questionType("Prévisions demain ?"),"tomorrow");
assert.equal(chat.questionType("Bénéfice du mois ?"),"");
assert.equal(chat.questionType("Bonjour"),"");
const report={business_id:"A",business_date:day,net_sales_total:11000,net_profit:3000,cost_of_goods:5000,expenses_total:3000};
const previous={...report,business_date:"2026-12-07",net_sales_total:10000,net_profit:5000,expenses_total:1000,cost_of_goods:4000};
const profit=(...rs)=>chat.profitAnswer(rs,"A",day,String);
assert.match(profit(report,previous),/3000 contre 5000 \(-2000\)/);
assert.match(profit(report,previous),/Dépenses · -2000/);
assert.equal(profit(report,previous,{...report,business_id:"B"}),profit(report,previous));
assert.match(profit(report),/Aucune clôture/);
assert.match(profit(report,report,previous),/Deux rapports/);
assert.match(profit(report,{...previous,expenses_total:null}),/incomplets/);
(async()=>{
 const gateway={getDailyReports:async()=>rows,getProducts:async()=>[product],getSales:async()=>sales,getExpenses:async()=>[...spend,{...high,name:"Taxi"}]};
 const ask=t=>chat.answerQuestion(t,"A",day,gateway,String);
 assert.match(await ask("expense"),/Taxi · 3000/);
 assert.match(await ask("stock"),/Pain · stock 4/);
 assert.match(await ask("tomorrow"),/10000/);
 assert.match(await ask("forecast"),/2026-12-14/);
})().catch(e=>{console.error(e);process.exitCode=1});

for (const [q,last,expected] of [
 ["Ñaata laa jaay tey ?","","sales"],["Lan laa war a jënd ?","","stock"],
 ["Te suba ?","sales","tomorrow"],["Et demain ?","forecast","tomorrow"],
 ["Et demain ?","expense",""],["Donne-moi des conseils","","advice"],
 ["Lan laa war a def ?","","advice"],["Depaas yi tey","","expense"],
 ["Combien vais-je vendre demain ?","","tomorrow"],["Supprime les dépenses","",""],
 ["Et pourquoi ?","profit","profit"],["Combien ai-je vendu aujourd’hui ?","","sales"]
]) assert.equal(chat.questionType(q,last),expected,q);
(async()=>{
 const g={getDailyReports:async()=>rows,getProducts:async()=>[product],getExpenses:async()=>[],getSales:async()=>[
  ...sales,{business_id:"A",occurred_at:day,status:"completed",total_amount:100},
  {business_id:"B",occurred_at:day,status:"completed",total_amount:999},
  {business_id:"A",occurred_at:day,status:"cancelled",total_amount:500}]};
 const ask=(t,wo)=>chat.answerQuestion(t,"A",day,g,String,wo);
 assert.match(await ask("sales",true),/Njaay.*1 · 100$/);
 assert.match(await ask("advice"),/Pain/);
 assert.match(await ask("stock",true),/Li des/);
 assert.match(await ask("tomorrow",true),/suba/);
})().catch(e=>{console.error(e);process.exitCode=1});

{
 const elements=[];
 let rec,active=true;
 const context={window:{SpeechRecognition:class{
   start(){rec=this}
   abort(){this.cancelled=true}
 }},document:{getElementById:()=>({value:"wo"})},node:(parent,tag,textContent)=>{
   const el={tag,textContent,style:{},setAttribute(){}};elements.push(el);return el;
 }};
 const voice=require('node:vm').runInNewContext(src.slice(src.indexOf(" let stopVoice="),src.indexOf(" function profitAnswer"))+";({voiceControl,stop:()=>stopVoice()})",context);
 const input={value:"",focus(){}};
 voice.voiceControl({},input,()=>active,()=>false);
 const mic=elements.find(x=>x.tag==="button");
 const transcript={results:[[{transcript:"Ñaata laa jaay tey ?"}]]};
 mic.onclick();assert.equal(rec.lang,"wo-SN");
 rec.onresult(transcript);assert.equal(input.value,"Ñaata laa jaay tey ?");
 input.value="";mic.onclick();voice.stop();assert.ok(rec.cancelled);
 rec.onresult(transcript);assert.equal(input.value,"");
 mic.onclick();active=false;rec.onresult(transcript);assert.equal(input.value,"");
 active=true;mic.onclick();mic.onclick();rec.onerror();assert.match(elements.at(-1).textContent,/indisponible/);
 delete context.window.SpeechRecognition;
 voice.voiceControl({},input,()=>active,()=>false);
 assert.match(elements.at(-1).textContent,/clavier/);
}

for(const [q,last,want] of [['How much did I sell today?','','sales'],['What should I order tomorrow?','','stock'],['Why did my profit fall this week?','','profit'],['Unusual expenses today','','expense'],['Sales forecast','','forecast'],['And tomorrow?','sales','tomorrow'],['Delete sales today','',''],['Sales last month','',''],['Pay expenses','','']])assert.equal(chat.questionType(q,last),want,q);
(async()=>{const gateway={getDailyReports:async()=>rows,getProducts:async()=>[product],getSales:async()=>[{business_id:'A',status:'completed',occurred_at:day,total_amount:100},{business_id:'B',status:'completed',occurred_at:day,total_amount:999}],getExpenses:async()=>[]};assert.match(await chat.answerQuestion('sales','A',day,gateway,String,'en'),/Gross sales synced today.*1 · 100$/);assert.match(await chat.answerQuestion('forecast','A',day,gateway,String,'en'),/Estimated net sales/);assert.match(await chat.answerQuestion('expense','A',day,gateway,String,'en'),/Unusual expenses today/);assert.match(await chat.answerQuestion('unknown','A',day,gateway,String,'en'),/^$/);assert.match(chat.profitAnswer([report,previous],'A',day,String,'en'),/Net profit 3000 versus 5000/);})().catch(e=>{console.error(e);process.exitCode=1});
