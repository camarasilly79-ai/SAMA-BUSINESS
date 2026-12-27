const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const read=p=>fs.readFileSync(p,'utf8'),app=read('app.js');
function part(start,end){
 const i=app.indexOf(start),j=app.indexOf(end,i+start.length);
 assert.ok(i>=0&&j>i,start);
 return app.slice(i,j);
}
test('V124.7 • la même démo wolof dans les quatre points d’accès',()=>{
 const url=read('vitrine.html').match(/https:\/\/vt\.tiktok\.com\/[^"]+/)[0];
 for(const file of ['index.html','guide.html','help.html','video.html']){
  const html=read(file);
  assert.ok(html.includes('href="'+url+'" target="_blank" rel="noopener noreferrer"'),file);
  if(file!=='video.html')assert.ok(html.includes('href="video.html"'));
 }
 assert.equal((read('video.html').match(/<button data-sec=/g)||[]).length,23);
});
const profile={role:'owner'},window={samaOnline:()=>true,SamaStaffSession:{getActiveProfile:()=>profile,getSessionToken:()=>true}};
test('V124.7 • contrôle des rapports après panne puis limitation des requêtes',async()=>{
 let n=0;
 const check=new Function('window','call','const currentBusinessId="b",checkedReports=new Map();return ({'+part('async claimReports(shop','getProducts: function')+'}).claimReports')(window,async()=>{
  if(++n===1)throw Error("offline");
  if(n===2)return {business_id:'a',reports:[]};
  return {business_id:'b',reports:[]};
 });
 await assert.rejects(check('b'));await assert.rejects(check('b'));
 assert.deepEqual((await check('b')).reports,[]);
 await check('b');assert.equal(n,3);
 await check('b',true);assert.equal(n,4);
});
test('V124.7 • une reprise après deux écritures pendant la même synchronisation',async()=>{
 let finish,count=0;
 const flight=new Promise(r=>finish=r);
 const save=new Function('window','syncFlight','syncPendingOperations','const currentBusinessId="b";'+part('function savePending(tx,op)','function belongsToCurrentBusiness')+'return savePending')(window,flight,()=>count++);
 const listeners=[],tx={objectStore:()=>({put(){}}),addEventListener:(name,cb)=>{assert.equal(name,'complete');listeners.push(cb)}};
 for(const attempts of [0,0,1])save(tx,{business_id:'b',status:'pending',attempts,entity:'sale'});
 assert.equal(listeners.length,2);listeners.forEach(cb=>cb());assert.equal(count,0);
 finish();await flight;assert.equal(count,1);
});
test('V124.7 • une vente exige la caisse du jour et résiste au double appui',async()=>{
 let n=0,day='2026-12-26';
 const win={...window,SamaFeatures:{getTodayRegister:async()=>({status:'open',business_date:day,business_id:'b'})}};
 const guard=new Function('window','const currentBusinessId="b",getDakarDateKey=()=>"2026-12-27",offlineCopy=s=>s,canOperateRegister=()=>true,setMessage=()=>{};'+part('let registerBusy = false;','// L\'accusé local')+'return guardRegisterAction')(win);
 const submit=guard(()=>n++,'sale',true),event={preventDefault(){}};
 await submit(event);assert.equal(n,0);
 day='2026-12-27';await Promise.all([submit(event),submit(event)]);assert.equal(n,1);
});
test('V124.7 • aucune relance périodique masquée ou en parallèle',async()=>{
 const doc={hidden:true};let n=0;
 const retry=new Function('document','window','syncPendingOperations','const currentBusinessId="b";let syncRetryRunning=false;'+part('async function retryQueue1247','setInterval(retryQueue1247')+'return retryQueue1247')(doc,window,async()=>n++);
 await retry();assert.equal(n,0);
 doc.hidden=false;await Promise.all([retry(),retry()]);assert.equal(n,1);
});