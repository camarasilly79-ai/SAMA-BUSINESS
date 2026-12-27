const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
const file=p=>fs.readFileSync(p,"utf8");
function fixture(role="owner"){
 const store={},sent=[],user={id:"account",created_at:"2026-12-27"},navigator={onLine:false};
 const window={addEventListener(){},SamaStaffSession:{getActiveProfile:()=>({role}),getSessionToken:()=>"session-private"}};
 vm.runInNewContext(file("journey1250.js"),{Date,navigator,window,currentUser:user,currentBusinessId:"shop",supabaseClient:{rpc:async(_,p)=>{sent.push(p);return {data:true}}},document:{addEventListener(){}},setTimeout(){},clearTimeout(){},localStorage:{setItem:(k,v)=>store[k]=v,getItem:k=>store[k],removeItem:k=>delete store[k]}});
 return {store,sent,navigator,user,...window.SamaJourney1250};
}
test("V125.0 • déconnexion et synchronisation sans saisies",async()=>{
 const c=fixture();
 c.mark("d0_productName");c.mark("d0_productName");c.mark("saisie privée");c.mark("d0_productPrice");
 assert.doesNotMatch(JSON.stringify(c.store),/session-private|privée/);
 await c.flush();assert.equal(c.sent.length,0);
 c.navigator.onLine=true;await c.flush();await c.flush();
 assert.equal(c.sent.length,1);assert.equal(c.sent[0].packets.length,2);assert.deepEqual(Object.keys(c.store),[]);
});
test("V125.0 • aucune collecte auprès du personnel ou après vente",()=>{
 for(const role of ["viewer","manager","cashier"]){const c=fixture(role);c.mark("d1");assert.deepEqual(c.store,{})}
 const c=fixture();c.stop();c.mark("sales");assert.deepEqual(c.store,{});
});
test("V125.0 • les six écrans et les champs obligatoires sont identifiés",()=>{
 const demo=file("demo-guidee.html");
 const teach=new Function("stage","n","value","send","const embedded=true,cfg=new Set(['required']);"+demo.slice(demo.indexOf('if(embedded&&cfg.has("required"))'),demo.indexOf('target?.classList.remove("teachTarget");',demo.indexOf("function teach("))));
 const c=fixture();
 for(let i=0;i<6;i++)teach(i,{matches:s=>s==="[data-view]"},null,(_,k)=>c.mark(k));
 for(const [i,id] of [[0,"productName"],[0,"productPrice"],[0,"productCost"],[0,"productStock"],[1,"openingAmount"],[2,"saleProductSearch"],[3,"expenseName"],[3,"expenseAmount"],[4,"countedAmount"]])teach(i,{id,matches:()=>false},"private",(_,k)=>c.mark(k));
 const list=JSON.parse(Object.values(c.store)[0]);assert.equal(list.length,15);assert.ok(list.every(x=>file("crm-fondateur.html").includes('"'+x.k+'"')));
});
test("V125.0 • 24 heures sans activité, reprise et vente terminée",()=>{
 const html=file("crm-fondateur.html"),state=new Function(html.slice(html.indexOf("const milestones1250="),html.indexOf("async function journey1250()"))+"return state1250")();
 const at="2026-12-28T10:00:00Z",r={activity:"2026-12-27T10:00:00Z",phase:"guide",step:"timeout"};
 assert.ok(state(r,at).wait);assert.ok(state(r,at).error);
 assert.ok(!state({...r,phase:"sold"},at).wait);
 const back=state({...r,step:"d1",resumed:at,activity:at},at);assert.ok(back.resumed&&!back.wait&&!back.error);
});