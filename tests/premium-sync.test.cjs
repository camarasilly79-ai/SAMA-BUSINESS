// Run with node --test tests/premium-sync.test.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const app=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8');
const start=app.indexOf('async function drainPending(');
assert.ok(start>=0);
const sync=app.slice(start,app.indexOf('\n}',start)+2);
function fixture(){
 const sent=[],acked=[],retry=[];
 let profile={id:'A',role:'cashier'};
 const queue=['create_cart_sale','create_sale_idempotent'].map((action,i)=>({
   id:'op'+i,business_id:'shop',operator_id:'A',operator_role:'cashier',entity:'sale',
   action,payload:{sale_id:'sale'+i},status:'pending',createdAt:new Date(i).toISOString()
 }));
 const gateway={call:async(action,payload)=>{sent.push(payload.sale_id);return payload.sale_id}};
 const ctx={navigator:{onLine:true},db:{},currentBusinessId:'shop',CustomEvent,window:{dispatchEvent(){},
    SamaGateway:gateway,SamaStaffSession:{getActiveProfile:()=>profile,getSessionToken:()=>true}},
   all:async()=>queue,refreshConnectionStatus:async()=>{},acknowledgeOperation:async op=>acked.push(op.id),
   reschedulePending:async(op,patch)=>retry.push({...op,...patch}),getHttpStatus:()=>503,isPermanentSyncFailure:()=>false,
   console:{warn(){},error(e,reason){throw reason}}};
 const run=vm.runInNewContext(app.slice(app.indexOf('function confirmedWrite('),start)+'('+sync+')',ctx);
 return {run,queue,sent,acked,retry,gateway,ctx,change:p=>profile=p};
}
test('Deux ventes en attente restent attachées au profil initial',async()=>{
 const f=fixture();f.ctx.navigator.onLine=false;await f.run();assert.deepEqual(f.sent,[]);
 f.ctx.navigator.onLine=true;
 for(const role of ['cashier','manager','owner']){
   f.change({role,id:'B'});await f.run();assert.deepEqual(f.sent,[]);assert.deepEqual(f.acked,[]);
 }
 f.change({role:'cashier',id:'A'});await f.run();assert.deepEqual(f.acked,['op0','op1']);
});
test('Une autre boutique et les opérations sans commerce restent intactes',async()=>{
 const f=fixture();f.queue[0].business_id='other';f.queue[1].business_id=null;
 f.ctx.console.error=()=>{};await f.run();assert.deepEqual(f.sent,[]);
});
test('Erreur réseau, conservation de la référence avant nouvelle tentative',async()=>{
 const f=fixture();f.gateway.call=async()=>{throw Error('network')};await f.run();
 assert.deepEqual(f.acked,[]);assert.equal(f.retry.length,1);assert.equal(f.retry[0].payload.sale_id,'sale0');
 assert.equal(f.retry[0].status,'pending');assert.equal(f.retry[0].operator_id,'A');
});
test('Changement de profil pendant la synchronisation',async()=>{
 const f=fixture();f.gateway.call=async(_,payload)=>{f.change({role:'cashier',id:'B'});return payload.sale_id};
 await f.run();assert.deepEqual(f.acked,['op0']);
});
test('Compatibilité de la file précédente sans identifiant opérateur',async()=>{
 const f=fixture();delete f.queue[0].operator_id;await f.run();assert.deepEqual(f.acked,['op0','op1']);
});
test('Retrait bloqué seulement pour le vendeur ayant une vente locale en attente',async()=>{
 const owner={role:'owner'},calls=[];
 const ctx={currentBusinessId:'A',CustomEvent,window:{dispatchEvent(){},SamaStaffSession:{getActiveProfile:()=>owner}},
   all:async()=>[{business_id:'A',entity:'sale',operator_id:'seller',status:'pending'}],
   call:async(action,body)=>calls.push(body.staff_id)};
 const method=app.slice(app.indexOf('async removeMember('),app.indexOf('// Enregistrer le PIN du propriétaire'));
 const api=vm.runInNewContext('({'+method+'})',ctx);
 await assert.rejects(api.removeMember('seller',''),/Synchronisez/);
 await api.removeMember('other','');assert.deepEqual(calls,['other']);
});
