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
ctx.TextEncoder=TextEncoder;
ctx.BluetoothUUID={getService:n=>String(n)};
let sent=[],disconnected=0;
ctx.device={gatt:{connect:async()=>({getPrimaryServices:async()=>[{uuid:String(0xffe0),getCharacteristic:async()=>({properties:{write:true},writeValueWithResponse:async bytes=>sent.push(bytes)})}],disconnect(){disconnected++}})}};
run(part('async function usePrinter','function viewDocument'));
const ean='101'+'0001101'+'0100111'+'0101111'+'0111101'+'0001001'+'0110011'+'01010'+'1000010'+'1000010'+'1000010'+'1110100'+'1000010'+'1100110'+'101';
ctx.pixels=Array.from("0".repeat(12)+ean+"0".repeat(12),c=>Array(3).fill(c==="1"?12:230)).flat();
assert.equal(run('retailLine(pixels)'),"4006381333931");
assert.equal(run('retailLine(pixels.reverse())'),"4006381333931");
assert.equal(run('decodeRetail("101"+"0111101"+"0010011"+"0110001"+"0001101"+"01010"+"1000100"+"1000010"+"1000010"+"1100110"+"101")'),"32507331");
assert.equal(run('decodeRetail("101"+"0111101"+"0010011"+"0110001"+"0001101"+"01010"+"1000100"+"1000010"+"1000010"+"1101100"+"101")'),undefined);
(async()=>{
 await run('usePrinter(device,"Ticket de test avec plusieurs articles",1)');
 assert.ok(sent.length>1&&sent.every(b=>b.length<=20));assert.equal(disconnected,1);
 await assert.rejects(run('usePrinter(device,"test",0)'));assert.equal(disconnected,1);
 await run('bindCode("0012","x",true)');await run('bindCode("0012","x",true)');assert.equal(rows.length,1);
 await assert.rejects(run('bindCode("0012","y",true)'));manager=false;await assert.rejects(run('bindCode("0044","z",true)'));
 const target={tagName:"BODY"};for(const key of ["0","0","1","2","Enter"])handler({key,target,preventDefault(){},stopImmediatePropagation(){}});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(cart.get("x").quantity,1);
 quick=true;await run('addByCode("0012")');assert.equal(seen,"x");rows[0]._conflict=true;await assert.rejects(run('addByCode("0012")'));
 await assert.rejects(run('lastSale()'));manager=true;
 await run('action("print")');assert.equal(visible.id,"s");
 await run('action("bill")');assert.equal(visible.id,"F-s");
 base.sync_status="pending";await run('action("print")');assert.match(visible.title,/provisoire/);
 await assert.rejects(run('action("bill")'));base.sync_status="rejected";await assert.rejects(run('lastSale()'));
 console.log("PASS EAN, reader, offline quick cart, duplicate/conflict, roles, cloud invoice, provisional and rejected tickets");
})().catch(e=>{console.error(e);process.exitCode=1});
