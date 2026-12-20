"use strict";
(()=>{
for(const [fr,[en,wo]] of Object.entries({
 "L’essentiel pour gérer sa boutique.": [
  "The essentials for your shop.",
  "Li sa bitig soxla."
 ],
 "Produits, stock et alertes": [
  "Products, stock and alerts",
  "Mbir yi, stok ak yégle yi"
 ],
 "Rapports journaliers et hebdomadaires": [
  "Daily and weekly reports",
  "Rapooru bés ak ayu-bés"
 ],
 "Pour les commerces en croissance.": [
  "For growing businesses.",
  "Ngir bitig yiy màgg."
 ],
 "Tout Starter, plus": [
  "Everything in Starter, plus",
  "Lépp lu ci Starter ak"
 ],
 "Rapports mensuels et trimestriels": [
  "Monthly and quarterly reports",
  "Rapooru weer ak ñetti weer"
 ],
 "Le pilotage complet de son entreprise.": [
  "Manage your entire business.",
  "Saytu sa liggéey bépp."
 ],
 "Tout Business, plus": [
  "Everything in Business, plus",
  "Lépp lu ci Business ak"
 ],
 "Rapports semestriels et annuels": [
  "Half-year and annual reports",
  "Rapooru juróom-benn weer ak at"
 ],
 "Vente rapide, retours et reçus imprimables": [
  "Quick sales, returns and printable receipts",
  "Jaay léegi, delloo ak móol tike"
 ],
 "Partage des reçus par WhatsApp": [
  "Share receipts via WhatsApp",
  "Séddoo tike ci WhatsApp"
 ],
 "Caisse, dépenses et bénéfices": [
  "Cash register, expenses and profit",
  "Kese, génne ak njariñ"
 ],
 "Crédits clients et remboursements partiels": [
  "Customer credit and partial repayments",
  "Boru kiliyaan ak fey ndànk-ndànk"
 ],
 "Propriétaire et gestionnaire": [
  "Owner and manager",
  "Boroom ak saytukat"
 ],
 "Hors connexion après une première connexion": [
  "Offline after the first sign-in",
  "Doxal te amul internet gannaaw njëkk a dugg"
 ],
 "Français, wolof et anglais": [
  "French, Wolof and English",
  "Farañse, wolof ak àngale"
 ],
 "Profil caissier et panier multiproduit": [
  "Cashier profile and multi-item cart",
  "Palaasu caissier ak jaay ay mbir benn yoon"
 ],
 "Fournisseurs, achats groupés et dettes": [
  "Suppliers, bulk purchases and debts",
  "Fournisèer yi, jënd yu bokk ak bor"
 ],
 "Devis et factures": [
  "Quotes and invoices",
  "Devis ak faktuur"
 ],
 "Codes-barres et impression Bluetooth compatible (pilote)": [
  "Barcodes and compatible Bluetooth printing (pilot)",
  "Kood ak móol ci Bluetooth bu ànd (ci seetlu)"
 ],
 "Échéances et relances manuelles des clients": [
  "Due dates and manual customer reminders",
  "Bésub fey ak fàttali kiliyaan yi"
 ],
 "Inventaires et mouvements de stock": [
  "Inventory counts and stock movements",
  "Limu stok ak dugg ak génn"
 ],
 "Statistiques détaillées": [
  "Detailed statistics",
  "Xibaar yu leer"
 ],
 "Gestion et changement de boutique": [
  "Manage and switch stores",
  "Saytu ak soppi bitig"
 ],
 "Équipes et transferts de stock entre boutiques": [
  "Teams and stock transfers across stores",
  "Ékip ak yóbbu stok ci beneen bitig"
 ],
 "Ventes, bénéfices et dépenses consolidés": [
  "Combined sales, profit and expenses",
  "Njaay, njariñ ak génne ci bitig yépp"
 ],
 "Suivi des stocks et caisses du groupe": [
  "Stock and cash registers across stores",
  "Stok ak kese ci bitig yépp"
 ],
 "Objectifs de vente et indicateurs avancés": [
  "Sales goals and advanced metrics",
  "Li ñu bëgg jaay ak xibaaru liggéey"
 ],
 "Prévisions locales et alertes intelligentes (pilote)": [
  "Local forecasts and smart alerts (pilot)",
  "Xalaatu njaay ak yégle yu xarañ (ci seetlu)"
 ]
})){
 translations.en[fr]=en;
 translations.wo[fr]=wo;
}
applyLanguage($("language")?.value||"fr");
const tr=(fr,en,wo)=>({en,wo}[$("language")?.value]||fr);
const profile=()=>window.SamaStaffSession?.getActiveProfile?.();
const manage=()=>currentBusinessId && ["owner","manager"].includes(profile()?.role);
const plus=()=>["business","premium"].includes(getEffectiveSubscriptionPlan());
const canCredit=()=>manage()||!!(currentBusinessId&&profile()?.role==="cashier"&&plus()&&valid());
const day=()=>new Date().toISOString().slice(0,10);
const valid=()=>subscriptionAllowsNewWrites(currentSubscription);
const safe=val=>escapeHTML(String(val));
const panel=document.createElement("details");
panel.className="panel sb-tools";
panel.hidden=true;
$("posHub").before(panel);
const bar=document.createElement("div");
bar.className="sb-tools";
$("posSearch").after(bar);
const docs=document.createElement("div");
const papers=document.createElement("details"),paperLabel=document.createElement("summary");
papers.className="sb-tools sale-papers";
$("posLastTicket").after(papers);
papers.append(paperLabel,$("posLastTicket"),docs);
const legacyPrint=$("posLastTicket");legacyPrint.style.setProperty("display","none","important");
const docStatus=document.createElement("p");docStatus.setAttribute("role","status");papers.append(docStatus);
let scope, generation=0;
const unavailable=()=>tr("Opération impossible. Vérifiez les données et le stockage local.","Check the data and local storage.","Seetal say xibaar ak dencukaay bi.");
function report(error){
 if(error?.name!=="AbortError") setMessage("posStatus",error?.userMessage||unavailable(),true);
}
function fail(userMessage){throw Object.assign(new Error(),{userMessage})}
// One business record per store. Read and mutation share a transaction across tabs.
// Keep the ledger, stock, sales and queue in one IndexedDB transaction.
// Import the previous book on first use without replaying historical pickups.
async function local(store,change,mode="edit",event=null){
 if(store!=="credits")return legacyLocal(store,change,mode);
 const key=currentBusinessId,version=generation,actor=profile(),id="ledger-v118:"+key;
 const same=()=>key===currentBusinessId&&version===generation&&scope===identity()&&actor===profile()&&canCredit();
 if(!same())throw Error();
 let seed;
 if(!(await getLocalRecord("app_context",id)))seed=await legacyLocal(store,null,"snapshot");
 if(!same())throw Error();
 const result=await new Promise((resolve,reject)=>{
  const tx=db.transaction(event?["app_context","sync_queue","sales","products"]:["app_context"],"readwrite");
  const ctx=tx.objectStore("app_context"),request=ctx.get(id);
  let output,reason;
  tx.onabort=()=>reject(reason||tx.error||Error());
  tx.oncomplete=()=>resolve(output);
  request.onsuccess=()=>{
   try{
    if(!same()||(change&&!valid()))throw Error();
    const record=request.result||{id,business_id:key,rows:seed.rows,cursor:seed.cursor};
    const rows=record.rows;
    if(change){
     if(mode==="edit")upgradePayments(rows);
     const prior=new Map(rows.map(r=>[r.id,JSON.stringify(r)]));
     change(rows,record);
     if(mode==="edit"){
      const changed=rows.filter(r=>prior.get(r.id)!==JSON.stringify(r));
      for(const row of changed)delete row._saved;
      if(event)stageCredit(tx,key,actor,event,changed);
     }
    }
    if(change||!request.result)ctx.put(record);
    output=mode==="snapshot"?{rows,cursor:record.cursor}:rows;
   }catch(error){reason=error;tx.abort()}
  };
 });
 if(change&&mode==="edit"){
  notice(tr("En attente de synchronisation","Waiting for sync","Xaar yeesal"));
  schedule();
 }
 return result;
}
function stageCredit(tx,key,actor,event,changed){
 if(!changed.length||changed.length>40)fail(tr("Réglez au maximum 40 retraits à la fois.","Settle up to 40 pickups at once.","Feyal 40 jël rekk ci benn yoon."));
 const {register_id,occurred_at}=event;
 const row=changed[0],lines=event.sale?row.lines:[];
 const payload={register_id,occurred_at,records:changed.map(wire),lines:lines.map(l=>({product_id:l.id}))};
 if(event.sale){
  if(changed.length!==1||!lines.length||new Set(lines.map(l=>l.id)).size!==lines.length)throw Error();
  payload.sale_id=row.id;
  const items=lines.map(l=>({productId:l.id,productName:l.name,unitPrice:l.price,quantity:l.quantity,lineTotal:l.quantity*l.price}));
  const products=tx.objectStore("products");
  let left=lines.length;
  for(const [i,l] of lines.entries()){
   const req=products.get(l.id);
   req.onsuccess=()=>{
    const p=req.result;
    if(!p||p.business_id!==key||!Number.isSafeInteger(l.quantity)||l.quantity<=0||!Number.isFinite(Number(p.stock))||Number(p.stock)<l.quantity||Number(p.price)!==l.price||p.name!==l.name){tx.abort();return}
    items[i].unitCost=Number(p.cost||0);
    products.put({...p,stock:Number(p.stock)-l.quantity});
    if(!--left)tx.objectStore("sales").add({id:row.id,business_id:key,register_id,productName:lines.map(l=>l.name).join(" + "),items,
     quantity:lines.reduce((a,l)=>a+l.quantity,0),total:row.amount,payment:"credit",received:0,change:0,date:occurred_at,status:"completed",sync_status:"pending"});
   };
  }
 }
 savePending(tx,{id:uuid(),business_id:key,operator_id:actor.id,operator_role:actor.role,operator_name:actor.full_name,entity:"credit",action:"sync_credit",payload,status:"pending",attempts:0,createdAt:occurred_at,updatedAt:occurred_at});
}
async function creditWrite(sale,change){
 if(window.samaCreditBusy||registerBusy||posBusy)throw Error();
 window.samaCreditBusy=true;
 const key=currentBusinessId,actor=profile();
 try{
  const r=await window.SamaFeatures.getTodayRegister();
  if(!r||r.status!=="open"||r.business_id!==key||Date.parse(r.opened_at)>Date.now())
   fail(tr("Ouvrez la caisse avant cette opération.","Open the register first.","Ubbil kees bi ba noppi."));
  if(key!==currentBusinessId||actor!==profile()||!canCredit())throw Error();
  const stamp={register_id:r.id,occurred_at:new Date().toISOString()};
  await local("credits",rows=>change(rows,stamp),"edit",{...stamp,sale});
  setTimeout(async()=>{
   if(key!==currentBusinessId||actor!==profile())return;
   try{
    await render();
    await syncPendingOperations();
    if(key!==currentBusinessId||actor!==profile())return;
    await refreshCashInterface();
    schedule();
   }catch{schedule()}
  },0);
 }finally{window.samaCreditBusy=false}
}
function allocateCash(rows,amount,stamp){
 if(!stamp?.register_id||!Number.isSafeInteger(amount)||amount<=0)throw Error();
 const seen=new Set();
 let due=0;
 for(const row of rows){
  if(!row.id||seen.has(row.id)||row._conflict||!Number.isSafeInteger(row.amount)||row.amount<=0||
     !Array.isArray(row.payments)||row.payments.some(p=>!Number.isSafeInteger(p.amount)||p.amount<=0))throw Error();
  seen.add(row.id);
  const outstanding=balance(row);
  if(!Number.isSafeInteger(outstanding)||outstanding<0)throw Error();
  due+=outstanding;
 }
 if(!Number.isSafeInteger(due)||amount>due)throw Error();
 for(const r of [...rows].reverse()){
  const part=Math.min(amount,balance(r));
  if(part>0)r.payments.push({id:uuid(),date:day(),time:creditTime(),amount:part,...stamp});
  amount-=part;
  if(!amount)break;
 }
}
function legacyLocal(store,change,mode="edit"){
 const key=currentBusinessId, version=generation;
 return new Promise((resolve,reject)=>{
  const open=indexedDB.open("sama-commercial-v1",1);
  open.onupgradeneeded=()=>["credits","codes","documents"].forEach(n=>open.result.createObjectStore(n));
  open.onerror=()=>reject(open.error);
  open.onsuccess=()=>{
   const db=open.result, tx=db.transaction(store,change?"readwrite":"readonly");
   const records=tx.objectStore(store), req=records.get(key);
   const cursorReq=records.get("cursor:"+key);
   let rows,state;
   tx.oncomplete=()=>{
    db.close();
    if(change&&mode==="edit"){
     notice(tr("En attente de synchronisation","Waiting for sync","Xaar yeesal"));
     schedule();
    }
    resolve(mode==="snapshot"?{rows,cursor:state.cursor}:rows);
   };
   tx.onabort=()=>{db.close();reject(tx.error)};
   cursorReq.onsuccess=()=>{
    try{
     if(version!==generation||key!==currentBusinessId||scope!==identity()||
       !(store==="credits"?canCredit():store==="codes"&&(!change||mode==="remote")?posAllowed():manage())||
       (store!=="credits"&&!plus())||(change&&!valid()))throw Error();
     rows=req.result||[];
     state={cursor:cursorReq.result||0};
     if(change){
      const prior=new Map(rows.map(r=>[recordKey(store,r),JSON.stringify(r)]));
      change(rows,state);
      if(mode==="edit")for(const r of rows){
       if(prior.get(recordKey(store,r))!==JSON.stringify(r))delete r._saved;
      }
      records.put(rows,key);
      records.put(state.cursor,"cursor:"+key);
     }
    }catch(error){reject(error);tx.abort()}
   };
  };
 });
}
const identity=()=>JSON.stringify([currentBusinessId,profile()?.id,profile()?.role,getEffectiveSubscriptionPlan(),valid(),$("language")?.value]);
const button=(name,label)=>'<button type="button" class="button secondary" data-action="'+name+'">'+label+'</button>';
// Changes and cursor are committed with the snapshot, never during network I/O.
const recordKey=(store,row)=>store==="codes"?row.code:row.id;
function upgradePayments(rows){
 for(const row of rows)row.payments.forEach((payment,i)=>{
  // Same legacy payment gets the same identifier after retries across tabs.
  if(!payment.id)payment.id=row.id.slice(0,24)+(i+1).toString(16).padStart(12,"0");
 });
}
function wire(row){
 const {_saved,_conflict,...payload}=row;
 return payload;
}
const note=document.createElement("div");
note.className="sb-tools";note.hidden=true;panel.before(note);
let timer,running=false,again=false;
function schedule(delay=350){
 clearTimeout(timer);timer=setTimeout(synchronize,delay);
}
function notice(message){
 note.hidden=!manage()&&!posAllowed();
 note.innerHTML='<small role="status"></small> '+button("sync",tr("Synchroniser","Sync","Yeesal"));
 note.querySelector("small").textContent=message;
}
note.onclick=e=>{if(e.target.dataset.action==="sync")syncPendingOperations().finally(()=>schedule(0))};
function mergeUpdates(store,rows,updates,blocked){
 const map=new Map(rows.map(row=>[recordKey(store,row),row]));
 for(const {row} of updates){
  const key=recordKey(store,row),prior=map.get(key);
  if(blocked.has(key)||prior?._conflict){
   if(prior&&!blocked.has(key))prior._conflict=row;
  }else map.set(key,{...row,_saved:true});
 }
 return [...map.values()];
}
async function exchange(store,check,business,token,readOnly){
 const snapshot=await local(store,null,"snapshot");
 const {rows,cursor}=snapshot;
 if(store==="credits"&&(await all("sync_queue")).some(op=>op.business_id===business&&op.entity==="credit"))throw Error();
 const before=JSON.stringify(rows);
 if(store==="credits")upgradePayments(rows);
 const pending=readOnly?[]:rows.filter(row=>!row._saved&&!row._conflict);
 const conflicts=new Set();
 let after=cursor,updated=rows,more;
 do{
  check();
  const batch=pending.splice(0,6);
  const {data,error}=await supabaseClient.rpc("sync_commerce_v110",{
   p_business:business,p_token:token,p_kind:store,p_after:pending.length?Number.MAX_SAFE_INTEGER:after,p_items:batch.map(wire)
  });
  check();
  if(error||!Array.isArray(data?.updates)||!Array.isArray(data.conflicts))throw Error();
  for(const prior of data.conflicts)conflicts.add(recordKey(store,prior));
  for(const row of batch){
   if(conflicts.has(recordKey(store,row)))row._conflict=data.conflicts.find(prior=>recordKey(store,prior)===recordKey(store,row));
   else row._saved=true;
  }
  updated=mergeUpdates(store,updated,data.updates,conflicts);
  more=data.updates.length===40;
  if(data.updates.length)after=data.updates[data.updates.length-1].rev;
 }while(more||pending.length);
 check();
 if(after!==cursor||before!==JSON.stringify(updated)){
  await local(store,(current,state)=>{
   check();
   if(state.cursor!==cursor||JSON.stringify(current)!==before){again=true;throw Error()}
   current.length=0;
   for(const row of updated)current.push(row);
   state.cursor=after;
  },"remote");
  if(store==="credits"&&book.open&&$("creditMonth")&&!$("pickup").open&&!$("findCredit").value&&!$("monthlyBook").contains(document.activeElement))await monthly($("creditMonth").value);
  if(store==="credits"&&panel.open&&!panel.contains(document.activeElement)&&
     !Array.from(panel.querySelectorAll("input")).some(input=>input.value))await showCredits();
 }
 return updated.filter(r=>r._conflict).length;
}
window.samaOwnerBookSync=async function(business,owner){
 if(!business||business!==currentBusinessId||owner!==profile()||owner?.role!=="owner")return false;
 return (await synchronize())===true;
};
async function synchronize(){
 if(running){again=true;return}
 if(!manage()&&!posAllowed()){note.hidden=true;return}
 if(!(window.samaOnline?.()??navigator.onLine)||!valid()){
  notice(tr("Synchronisation suspendue · données locales","Sync paused · local data","Yeesal bi taxaw na"));return;
 }
 running=true;
 const version=generation,business=currentBusinessId,token=window.SamaStaffSession?.getSessionToken?.();
 const check=()=>{
  if(!token||version!==generation||scope!==identity()||token!==window.SamaStaffSession?.getSessionToken?.())throw Error();
 };
 try{
  check();
  notice(tr("Synchronisation…","Syncing…","Yeesal…"));
  if(canCredit()){
   const queued=(await all("sync_queue")).filter(op=>op.business_id===business&&op.entity==="credit");
   if(queued.length){
    notice(queued.some(op=>op.status==="blocked")?tr("Crédit bloqué · vérifiez la caisse avant clôture","Credit blocked · check register","Seetal bor bi bala ngay tëj"):tr("Crédit enregistré sur cet appareil · synchronisation en attente","Credit saved locally · sync pending","Bor bi denc na · xaar yeesal"));
    return;
   }
  }
  let conflicts=0,failed=false;
  const stores=manage()?(plus()?["credits","documents","codes"]:["credits"]):canCredit()?["credits","codes"]:["codes"];
  for(const store of stores){
   check();
   try{
    if(store==="codes"&&(await all("sync_queue")).some(op=>op.business_id===business&&op.entity==="product"&&op.action==="create_product"&&op.status!=="blocked")){failed=true;continue;}
    conflicts+=await exchange(store,check,business,token,store==="codes"&&!manage())
   }
   catch{failed=true}
  }
  check();
  notice(conflicts?tr("Conflit de synchronisation. Vérifiez les codes et documents avant utilisation.","Sync conflict. Check codes and documents before use.","Jokkoo bi am na jafe-jafe. Seetal kood yi ak kayit yi."):
   failed?unavailable():tr("Synchronisé","Synced","Yeesal na")+" · "+new Date().toLocaleTimeString());
  return !failed&&!conflicts&&!again;
 }catch{if(version===generation)notice(tr("En attente de connexion","Waiting for connection","Xaar connexion"))}
 finally{running=false;if(again){again=false;schedule()}}
}
if(typeof window.addEventListener==="function"){
 window.addEventListener("online",()=>schedule());
 window.addEventListener("sama:reconnected",()=>schedule());
 window.addEventListener("offline",()=>schedule());
 document.addEventListener("visibilitychange",()=>{if(!document.hidden)schedule()});
 setInterval(()=>{if(!document.hidden&&(window.samaOnline?.()??navigator.onLine)&&(panel.open||!$("posHub").hidden))schedule()},90000);
}

const book=document.createElement("dialog");
book.id="clientBook";
book.setAttribute("aria-labelledby","bookTitle");
book.innerHTML='<header><button type="button" id="bookBack"></button><strong id="bookTitle"></strong></header><main><div id="monthlyBook"></div></main>';
document.body.append(book);
book.querySelector("main").append(panel);
const style=document.createElement("style");
style.textContent=`
.sbCreditLaunch{display:block;width:100%;background:#fff4d2;border:2px solid #d49c26;color:#493411;font:700 17px system-ui;border-radius:15px;padding:13px;margin:8px 0;cursor:pointer}
.sbCreditLaunch[hidden]{display:none!important}
#clientBook{padding:0;border:none;border-radius:20px;width:min(94vw,520px);max-height:90dvh;color:#123c32;background:#f5f7f5}
#clientBook::backdrop{background:#001d18ab}
#clientBook header{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:12px;background:#123c32;color:white;padding:10px}
#clientBook main{display:block;margin:0;padding:12px;min-height:0}
#clientBook button,#clientBook input,#clientBook summary{font:600 16px system-ui;min-height:46px;padding:10px;border-radius:12px;cursor:pointer;max-width:100%;box-sizing:border-box}
#clientBook button{background:#116448;color:white;border:0}
#clientBook button:disabled{opacity:.5}
#clientBook #bookBack{background:white;color:#123c32}
#clientBook details{background:white;margin:10px 0;padding:8px;border-radius:14px;overflow-wrap:anywhere}
#clientBook summary{background:#e0f2e8;color:#123c32}
#clientBook input{width:100%;background:white;border:1px solid #9caea4;color:#123c32}
#clientBook p{margin:8px 0;font-size:15px}
#clientBook label{display:block;margin:8px 0}
#clientBook form button,#clientBook [data-settle]{width:100%}
#clientBook [data-settle]{background:#f5ce6c;color:#342605}
`;
style.textContent+=`#creditReport,#clientBook{width:min(96vw,540px);max-width:96vw;max-height:92vh;max-height:92dvh;margin:auto;padding:0;border:0;border-radius:20px;background:#f3f7f5;color:#153e34;font:16px/1.45 system-ui;overflow:auto;overscroll-behavior:contain;box-shadow:0 16px 60px #001e1940}
#creditReport::backdrop{background:#001f1bd9}
#creditReport header{display:flex;align-items:center;gap:14px;background:#103d34;color:white;padding:12px;position:sticky;top:0;z-index:4}
#creditReport section{padding:14px;display:block}
#creditReport button,#creditReport select,#clientBook #allStatements{font:650 16px system-ui;min-height:48px;border:none;background:#116448;color:white;border-radius:13px;padding:10px;cursor:pointer}
#creditReport #crBack{background:white;color:#123c32}
#creditReport label{display:block;font-weight:600;margin-bottom:10px}
#creditReport select{display:block;width:100%;background:white;color:#123c32;border:1px solid #abbbb5;margin-top:5px}
#crActions:not([hidden]){display:grid;grid-template-columns:1fr 1.25fr;gap:10px;position:sticky;top:72px;background:#f3f7f5;padding:9px 0}
#creditReport #crShare,#clientBook #allStatements{background:#f8d887;color:#3c2e0b}
#clientBook #allStatements{width:100%;margin:0 0 10px}
#clientBook .crStats,#creditReport .crStats{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin:12px 0 5px}
.crStats>div{background:white;border-radius:12px;padding:10px;color:#45645b;overflow-wrap:anywhere;font-size:15px}
.crStats b{display:block;color:#103d34;font-size:18px;font-weight:750}
.crStats>div:last-child{grid-column:1/-1;background:#103d34;color:#e2f2e9;display:flex;align-items:center;justify-content:space-between;gap:6px}
.crStats>div:last-child b{color:white;font-size:21px}
#crDetails article,#monthList article{padding:13px;background:white;border:1px solid #dce7e1;border-radius:14px;margin:10px 0;overflow-wrap:anywhere}
#crDetails article>b{display:block;font-size:19px;color:#116448}
#crDetails p,#monthList article p{margin:6px 0;font-size:16px}
#crDetails .crPaid,#monthList .crPaid{color:#066444;background:#e6f6ed;padding:8px;border-radius:10px}
#crInfo{color:#47635a;font-size:14px}
#clientBook #monthList summary{background:white;font-size:17px}
#monthList summary b{display:block;color:#116448;font-size:19px}
#clientBook #monthList button{width:100%;margin-top:7px}
#clientBook .crHint{font-size:14px;color:#47635a}
#clientBook #pickup[hidden]{display:none}
#clientBook #creditMonth{margin-top:5px}
#clientBook details>summary{cursor:pointer}
`;
document.head.append(style);
const launches=[];
for(const anchor of [$("view-dashboard")?.querySelector(".dashboard-grid"),$("posHub")]){
 if(!anchor)continue;
 const btn=document.createElement("button");
 btn.type="button";btn.className="sbCreditLaunch";btn.hidden=true;
 btn.onclick=()=>openBook();anchor.before(btn);launches.push(btn);
}
$("bookBack").onclick=()=>book.close();
book.onclose=()=>{if(book.open)return;++monthlyVersion;panel.open=false;$("monthlyBook").textContent="";$("creditBody").textContent=""};
// Customer statements use the same snapshot for the screen, PDF and share sheet.
const creditTime=()=>new Date().toISOString().slice(11,16);
const weekday=date=>{
 const i=new Date(date+"T12:00:00Z").getUTCDay();
 return (tr("dim. lun. mar. mer. jeu. ven. sam.","Sun Mon Tue Wed Thu Fri Sat","Dibéer Altine Talaata Àllarba Alxames Àjjuma Aseer")).split(" ")[i]||"";
};
const dated=r=>weekday(r.date)+" "+r.date.split("-").reverse().join("/")+"  ·  "+(r.time||tr("Heure inconnue","Time unknown","Waxtu wi leerul"));
const recordLines=r=>Array.isArray(r.lines)&&r.lines.length?
 r.lines.map(x=>x.name+"  ·  "+x.quantity+" × "+formatMoney(x.price)+" = "+formatMoney(x.price*x.quantity)):
 [r.goods||tr("Produit non renseigné","Product not specified","Mbir mi leerul")];
const caption=()=>tr("Relevé client","Customer statement","Fàttaliku bor");
const statement=document.createElement("dialog");
statement.id="creditReport";statement.setAttribute("aria-labelledby","crHeading");document.body.append(statement);
statement.onclose=()=>{if(!statement.open)statement.textContent=""};
const closeReport=()=>{if(statement.open)statement.close();statement.textContent=""};
book.addEventListener("close",closeReport);
function makeStatement(person,items,period){
 const sum=items.reduce((s,r)=>s+r.amount,0),due=items.reduce((s,r)=>s+balance(r),0);
 const stats=[[tr("À crédit","Credit","Bor"),sum],[tr("Réglé","Paid","Fey na"),sum-due],[tr("Solde","Balance","Li des"),due]];
 const entries=items.slice().reverse().sort((a,b)=>(a.date+(a.time||"")).localeCompare(b.date+(b.time||""))).map(r=>({
  title:dated(r),amount:formatMoney(r.amount),lines:recordLines(r),
  payments:r.payments.map(p=>tr("Reçu","Received","Jot")+" · "+dated(p)+" · "+formatMoney(p.amount))
 }));
 return {person,period,stats,entries,business:currentBusinessName||"SAMA BUSINESS",
  created:tr("Édité le","Issued","Def nañu ko")+" "+dated({date:day(),time:creditTime()})+" GMT",
  conflict:items.some(r=>r._conflict)};
}
async function openStatement(preferred="",initial=""){
 if(!book.open||!manage()||scope!==identity())return;
 const version=generation;
 const rows=await local("credits").catch(()=>null);
 if(statement.open)return;
 if(!book.open||!manage()||version!==generation||scope!==identity())return;
 if(!rows)return alert(unavailable());
 const people=new Map(rows.map(r=>[clientKey(r.client),r.client]));
 const names=[...people.keys()].sort((a,b)=>a.localeCompare(b));
 statement.innerHTML=`<header><button id="crBack">‹ ${tr("Retour","Back","Dellu")}</button><strong id="crHeading">${caption()}</strong></header>
 <section><label>${tr("Client","Customer","Kiliyaan")}<select id="crPerson"></select></label>
 <label>${tr("Crédits ouverts pendant","Credits opened during","Bor yi ci")}<select id="crPeriod"></select></label>
 <div id="crSummary"></div><div id="crActions"><button id="crPdf">↓ PDF</button><button id="crShare">↗ ${tr("Partager","Share","Séddoo")}</button></div>
 <p role="status" id="crInfo"></p><div id="crDetails"></div></section>`;
 $("crBack").onclick=()=>statement.close();
 for(const key of names)$("crPerson").add(new Option(people.get(key),key));
 if(people.has(clientKey(preferred)))$("crPerson").value=clientKey(preferred);
 function selectClient(month){
  const key=$("crPerson").value,all=rows.filter(r=>clientKey(r.client)===key);
  const periods=$("crPeriod");periods.textContent="";
  periods.add(new Option(tr("Tous les mois","All months","Weer yépp"),""));
  const months=[...new Set(all.map(r=>r.date.slice(0,7)))].sort().reverse();
  for(const m of months)periods.add(new Option(m.split("-").reverse().join("/"),m));
  if(months.includes(month))periods.value=month;
  function draw(){
   const items=all.filter(r=>r.date.startsWith(periods.value));
   const data=makeStatement(people.get(key),items,periods.options[periods.selectedIndex].text);
   $("crSummary").innerHTML='<div class="crStats">'+data.stats.map(([label,n])=>'<div>'+safe(label)+'<b>'+safe(formatMoney(n))+'</b></div>').join("")+'</div>';
   $("crDetails").innerHTML=data.entries.slice().reverse().map(e=>'<article><strong>'+safe(e.title)+'</strong><b>'+safe(e.amount)+'</b>'+e.lines.map(l=>'<p>'+safe(l)+'</p>').join("")+e.payments.map(p=>'<p class="crPaid">'+safe(p)+'</p>').join("")+'</article>').join("");
   $("crInfo").textContent=data.conflict?tr("Conflit à résoudre avant export","Resolve conflict before exporting","Seetal bor bi bala ngay yónnee"):data.created;
   $("crActions").hidden=data.conflict;
   let pdf;
   async function output(share){
    if(data.conflict||version!==generation||!statement.open||scope!==identity()||!manage())return;
    try{
     if(!pdf)pdf=creditPdf(data);
     const name="SAMA-"+data.person.replace(/[^a-zA-Z0-9À-ÿ]+/g,"-").slice(0,40)+"-"+(periods.value||day())+".pdf";
     if(share&&navigator.share&&window.File){
      const files=[new File([pdf],name,{type:"application/pdf"})];
      if(navigator.canShare?.({files})){
       try{await navigator.share({files,title:caption()});return}
       catch(e){if(e.name==="AbortError")return}
      }
     }
     const link=document.createElement("a"),url=URL.createObjectURL(pdf);
     link.href=url;link.download=name;statement.append(link);link.click();link.remove();
     setTimeout(()=>URL.revokeObjectURL(url),90000);
     if(share&&version===generation&&$("crInfo"))$("crInfo").textContent=tr("Ouvre le PDF téléchargé puis choisis Partager.","Open the downloaded PDF and choose Share.","Ubbil PDF bi te tànn Séddoo.");
    }catch{if($("crInfo"))$("crInfo").textContent=tr("Export impossible. Essaie un seul mois.","Try exporting a single month.","Jéemal benn weer.")}
   }
   $("crPdf").onclick=()=>output(false);$("crShare").onclick=()=>output(true);
  }
  periods.onchange=draw;draw();
 }
 $("crPerson").onchange=()=>selectClient("");
 if(!names.length){
  $("crInfo").textContent=tr("Aucun crédit enregistré","No credit recorded","Amul bor");
  $("crActions").hidden=true;
 }else selectClient(initial);
 statement.showModal();statement.scrollTop=0;
}
// A4 pages rendered locally so product names and Wolof characters retain their glyphs.
function creditPdf(data){
 const canvas=document.createElement("canvas");canvas.width=1240;canvas.height=1754;
 const ctx=canvas.getContext("2d"),images=[],ink="#133e35",green="#0b654e";
 let y=0;
 function label(s,x,top,size=30,color=ink,bold=false,width=1080){
  ctx.fillStyle=color;ctx.font=(bold?"bold ":"")+size+"px sans-serif";ctx.fillText(s,x,top,width);
 }
 function page(){
  ctx.fillStyle="white";ctx.fillRect(0,0,1240,1754);
  ctx.fillStyle=ink;ctx.fillRect(0,0,1240,148);
  label("SAMA BUSINESS",74,61,30,"#f7cf79",true);
  label(caption(),74,118,45,"white",true);
  label(data.period,862,108,32,"white",true,300);
  label(data.business,74,208,35,ink,true,1090);
  label(data.person,74,268,40,green,true,1090);
  label(data.created,74,1697,24,ink,false,755);
  label("SAMA BUSINESS   /   "+(images.length+1),862,1697,25,ink,true,300);
  y=315;
 }
 function flush(){images.push(atob(canvas.toDataURL("image/jpeg",.91).split(",")[1]))}
 let currentEntry;
 function room(h){if(y+h>1620){flush();page();
 if(currentEntry){label(currentEntry.title+" · "+tr("Suite","Continued","Des bi"),88,y+32,28,ink,true);y+=62}
 }}
 function lines(text,paid=false){
  ctx.font="30px sans-serif";let line="";
  function emit(){room(46);label(line,88,y+33,30,paid?green:ink);line="";y+=46}
  for(const word of text.split(/\s+/)){
   if(line&&ctx.measureText(line+" "+word).width>1050)emit();
   if(line)line+=" ";
   for(const c of word){if(ctx.measureText(line+c).width>1050)emit();line+=c}
  }
  if(line)emit();
 }
 page();
 data.stats.forEach(([k,n],i)=>{
  const x=74+i*367;ctx.fillStyle=i===2?"#fae7b7":"#e7f4ec";ctx.fillRect(x,y,354,120);
  label(k,x+15,y+43,27);label(formatMoney(n),x+15,y+92,35,ink,true,320);
 });
 y+=158;
 for(const e of data.entries){
  currentEntry=null;room(134);currentEntry=e;ctx.fillStyle="#edf3f1";ctx.fillRect(74,y,1090,64);
  label(e.title,88,y+42,29,ink,true,614);label(e.amount,729,y+42,31,green,true,415);
  y+=76;for(const l of e.lines)lines(l);for(const p of e.payments)lines(p,true);y+=26;
 }
 flush();canvas.width=0;
 const parts=[];let length=0;const offsets=[0];
 function put(s){const buf=new Uint8Array(s.length);for(let i=0;i<s.length;i++)buf[i]=s.charCodeAt(i);parts.push(buf);length+=buf.length}
 function obj(id,s){offsets[id]=length;put(id+" 0 obj\n"+s+"\nendobj\n")}
 put("%PDF-1.4\n");obj(1,"<< /Type /Catalog /Pages 2 0 R >>");
 obj(2,"<< /Type /Pages /Count "+images.length+" /Kids ["+images.map((_,i)=>(3+i*3)+" 0 R").join(" ")+"] >>");
 images.forEach((jpeg,i)=>{
  const id=3+i*3,ops="q 595 0 0 842 0 0 cm /Img Do Q";
  obj(id,"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Img "+(id+2)+" 0 R >> >> /Contents "+(id+1)+" 0 R >>");
  obj(id+1,"<< /Length "+ops.length+" >>\nstream\n"+ops+"\nendstream");
  obj(id+2,"<< /Type /XObject /Subtype /Image /Width 1240 /Height 1754 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+jpeg.length+" >>\nstream\n"+jpeg+"\nendstream");
 });
 const start=length;
 put("xref\n0 "+offsets.length+"\n0000000000 65535 f \n");
 for(const offset of offsets.slice(1))put(String(offset).padStart(10,"0")+" 00000 n \n");
 put("trailer\n<< /Root 1 0 R /Size "+offsets.length+" >>\nstartxref\n"+start+"\n%%EOF\n");
 return new Blob(parts,{type:"application/pdf"});
}

function voiceClients(rows,name){
 const fold=s=>clientKey(s).normalize("NFD").replace(/[\u0300-\u036f]/g,"");
 const key=fold(name);
 return [...new Set(rows.map(r=>r.client))].filter(n=>fold(n)===key||fold(n).startsWith(key+" "));
}
const preciseClient=()=>tr("Précisez le nom complet ou la référence du client.","Specify full customer name or reference.","Waxal turu kiliyaan bi lépp.");
async function fastCredit(order){
 const ticket=++monthlyVersion,host=$("monthlyBook");
 try{
 const rows=await local("credits");
 if(ticket!==monthlyVersion||!book.open||!order.check())return;
 const names=[...new Set(rows.map(r=>r.client))];
 const amount=order.lines.reduce((n,r)=>n+r.quantity*r.price,0);
 const goods=order.lines.map(r=>r.quantity+" × "+r.name+" · "+formatMoney(r.quantity*r.price)).join(" / ");
 host.innerHTML=`<form id="fastCredit">
 <label>${tr("Client + téléphone ou référence","Customer + phone or reference","Kiliyaan ak telefon walla lim")}
 <input name="person" maxlength="90" required list="fastNames" autocomplete="off"></label>
 <datalist id="fastNames">${names.map(n=>'<option>'+safe(n)+'</option>').join("")}</datalist>
 <div id="usualClients" style="display:flex;gap:6px;flex-wrap:wrap"></div>
 <p id="afterCredit"></p>
 <p>${tr("Stock déduit maintenant · espèces à la réception du paiement","Stock deducted now · cash when paid","Stok bi wàññiku na · xaalis bi bu ñu feyee")}</p>
 <button>📒 ${tr("Mettre à crédit","Add to credit","Bind bor")} · ${formatMoney(amount)}</button>
 <div style="overflow-wrap:anywhere;max-height:24vh;overflow:auto">${order.lines.map(r=>'<p>'+safe(r.quantity+" × "+r.name)+' · '+formatMoney(r.price*r.quantity)+'</p>').join("")}</div>
 </form>`;
 const f=$("fastCredit"),input=f.elements.person,save=f.querySelector("button");
 input.oninput=()=>{
 const name=clientKey(input.value);
 const due=rows.filter(r=>monthlyKey(r)===day().slice(0,7)&&clientKey(r.client)===name).reduce((n,r)=>n+balance(r),0);
 $("afterCredit").textContent=tr("Total du mois après ajout","Month after pickup","Li des gannaaw jël bi")+" · "+formatMoney(due+amount);
 $("usualClients").textContent="";
 for(const person of names.filter(n=>clientKey(n).includes(name)).slice(0,3)){
 const b=document.createElement("button");b.type="button";b.textContent=person;b.style.overflowWrap="anywhere";
 b.onclick=()=>{input.value=person;input.oninput()};$("usualClients").append(b);
 }
 };
 if(order.voiceName){
 const matches=voiceClients(rows,order.voiceName);
 if(matches.length>1){input.placeholder=preciseClient();input.insertAdjacentText("beforebegin",preciseClient())}
 else input.value=matches[0]||order.voiceName;
 }
 input.oninput();
 f.onsubmit=async e=>{
 e.preventDefault();
 const client=input.value.trim();
 if(!client||save.disabled||!order.check()||!Number.isSafeInteger(amount)||amount<=0||amount>999999999999)return;
 save.disabled=true;$("bookBack").disabled=true;book.oncancel=e=>e.preventDefault();
 try{
 await creditWrite(true,(all,stamp)=>{
 if(!order.check()||!book.open||ticket!==monthlyVersion)throw Error();
 all.unshift({id:uuid(),client,goods,...stamp,lines:order.lines.map(({id,name,quantity,price})=>({id,name,quantity,price})),amount,date:day(),time:creditTime(),monthly:true,due:null,payments:[]});
 });
 if(ticket===monthlyVersion){book.close();order.saved(client)}
 }catch(e){save.disabled=false;alert(e?.userMessage||unavailable())}
 finally{$("bookBack").disabled=false;book.oncancel=null}
 };
 }catch{if(ticket===monthlyVersion)host.textContent=unavailable()}
}
function openBook(order,voice){
 refresh();
 if(!canCredit()||book.open)return;
 $("monthlyBook").textContent="";panel.open=false;
 $("bookTitle").textContent=tr("📒 Crédits clients","📒 Customer credit","📒 Boru kiliyaan yi");
 $("bookBack").textContent=tr("‹ Retour","‹ Back","‹ Dellu");
 book.showModal();book.scrollTop=0;
 panel.hidden=!!order;
 if(order)fastCredit(order);else monthly(day().slice(0,7),"",voice);
}
window.SamaOpenCredits=openBook;
const monthlyKey=r=>r.monthly===true?r.date.slice(0,7):"";
const clientKey=s=>s.trim().replace(/\s+/g," ").toLowerCase();
let monthlyVersion=0;
async function monthly(month,selected="",voice=null){
 const host=$("monthlyBook"),ticket=++monthlyVersion;
 try{
 const rows=await local("credits");
 if(ticket!==monthlyVersion||!book.open||!canCredit()||scope!==identity())return;
 if(voice){
 if(!voice.check())return book.close();
 const matches=voiceClients(rows,voice.name);
 if(matches.length!==1){host.textContent=preciseClient();return}
 selected=clientKey(matches[0]);
 const debts=rows.filter(r=>clientKey(r.client)===selected&&balance(r)>0);
 const months=new Set(debts.map(monthlyKey));
 if(months.size!==1||months.has("")||debts.some(r=>r._conflict)||voice.amount>debts.reduce((n,r)=>n+balance(r),0)){
 host.textContent=tr("Vérifiez le solde et le mois dans le carnet de crédits.","Check balance and month in the credit book.","Seetal bor bi ak weer wi ci kaye bi.");return
 }
 month=monthlyKey(debts[0]);
 }
 const groups=new Map();
 for(const row of rows.filter(r=>monthlyKey(r)===month)){
  const key=clientKey(row.client);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(row);
 }
 const total=list=>list.reduce((sum,r)=>sum+balance(r),0);
 const names=[...new Set(rows.map(r=>r.client))];
 const today=day().slice(0,7),title=tr("Fournitures à crédit","Supplies on credit","Fournituur ci bor");
 const activeRows=[...groups.values()].flat(),owed=total(activeRows),gross=activeRows.reduce((n,r)=>n+r.amount,0);
 host.innerHTML=`<button id="allStatements">▤ ${tr("Relevés clients · PDF","Customer reports · PDF","Bor yi · PDF")}</button>
 <strong>📦 ${title}</strong>
 <input aria-label="${tr("Mois","Month","Weer")}" id="creditMonth" type="month" value="${month}" max="${today}">
 <div class="crStats"><div>${tr("Retraits","Pickups","Jël yi")}<b>${formatMoney(gross)}</b></div><div>${tr("Réglé","Paid","Fey na")}<b>${formatMoney(gross-owed)}</b></div><div>${tr("Reste du mois","Outstanding","Li des")}<b>${formatMoney(owed)}</b></div></div>
 <button id="stockPickup" type="button">🛒 ${tr("Retrait avec produits","Product pickup","Jël ay marsandises")}</button>
 <p class="crHint">${tr("Pour déduire le stock, utilisez Vente rapide → À crédit. Les saisies libres restent hors stock. Les remboursements entrent en caisse.","Use Quick sale → On credit to deduct stock. Manual entries leave stock unchanged. Cash repayments enter the register.","Ngir wàññi stok bi, jëfal Njaay → Ci bor. Bind ak loxo du wàññi stok. Fey bor dafay dugg ci kees bi.")}</p>
 <details id="pickup" ${month===today?"":"hidden"}><summary>＋ ${tr("Note libre · sans stock","Manual note · no stock","Bind ak loxo · amul stok")}</summary>
 <form id="pickupForm">
 <label>${tr("Client + téléphone ou référence","Customer + phone or reference","Kiliyaan ak telefon walla lim")}<input name="person" required maxlength="90" list="knownClients"></label>
 <datalist id="knownClients">${names.map(n=>'<option>'+safe(n)+'</option>').join("")}</datalist>
 <label>${tr("Fournitures et quantité","Items and quantity","Mbir yi ak lim bi")}<input name="goods" required maxlength="120" placeholder="${tr("Ex. 3 cahiers","E.g. 3 notebooks","Misaal 3 kaye")}"></label>
 <label>${tr("Total du retrait","Pickup total","Njëg li")} · FCFA<input name="sum" type="number" required min="1" max="999999999999" inputmode="numeric"></label>
 <button ${valid()?"":"disabled"}>${tr("Enregistrer le retrait","Save pickup","Denc jël bi")}</button></form></details>
 <input type="search" id="findCredit" placeholder="🔍 ${tr("Rechercher un client","Find customer","Seet kiliyaan")}">
 <div id="monthList"></div>`;
 $("stockPickup").onclick=()=>{
   book.close();
   if(!$("qsCredit")?.closest("dialog[open]")){
    document.querySelector('[data-view="sales"]')?.click();
    document.querySelector(".qs-launch")?.click();
   }
 };
 if(!manage())$("allStatements").remove();else $("allStatements").onclick=()=>openStatement();
 $("creditMonth").onchange=e=>{const m=e.target.value;if(/^\d{4}-(0[1-9]|1[012])$/.test(m)&&m<=today)monthly(m);else e.target.value=month};
 const list=$("monthList"),entries=Array.from(groups).sort((a,b)=>Number(!!total(b[1]))-Number(!!total(a[1])));
 function draw(){
 list.textContent="";
 for(const [key,items] of entries){
 if(!key.includes(clientKey($("findCredit").value)))continue;
 const due=total(items),person=items[0].client,conflict=items.some(r=>r._conflict);
 const card=document.createElement("details");card.open=key===selected;
 card.innerHTML='<summary>'+safe(person)+'<b>'+(due?formatMoney(due):tr("✓ Soldé","✓ Paid","✓ Fey na"))+'</b></summary>'+
 '<button data-statement>▤ '+caption()+' · PDF</button>'+
 items.map(r=>'<article><strong>'+safe(dated(r))+'</strong>'+recordLines(r).map(l=>'<p>'+safe(l)+'</p>').join("")+'<b>'+formatMoney(r.amount)+'</b>'+r.payments.map(p=>'<p class="crPaid">✓ '+safe(dated(p))+' · −'+formatMoney(p.amount)+'</p>').join("")+'</article>').join("")+
 (conflict?tr("⚠ Conflit à vérifier","⚠ Check conflict","⚠ Seetal bor bi"):due&&valid()?'<button data-settle>'+tr("Encaisser en espèces","Collect cash","Jot xaalis")+' · '+formatMoney(due)+'</button>':'')+
 (valid()?'<button data-more>＋ '+tr("Note sans stock","Note without stock","Bind ak loxo")+'</button>':'');
 if(!manage())card.querySelector("[data-statement]").remove();else card.querySelector("[data-statement]").onclick=()=>openStatement(person,month);
 const more=card.querySelector("[data-more]");
 if(more)more.onclick=()=>{if(month!==today)return monthly(today, key).then(()=>{if(book.open)fill(person)});fill(person)};
 const pay=card.querySelector("[data-settle]");
 const suggested=voice&&key===selected?voice:null;
 if(pay&&suggested)pay.textContent=tr("Encaisser en espèces","Collect cash","Jot xaalis")+" · "+formatMoney(suggested.amount);
 if(pay)pay.onclick=async()=>{
 if(suggested&&!suggested.check())return book.close();
 if(ticket!==monthlyVersion||pay.disabled)return;
 const amount=Number(prompt(tr("Espèces reçues · montant partiel ou total","Cash received · partial or full","Xaalis bi nga jot"),String(suggested?.amount??due)));
 if(!amount)return;
 if(!Number.isSafeInteger(amount)||amount<0||amount>due)return alert(tr("Montant invalide","Invalid amount","Xaalis bi baaxul"));
 if(!confirm(person+" · "+formatMoney(amount)+" · "+tr("Espèces reçues ?","Cash received?","Jot nga xaalis bi ?")))return;
 pay.disabled=true;
 try{
 await creditWrite(false,(all,stamp)=>{
 if(ticket!==monthlyVersion||!book.open||(suggested&&!suggested.check()))throw Error();
 const live=all.filter(r=>monthlyKey(r)===month&&clientKey(r.client)===key);
 if(total(live)!==due||live.length!==items.length||live.some(r=>r._conflict||!items.some(x=>x.id===r.id&&balance(x)===balance(r))))throw Error();
 allocateCash(live,amount,stamp);
 });
 }catch(e){alert(e?.userMessage||tr("Solde à vérifier. Rechargez le carnet.","Check the balance. Reopen the book.","Seetal li des. Ubbiwaatal kaye bi."))}
 if(ticket===monthlyVersion)await monthly(month,key);
 };
 list.append(card);
 }
 if(!list.childElementCount)list.textContent=tr("Aucun retrait trouvé","No pickups found","Giseesul jël");
 }
 function fill(person){$("pickup").open=true;$("pickupForm").elements.person.value=person;$("pickupForm").elements.goods.focus()}
 if(voice)$("findCredit").value=selected;
 $("findCredit").oninput=draw;draw();
 $("pickupForm").onsubmit=async e=>{
 e.preventDefault();const f=e.target,data=new FormData(f),b=f.querySelector("button");
 const client=data.get("person").trim(),goods=data.get("goods").trim(),amount=Number(data.get("sum"));
 if(b.disabled||ticket!==monthlyVersion||!client||!goods||!Number.isSafeInteger(amount)||amount<1)return;
 b.disabled=true;
 const date=day();
 try{
 await local("credits",all=>all.unshift({id:uuid(),client,goods,amount,date,time:creditTime(),monthly:true,due:null,payments:[]}));
 if(ticket===monthlyVersion)await monthly(date.slice(0,7),clientKey(client));
 }catch{b.disabled=false;alert(unavailable())}
 };
 }catch{if(ticket===monthlyVersion)host.textContent=unavailable()}
}

function refresh(){
 const id=identity();
 if(scope===id)return;
 stopQuickCamera?.();scope=id; generation++;readerText="";printer=null;setupDevices();note.hidden=true;if(typeof window.addEventListener==="function")schedule();
 closeReport();if(book.open)book.close();
 ++monthlyVersion;
 for(const b of launches){b.hidden=!canCredit();b.textContent=profile()?.role==="cashier"?tr("📒 Dettes clients","📒 Customer debts","📒 Boru kiliyaan yi"):tr("📒 Crédits clients","📒 Customer credit","📒 Boru kiliyaan yi")}
 panel.open=false;panel.hidden=!canCredit();
 panel.innerHTML='<summary>'+tr("Crédits simples et remboursements","Single credits and repayments","Bor ak fey yi")+'</summary><div id="creditBody"></div>';
 docStatus.textContent="";papers.open=false;papers.hidden=!posAllowed();
 paperLabel.textContent=tr("Tickets et documents","Receipts and documents","Tike ak kayit yi");
 bar.innerHTML=docs.innerHTML="";
 if(!posAllowed())return;
 bar.innerHTML='<form id="scanForm"><label>'+tr("Code-barres","Barcode","Koodu marsandises")+'<input required name="code" maxlength="64" autocomplete="off"></label><button>'+tr("Ajouter","Add","Yokk")+'</button></form>'+
 button("scan",tr("Scanner avec la caméra","Scan with camera","Jëfandikoo kamera"));
 docs.innerHTML=button("share",tr("Partager le ticket sur WhatsApp","Last receipt · WhatsApp","Tike bi mujj · WhatsApp"))+
 button("print",tr("Voir et imprimer le ticket","View and print receipt","Gis te móol tike bi"))+
 (navigator.bluetooth?button("ble",tr("Imprimer en Bluetooth","Bluetooth receipt · BLE","Tike Bluetooth · BLE")):"")+
 (manage()?button("quote",tr("Devis du panier","Cart quote","Devis bu panier bi"))+button("bill",tr("Facture de la dernière vente","Last sale invoice","Faktuuru njaay mi mujj"))+button("history",tr("Documents","Documents","Kayit yi")):"");
}
panel.ontoggle=()=>{if(panel.open)showCredits()};
const balance=r=>r.amount-r.payments.reduce((a,p)=>a+p.amount,0);
const late=r=>balance(r)>0&&r.due&&r.due<day();
async function showCredits(){
 const version=generation,body=$("creditBody");
 try{
 const rows=(await local("credits")).filter(r=>!r.monthly);
 if(version!==generation||scope!==identity()||!panel.open)return;
 const advanced=plus();
 body.innerHTML='<p>'+tr("Note libre sans sortie de stock. Les remboursements entrent en caisse en espèces.","Manual notes leave stock unchanged. Repayments enter the register as cash.","Bind ak loxo du wàññi stok. Fey bor dafay dugg ci kees bi.")+'</p>'+
 '<form id="creditForm"><label>'+tr("Client et référence","Customer and reference","Kiliyaan ak lim bi")+'<input name="client" maxlength="90" required></label><label>'+tr("Produit et quantité (facultatif)","Item and quantity (optional)","Mbir ak lim (su la neexee)")+'<input name="goods" maxlength="120"></label><label>FCFA<input name="amount" type="number" inputmode="numeric" min="1" max="999999999999" required></label>'+
 (advanced?'<label>'+tr("Échéance","Due date","Bésub fey")+'<input name="due" type="date"></label>':'')+
 '<button '+(valid()?'':'disabled')+'>'+tr("Inscrire le crédit","Record credit","Bind bor bi")+'</button></form><strong>'+tr("Reste à recevoir","Outstanding","Li des")+' · '+formatMoney(rows.reduce((a,r)=>a+balance(r),0))+'</strong>'+
 (advanced?'<p>'+tr("En retard","Overdue","Weesu na")+' · '+formatMoney(rows.filter(late).reduce((a,r)=>a+balance(r),0))+'</p>':'')+
 '<label>'+tr("Rechercher","Search","Seet")+'<input id="creditQuery" type="search"></label><div id="creditRows"></div>';
 const draw=()=>{
 $("creditRows").innerHTML=rows.filter(r=>r.client.toLowerCase().includes($("creditQuery").value.trim().toLowerCase())).map(r=>
 '<article><b>'+safe(r.client)+'</b> · '+safe(dated(r))+'<p>'+safe(r.goods||"")+'</p>'+(manage()?button("statement",caption()+" · PDF").replace('data-action','data-id="'+r.id+'" data-action'):"")+'<p>'+formatMoney(r.amount)+' → <strong>'+formatMoney(balance(r))+'</strong></p>'+
 (advanced&&r.due?'<p>'+(late(r)?'⚠ ':'')+safe(r.due)+'</p>':'')+
 r.payments.map(p=>'<small>'+safe(dated(p))+' · −'+formatMoney(p.amount)+'</small><br>').join("")+
 (r._conflict?'<strong>⚠ '+tr("Conflit · solde serveur","Conflict · server balance","Li des ci serveur bi")+' · '+safe(formatMoney(balance(r._conflict)))+'</strong>':'')+
 (!r._conflict&&balance(r)&&valid()?button("pay",tr("Remboursement","Repayment","Fey bor")).replace('data-action','data-id="'+r.id+'" data-action'):'')+
 (manage()&&advanced&&!r._conflict&&balance(r)?button("remind","WhatsApp").replace('data-action','data-id="'+r.id+'" data-action'):'')+'</article>').join("");
 };
 draw();$("creditQuery").oninput=draw;
 const form=$("creditForm");
 form.onsubmit=async e=>{
 e.preventDefault();
 const data=new FormData(form), client=data.get("client").trim(),amount=Number(data.get("amount"));
 if(!client||!Number.isSafeInteger(amount)||amount<=0||form.querySelector("button").disabled)return;
 form.querySelector("button").disabled=true;
 try{await local("credits",list=>list.unshift({client,goods:String(data.get("goods")||"").trim(),amount,date:day(),time:creditTime(),due:data.get("due"),id:uuid(),payments:[]}));await showCredits()}
 catch{form.querySelector("button").disabled=false;alert(unavailable())}
 };
 $("creditRows").onclick=async e=>{
 const b=e.target.closest("button"),r=rows.find(x=>x.id===b?.dataset.id);
 if(!r||r._conflict||scope!==identity())return;
 if(b.dataset.action==="statement")return openStatement(r.client);
 if(b.dataset.action==="remind"&&manage()&&plus())return whatsapp([currentBusinessName,r.client,tr("Solde restant","Outstanding","Li des")+" · "+formatMoney(balance(r)),r.due].filter(Boolean).join("\n"));
 if(b.dataset.action!=="pay")return;
 const value=prompt(tr("Espèces reçues en FCFA","Cash received in FCFA","Li nga jot ci FCFA"));
 if(!value)return;
 const amount=Number(value);
 if(!Number.isSafeInteger(amount)||amount<=0||amount>balance(r))return alert(tr("Montant invalide","Invalid amount","Xaalis bi baaxul"));
 if(!confirm(r.client+" · "+formatMoney(amount)+" · "+tr("Espèces reçues ?","Cash received?","Jot nga xaalis bi ?")))return;
 try{await creditWrite(false,(list,stamp)=>{
 const row=list.find(x=>x.id===r.id);
 if(!Number.isSafeInteger(amount)||amount<=0||amount>balance(row))throw Error();
 if(row._conflict||balance(row)!==balance(r))throw Error();
 allocateCash([row],amount,stamp);
 });await showCredits()}catch(e){alert(e?.userMessage||unavailable())}
 };
 }catch{body.textContent=unavailable()}
}
function whatsapp(message){window.open("https://wa.me/?text="+encodeURIComponent(message),"_blank","noopener,noreferrer")}
// Local photo fallback for browsers without BarcodeDetector. Only accept GS1 check digits.
function decodeRetail(bits){
 const left=["0001101","0011001","0010011","0111101","0100011","0110001","0101111","0111011","0110111","0001011"];
 const right=left.map(x=>x.replace(/[01]/g,n=>n==="1"?"0":"1"));
 const alt=right.map(x=>[...x].reverse().join(""));
 const parity=["LLLLLL","LLGLGG","LLGGLG","LLGGGL","LGLLGG","LGGLLG","LGGGLL","LGLGLG","LGLGGL","LGGLGL"];
 const n=bits.length===95?6:4;
 if(bits.length!==11+14*n||!bits.startsWith("101")||!bits.endsWith("101")||bits.slice(3+n*7,8+n*7)!=="01010")return;
 let digits="",mask="";
 for(let i=0;i<n;i++){
  const part=bits.slice(3+i*7,10+i*7),v=left.indexOf(part);
  digits+=v<0?alt.indexOf(part):v;mask+=v<0?"G":"L";
 }
 if(n===6)digits=parity.indexOf(mask)+digits;
 else if(mask!=="LLLL")return;
 for(let i=n;i<2*n;i++)digits+=right.indexOf(bits.slice(8+i*7,15+i*7));
 if(!digits.includes("-")&&[...digits].reverse().reduce((s,d,i)=>s+Number(d)*(i%2?3:1),0)%10===0)return digits;
}
function retailLine(values){
 const min=Math.min(...values),max=Math.max(...values);
 if(max-min<60)return;
 const threshold=(min+max)/2,runs=[];
 for(let i=0;i<values.length;i++){
  const dark=values[i]<threshold;
  if(!i||dark!==runs.at(-1).dark)runs.push({dark,n:1});else runs.at(-1).n++;
 }
 for(let i=1;i<runs.length;i++){
  if(!runs[i].dark||runs[i-1].n<4*runs[i].n)continue;
  for(const count of [59,43]){
   if(!runs[i+count]||runs[i+count].n<4*runs[i+count-1].n)continue;
   const bars=runs.slice(i,i+count),unit=bars.reduce((s,r)=>s+r.n,0)/(count===59?95:67);
   if(unit<1)continue;
   const bits=bars.map(r=>(r.dark?"1":"0").repeat(Math.max(1,Math.round(r.n/unit)))).join("");
   const found=decodeRetail(bits)||decodeRetail([...bits].reverse().join(""));
   if(found)return found;
  }
 }
}
async function photoCode(file){
 const image=new Image(),url=URL.createObjectURL(file);
 try{
  image.src=url;await image.decode();
  return await frameCode(image,image.naturalWidth,image.naturalHeight);
 }finally{URL.revokeObjectURL(url)}
}
async function frameCode(image,width,height){
  if(window.BarcodeDetector)try{
   const found=await new BarcodeDetector().detect(image);
   if(found.length===1)return found[0].rawValue;
   if(found.length>1)return;
  }catch{}
  const canvas=document.createElement("canvas"),scale=Math.min(1,1800/Math.max(width,height));
  const w=canvas.width=Math.floor(width*scale),h=canvas.height=Math.floor(height*scale);
  const ctx=canvas.getContext("2d",{willReadFrequently:true});ctx.drawImage(image,0,0,w,h);
  const hits=new Map();
  for(const vertical of [false,true])for(let j=2;j<=18;j++){
   const data=vertical?ctx.getImageData(Math.floor(w*j/20),0,1,h):ctx.getImageData(0,Math.floor(h*j/20),w,1);
   const line=[];for(let i=1;i<data.data.length;i+=4)line.push(data.data[i]);
   const code=retailLine(line);if(code)hits.set(code,(hits.get(code)||0)+1);
  }
  if(hits.size===1&&[...hits.values()][0]>=2)return [...hits.keys()][0];
}
const barcodeField=$("productBarcode");
barcodeField.addEventListener("keydown",e=>{
 if(e.key==="Enter"){e.preventDefault();barcodeField.blur();}
});
const validCode=code=>/^[a-zA-Z0-9._-]{1,64}$/.test(code);
function checkBinding(rows,code,id){
 if(!validCode(code))fail(tr("Code invalide.","Invalid code.","Kood bi baaxul."));
 if(rows.some(r=>r.code===code&&(r.id!==id||r._conflict)))fail(tr("Code déjà utilisé ou en conflit.","Code already assigned or in conflict.","Kood bi am na."));
}
async function bindCode(code,id,commit){
 if(!code)return;
 if(!manage()||!posAllowed()||identity()!==scope)throw Error();
 if(!commit)return checkBinding(await local("codes"),code,id);
 await local("codes",rows=>{
  checkBinding(rows,code,id);
  if(!rows.some(r=>r.code===code))rows.push({code,id});
 });
}
window.SamaProductCodes={bindCode,async edit(id){
 barcodeField.value="";
 if(!posAllowed()||!manage())return;
 const v=generation;
 try{
  const rows=await local("codes");
  if(v===generation&&editingProductId===id&&!barcodeField.value)barcodeField.value=rows.find(r=>r.id===id&&!r._conflict)?.code||"";
 }catch{}
}};
let stopQuickCamera=null,scanSession=0;
window.SamaScanPhone=async function(){
 stopQuickCamera?.();
 if(scope!==identity())refresh();
 if(saleScreen()!=="quick")return scanFailure({userMessage:tr("Caisse occupée. Réessayez dans un instant.","Register busy. Try again shortly.","Xaaral tuuti te jéemaat.")});
 const trigger=$("qsScan"),version=generation;
 const same=()=>version===generation&&scope===identity()&&trigger===$("qsScan")&&$("quickSale")?.open&&posAllowed();
 const dialog=document.createElement("dialog");
 dialog.id="phoneScan";
 const add=(tag,text)=>{const el=document.createElement(tag);if(text)el.textContent=text;dialog.append(el);return el};
 const title=tr("Scan en continu","Continuous scan","Skanal benn-benn");
 dialog.setAttribute("aria-label",title);
 add("strong",title);
 const video=add("video");video.muted=true;video.playsInline=true;video.autoplay=true;
 const info=add("p",tr("Cadrez un seul code-barres, bien droit.","Hold one barcode straight in the frame.","Teggal benn kood bu jub ci biir nataal bi."));
 info.setAttribute("role","status");
 const photo=add("button",tr("📷 Prendre une photo","📷 Take a photo","📷 Jël nataal"));
 const basket=add("button","");
 const manual=add("button",tr("⌨ Saisir le code","⌨ Enter code","⌨ Bind kood bi"));
 const retry=add("button",tr("↻ Relancer la caméra","↻ Restart camera","↻ Tàmbaliwaatal kamera bi"));
 const field=add("input");field.maxLength=64;field.autocomplete="off";field.spellcheck=false;
 field.placeholder=tr("Code-barres","Barcode","Kood bi");field.setAttribute("aria-label",field.placeholder);
 const submit=add("button",tr("Ajouter au panier","Add to cart","Yokk ci pañe bi"));
 submit.type=manual.type=retry.type="button";
 retry.hidden=field.hidden=submit.hidden=true;
 const cancel=add("button",tr("Fermer","Close","Tëj"));
 basket.type="button";
 dialog.insertBefore(basket,photo);
 function summary(){
  const count=[...posCart.values()].reduce((n,row)=>n+row.quantity,0);
  basket.textContent="🛒 "+count+" · "+formatMoney(posTotal())+" · "+tr("Voir le panier","Review cart","Seet pañe bi");
  basket.disabled=!count;
 }
 summary();
 basket.onclick=()=>{close();if(same()&&posCart.size&&$("qsCart")?.getAttribute("aria-pressed")!=="true")$("qsCart")?.click()};
 let held="",empty=0,audio,lastTime=-1;
 try{
  const Audio=window.AudioContext||window.webkitAudioContext;
  if(Audio){audio=new Audio();audio.resume().catch(()=>{})}
 }catch{}
 function tone(ok){
  if(audio?.state!=="running")return;
  try{
   const oscillator=audio.createOscillator(),gain=audio.createGain(),start=audio.currentTime;
   oscillator.frequency.value=ok?920:230;
   gain.gain.setValueAtTime(.065,start);
   gain.gain.exponentialRampToValueAtTime(.001,start+(ok ? .12 : .29));
   oscillator.connect(gain);gain.connect(audio.destination);oscillator.start();oscillator.stop(start+.3);
  }catch{}
 }
 photo.type=cancel.type="button";
 let stream,timer,watchdog,done=false,paused=false,frames=0,reading=false;
 const stop=s=>s?.getTracks().forEach(track=>track.stop());
 const hide=()=>{if(document.hidden)close()};
 function close(){
  if(done)return;
  done=true;clearTimeout(timer);clearTimeout(watchdog);audio?.close().catch(()=>{});stop(stream);video.srcObject=null;
  document.removeEventListener("visibilitychange",hide);
  window.removeEventListener("pagehide",close);
  $("quickSale")?.removeEventListener("close",close);
  if(dialog.open)dialog.close();dialog.remove();stopQuickCamera=null;
 }
 cancel.onclick=dialog.onclose=close;
 photo.onclick=()=>{close();if(same())scan(false,trigger)};
 dialog.oncancel=e=>{e.preventDefault();close()};
 document.body.append(dialog);dialog.showModal();stopQuickCamera=close;
 document.addEventListener("visibilitychange",hide);
 window.addEventListener("pagehide",close);
 $("quickSale").addEventListener("close",close);
 function pauseCamera(message){
  if(done||paused)return;
  paused=true;clearTimeout(timer);clearTimeout(watchdog);
  stop(stream);stream=null;video.srcObject=null;video.hidden=true;
  retry.hidden=false;
  info.dataset.state="error";info.textContent=message;
 }
 const interrupted=()=>pauseCamera(tr("Caméra interrompue. Relancez-la ou saisissez le code.","Camera interrupted. Restart or enter the code.","Kamera bi taxaw na. Tàmbaliwaatal walla bind kood bi."));
 function watch(ms){
  clearTimeout(watchdog);
  watchdog=setTimeout(interrupted,ms);
 }
 retry.onclick=()=>{
  if(done||reading||!same())return;
  close();
  window.SamaScanPhone().catch(()=>scanFailure({userMessage:unavailable()}));
 };
 manual.onclick=()=>{
  if(done||reading||!same())return;
  pauseCamera("");
  manual.hidden=true;field.hidden=submit.hidden=false;
  info.dataset.state="";
  info.textContent=tr("Saisissez le code puis validez.","Enter the code and confirm.","Bindal kood bi te dëggal.");
  field.focus();
 };
 field.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();submit.onclick()}};
 async function accept(code){
  if(reading||done||!same()||!dialog.open)return;
  reading=true;submit.disabled=manual.disabled=retry.disabled=basket.disabled=true;
  try{
   const message=await addByCode(code,trigger,dialog);
   if(done||!same())return close();
   if(message){info.textContent=message;info.dataset.state="ok";tone(true);field.value=""}
  }catch(e){
   if(done||!same())return close();
   info.textContent="⚠ "+(e.userMessage||unavailable());info.dataset.state="error";tone(false);
   scanFailure(e);
  }finally{
   reading=false;
   if(!done){submit.disabled=manual.disabled=retry.disabled=false;summary()}
  }
 }
 submit.onclick=()=>{if(!field.hidden)return accept(field.value.trim())};
 async function read(){
  if(done||paused)return;
  if(!same()||!dialog.open)return close();
  let code;
  // A frozen frame is neither a fresh scan nor evidence that the item was removed.
  if(video.readyState<2||(Number.isFinite(video.currentTime)&&lastTime===video.currentTime)){
   timer=setTimeout(read,240);return;
  }
  lastTime=video.currentTime;
  try{code=await frameCode(video,video.videoWidth,video.videoHeight)}
  catch{if(!done&&!paused)timer=setTimeout(read,240);return}
  if(done||paused)return;
  if(!same()||!dialog.open)return close();
  watch(6500);
  if(code){
   empty=0;frames=0;
   if(code!==held){
    held=code;
    await accept(code);
    if(done||paused)return;
   }
  }else if(++empty>=4)held="";

  if(!code&&++frames===16){info.dataset.state="";info.textContent=tr("Rapprochez le code, évitez les reflets ou prenez une photo.","Move closer, avoid glare or take a photo.","Jegeñal kood bi, moytu leer gu ëpp walla jël nataal.");}
  timer=setTimeout(read,240);
 }
 try{
  watch(15000);
  const result=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:"environment"},width:{ideal:1280}}});
  if(done||paused||!same()){stop(result);if(!paused)close();return}
  stream=result;
  const track=stream.getVideoTracks?.()[0];
  track?.addEventListener?.("ended",interrupted,{once:true});
  video.onerror=interrupted;
  video.srcObject=stream;watch(6500);await video.play();
  if(done||paused)return;
  try{if(track?.getCapabilities?.().focusMode?.includes("continuous"))track.applyConstraints({advanced:[{focusMode:"continuous"}]}).catch(()=>{});}catch{}
  void read();
 }catch(e){
  if(e?.name==="NotAllowedError")pauseCamera(tr("Accès refusé. Autorisez la caméra dans les réglages de ce site.","Allow camera access in site settings.","Mayal kamera bi ci réglages yi."));
  else if(e?.name==="NotReadableError")pauseCamera(tr("Caméra occupée. Fermez les autres applications photo.","Camera busy. Close other camera apps.","Tëjal yeneen aplikasiyoŋ yi di jëfandikoo kamera bi."));
  else interrupted();
 }
};
function scan(product=false,trigger=null){
 if(!posAllowed()||(product&&!manage()))return;
 const input=document.createElement("input");
 input.type="file";input.accept="image/*";input.capture="environment";
 const version=generation,editing=editingProductId,session=scanSession;
 input.onchange=async()=>{
  try{
   const code=await photoCode(input.files[0]);
   if(!product&&session!==scanSession)return;
   if(trigger&&trigger!==$("qsScan"))return;
   if(version!==generation||scope!==identity()||!posAllowed())return;
   if(!code||!validCode(code))throw Error();
   if(product){
    if(manage()&&editing===editingProductId){barcodeField.value=code;setMessage("productMessage","");}
   }else await addByCode(code,trigger);
  }catch(e){
   if(trigger){
    if(session===scanSession&&version===generation&&trigger===$("qsScan"))scanFailure(e?.userMessage?e:{userMessage:tr("Code illisible. Reprenez la photo.","Unreadable code. Try another photo.","Kood bi leerul. Natalal ko waat.")});
    return;
   }
   if(version===generation)setMessage(product?"productMessage":"posStatus",e.userMessage||tr("Cadrez un code EAN net ou saisissez-le.","Frame a clear EAN or type it.","Natalal kood EAN bi walla nga bind ko."),true);
  }
 };
 input.click();
}
$("captureBarcode").onclick=()=>scan(true);
function lookupCode(rows,code){
 const matches=rows.filter(r=>r.code===code);
 if(matches.length!==1||matches[0]._conflict)fail(tr("Code inconnu ou en conflit.","Unknown or conflicting code.","Kood bi kenn xamu ko walla mu jaxasoo."));
 return matches[0].id;
}
function saleScreen(camera=null){
 const quick=$("quickSale")?.open;
 return posAllowed()&&!posBusy&&!registerBusy&&$("view-sales").classList.contains("active")&&
 !$("appShell").hidden&&!$("appShell").classList.contains("hidden")&&![...document.querySelectorAll('dialog[open]:not(#quickSale)')].some(d=>d!==camera)&&
 (quick?"quick":"normal");
}
let lastScan=null;
window.addEventListener("sama:sale-recorded",()=>{scanSession++;lastScan=null;stopQuickCamera?.()});
async function addByCode(code,trigger=null,camera=null){
 const v=generation,session=scanSession,screen=saleScreen(camera);
 const activeButton=screen==="quick"?$("qsScan"):null;
 if(camera&&!camera.open)return;
 if(!screen||(trigger&&(screen!=="quick"||trigger!==$("qsScan"))))fail(unavailable());
 if(!validCode(code))fail(tr("Code invalide.","Invalid code.","Kood bi baaxul."));
 const rows=await local("codes");
 if(session!==scanSession||v!==generation||scope!==identity()||(camera&&!camera.open)||(screen==="quick"&&activeButton!==$("qsScan")))return;
 if(screen!==saleScreen(camera))fail(unavailable());
 const id=lookupCode(rows,code);
 const p=posCatalog.find(p=>p.id===id&&p.business_id===currentBusinessId&&p.is_active!==false);
 if(!p||Number(p.stock)<=0)fail(tr("Produit indisponible.","Product unavailable.","Produi bi amul."));
 const before=posCart.get(id)?.quantity||0;
 const now=performance.now();
 if(!camera&&lastScan?.v===v&&lastScan.screen===screen&&lastScan.id===id&&lastScan.quantity===before&&now-lastScan.at<450)return;
 if(screen==="quick")window.SamaQuickScan?.(id);
 else changePos(id,before+1);
 if(posCart.get(id)?.quantity!==before+1)fail(tr("Ajout impossible. Vérifiez le panier et le stock.","Cannot add. Check cart and stock.","Seetal pañe bi ak stok bi."));
 lastScan={id,v,screen,quantity:before+1,at:now};
 try{navigator.vibrate?.(45)}catch{}
 return "✓ "+p.name+" × "+(before+1)+" · "+tr("Ajouté au panier","Added to cart","Yokk na ci pañe bi");
}
function scanFailure(err){
 try{navigator.vibrate?.([60,60,60])}catch{}
 if($("quickSale")?.open)window.SamaQuickScan?.(null,err.userMessage||unavailable());else report(err);
}
bar.onsubmit=e=>{e.preventDefault();const input=$("scanForm").elements.code;const code=input.value.trim();input.value="";addByCode(code).catch(scanFailure)};
bar.onclick=e=>{if(e.target.dataset.action==="scan")scan()};
let readerText="",priorValue="",lastKey=0,readerTarget,readerScope,printer=null;
const readerKey=()=>"sama:reader:"+currentBusinessId;
function readerMode(){try{return localStorage.getItem(readerKey())||"enter"}catch{return "enter"}}
function setupDevices(){
 const host=$("deviceConfig");host.replaceChildren();host.hidden=!posAllowed();
 $("barcodeGroup").hidden=!posAllowed()||!manage();
 barcodeField.disabled=$("barcodeGroup").hidden;
 if(!posAllowed())return;
 $("barcodeLabel").textContent=tr("Code-barres facultatif","Optional barcode","Kood bu la neex");
 $("captureBarcode").textContent=tr("📷 Scanner","📷 Scan","📷 Nataal");
 $("barcodeHint").textContent=tr("Un nouveau code s’ajoute aux codes existants.","New codes are added to existing codes.","Kood bu bees bi dina yokku ci yi am.");
 function add(tag,text){const n=document.createElement(tag);n.textContent=text;host.append(n);return n}
 add("h3",tr("Lecteur et imprimante","Scanner and printer","Lekteer ak móolukaay"));
 add("p",tr("Associez le lecteur USB ou Bluetooth en mode clavier dans les réglages de l’appareil. Terminez le scan par Entrée ou Tab.","Pair a USB or Bluetooth keyboard scanner in device settings. End scans with Enter or Tab.","Booleel lekteer USB walla Bluetooth ci réglage yi, ci anam clavier. Tëjal ak Entrée walla Tab."));
 const select=add("select","");select.setAttribute("aria-label",tr("Lecteur","Scanner","Lekteer"));
 for(const [key,title] of [["enter",tr("Automatique · Entrée","Auto · Enter","Boppam · Entrée")],["tab","Tab"],["off",tr("Désactivé","Disabled","Fay")]])select.add(new Option(title,key));
 select.value=readerMode();
 select.onchange=()=>{try{localStorage.setItem(readerKey(),select.value)}catch{alert(unavailable())}};
 const test=add("input","");test.placeholder=tr("Tester un code ici","Test a barcode here","Jéemal kood fii");test.autocomplete="off";
 test.setAttribute("aria-label",test.placeholder);
 const outcome=add("p","");outcome.setAttribute("role","status");
 test.onkeydown=async e=>{
  if(!["Enter","Tab"].includes(e.key)||!test.value)return;
  e.preventDefault();const code=test.value.trim();test.select();
  try{
   const id=lookupCode(await local("codes"),code);
   const p=posCatalog.find(r=>r.business_id===currentBusinessId&&r.id===id);
   outcome.textContent=p?"✓ "+p.name:tr("Produit indisponible.","Unavailable product.","Produi bi amul.");
  }catch(err){outcome.textContent=err?.userMessage||unavailable()}
 };

 const button=add("button",navigator.bluetooth?tr("Choisir une imprimante Bluetooth","Choose Bluetooth printer","Tànnal móolukaay Bluetooth"):tr("Tester l’impression système","Test system printing","Jéemal móol"));
 button.type="button";button.className="button secondary";
 const note=add("p",navigator.bluetooth?tr("BLE compatible FFE0 ou FF00.","Compatible BLE FFE0 or FF00.","BLE FFE0 walla FF00."):tr("Bluetooth direct indisponible. Utilisez le menu Imprimer de votre appareil.","Direct Bluetooth unavailable. Use system printing.","Bluetooth doxul fii. Jëfandikool móolukaayu appareil bi."));
 button.onclick=async()=>{
  if(!posAllowed())return;
  if(!navigator.bluetooth)return viewDocument({title:tr("Test d’impression","Print test","Jéemal móol"),shop:"SAMA BUSINESS",items:[],total:0,date:day()});
  const v=generation;
  try{
   const device=await choosePrinter();
   await usePrinter(device,null,v);
   if(v===generation){printer=device;note.textContent="✓ "+(device.name||"Bluetooth");}
  }catch(e){if(e?.name!=="NotFoundError")note.textContent=tr("Connexion impossible. Essayez l’impression système.","Cannot connect. Try system printing.","Jokkoo bi doxul. Jéemal móol.");}
 };
}
document.addEventListener("keydown",e=>{
 if(e.ctrlKey||e.metaKey||e.altKey||e.isComposing||e.repeat||!saleScreen()||readerMode()==="off"){readerText="";return;}
 const target=e.target,field=["qsQuery","posSearch"].includes(target.id)||target.form?.id==="scanForm";
 const numeric=["qsReceived","posReceived","qsQty"].includes(target.id);
 if(!numeric&&!field&&(target.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))){readerText="";return;}
 const now=performance.now();
 if(now-lastKey>(numeric?35:95)||target!==readerTarget||readerScope!==scope)readerText="";
 if(!readerText)priorValue=target.value;
 readerScope=scope;readerTarget=target;lastKey=now;
 if(e.key==="Shift")return;
 if(/^[A-Za-z0-9._-]$/.test(e.key)){readerText+=e.key;return;}
 const code=readerText;readerText="";
 if(e.key!==(readerMode()==="tab"?"Tab":"Enter")||!validCode(code))return;
 if(numeric&&code.length<3)return;
 e.preventDefault();e.stopImmediatePropagation();
 if(numeric){
   target.value=priorValue;
   target.dispatchEvent(new Event("input",{bubbles:true}));
   scanFailure({userMessage:tr("Quittez le champ puis rescannez.","Leave the field and scan again.","Génnal ci tool bi te skanaat.")});
   return;
 }
 if(field&&target.value.endsWith(code)){target.value=target.value.slice(0,-code.length);target.dispatchEvent(new Event("input",{bubbles:true}));}
 addByCode(code).catch(scanFailure);
},true);
function receipt(s){
 return [s.shop,s.title,s.id,s.client,s.date,...s.items.map(i=>i.productName+" × "+i.quantity+" · "+formatMoney(i.lineTotal)),"Total · "+formatMoney(s.total),s.payment,s.saleId].filter(Boolean).join("\n");
}
async function printBle(ticket,version){
 if(!navigator.bluetooth)fail(tr("Bluetooth indisponible. Utilisez Imprimer le ticket.","Bluetooth unavailable. Use Print receipt.","Bluetooth doxul. Móolal tike bi."));
 const device=printer||await choosePrinter();
 try{await usePrinter(device,ticket,version)}catch(e){printer=null;throw e}
 if(version===generation)printer=device;
}
function choosePrinter(){return navigator.bluetooth.requestDevice({filters:[{services:[0xffe0]},{services:[0xff00]}]});}
async function usePrinter(device,ticket,version){
 if(version!==generation||scope!==identity()||!posAllowed())throw Error();
 const server=await device.gatt.connect();
 try{
 const services=await server.getPrimaryServices();
 for(const [service,characteristic] of [[0xffe0,0xffe1],[0xff00,0xff02]]){
 const target=services.find(s=>s.uuid===BluetoothUUID.getService(service));
 if(!target)continue;
 const writer=await target.getCharacteristic(characteristic).catch(()=>null);
 if(!writer)continue;
 if(!writer.properties.write&&!writer.properties.writeWithoutResponse)continue;
 if(ticket===null)return;
 const bytes=new TextEncoder().encode(ticket.normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/×/g,"x").replace(/[   ]/g," ").replace(/[^\x20-\x7e\n]/g,"-")+"\n\n\n");
 for(let i=0;i<bytes.length;i+=20){
 if(version!==generation||scope!==identity()||!posAllowed())throw Error();
 const part=bytes.slice(i,i+20);
 if(writer.properties.write&&writer.writeValueWithResponse)await writer.writeValueWithResponse(part);
 else if(writer.properties.writeWithoutResponse&&writer.writeValueWithoutResponse)await writer.writeValueWithoutResponse(part);
 else await writer.writeValue(part);
 }
 return;
 }
 throw Error();
 }finally{server.disconnect()}
}
function viewDocument(s){
 const dialog=document.createElement("dialog");
 dialog.className="sb-document";
 const pre=document.createElement("pre");pre.textContent=receipt(s);
 dialog.append(pre);
 for(const [label,run] of [[tr("Imprimer","Print","Móol"),()=>window.print()],["WhatsApp",()=>whatsapp(pre.textContent)],[tr("Fermer","Close","Tëj"),()=>dialog.close()]]){
 const b=document.createElement("button");b.textContent=label;b.onclick=()=>{if(identity()===scope)run()};dialog.append(b)
 }
 document.body.append(dialog);dialog.onclose=()=>dialog.remove();dialog.showModal();
}
function saleKey(){return "last-ticket:"+JSON.stringify([currentUser?.id,currentBusinessId,profile()?.id,profile()?.role]);}
window.addEventListener("sama:sale-recorded",({detail})=>{
 if(detail?.profile===profile()&&detail.sale?.business_id===currentBusinessId&&posAllowed()){
  try{localStorage.setItem(saleKey(),detail.sale.id)}catch{}
 }
});
async function lastSale(selected){
 const shop=currentBusinessId;
 const eligible=s=>s&&s.business_id===shop&&!["blocked","rejected"].includes(s.sync_status)&&(!s.status||s.status==="completed");
 let id=selected;
 if(!id)try{id=localStorage.getItem(saleKey())}catch{}
 id=id||posTicket?.id;
 let sale=id?await getLocalRecord("sales",id):null;
 if(!selected&&!eligible(sale)&&manage()){
   sale=(await all("sales")).filter(eligible).sort((a,b)=>Date.parse(b.date)-Date.parse(a.date))[0];
 }
 if(!eligible(sale))fail(tr("Vente indisponible. Consultez l’historique.","Sale unavailable. Check history.","Seetal jaar-jaaru njaay yi."));
 if(!sale.items?.length)sale.items=[{productName:sale.productName,quantity:sale.quantity,lineTotal:sale.total}];
 return sale;
}
async function action(type,selected){
 if(!type||!posAllowed()||identity()!==scope)return;
 const version=generation;
 const stillHere=()=>version===generation&&identity()===scope&&posAllowed();
 if(type==="history"&&manage()){
 const rows=await local("documents");
 if(!stillHere())return;
 const d=document.createElement("dialog");d.className="sb-document";
 d.innerHTML='<button>×</button><p>'+tr("Documents","Documents","Kayit yi")+'</p>';
 d.querySelector("button").onclick=()=>d.close();
 for(const row of rows){
 const b=document.createElement("button");b.textContent=[row._conflict?"⚠":row.title,row.date,row.client,formatMoney(row.total)].join(" · ");
 b.onclick=()=>{if(row._conflict){alert(unavailable());return}d.close();if(stillHere())viewDocument(row)};d.append(b)
 }
 document.body.append(d);d.onclose=()=>d.remove();d.showModal();return;
 }
 const quote=type==="quote";
 let sale;
 if(quote){
 if(!manage()||!posCart.size||!Number.isSafeInteger(posTotal())||posTotal()<=0)fail(tr("Vérifiez le panier.","Check cart.","Seetal panier bi."));
 sale={items:[...posCart.values()].map(r=>({productName:r.name,quantity:r.quantity,lineTotal:r.price*r.quantity})),total:posTotal(),date:day()};
 }else{
 const ticket=posTicket;
 sale=await lastSale(selected);
 if(!stillHere()||(!selected&&ticket!==posTicket))return;
 if(type==="bill"&&sale.sync_status==="pending")fail(tr("Vente hors ligne. Partagez le ticket provisoire, puis créez la facture après synchronisation.","Share the provisional receipt. Invoice after sync.","Séddool tike bi. Defal faktuur bi gannaaw yeesal."));
 }
 const doc={shop:currentBusinessName||"SAMA BUSINESS",items:sale.items,total:sale.total,date:sale.date,id:sale.id,payment:sale.payment,title:tr("Ticket de vente","Receipt","Tike")};
 if(sale.sync_status==="pending")doc.title=tr("Ticket provisoire · en attente","Provisional receipt · pending","Tike buy xaar");
 if(type==="print")return viewDocument(doc);
 if(type==="share"){
   const link=document.createElement("a");link.href="https://wa.me/?text="+encodeURIComponent(receipt(doc));link.target="_blank";link.rel="noopener noreferrer";
   link.textContent=tr("Ouvrir WhatsApp","Open WhatsApp","Ubbi WhatsApp");docStatus.replaceChildren(link);link.click();return;
 }
 if(type==="ble")return printBle(receipt(doc),version);
 if(!manage()||!valid())return;
 if(!quote){
  const existing=(await local("documents")).find(d=>d.id==="F-"+sale.id);
  if(!stillHere())return;
  if(existing){if(existing._conflict)fail(unavailable());return viewDocument(existing);}
 }
 const client=prompt(tr("Client","Customer","Kiliyaan"))?.trim();
 if(!client||!stillHere())return;
 doc.client=client;doc.title=quote?tr("Devis","Quote","Devis"):tr("Facture","Invoice","Faktuur");
 doc.saleId=sale.id;doc.id=(quote?"D-":"F-")+(sale.id||uuid());
 const rows=await local("documents",list=>{if(!list.some(r=>r.id===doc.id))list.unshift(doc)});
 const saved=rows.find(r=>r.id===doc.id);if(saved._conflict)throw Error();if(stillHere())viewDocument(saved);
}
window.SamaSaleDocument=async(type,id)=>{
 if(!id||!["print","bill"].includes(type)||!posAllowed()||identity()!==scope)return;
 const v=generation;
 try{await action(type,id)}catch(err){if(v===generation)alert(err?.userMessage||unavailable())}
};
docs.onclick=async e=>{
 const b=e.target.closest("button");if(!b||b.disabled)return;
 const v=generation;docStatus.textContent="";
 b.disabled=true;try{await action(b.dataset.action)}catch(err){
  if(v===generation&&err?.name!=="AbortError")docStatus.textContent=err?.userMessage||(b.dataset.action==="ble"?tr("Vérifiez l’imprimante ou choisissez Imprimer.","Check printer or choose Print.","Seetal móolukaay bi."):unavailable());
 }finally{b.disabled=false}
};
window.addEventListener("sama:profile-changed",()=>{
 document.querySelectorAll("dialog.sb-document").forEach(d=>d.close());
 $("monthlyBook")?.replaceChildren();
 $("crDetails")?.replaceChildren();
 $("usualClients")?.replaceChildren();
 scope=null;refresh();
});
refresh();
new MutationObserver(()=>{
 if(scope!==identity()){
 document.querySelectorAll("dialog.sb-document").forEach(d=>d.close());
 refresh();
 }
}).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["hidden","class"]});
})();
