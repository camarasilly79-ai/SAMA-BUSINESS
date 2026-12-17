const vm=require('node:vm'),assert=require('node:assert/strict'),fs=require('node:fs');
const src=fs.readFileSync('commerce.js','utf8');
const part=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));
const base={id:'s',business_id:'A',date:'2026-12-16',items:[{productName:'Mil',quantity:1,lineTotal:400}],total:400};
const rows=[],cart=new Map(),sales=[base],docs=[];
let manager=true,visible,quick=false,handler,seen;
const els={view:{classList:{contains:()=>true}},shell:{classList:{contains:()=>false}}};
const ctx={currentBusinessId:'A',currentBusinessName:'Shop',currentUser:{id:'u'},profile:()=>({id:'p'}),manage:()=>manager,
 window:{SamaQuickScan:id=>seen=id},document:{addEventListener:(n,f)=>handler=f,querySelector:()=>null,createElement:()=>({click(){}})},
 $:id=>id==="view-sales"?els.view:id==="appShell"?els.shell:id==="quickSale"?{open:quick}:null,
 scope:'A',identity:()=>ctx.scope,generation:1,posAllowed:()=>true,valid:()=>true,posBusy:false,registerBusy:false,
 tr:x=>x,fail:userMessage=>{throw Object.assign(Error(userMessage),{userMessage})},posTicket:null,localStorage:{getItem:()=>null},
 local:async(k,f)=>{const a=k==='codes'?rows:docs;if(f)f(a);return a},all:async()=>sales,getLocalRecord:async(_,id)=>sales.find(r=>r.id===id),
 posCatalog:[{id:'x',stock:6,business_id:'A'}],posCart:cart,changePos:(id,quantity)=>cart.set(id,{quantity}),viewDocument:d=>visible=d,
 docStatus:{replaceChildren(){}},performance:{now:()=>1},prompt:()=>"Client",formatMoney:String};
const run=c=>vm.runInNewContext(c,ctx);
run(part('function decodeRetail','async function photoCode')+part('const validCode=','window.SamaProductCodes=')+part('function lookupCode','bar.onsubmit=')+part('let readerText=','function setupDevices')+part('document.addEventListener("keydown",e=>{\n if(e.ctrlKey','async function printBle')+part('function saleKey','window.addEventListener("sama:sale-recorded"')+part('async function lastSale','docs.onclick='));
let clock=100,buzz=0;
ctx.performance.now=()=>clock;
ctx.navigator={vibrate:()=>buzz++};
ctx.Event=Event;
ctx.report=()=>{};
const body={tagName:'BODY'};
async function scan(code,target=body){
 for(const key of [...code,'Enter']){
  clock+=6;
  let stopped=false;
  handler({key,target,preventDefault(){stopped=true},stopImmediatePropagation(){}});
  if(target!==body&&!stopped&&key!=='Enter')target.value+=key;
 }
 await new Promise(resolve=>setImmediate(resolve));
}
(async()=>{
 await run('bindCode("12","x",true)');
 await scan('12');await scan('12');
 assert.equal(cart.get('x').quantity,1);assert.equal(buzz,1);
 clock+=500;await scan('12');assert.equal(cart.get('x').quantity,2);
 await scan('00000');assert.equal(buzz,2);
 for(const id of ['qsReceived','posReceived','qsQty']){
  const target={id,tagName:'INPUT',value:'450',dispatchEvent(){}};
  await scan('12345678',target);
  assert.equal(target.value,'450');
 }
 quick=true;
 ctx.window.SamaQuickScan=id=>{if(id)cart.set(id,{quantity:3})};
 await scan('12');await scan('12');assert.equal(buzz,3);
 clock+=500;await scan('12');assert.equal(buzz,3);
 assert.ok(fs.readFileSync('quick-sale.js','utf8').includes('<button type="button" id="qsScan"'));
 console.log('PASS short codes, duplicates, amount protection, vibration only after addition');
})().catch(e=>{console.error(e);process.exitCode=1});
