const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm');
const src=require('node:fs').readFileSync('app.js','utf8');
function fixture(){
 const data=new Map(),profile={},message={},events=[],button={},status={};
 const form={dataset:{supplierPayment:'p'},elements:{amount:{value:'3000'},method:{value:'cash'}},querySelector:q=>q==='button'?button:status};
 const db={transaction(){
   const request={},tx={objectStore:()=>({get(id){request.result=data.get(id);queueMicrotask(()=>{request.onsuccess();tx.oncomplete()});return request},put:r=>data.set(r.id,r)})};return tx;
 }};
 const c={db,crypto,formatMoney:String,currentBusinessId:'A',supplierDebtRows:[{id:'p',remaining:10000,supplier_name:'test'}],supplierPaymentBusy:false,
   purchaseAllowed:()=>true,window:{samaOnline:()=>true,SamaStaffSession:{getActiveProfile:()=>profile},SamaGateway:{call:async(a,p)=>{
    if(a==='get_supplier_debts')return [{id:'p',remaining:c.balance}];
    events.push(p);if(c.fail)throw Error("timeout");
    return {id:p.id};
   }}},balance:10000,confirm:()=>true,$:()=>message,refreshCashInterface:async()=>{c.refreshed=true},
   loadSupplierDebts:async()=>{c.supplierDebtRows[0].remaining=7000;return true}};
 vm.runInNewContext(src.slice(src.indexOf('function supplierPaymentReference'),src.indexOf('function setupSupplierDebts')),c);
 return {c,message,events,submit:()=>c.submitSupplierPayment({target:{closest:()=>form},preventDefault(){}})};
}
test('supplier preview: cash only, no excess or fractional FCFA',()=>{
 const {c}=fixture();
 assert.match(c.supplierPaymentPreview(10000,3000,'cash'),/7000.*\nSortie de caisse · 3000/);
 for(const m of ['wave','orange_money','other'])assert.match(c.supplierPaymentPreview(3000,3000,m),/Aucun retrait/);
 for(const n of [0,-1,3001,1.5])assert.throws(()=>c.supplierPaymentPreview(3000,n,'cash'));
});
test('timeout then retry keeps reference; distinct balance creates a new one',async()=>{
 const {c,events,submit,message}=fixture();
 c.fail=true;await submit();c.fail=false;await Promise.all([submit(),submit()]);
 assert.equal(events.length,2);assert.equal(events[0].id,events[1].id);
 assert.notEqual(events[0].id,await c.supplierPaymentReference('A','p',7000,3000,'cash'));
 assert.match(message.textContent,/7000/);assert.ok(c.refreshed);
});
test('changed balance or session prevents payment',async()=>{
 const {c,events,submit,message}=fixture();
 c.balance=7000;await submit();assert.equal(events.length,0);assert.match(message.textContent,/Solde modifié/);
 c.balance=7000;const attempt=submit();c.currentBusinessId='B';await attempt;assert.equal(events.length,0);
});
