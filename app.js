
/* ============================================================
   SAMA BUSINESS V1
   APPLICATION PRINCIPALE
   Authentification Supabase + IndexedDB + synchronisation
   Caisse, rapports, abonnements et multilingue
   ============================================================ */

"use strict";

/* CONFIGURATION SUPABASE */

const SUPABASE_URL = "https://pumazxowmymwmfthlbqw.supabase.co";

const SUPABASE_KEY = "sb_publishable_P2l8NGP6cJPBoWvburtXCg_mz7HI1kL";

let supabaseClient = null;

const DB_NAME = "sama_business_v1";
const DB_VERSION = 3;

let db = null;
let currentUser = null;
let currentBusinessId = null;
let currentBusinessName = "";
let currentSubscription = null;
let editingProductId = null;
let editingProductRevision = null;
let passwordRecoveryMode = false;
let isBusinessOwner = false;

const $ = (id) => document.getElementById(id);

// A Wi-Fi connection alone does not mean that the service can be reached.
let serviceUnavailable=false, networkProbe=null, networkRevision=0;
function recordReachability(available){
  networkRevision++;
  const wasOffline=serviceUnavailable;
  serviceUnavailable=!available;
  if(wasOffline&&available)window.dispatchEvent(new Event("sama:reconnected"));
  else if(!wasOffline&&!available){window.dispatchEvent(new Event("sama:disconnected"));void refreshConnectionStatus()}
}
function samaOnline(){return navigator.onLine && !serviceUnavailable}
window.samaOnline=samaOnline;
async function verifyConnection(){
  if(!navigator.onLine){serviceUnavailable=true;return false}
  if(networkProbe)return networkProbe;
  const revision=networkRevision;
  networkProbe=(async()=>{
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),3500);
    let reachable=false;
    try{
      // No credentials or customer data. Any HTTP response means the server
      // is reachable; a refused login must never trigger local authentication.
      await fetch(SUPABASE_URL+"/auth/v1/health",{method:"GET",mode:"no-cors",
        credentials:"omit",cache:"no-store",signal:controller.signal});
      reachable=navigator.onLine;
    }catch{}finally{clearTimeout(timer)}
    if(revision!==networkRevision)return samaOnline();
    recordReachability(reachable);
    return reachable;
  })();
  const active=networkProbe;
  try{return await active}finally{if(networkProbe===active)networkProbe=null}
}
window.addEventListener("offline",()=>recordReachability(false));
window.addEventListener("online",()=>{
 networkRevision++;networkProbe=null;
 const alreadyReachable=!serviceUnavailable;
 void verifyConnection().then(ok=>{if(ok&&alreadyReachable)resumeProfileSync()});
});
window.addEventListener("sama:reconnected",()=>{
  refreshConnectionStatus();
  resumeProfileSync();
});
setInterval(()=>{if(serviceUnavailable&&navigator.onLine&&!document.hidden)void verifyConnection()},20000);
document.addEventListener("visibilitychange",()=>{
  if(!document.hidden&&navigator.onLine&&serviceUnavailable)void verifyConnection();
  if(!document.hidden)void refreshConnectionStatus();
});
const offlineCopy=(fr,en,wo)=>({en,wo}[$("language")?.value]||fr);
async function showOfflineReadiness(session){
 const note=$("pin102Status"),profile=session?.getActiveProfile();
 if(!note||!profile||!session.hasGrant()||!session.grantStored())return;
 const deadline=session.localDeadline();
 const ready=offlineCopy("PIN utilisable sans Internet jusqu’au ","Offline PIN access until ","Dugg ak PIN ba ")+deadline;
 note.textContent=offlineCopy("Préparation hors connexion… Garde l’application ouverte.","Preparing offline access… Keep the app open.","Xaaral, bul tëj aplikasiyoŋ bi.");
 try{
   if(!navigator.serviceWorker)throw Error();
   let timeout;
   const reg=await Promise.race([navigator.serviceWorker.ready,new Promise(resolve=>{timeout=setTimeout(()=>resolve(null),samaOnline()?30000:4000)})]).finally(()=>clearTimeout(timeout));
   if(!reg?.active)throw Error();
   const cached=await new Promise(resolve=>{
     const ch=new MessageChannel(),timer=setTimeout(()=>{ch.port1.close();resolve(false)},4000);
     ch.port1.onmessage=e=>{clearTimeout(timer);ch.port1.close();resolve(e.data==="ready-119.1.1")};
     reg.active.postMessage("check-119.1.1",[ch.port2]);
   });
   if(!cached)throw Error();
   if(session.getActiveProfile()===profile)note.textContent=ready;
 }catch{
   if(session.getActiveProfile()===profile)note.textContent=offlineCopy("Fichiers hors connexion à vérifier. Rouvre l’application avec Internet.","Reopen online to finish offline setup.","Ubbil aplikasiyoŋ bi ak internet.");
 }
}
if(navigator.serviceWorker)navigator.serviceWorker.addEventListener("controllerchange",()=>showOfflineReadiness(window.SamaStaffSession));

/* OUTILS GÉNÉRAUX */

function setMessage(id, message, error = false) {
  const element = $(id);
  if (!element) return;

  element.textContent = message;
  element.style.color = error ? "#b42318" : "#1d765d";
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function uuid() {
  if (window.crypto?.randomUUID) {
    return window.crypto.randomUUID();
  }

  // Fallback UUID v4 valide pour les navigateurs sans randomUUID().
  const bytes = new Uint8Array(16);
  if (window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20)
  ].join("-");
}

function formatMoney(value) {
  return (formatMoney.formatter ||= new Intl.NumberFormat("fr-FR")).format(
    Number(value || 0)
  ) + " FCFA";
}

function getDakarDateKey(date = new Date()) {
  const parts = (getDakarDateKey.formatter ||= new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Dakar",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  })).formatToParts(date);

  const values = {};

  parts.forEach((part) => {
    values[part.type] = part.value;
  });

  return `${values.year}-${values.month}-${values.day}`;
}

function dayRecords(records) {
  const today = getDakarDateKey();

  return records.filter((record) => {
    const dateValue = record.date || record.createdAt;

    if (!dateValue) return false;

    const date = new Date(dateValue);

    if (Number.isNaN(date.getTime())) return false;

    return getDakarDateKey(date) === today;
  });
}

/* ============================================================
   BASE DE DONNÉES LOCALE
   IMPORTANT : nom, version et magasins conservés.
   ============================================================ */

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;

      if (!database.objectStoreNames.contains("products")) {
        database.createObjectStore("products", {
          keyPath: "id"
        });
      }

      if (!database.objectStoreNames.contains("sales")) {
        database.createObjectStore("sales", {
          keyPath: "id"
        });
      }

      if (!database.objectStoreNames.contains("expenses")) {
        database.createObjectStore("expenses", {
          keyPath: "id"
        });
      }
       if (!database.objectStoreNames.contains("sync_queue")) {
  database.createObjectStore("sync_queue", {
    keyPath: "id"
  });
}

      // Cache local du compte et des profils déjà récupérés en ligne.
      // Il ne remplace jamais la vérification PIN côté serveur.
      if (!database.objectStoreNames.contains("app_context")) {
        database.createObjectStore("app_context", { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains("staff_profiles")) {
        database.createObjectStore("staff_profiles", { keyPath: "id" });
      }
    };

    request.onsuccess = () => {
      db = request.result;
      resolve(db);
    };

    request.onerror = () => reject(request.error);

    request.onblocked = () => {
      reject(new Error(
        "La base locale est bloquée par un autre onglet."
      ));
    };
  });
}

// One transaction for the local effect, its outgoing request and recovery copy.
function savePending(tx,op){
 // Une vente peut être validée après la lecture de la file par une synchronisation en cours.
 // Ne relancer qu’après validation IndexedDB, jamais pour une reprogrammation.
 if(op.status==="pending"&&!op.attempts&&typeof syncFlight!=="undefined"&&syncFlight&&
    op.business_id===currentBusinessId&&typeof tx.addEventListener==="function"){
   const flight=syncFlight,profile=window.SamaStaffSession?.getActiveProfile?.();
   tx.addEventListener("complete",()=>{
     if(!profile||savePending.following===flight)return;
     savePending.following=flight;
     void flight.then(()=>{
       if(savePending.following===flight)savePending.following=null;
       if(currentBusinessId===op.business_id&&window.SamaStaffSession?.getActiveProfile?.()===profile&&
          window.SamaStaffSession?.getSessionToken?.()&&(window.samaOnline?.()??navigator.onLine))
         return syncPendingOperations();
     }).catch(()=>{});
   },{once:true});
 }
 const context=tx.objectStore("app_context");
 tx.objectStore("sync_queue").put(op);
 context.put({id:"outbox:"+op.business_id+":"+op.id,operation:op});
 context.put({id:"write:"+op.business_id,version:op.id});
 if(op.entity==="cash")context.put({id:"cash-write:"+op.business_id,version:op.id});
}

function belongsToCurrentBusiness(record, businessId) {
  return Boolean(businessId && record?.business_id === businessId);
}

function all(storeName) {
  return new Promise((resolve, reject) => {
    if (!db) {
      reject(new Error("La base locale n'est pas ouverte."));
      return;
    }

    const transaction = db.transaction(storeName, "readonly");
    const request = transaction.objectStore(storeName).getAll();

    request.onsuccess = () => {
      const records = request.result || [];
      const businessStores = ["products", "sales", "expenses"];

      // Isolation stricte : les données sans business_id sont conservées
      // dans IndexedDB, mais masquées jusqu'à une récupération contrôlée.
      if (businessStores.includes(storeName)) {
        resolve(records.filter((record) =>
          belongsToCurrentBusiness(record, currentBusinessId)
        ));
        return;
      }

      resolve(records);
    };
    request.onerror = () => reject(request.error);
  });
}

function put(storeName, value) {
  return new Promise((resolve, reject) => {
    if (!db) {
      reject(new Error("La base locale n'est pas ouverte."));
      return;
    }

    const transaction = db.transaction(storeName, "readwrite");

    transaction.objectStore(storeName).put(value);

    transaction.oncomplete = () => resolve(value);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

function getLocalRecord(storeName, id) {
  return new Promise((resolve, reject) => {
    if (!db) {
      reject(new Error("La base locale n'est pas ouverte."));
      return;
    }
    const transaction = db.transaction(storeName, "readonly");
    const request = transaction.objectStore(storeName).get(id);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
}

async function saveCachedAccountContext() {
  if (!currentUser?.id || !currentBusinessId) return;
  await put("app_context", {
    id: "account:" + currentUser.id,
    user_id: currentUser.id,
    business_id: currentBusinessId,
    business_name: currentBusinessName || "",
    subscription: currentSubscription || null,
    cached_at: new Date().toISOString()
  });
}

async function getCachedAccountContext(userId) {
  if (!userId) return null;
  const cached = await getLocalRecord("app_context", "account:" + userId);
  return cached?.business_id ? cached : null;
}

async function saveCachedStaffProfiles(profiles) {
  if (!currentBusinessId || !Array.isArray(profiles)) return;
  const normalized = profiles
    .filter(profile => profile?.id && profile.business_id === currentBusinessId)
    .map(profile => ({
      id: profile.id,
      business_id: currentBusinessId,
      full_name: String(profile.full_name || ""),
      role: profile.role,
      is_active: profile.is_active !== false,
      cached_at: new Date().toISOString()
    }));
  await new Promise((resolve, reject) => {
    const transaction = db.transaction("staff_profiles", "readwrite");
    const store = transaction.objectStore("staff_profiles");
    const request = store.getAll();
    request.onsuccess = () => {
      (request.result || [])
        .filter(profile => profile.business_id === currentBusinessId)
        .forEach(profile => store.delete(profile.id));
      normalized.forEach(profile => store.put(profile));
    };
    request.onerror = () => reject(request.error);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

async function getCachedStaffProfiles() {
  const records = await all("staff_profiles");
  return records.filter(profile =>
    profile.business_id === currentBusinessId &&
    profile.is_active !== false &&
    ["manager", "cashier", "viewer"].includes(profile.role)
  );
}

function deleteLocal(storeName, id) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, "readwrite");

    transaction.objectStore(storeName).delete(id);

    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
  });
}

/* ============================================================
   PRODUITS : CONVERSION SUPABASE / LOCAL
   ============================================================ */

function toCloudProduct(product) {
  return {
    id: product.id,
    business_id: currentBusinessId,
    name: product.name,
    sale_price: Number(product.price || 0),
    purchase_cost: Number(product.cost || 0),
    stock_quantity: Number(product.stock || 0),
    low_stock_threshold: Number(product.threshold ?? 5),
    is_active: true
  };
}

function fromCloudProduct(product) {
  return {
    id: product.id,
    business_id: product.business_id || currentBusinessId,
    name: product.name,
    price: Number(product.sale_price || 0),
    cost: Number(product.purchase_cost || 0),
    stock: Number(product.stock_quantity || 0),
    threshold: Number(product.low_stock_threshold ?? 5),
    updated_at: product.updated_at || null,
    date: product.created_at || new Date().toISOString()
  };
}


/* ============================================================
   FRAGMENT 25 — FUSION LOCALE PROTÉGÉE
   Préserve les modifications en attente de synchronisation.
   ============================================================ */

function shouldProtectLocalRecordFromCloudMerge(operation) {
  // Les ventes et dépenses rejetées sont déjà annulées localement.
  // Un achat ou retour en conflit conserve son effet local jusqu’à rapprochement.
  return Boolean(operation && (operation.status !== "blocked" || ["purchase","return","credit"].includes(operation.entity)));
}

async function mergeLocalRecords(storeName, cloudRecords, business, profile,version) {
  const sameContext = () => business && business === currentBusinessId &&
    profile && profile === window.SamaStaffSession?.getActiveProfile?.();
  if (!sameContext()) return;
  // Lire la file et écrire les lignes distantes sous le même verrou IndexedDB.
  // Ne jamais réécrire un instantané de toutes les lignes locales.
  return new Promise((resolve,reject) => {
    const tx = db.transaction([storeName,"sync_queue","app_context"],"readwrite");
    const store = tx.objectStore(storeName);
    let merged=false;
    tx.oncomplete = () => resolve(merged && sameContext());
    tx.onabort = () => reject(tx.error || new Error("Actualisation interrompue."));
    const marker=tx.objectStore("app_context").get("write:"+business);
    const request = tx.objectStore("sync_queue").getAll();
    request.onsuccess = () => {
      if (!sameContext()||marker.result?.version!==version) return;
      merged=true;
      const protectedIds = new Set();
      request.result.forEach(operation => {
        if (!shouldProtectLocalRecordFromCloudMerge(operation)) return;
        if (operation.business_id !== business) return;
        const payload = operation.payload || {};
        if (storeName === "products") {
          if (payload.product_id) protectedIds.add(payload.product_id);
          if(operation.productId)protectedIds.add(operation.productId);
          if (Array.isArray(payload.lines)) for (const line of payload.lines) protectedIds.add(line.product_id);
        } else if (storeName === "sales") protectedIds.add(payload.sale_id);
        else if (storeName === "expenses") protectedIds.add(payload.expense_id);
      });
      for (const row of cloudRecords) {
        if (!row.id || row.business_id !== business || protectedIds.has(row.id)) continue;
        const previous = store.get(row.id);
        previous.onsuccess = () => {
          if (!sameContext()){merged=false;return}
          const local = previous.result;
          if (local && local.business_id !== business) return;
          if (storeName === "products" && Date.parse(local?.updated_at) > Date.parse(row.updated_at)) return;
          store.put(row);
        };
      }
    };
  });
}

/* ============================================================
   SAMA BUSINESS — FRAGMENT 19
   FILE D'ATTENTE DE SYNCHRONISATION
   ============================================================ */

async function queueSyncOperation(entity, action, payload, product,actor) {
  if(!actor?.id||actor!==window.SamaStaffSession?.getActiveProfile?.())throw Error("Profil modifié.");
  if (!currentBusinessId) {
    throw new Error("Commerce introuvable : opération hors connexion non enregistrée.");
  }

  const operation = {
    id: uuid(),
    business_id: currentBusinessId,
    entity,
    operator_id:actor.id,operator_role:actor.role,operator_name:actor.full_name,
    action,
    payload,
    status: "pending",
    attempts: 0,
    lastError: null,
    nextAttemptAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  if(!product||product.business_id!==operation.business_id||product.id!==payload.product_id)throw Error("Produit ou boutique modifié.");
  await recoveryTransaction(["products"],(tx,ctx,queue)=>{
    const products=tx.objectStore("products"),lookup=products.get(product.id);
    lookup.onsuccess=()=>{
      const prior=lookup.result;
      if(actor!==window.SamaStaffSession.getActiveProfile()||currentBusinessId!==operation.business_id||prior&&prior.business_id!==currentBusinessId){tx.abort();return}
      if(action==="deactivate_product")products.delete(product.id);
      else products.put(product);
      savePending(tx,operation);
    };
  });

  return operation;
}



/* SAMA BUSINESS — FRAGMENT 24
   Synchronisation sécurisée de la file hors connexion
*/

/* SAMA BUSINESS — FILE DE SYNCHRONISATION LOCAL-FIRST */

/* Récupération atomique après un refus serveur définitif.
   Les erreurs réseau ambiguës ne passent jamais dans cette fonction. */
async function recordPermanentSyncFailure(operation, attempts, error) {
  const entityStore = operation.entity === "sale" ? "sales" :
    operation.entity === "expense" ? "expenses" : null;
  const stores = ["sync_queue","app_context"];
  if (entityStore) stores.push(entityStore);
  if (operation.entity === "sale") stores.push("products");

  const idField = operation.entity === "sale" ? "sale_id" : "expense_id";
  const recordId = operation.payload?.[idField];
  const safeMessage = String(error?.message || "Opération refusée par le serveur.").slice(0, 300);

  await new Promise((resolve, reject) => {
    const tx = db.transaction(stores, "readwrite");
    const queueStore = tx.objectStore("sync_queue");
    const queueRequest = queueStore.get(operation.id);

    queueRequest.onsuccess = () => {
      const queued = queueRequest.result;
      if (!queued || queued.status === "blocked") return;

      const markQueueBlocked = () => savePending(tx,{
        ...queued,
        attempts,
        status: "blocked",
        lastError: safeMessage,
        lastAttemptAt: new Date().toISOString(),
        nextAttemptAt: null,
        updatedAt: new Date().toISOString()
      });

      if (operation.entity === "sale" && recordId) {
        const saleStore = tx.objectStore("sales");
        const saleRequest = saleStore.get(recordId);

        saleRequest.onsuccess = () => {
          const sale = saleRequest.result;
          if (sale && sale.sync_status !== "rejected" && sale.sync_status !== "synced") {
            const productStore = tx.objectStore("products");
            const lines=Array.isArray(operation.payload.lines)?operation.payload.lines:[{product_id:operation.payload.product_id,quantity:operation.payload.quantity||sale.quantity}];
            for(const line of lines){const req=productStore.get(line.product_id);req.onsuccess=()=>{const product=req.result;if(product&&product.business_id===sale.business_id)productStore.put({...product,stock:Number(product.stock||0)+Number(line.quantity||0)});};}
            saleStore.put({...sale,sync_status:"rejected",rejection_reason:safeMessage,rejected_at:new Date().toISOString()});
            markQueueBlocked();
          } else {
            markQueueBlocked();
          }
        };
      } else if (operation.entity === "expense" && recordId) {
        const expenseStore = tx.objectStore("expenses");
        const expenseRequest = expenseStore.get(recordId);
        expenseRequest.onsuccess = () => {
          const expense = expenseRequest.result;
          if (expense && expense.sync_status !== "synced") {
            expenseStore.put({
              ...expense,
              sync_status: "rejected",
              rejection_reason: safeMessage,
              rejected_at: new Date().toISOString()
            });
          }
          markQueueBlocked();
        };
      } else {
        markQueueBlocked();
      }
    };

    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function getHttpStatus(error) {
  const candidates = [
    error?.status,
    error?.context?.status,
    error?.response?.status,
    error?.cause?.status,
    error?.cause?.context?.status
  ];
  for (const candidate of candidates) {
    const status = Number(candidate);
    if (Number.isInteger(status) && status >= 100 && status <= 599) {
      return status;
    }
  }
  return 0;
}

function isPermanentSyncFailure(error) {
  const status = getHttpStatus(error);
  return status === 403 ||
    (status >= 400 && status < 500 && ![401, 408, 425, 429].includes(status));
}

// Share an in-flight request only within the same shop and active profile.
const reportFlights=new Map();
function invokeReportOnce(client,endpoint,options){
  const shop=currentBusinessId,profile=window.SamaStaffSession?.getActiveProfile?.();
  const token=options.headers?.["x-sama-session"],body=options.body;
  const weekly=endpoint==="generate-weekly-report";
  const ref=weekly?body?.week_end:body?.report_id;
  if(!shop||!profile||!token||!ref||(weekly&&body.business_id!==shop)||(!weekly&&endpoint!=="send-cash-report"))
    throw Error("Session ou rapport invalide.");
  const key=JSON.stringify([shop,profile.id,profile.role,endpoint,ref]);
  const prior=reportFlights.get(key);
  if(prior&&prior.profile===profile&&prior.token===token)return prior.promise;
  const current=()=>currentBusinessId===shop&&window.SamaStaffSession?.getActiveProfile?.()===profile&&window.SamaStaffSession?.getSessionToken?.()===token;
  const promise=Promise.resolve().then(async()=>{
    if(!current())throw Error("Session modifiée.");
    const response=await client.functions.invoke(endpoint,{...options,timeout:45000});
    if(current()&&!response?.error&&["sent","already","skipped"].includes(reportDeliveryState(response.data,weekly))){
      // A successful manual retry also retires a previously blocked local job.
      const id=deferredReport(shop,profile,weekly?"weekly_report":"report_delivery",ref).id;
      try{
        const old=await getLocalRecord("sync_queue",id);
        if(current()&&old?.business_id===shop&&old.status==="blocked")await deleteLocal("sync_queue",id);
      }catch{}
    }
    if(!current())throw Error("Session modifiée.");
    return response;
  }).finally(()=>{if(reportFlights.get(key)?.promise===promise)reportFlights.delete(key)});
  reportFlights.set(key,{profile,token,promise});
  return promise;
}
function reportDeliveryState(data,weekly=false){
  if(data?.email_status==="failed"||data?.success===false)return "failed";
  if(!weekly&&data?.skipped===true)return "skipped";
  if(data?.success!==true)return "unknown";
  if(data.email_status!=null&&data.email_status!=="sent")return "unknown";
  if(data.already_sent===true||weekly&&data.already_exists===true)return "already";
  return (weekly?data.email_status==="sent":typeof data.email_id==="string"&&data.email_id.trim())?"sent":"unknown";
}
function reportDeliveryMessage(state){
  if(state==="skipped")return offlineCopy("Envoi par e-mail désactivé.","Email delivery is disabled.","Yónnee ci imeel bi taxaw na.");
  if(state==="already")return offlineCopy("E-mail déjà envoyé.","Email already sent.","Yónnee nañu imeel bi ba noppi.");
  if(state==="sent")return offlineCopy("E-mail accepté par le service d’envoi.","Email accepted by the sending service.","Jëlang nañu imeel bi ngir yónnee ko.");
  return offlineCopy("Envoi non confirmé. Vérifiez l’historique.","Delivery not confirmed. Check history.","Yónnee bi wóorul. Seetal jaar-jaar bi.");
}
function deferredReport(business,profile,kind,key) {
  const weekly=kind==="weekly_report";
  return {
    id:weekly?"weekly-generate:"+business+":"+key:"report-send:"+key,
    business_id:business,operator_id:profile.id,operator_role:profile.role,entity:kind,
    action:weekly?"generate_weekly_report":"send_cash_report",
    payload:weekly?{business_id:business,week_end:key}:{report_id:key},
    createdAt:new Date().toISOString(),attempts:0,status:"pending"
  };
}
async function postponeReport(operation,error,first=false) {
  const status=getHttpStatus(error);
  const attempts=Number(operation.attempts||0)+1;
  const blocked=attempts>=6 || (isPermanentSyncFailure(error) && status!==403);
  const changes={status:blocked?"blocked":"pending",attempts,
    lastError:String(error?.message||"Envoi différé").slice(0,250),
    nextAttemptAt:new Date(Date.now()+Math.min(900000,30000*2**(attempts-1))).toISOString()};
  if(first)await put("sync_queue",{...operation,...changes});
  else await reschedulePending(operation,changes);
  return !blocked;
}
// V113.8 — read-only summary of the shop outbox and cash session.
function pulseText(row,online,running,now,t){
 const age=Math.floor((now-Date.parse(row.opened))/3600000);
 const hours=age>=24?age:0;
 const count=row.pending+row.blocked;
 const flag=row.known===false?"?":row.blocked?"⚠":!online?"◌":running&&count?"↻":count?"◷":"✓";
 const label=!row.known?t("État inconnu","Unknown","Xamunu"):!online?t("Hors ligne","Offline","Amul réseau"):row.blocked?t("Erreur","Error","Njuumte"):running&&count?t("Envoi","Sending","Yónnee"):count?t("En attente","Pending","Ci xaar"):t("À jour","Up to date","Yees na");
 const warning=hours?" ⚠ "+t("Caisse","Register","Kees")+" "+hours+" h":"";
 const time=row.last?new Date(row.last).toLocaleString("fr-FR",{timeZone:"Africa/Dakar",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}):"—";
 const status=flag+" "+label+(count?" · "+count:"");
 const detail=[status,t("En attente","Pending","Ci xaar")+" · "+(row.known?row.pending:"—"),t("Bloquées","Blocked","Yu tëj")+" · "+(row.known?row.blocked:"—"),t("Dernier envoi confirmé","Last confirmed upload","Yónnee bi mujj")+" · "+time];
 if(hours)detail.push(warning,t("La caisse reste ouverte jusqu’à votre clôture manuelle.","The register stays open until you close it.","Kees bi dina ubbeeku ba nga koy tëj."));
 return {short:hours?flag+" "+(count||"")+" ⚠ "+hours+"h":status,full:status+warning,detail:detail.join("\n"),warn:!!(hours||row.blocked||!online||!row.known)};
}
window.SamaPulse=(()=>{
 let row={},sequence=0;
 const profile=()=>window.SamaStaffSession?.getActiveProfile?.();
 function current(){
  const person=profile();
  if(!person||!currentBusinessId)return null;
  if(row.shop!==currentBusinessId||row.person!==person)row={shop:currentBusinessId,person,known:false,pending:0,blocked:0};
  return row;
 }
 function paint(){
  const state=current(),text=state&&pulseText(state,samaOnline(),window.__samaSyncRunning,Date.now(),offlineCopy);
  for(const node of document.querySelectorAll("[data-sb-pulse]")){
   node.hidden=!text;
   if(!text){node.textContent="";node.removeAttribute("aria-label");continue}
   const value=node.id==="shopPulse"?text.full:text.short;
   if(node.textContent!==value)node.textContent=value;
   node.dataset.warn=String(text.warn);
   node.setAttribute("aria-label",text.detail);
   node.onclick=()=>{if(current()===state)alert(text.detail)};
  }
 }
 async function refresh(shared){
  const state=current(),n=++sequence;
  if(!state||!db)return paint();
  try{
   const [ops,ack]=await Promise.all([shared instanceof Promise?shared:all("sync_queue"),getLocalRecord("app_context","last-upload:"+state.shop)]);
   if(n!==sequence||current()!==state)return;
   const queue=ops.filter(o=>o.business_id===state.shop);
   state.blocked=queue.filter(o=>o.status==="blocked").length;
   state.pending=queue.length-state.blocked;state.known=true;state.last=ack?.at;
  }catch{if(n!==sequence)return;state.known=false;state.pending=state.blocked=0}
  paint();
 }
 window.addEventListener("sama:profile-changed",()=>{row={};paint();void refresh()});
 window.addEventListener("sama:sale-recorded",refresh);
 window.addEventListener("pageshow",refresh);
 $("language")?.addEventListener("change",paint);
 return {refresh,paint,cash(r){const state=current();if(state)state.opened=r?.business_id===state.shop&&r.status==="open"?r.opened_at:null;paint()}};
})();
async function refreshConnectionStatus() {
  const queueRead=db&&currentBusinessId?all("sync_queue"):null;
  window.SamaPulse?.refresh(queueRead);
  refreshTradeStatus(queueRead).catch(()=>{});
  const el=$("samaConnectionStatus"); if(!el){queueRead?.catch(()=>{});return;}
  let pending=0, blocked=0, needsManager=false, sellerNeeded="";
  if(db && currentBusinessId) {
    try { const queue=(await queueRead).filter(o=>o.business_id===currentBusinessId);
      const role=window.SamaStaffSession?.getActiveProfile?.()?.role;
      const activeId=window.SamaStaffSession?.getActiveProfile?.()?.id;
      const firstSale=queue.filter(o=>["sale","return","purchase","credit","product","expense","cash"].includes(o.entity) && o.status!=="blocked").sort((a,b)=>new Date(a.createdAt)-new Date(b.createdAt))[0];
      if(activeId && firstSale?.operator_id && firstSale.operator_id!==activeId)
        sellerNeeded="Reprendre avec le profil "+(firstSale.operator_name||"ayant enregistré l’opération");
      needsManager=queue.some(o=>o.status!=="blocked" && (role==="viewer" || (role==="cashier" && (["expense","product"].includes(o.entity) || (o.entity==="cash" && o.operator_id!==window.SamaStaffSession?.getActiveProfile?.()?.id)))));
      pending=queue.filter(o=>o.status!=="blocked").length;blocked=queue.length-pending; } catch(_){}
  }
  const retry=$("retryConnection");
  if(retry){
    retry.hidden=samaOnline()&&!pending&&!blocked;
    retry.textContent=samaOnline()?offlineCopy("↻ Synchronisation","↻ Sync","↻ Yeesal"):offlineCopy("↻ Vérifier","↻ Retry","↻ Jéemaat");
    retry.onclick=async()=>{
      retry.disabled=true;
      try{if(!samaOnline())await verifyConnection();if(pending||blocked)await showSyncRecovery();await refreshConnectionStatus()}finally{retry.disabled=false}
    };
  }
  el.dataset.state=!(window.samaOnline?.()??navigator.onLine)?"offline":blocked?"error":window.__samaSyncRunning?"syncing":pending?"pending":"online";
  el.textContent=(!(window.samaOnline?.()??navigator.onLine)?(navigator.onLine?offlineCopy("Serveur injoignable · travail local","Server unavailable · local mode","Jokkoo amul · liggéey ci telefon bi"):"Hors connexion — travail local"):blocked?"Erreur de synchronisation":window.__samaSyncRunning?"Synchronisation en cours":sellerNeeded?sellerNeeded:needsManager?"Synchronisation en attente du gestionnaire":pending?"En ligne — synchronisation en attente":"En ligne")+(pending?" · "+pending:"")+(blocked?" · "+blocked+" bloquée(s)":"");
}
window.addEventListener("offline",()=>refreshConnectionStatus());
window.addEventListener("online",()=>refreshConnectionStatus());
let syncRetryRunning=false;
async function retryQueue1247(){
  if(syncRetryRunning||document.hidden)return;
  if(!(window.samaOnline?.()??navigator.onLine)||!currentBusinessId||!window.SamaStaffSession?.getActiveProfile?.()){
    if(currentBusinessId)await refreshConnectionStatus().catch(()=>{});
    return;
  }
  syncRetryRunning=true; try {
  if(!window.SamaStaffSession.getSessionToken())await resumeProfileSync();
  else await syncPendingOperations();
} catch(error){console.warn("Reconnexion différée",error);} finally{syncRetryRunning=false;}
}
setInterval(retryQueue1247,15000);
function canOperateRegister(role, plan = getEffectiveSubscriptionPlan()) {
  return ["owner","manager"].includes(role) ||
    (role === "cashier" && ["business","premium"].includes(plan));
}

function blocksClosing(op, business, day, local) {
  if (op.business_id && op.business_id !== business) return false;
  if (["weekly_report","report_delivery"].includes(op.entity)) return false;
  if (!op.business_id) return true;
  if (op.status !== "blocked") return !local;
  if (!["sale","expense"].includes(op.entity)) return true;
  const stamp = Date.parse(op.payload?.occurred_at || op.createdAt);
  return !Number.isFinite(stamp) || getDakarDateKey(new Date(stamp)) >= day;
}

let registerBusy = false;
function guardRegisterAction(handler, messageId, sale = false) {
  return async function(event) {
    event.preventDefault();
    if (registerBusy||window.samaCreditBusy) return setMessage(messageId,"Une opération est déjà en cours. Patientez.",true);
    registerBusy = true;
    try {
      const business = currentBusinessId;
      const profile = window.SamaStaffSession?.getActiveProfile?.();
      if (!business || !canOperateRegister(profile?.role)) throw new Error("Profil ou forfait non autorisé.");
      if ((window.samaOnline?.()??navigator.onLine) && !window.SamaStaffSession.getSessionToken()) throw new Error("Session expirée. Rouvrez votre profil.");
      if (sale) {
        const register = await window.SamaFeatures.getTodayRegister();
        if(register?.status==="open" && register.business_date && register.business_date!==getDakarDateKey()){
          throw Error(offlineCopy("Clôturez la caisse précédente et ouvrez celle du jour avant de vendre.","Close the previous register and open today’s before selling.","Tëjal kees bu démb bi, nga ubbi keesu tey bi bala ngay jaay."));
        }
        if (register?.status !== "open" ||
            (register.business_id && register.business_id !== business)) {
          throw new Error("Ouvrez la caisse du jour avant de vendre.");
        }
      }
      if (business !== currentBusinessId || profile !== window.SamaStaffSession.getActiveProfile() ||
          !canOperateRegister(profile.role)) throw new Error("Profil modifié. Veuillez réessayer.");
      await handler(event);
    } catch(error) {
      setMessage(messageId,error.message || "Opération impossible.",true);
    } finally {
      registerBusy = false;
    }
  };
}

// L'accusé local et le retrait de la file doivent réussir ensemble.
function recoveryTransaction(stores,run){
 return new Promise((resolve,reject)=>{
  const tx=db.transaction([...new Set(["app_context","sync_queue",...stores])],"readwrite");
  tx.oncomplete=()=>resolve();
  tx.onabort=()=>reject(tx.error||Error("Enregistrement local interrompu."));
  try{run(tx,tx.objectStore("app_context"),tx.objectStore("sync_queue"))}
  catch(e){tx.abort();reject(e)}
 });
}
function restorePending(business,upgrade=false){
 if(!db||!business)return Promise.resolve();
 const prefix="outbox:"+business+":";
 return recoveryTransaction([],(_,ctx,queue)=>{
  const req=ctx.getAll(IDBKeyRange.bound(prefix,prefix+"\uffff"));
  req.onsuccess=()=>{
   if(upgrade){
    const known=new Set(req.result.map(r=>r.id)),pending=queue.getAll();
    pending.onsuccess=()=>{
     for(const op of pending.result){
      if(op.business_id===business&&op.id&&op.payload&&!known.has(prefix+op.id)&&
       ["sale","expense","credit","purchase","return","product","cash"].includes(op.entity))
       ctx.put({id:prefix+op.id,operation:op});
     }
    };
   }
   for(const row of req.result){
    const op=row.operation;
    if(!op?.id||op.business_id!==business||row.id!==prefix+op.id||!op.payload||!["pending","blocked"].includes(op.status))continue;
    const lookup=queue.get(op.id);
    lookup.onsuccess=()=>{if(!lookup.result)queue.add(op)};
   }
  };
 });
}
function reschedulePending(op,changes){
 return recoveryTransaction([],(tx,ctx,queue)=>{
  const r=queue.get(op.id);
  r.onsuccess=()=>{
   const current=r.result;
   if(!current||current.business_id!==op.business_id||current.status==="blocked"||current.attempts!==op.attempts)return;
   const updated={...current,...changes};
   if(["weekly_report","report_delivery"].includes(op.entity))queue.put(updated);
   else savePending(tx,updated);
  };
 });
}
function cacheCashConfirmation(tx,op,result,profile){
 const ctx=tx.objectStore("app_context"),business=op.business_id;
 const day=op.business_date||getDakarDateKey(new Date(op.payload.occurred_at));
 const key="cash-local:"+business+":"+day;
 const regId=op.payload.register_id,closing=op.action==="close_register_offline";
 const row=Array.isArray(result)?result[0]:result;
 const value=row?.report||row?.data||row;
 if(!value||value.business_id!==business||(closing?value.register_id:value.id)!==regId||value.business_date!==day||!value.id)
  throw Error("Confirmation de caisse incomplète.");
 const local=ctx.get(key);
 local.onsuccess=()=>{
  const saved=local.result?.register;
  if(saved&&saved.id!==regId){tx.abort();return}
  if(closing||saved?.status==="open")ctx.delete(key);
  const cacheKey="offline-read:"+business+":"+profile.role+":"+profile.id+":get_cash_registers:{}";
  const prefix="offline-read:"+business+":";
  const req=ctx.getAll(IDBKeyRange.bound(prefix,prefix+"\uffff"));
  req.onsuccess=()=>{
   const caches=req.result.filter(x=>x.id.endsWith(":get_cash_registers:{}"));
   if(!caches.some(x=>x.id===cacheKey))caches.push({id:cacheKey,data:[]});
   for(const entry of caches){
    const rows=Array.isArray(entry.data)?entry.data:[];
    const prior=rows.find(r=>r.id===regId);
    const received=closing?{...prior,...saved,id:regId,business_id:business,business_date:day,status:"closed",
     closed_at:op.payload.occurred_at,closing_amount:op.payload.counted_amount,expected_amount:value.cash_expected,difference:value.cash_difference}
     :prior?.status==="closed"?prior:value;
    ctx.put({...entry,data:[{...received,local_new:false,local_pending:false},...rows.filter(r=>r.id!==regId)].slice(0,90),cached_at:new Date().toISOString()});
   }
  };
 };
 if(closing){
  const queue=tx.objectStore("sync_queue");
  queue.put(deferredReport(business,profile,"report_delivery",value.id));
  if(new Date(day+"T12:00:00Z").getUTCDay()===0)queue.put(deferredReport(business,profile,"weekly_report",day));
 }
}
function acknowledgeOperation(operation,result,profile){
 const target=operation.entity==="sale"||operation.entity==="credit"&&operation.payload.sale_id?"sales":operation.entity==="expense"?"expenses":null;
 return recoveryTransaction(target?[target]:[],(tx,ctx,queue)=>{
  const request=queue.get(operation.id);
  request.onsuccess=()=>{
   const stored=request.result;
   if(!stored||stored.business_id!==operation.business_id||stored.status==="blocked")return;
   if(operation.entity==="cash"&&operation.action==="cash_move"){
    const key="moves:"+operation.business_id+":"+operation.payload.register_id;
    const prior=ctx.get(key);
    prior.onsuccess=()=>ctx.put({id:key,items:{...prior.result?.items,[operation.id]:operation.payload}});
   }else if(operation.entity==="cash"){
    try{cacheCashConfirmation(tx,operation,result,profile)}catch{tx.abort();return}
   }
   if(target){
    const store=tx.objectStore(target),local=store.get(operation.payload[target==="sales"?"sale_id":"expense_id"]);
    local.onsuccess=()=>{
     const row=local.result;
     if(row&&(row.business_id!==operation.business_id||row.sync_status==="rejected")){tx.abort();return}
     if(row)store.put({...row,sync_status:"synced"});
    };
   }
   ctx.put({id:"last-upload:"+operation.business_id,at:Date.now()});
   queue.delete(operation.id);
   ctx.delete("outbox:"+operation.business_id+":"+operation.id);
   ctx.put({id:"write:"+operation.business_id,version:"ack:"+operation.id});
   if(operation.entity==="cash")ctx.put({id:"cash-write:"+operation.business_id,version:"ack:"+operation.id});
  };
 });
}

// Browsers without Web Locks use an expiring lease, renewed while the tab is active.
async function withSyncLock(business,run){
 const id="sync-lock:"+business;
 if(navigator.locks?.request)return navigator.locks.request(id,{mode:"exclusive"},run);
 const owner=uuid();
 let acquired=false;
 const lease=mode=>recoveryTransaction([],(_,ctx)=>{
  const req=ctx.get(id);
  req.onsuccess=()=>{
   const row=req.result;
   if(mode==="release"){if(row?.owner===owner)ctx.delete(id);return}
   if(mode==="renew"&&row?.owner!==owner)return;
   if(mode==="start"&&row?.until>Date.now()&&row.until<=Date.now()+90000)return;
   ctx.put({id,owner,until:Date.now()+90000});acquired=true;
  };
 });
 await lease("start");
 if(!acquired)return;
 const timer=setInterval(()=>lease("renew").catch(()=>{}),30000);
 try{return await run()}finally{clearInterval(timer);await lease("release")}
}
let syncFlight=null, syncFollowUp=null;
function syncPendingOperations(manual=false){
 const business=currentBusinessId,profile=window.SamaStaffSession?.getActiveProfile?.();
 if(!db||!business||!profile)return Promise.resolve();
 if(syncFlight){
  if(manual!==true)return syncFlight;
  const flight=syncFlight;
  if(syncFollowUp?.flight===flight&&syncFollowUp.business===business&&syncFollowUp.profile===profile)return syncFollowUp.promise;
  // Regrouper les appuis sur Reprendre sans changer de profil en cours de route.
  const promise=flight.then(()=>{
   if(currentBusinessId===business&&window.SamaStaffSession?.getActiveProfile?.()===profile&&
      window.SamaStaffSession?.getSessionToken?.()&&(window.samaOnline?.()??navigator.onLine))
    return syncPendingOperations(true);
  }).finally(()=>{if(syncFollowUp?.promise===promise)syncFollowUp=null});
  syncFollowUp={flight,business,profile,promise};
  return promise;
 }
 syncFlight=withSyncLock(business,async()=>{
  await restorePending(business);
  if(currentBusinessId===business&&profile===window.SamaStaffSession?.getActiveProfile?.())await drainPending(manual===true);
  if(typeof resumeCount==="function"&&currentBusinessId===business&&profile===window.SamaStaffSession?.getActiveProfile?.())await resumeCount();
 }).catch(e=>console.warn("Reprise différée",e)).finally(()=>{syncFlight=null});
 return syncFlight;
}
function confirmedWrite(op,result){
 if(result==null)return false;
 const p=op.payload;
 switch(op.entity){
  case "sale": return !!p.sale_id&&(result.sale_id||result)===p.sale_id;
  case "expense":return !!p.expense_id&&result.expense_id===p.expense_id;
  case "product":return !!p.product_id&&(op.action==="deactivate_product"?
    result.id===p.product_id&&result.is_active===false:result.product?.id===p.product_id);
  case "purchase":case "return":return result.id===op.id;
  case "cash":return op.action!=="cash_move"||(result.id===op.id&&result.register_id===p.register_id&&result.business_id===op.business_id); // The register and report are verified inside the commit.
  default:return false;
 }
}
async function drainPending(manual=false){
  if (!(window.samaOnline?.()??navigator.onLine) || !db || !currentBusinessId || !window.SamaGateway || !window.SamaStaffSession?.getSessionToken?.() || window.__samaSyncRunning) return;

  window.__samaSyncRunning = true;
  try {
    window.SamaPulse?.refresh();
    const syncBusiness = currentBusinessId, syncProfile = window.SamaStaffSession.getActiveProfile();
    if (!["owner","manager","cashier"].includes(syncProfile?.role)) return;
    const operations = await all("sync_queue");
    const rank=op=>op.action==="open_register_offline"?-1:op.action==="close_register_offline"?1:0;
    operations.sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt)||rank(a)-rank(b));
    let deferredSale=false;
    const blockedOperations=operations.filter(op=>op.status==="blocked");
    for (const operation of operations) {
      if (currentBusinessId !== syncBusiness || window.SamaStaffSession?.getActiveProfile?.() !== syncProfile ||
          !window.SamaStaffSession?.getSessionToken?.() || !(window.samaOnline?.()??navigator.onLine)) break;
      if (operation?.business_id === syncBusiness && operation?.payload && operation.action === "close_register_offline") {
        const day = operation.business_date||getDakarDateKey(new Date(operation.payload.occurred_at));
        if (blockedOperations.some(op => blocksClosing(op,syncBusiness,day,true))) break;
      }
      if (!operation?.id || !operation.entity || !operation.action || !operation.payload) {
        console.warn("Opération de synchronisation invalide :", operation);
        continue;
      }
      if (!operation.business_id) {
        // Ne jamais deviner le commerce d'une ancienne opération orpheline.
        // Mais ne pas laisser cette opération bloquer les autres commerces.
        console.error("Opération sans business_id : envoi ignoré.", operation.id);
        continue;
      }
      if (operation.business_id !== currentBusinessId) continue;
      if (operation.status === "blocked") {
        if(operation.entity==="cash") break;
        if(["purchase","return","credit"].includes(operation.entity))break;
        // Un rejet définitif ne sera jamais retenté : on le conserve pour audit
        // et on poursuit avec les opérations indépendantes suivantes.
        continue;
      }
      if (["weekly_report","report_delivery"].includes(operation.entity)) continue;
      // Preserve stock and cash ordering until the original seller reconnects.
      if (["sale","purchase","return","credit","product","expense","cash"].includes(operation.entity) && operation.operator_id && operation.operator_id!==syncProfile.id) break;
      if (syncProfile.role==="cashier" && !["sale","return"].includes(operation.entity) &&
          !(["cash","credit"].includes(operation.entity) && operation.operator_role==="cashier" && operation.operator_id===syncProfile.id)) break;
      // Never cross a register boundary or reorder stock after an unconfirmed sale.
      if(deferredSale && operation.entity==="sale") continue;
      if(deferredSale && !["credit","expense"].includes(operation.entity)) break;
      if (!manual&&Date.parse(operation.nextAttemptAt)>Date.now()) {
        if(operation.entity==="sale"){deferredSale=true;continue;}
        break;
      }
      const supported =
        (operation.entity==="credit" && operation.action==="sync_credit" && ["owner","manager","cashier"].includes(syncProfile.role)) ||
        (operation.entity==="purchase" && operation.action==="submit_purchase" && ["owner","manager"].includes(syncProfile.role)) ||
        (operation.entity==="return" && operation.action==="process_sale_return") ||
        (operation.entity === "product" && ["create_product", "update_product", "deactivate_product"].includes(operation.action)) ||
        (operation.entity === "sale" && ["create_sale_idempotent","create_cart_sale"].includes(operation.action)) ||
        (operation.entity === "expense" && operation.action === "create_expense_idempotent") ||
        (operation.entity === "cash" && ["open_register_offline","close_register_offline","cash_move"].includes(operation.action));

      if (!supported) {
        console.warn("Opération conservée : action serveur non prise en charge.", operation.id, operation.action);
        break;
      }

      try {
        if(operation.entity==="credit"){
          const {data,error}=await supabaseClient.rpc("sync_commerce_v110",{
            p_business:syncBusiness,p_token:window.SamaStaffSession.getSessionToken(),p_kind:"credits",
            p_after:Number.MAX_SAFE_INTEGER,p_items:operation.payload.records
          });
          if(error||!Array.isArray(data?.updates)||!Array.isArray(data?.conflicts)||data.conflicts.length)
            throw Object.assign(Error(error?.message||"Vérifiez le crédit avant clôture."),{status:error?.code==="P0001"||data?.conflicts?.length?409:503});
          await acknowledgeOperation(operation);
          continue;
        }
        const result=await window.SamaGateway.call(operation.action, operation.payload);
        if(!confirmedWrite(operation,result))
          throw Error("Confirmation manquante. Nouvelle tentative avec la même référence.");
        await acknowledgeOperation(operation,result,syncProfile);
        if(operation.entity==="sale") window.dispatchEvent(new CustomEvent("sama:receipt-state",{detail:{business:operation.business_id,id:operation.payload.sale_id,state:"synced"}}));
      } catch (error) {
        const attempts = Number(operation.attempts || 0) + 1;
        // Les erreurs d'authentification temporaire, de délai, de quota et serveur sont retentées.
        const permanentFailure = ![402,403].includes(getHttpStatus(error)) && isPermanentSyncFailure(error);
        const delayMs = Math.min(15 * 60 * 1000, 5000 * Math.pow(2, Math.min(attempts - 1, 8)));

        if (permanentFailure) {
          await recordPermanentSyncFailure(operation, attempts, error);
          if(operation.entity==="sale") window.dispatchEvent(new CustomEvent("sama:receipt-state",{detail:{business:operation.business_id,id:operation.payload.sale_id,state:"blocked"}}));
        } else {
          await reschedulePending(operation,{
            attempts,
            status: "pending",
            lastError: String(error?.message || "Erreur de synchronisation").slice(0, 500),
            lastAttemptAt: new Date().toISOString(),
            nextAttemptAt: new Date(Date.now() + delayMs).toISOString(),
            updatedAt: new Date().toISOString()
          });
        }
        if(operation.entity==="sale" && !permanentFailure &&
           ![401,402,403,429].includes(getHttpStatus(error)) &&
           (window.samaOnline?.()??navigator.onLine)){
          deferredSale=true;
          continue;
        }
        console.warn("Synchronisation interrompue; opération conservée :", operation.id, error);
        break;
      }
    }
    // Les clôtures confirmées ajoutent leurs rapports dans la transaction de validation.
    // Relire la file même si une opération ultérieure reste en attente.
    if (typeof supabaseClient !== "undefined" && supabaseClient?.functions?.invoke) {
      const snapshot=await all("sync_queue");
      const reports=snapshot.filter(op=>op?.business_id===syncBusiness &&
        op.id && op.payload && op.status!=="blocked" && ["weekly_report","report_delivery"].includes(op.entity));
      if(syncProfile.role==="owner"&&currentBusinessId===syncBusiness&&window.SamaStaffSession.getActiveProfile()===syncProfile&&
         window.SamaGateway.claimReports && (window.samaOnline?.()??navigator.onLine)){
        try{
          const batch=await window.SamaGateway.claimReports(syncBusiness,manual);
          const known=new Set(snapshot.map(r=>r.id));
          if(batch?.business_id===syncBusiness&&Array.isArray(batch.reports)){
            for(const row of batch.reports){
              if(typeof row.weekly!=="boolean"||!row.report_id||!/^\d{4}-\d{2}-\d{2}$/.test(row.business_date))continue;
              const op=deferredReport(syncBusiness,syncProfile,row.weekly?"weekly_report":"report_delivery",row.weekly?row.business_date:row.report_id);
              if(known.has(op.id))continue;
              known.add(op.id);
              reports.push({...op,serverRetry:true});
            }
          }
        }catch{console.warn("Contrôle des rapports différé.")}
      }
      reports.sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt));
      for (const operation of reports) {
        if (currentBusinessId!==syncBusiness || window.SamaStaffSession.getActiveProfile()!==syncProfile ||
            !window.SamaStaffSession.getSessionToken() || !(window.samaOnline?.()??navigator.onLine)) break;
        if (syncProfile.role!=="owner" && operation.operator_id && operation.operator_id!==syncProfile.id) continue;
        if (syncProfile.role==="cashier" && operation.operator_id!==syncProfile.id) continue;
        if (Date.parse(operation.nextAttemptAt)>Date.now()) continue;
        const weekly=operation.entity==="weekly_report";
        try {
          const {data,error}=await invokeReportOnce(supabaseClient,weekly?"generate-weekly-report":"send-cash-report",{
            headers:{"x-sama-session":window.SamaStaffSession.getSessionToken()},body:operation.payload
          });
          if(error || !["already","sent","skipped"].includes(reportDeliveryState(data,weekly)))
            throw error||new Error(data?.error||"Envoi non confirmé");
          if(!operation.serverRetry)await deleteLocal("sync_queue",operation.id);
        } catch(error) {
          if(!operation.serverRetry)await postponeReport(operation,error);
        }
      }
    }
  } catch (error) {
    console.error("Erreur générale de synchronisation :", error);
  } finally {
    window.__samaSyncRunning = false;
    await refreshConnectionStatus();
  }
}

/* ============================================================
   SAMA BUSINESS — FRAGMENT 20
   SYNCHRONISATION AU RETOUR D'INTERNET
   ============================================================ */

async function showSyncRecovery(){
 const shop=currentBusinessId,profile=window.SamaStaffSession?.getActiveProfile?.();
 if(!shop||!profile)return;
 const valid=()=>shop===currentBusinessId&&profile===window.SamaStaffSession?.getActiveProfile?.();
 const t=offlineCopy;
 let dlg=$("syncRecovery");
 if(!dlg){
  dlg=document.createElement("dialog");dlg.id="syncRecovery";
  dlg.style.cssText="max-width:min(92vw,420px);max-height:82dvh;border:0;border-radius:20px;padding:20px;color:#103d34;background:white";
  document.body.append(dlg);
 }
 dlg.replaceChildren();
 const add=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;dlg.append(el);return el};
 const close=add("button","✕");close.style.cssText="float:right;width:44px;height:44px;border-radius:50%;background:#eef6f2;color:#103d34";
 close.setAttribute("aria-label",t("Fermer","Close","Tëj"));close.onclick=()=>dlg.close();
 add("h3",t("Sur cet appareil","On this device","Ci telefon bii"));
 const status=add("p",t("Vérification…","Checking…","Seet…"));
 const list=add("div","");list.style.cssText="max-height:35dvh;overflow:auto;margin-bottom:12px";
 const retry=add("button",t("↻ Reprendre","↻ Resume","↻ Yeesal"));
 retry.className="button primary";retry.style.width="100%";
 if(!dlg.open)dlg.showModal();
 const types={sale:t("Vente","Sale","Njaay"),credit:t("Crédit","Credit","Bor"),cash:t("Caisse","Register","Kees"),expense:t("Dépense","Expense","Génne"),product:t("Produit","Product","Marsandise"),purchase:t("Achat","Purchase","Jënd"),return:t("Retour","Return","Delloo")};
 async function update(resume){
  retry.disabled=true;
  try{
   await restorePending(shop);
   if(!valid())return;
   if(resume&&samaOnline())await syncPendingOperations(true);
   const rows=(await all("sync_queue")).filter(r=>r.business_id===shop);
   if(!valid()||!dlg.open)return;
   list.replaceChildren();
   const blocked=rows.filter(r=>r.status==="blocked").length;
   status.textContent=rows.length?(rows.length-blocked)+t(" en attente · "," pending · "," ci xaar · ")+blocked+t(" à vérifier"," to review"," yu war a seet"):t("Aucune opération en attente.","Nothing pending.","Amul lu ci xaar.");
   rows.sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt));
   const first=rows.find(r=>["open_register_offline","submit_purchase","process_sale_return"].includes(r.action)&&r.payload?.occurred_at);
   if(first){
     const deadline=Date.parse(first.payload.occurred_at)+35*86400000;
     if(Number.isFinite(deadline))status.textContent+=" · "+t("Première échéance de transmission","First upload deadline","Bés bu njëkk bi war a yónnee")+" · "+new Date(deadline).toLocaleString("fr-FR",{timeZone:"Africa/Dakar"});
   }
   let cursor=0;
   function more(){
    if(!valid()||!dlg.open)return;
    const next=rows.slice(cursor,cursor+50);
    cursor+=next.length;
    for(const row of next){
    const line=document.createElement("p");
    line.textContent=(row.status==="blocked"?"⚠ ":"◷ ")+(types[row.entity]||t("Rapport","Report","Ràppoor"))+" · "+new Date(row.createdAt).toLocaleString("fr-FR",{timeZone:"Africa/Dakar"});
    if(row.operator_id&&row.operator_id!==profile.id)line.textContent+=" · "+t("Profil d’origine requis","Original profile required","Dellul ci profil bi");
    list.append(line);
    }
    if(cursor<rows.length){
     const button=document.createElement("button");
     button.type="button";button.className="button secondary";
     button.textContent=t("Voir la suite","Show more","Gis li ci des")+" · "+(rows.length-cursor);
     button.onclick=()=>{button.remove();more()};
     list.append(button);
    }
   }
   more();
   if(blocked)status.textContent+=". "+t("Les opérations bloquées restent sur cet appareil. Vérifiez l’historique avant de les ressaisir.","Blocked items stay here. Check history before entering them again.","Seetal taarix bi bala ngay bindaat.");
   if(!samaOnline())status.textContent+=" "+t("Au retour du réseau, rouvrez le profil d’origine si le PIN est demandé.","Reopen the original profile if a PIN is requested on reconnect.","Bu internet dellusee, duggalaat ci profil bi ak PIN bi su ko la laajee.");
   retry.hidden=!rows.length;
  }catch{status.textContent=t("Vérification impossible. Gardez les données locales.","Check failed. Keep local data.","Bul far xibaar yi.")}
  finally{retry.disabled=false}
 }
 retry.onclick=async()=>{if(!samaOnline())await verifyConnection();await update(true);await refreshConnectionStatus()};
 await update(false);
}

let reconnectTask=null;
function resumeProfileSync() {
  if(reconnectTask)return reconnectTask;
  const session=window.SamaStaffSession, business=currentBusinessId;
  const profile=session?.getActiveProfile?.();
  if(!(window.samaOnline?.()??navigator.onLine) || !business || !profile)return;
  const same=()=>(window.samaOnline?.()??navigator.onLine) && currentBusinessId===business && session.getActiveProfile()===profile;
  reconnectTask=(async()=>{
    if(!session.getSessionToken()){
      await logout();
      setMessage("profileSelectionMessage","Internet rétabli. Rouvre ton espace avec le PIN pour synchroniser les opérations en attente.");
      return;
    }
    const note=$("pin102Status");
    if(note&&session.grantStored?.())note.textContent=session.hasGrant?.()?"PIN utilisable sans Internet jusqu’au "+session.localDeadline():"";
    for(const task of [syncPendingOperations,syncProductsFromCloud,syncSalesFromCloud,syncExpensesFromCloud,render,refreshCashInterface]){
      if(!same())return;
      await task();
    }
  })().catch(error=>console.warn("Synchronisation différée",error))
    .finally(()=>{reconnectTask=null;refreshConnectionStatus()});
  return reconnectTask;
}
// After iOS suspends a tab, probe before asking for a fresh PIN.
window.addEventListener("pageshow",event=>{
  if(event.persisted && navigator.onLine)void verifyConnection().then(ok=>{if(ok)resumeProfileSync()});
});
document.addEventListener("visibilitychange",()=>{
  const session=window.SamaStaffSession;
  if(!document.hidden && (window.samaOnline?.()??navigator.onLine) && session?.getActiveProfile()){
    if(!session.getSessionToken())resumeProfileSync();
    else void retryQueue1247();
  }
});

/* ============================================================
   SAMA BUSINESS — FRAGMENT 11
   SYNCHRONISATION VIA LE GATEWAY SÉCURISÉ
   ============================================================ */

/* SYNCHRONISATION DES PRODUITS */

async function syncProductsFromCloud() {
  if (!(window.samaOnline?.()??navigator.onLine)) return;
  const sourceBusiness = currentBusinessId, sourceProfile = window.SamaStaffSession?.getActiveProfile?.();
  const version=(await getLocalRecord("app_context","write:"+sourceBusiness))?.version;
  if(sourceBusiness!==currentBusinessId||sourceProfile!==window.SamaStaffSession?.getActiveProfile?.())return;
  if (!currentBusinessId) return;

  if (!window.SamaGateway) {
    throw new Error("Gateway sécurisé indisponible.");
  }

  const data = await window.SamaGateway.call(
    "get_products"
  );

  const cloudProducts = (data || [])
    .filter((item) => item.is_active !== false)
    .map(fromCloudProduct);

  /*
   * Les produits locaux absents du cloud sont conservés.
   * Aucun ancien produit local n'est supprimé.
   * L'import local vers le cloud sera ajouté via Gateway.
   */

  return mergeLocalRecords("products", cloudProducts, sourceBusiness, sourceProfile,version);
}


/* SYNCHRONISATION DES VENTES */

async function syncSalesFromCloud() {
  if (!(window.samaOnline?.()??navigator.onLine)) return;
  if (window.SamaStaffSession?.getActiveProfile?.()?.role==="viewer") return;
  const sourceBusiness = currentBusinessId, sourceProfile = window.SamaStaffSession?.getActiveProfile?.();
  const version=(await getLocalRecord("app_context","write:"+sourceBusiness))?.version;
  if(sourceBusiness!==currentBusinessId||sourceProfile!==window.SamaStaffSession?.getActiveProfile?.())return;
  if (!currentBusinessId) return;

  if (!window.SamaGateway) {
    throw new Error("Gateway sécurisé indisponible.");
  }

  const data = await window.SamaGateway.call("get_sales");
  if (currentBusinessId !== sourceBusiness || sourceProfile !== window.SamaStaffSession.getActiveProfile()) return;
  // La vue imbriquée ne fournit pas toujours sale_item_id.
  const missing = (data || []).some(sale => sale.sale_returns?.some(row => !row.sale_item_id));
  const byReturnId = new Map();
  if (missing) {
    const returns = await window.SamaGateway.call("get_sale_returns").catch(() => []);
    for (const row of returns || []) {
      if (row.business_id === sourceBusiness && row.sale_item_id) byReturnId.set(row.id,row);
    }
  }

  const cloudSales = (data || []).map((sale) => {
    const saleItems = Array.isArray(sale.sale_items) ? sale.sale_items : [];
    const saleReturns = (Array.isArray(sale.sale_returns) ? sale.sale_returns : []).map(row => {
      const match = byReturnId.get(row.id);
      return !row.sale_item_id && match?.sale_id === sale.id ? {...row,sale_item_id:match.sale_item_id} : row;
    });
    const items = saleItems.map((item) => {
      const itemReturns = saleReturns.filter((row) => row.sale_item_id === item.id);
      return {
        id: item.id,
        productId: item.product_id || null,
        productName: item.product_name_snapshot || "Produit",
        quantity: Number(item.quantity || 0),
        unitPrice: Number(item.unit_price || 0),
        unitCost: Number(item.unit_cost || 0),
        lineTotal: Number(item.line_total || 0),
        returnedQuantity: itemReturns.reduce((sum, row) => sum + Number(row.quantity || 0), 0),
        returnedAmount: itemReturns.reduce((sum, row) => sum + Number(row.refund_amount || 0), 0),
        returns: itemReturns
      };
    });
    const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0);
    const returnedQuantity = items.reduce((sum, item) => sum + item.returnedQuantity, 0);
    const returnedAmount = saleReturns.reduce((sum, row) => sum + Number(row.refund_amount || 0), 0);
    const firstItem = items[0] || null;

    return {
      id: sale.id,
      business_id: sale.business_id || currentBusinessId,
      productId: firstItem?.productId || null,
      productName: items.length > 1
        ? items.map((item) => item.productName).join(" + ")
        : (firstItem?.productName || "Vente"),
      quantity: totalQuantity,
      unitPrice: firstItem?.unitPrice || 0,
      unitCost: firstItem?.unitCost || 0,
      itemId: firstItem?.id || null,
      items,
      total: Number(sale.total_amount || 0),
      payment: sale.payment_method || "cash",
      status: sale.status || "completed",
      returnedQuantity,
      returnedAmount,
      returns: saleReturns,
      returnsIncomplete: saleReturns.some(row => !row.sale_item_id || !items.some(item => item.id === row.sale_item_id)),
      sync_status:"synced",
      date: sale.occurred_at
    };
  });

  return mergeLocalRecords("sales", cloudSales, sourceBusiness, sourceProfile,version);
}


/* SYNCHRONISATION DES DÉPENSES */

async function syncExpensesFromCloud() {
  if (!(window.samaOnline?.()??navigator.onLine)) return;
  const sourceBusiness = currentBusinessId, sourceProfile = window.SamaStaffSession?.getActiveProfile?.();
  const version=(await getLocalRecord("app_context","write:"+sourceBusiness))?.version;
  if(sourceBusiness!==currentBusinessId||sourceProfile!==window.SamaStaffSession?.getActiveProfile?.())return;
  if (!currentBusinessId) return;

  if (!window.SamaGateway) {
    throw new Error("Gateway sécurisé indisponible.");
  }

  const profile =
    window.SamaStaffSession?.getActiveProfile?.();

  /*
   * Le caissier ne reçoit pas les données des dépenses.
   * Les dépenses déjà enregistrées localement sont conservées.
   */

  if (profile?.role === "cashier") {
    return;
  }

  const data = await window.SamaGateway.call(
    "get_expenses"
  );

  const cloudExpenses = (data || []).map((item) => ({
    id: item.id,
    business_id: item.business_id || currentBusinessId,
    name: item.name,
    amount: Number(item.amount || 0),
    category: item.category || "",
    payment: item.payment_method || "cash",
    date: item.occurred_at
  }));

  return mergeLocalRecords("expenses", cloudExpenses, sourceBusiness, sourceProfile,version);
}


/* ============================================================
   AUTHENTIFICATION
   ============================================================ */


// V119.1.1 — OTP Supabase transmis exclusivement par le canal SMS.
function waAccountPhone(raw){
 let n=raw.trim().replace(/[\s().-]/g,"").replace(/^00/,"+");
 if(/^7\d{8}$/.test(n))n="+221"+n;
 if(/^2217\d{8}$/.test(n))n="+"+n;
 return /^\+2217\d{8}$/.test(n)?n:"";
}
async function sms13Ready(){
 const opts={cache:"no-store",credentials:"omit",signal:AbortSignal.timeout(6500)};
 const [service,auth]=await Promise.all([
  fetch(SUPABASE_URL+"/functions/v1/sama-orange-otp",opts),
  fetch(SUPABASE_URL+"/auth/v1/settings",{...opts,headers:{apikey:SUPABASE_KEY}})
 ]);
 if(!service.ok||!auth.ok)return {};
 const hook=await service.json(),settings=await auth.json();
 const active=hook.enabled===true&&settings.external?.phone===true&&settings.phone_autoconfirm===false;
 return {signup:active&&settings.disable_signup===false,recovery:active&&hook.recoveryEnabled===true,phone:settings.external?.phone===true};
}
async function sms13Recover(payload){
 const response=await fetch(SUPABASE_URL+"/functions/v1/sama-orange-otp?flow=recovery",{
  method:"POST",cache:"no-store",credentials:"omit",redirect:"error",signal:AbortSignal.timeout(12000),
  headers:{"Content-Type":"application/json",apikey:SUPABASE_KEY},body:JSON.stringify(payload)
 });
 if(!response.ok)throw Object.assign(Error(),{status:response.status});
 return response.json();
}
const sms14Copy={
 "signup": [
  "Inscription par SMS",
  "Sign up by SMS",
  "Bindu ci SMS"
 ],
 "recovery": [
  "Récupérer mon compte par SMS",
  "Recover my account by SMS",
  "Jotaat sama kont ci SMS"
 ],
 "login": [
  "Adresse e-mail ou téléphone",
  "Email or phone",
  "Imeel walla telefon"
 ],
 "name": [
  "Nom complet",
  "Full name",
  "Sa tur ak sa sant"
 ],
 "shop": [
  "Nom du commerce",
  "Business name",
  "Turu sa bitig"
 ],
 "phone": [
  "Téléphone (+221)",
  "Phone (+221)",
  "Nimero telefon (+221)"
 ],
 "enter": [
  "Code reçu par SMS",
  "SMS code",
  "Kood bi nga jot ci SMS"
 ],
 "eight": [
  "Code à 8 chiffres",
  "8-digit code",
  "Kood bu am 8 lim"
 ],
 "password": [
  "Mot de passe",
  "Password",
  "Baatu jàll"
 ],
 "newpass": [
  "Nouveau mot de passe",
  "New password",
  "Baatu jàll bu bees"
 ],
 "hint": [
  "12 caractères minimum",
  "At least 12 characters",
  "Lu néew néew 12 araf"
 ],
 "send": [
  "Recevoir le code",
  "Send code",
  "Jot kood bi"
 ],
 "resend": [
  "Renvoyer le code",
  "Resend code",
  "Yónneewaat kood bi"
 ],
 "wait": [
  "Nouvel envoi dans",
  "Resend in",
  "Yónneewaat ci"
 ],
 "valid": [
  "Temps restant",
  "Time left",
  "Waxtu wi des"
 ],
 "edit": [
  "Changer de numéro",
  "Change number",
  "Soppi nimero bi"
 ],
 "back": [
  "Retour à l’e-mail",
  "Back to email",
  "Dellu ci imeel"
 ],
 "verify": [
  "Vérifier le code",
  "Verify code",
  "Seet kood bi"
 ],
 "save": [
  "Changer mon mot de passe",
  "Change my password",
  "Soppi sama baatu jàll"
 ],
 "checking": [
  "Vérification en cours…",
  "Checking…",
  "Ñu ngi seet…"
 ],
 "sending": [
  "Demande en cours…",
  "Requesting code…",
  "Ñu ngi laaj kood bi…"
 ],
 "intro": [
  "Utilisez votre numéro personnel. Gardez le mot de passe pour vos prochaines connexions.",
  "Use your own number. Keep the password for future sign-ins.",
  "Jëfandikool sa nimero. Dencal sa baatu jàll ngir duggat."
 ],
 "who": [
  "Pour les comptes créés avec un numéro vérifié. Si vous avez utilisé un e-mail, revenez à la récupération par e-mail.",
  "For accounts created with a verified phone number. If you registered by email, use email recovery.",
  "Ñi bindu ak nimero bu ñu dëggal rekk. Soo bindoo ak imeel, dellul ci imeel."
 ],
 "sent": [
  "Saisissez le dernier code reçu. Ne le communiquez à personne.",
  "Enter the latest code. Never share it.",
  "Bindal kood bi nga mujjee jot. Bul ko jox kenn."
 ],
 "maybe": [
  "Si ce numéro est éligible, vous recevrez un code à 8 chiffres. Ne le partagez jamais.",
  "If the number is eligible, you’ll receive an 8-digit code. Never share it.",
  "Su nimero bi méngoo, dinga jot kood bu am 8 lim. Bul ko jox kenn."
 ],
 "expired": [
  "Le code a expiré. Demandez un nouveau code.",
  "This code expired. Request a new one.",
  "Kood bi jeex na. Laajal beneen kood."
 ],
 "wrong": [
  "Code incorrect ou expiré. Vérifiez le dernier SMS ou demandez un nouveau code.",
  "Invalid or expired code. Check the latest SMS or request another code.",
  "Kood bi baaxul walla jeex na. Seetal SMS bi mujj walla laajaat kood."
 ],
 "digits": [
  "Recopiez les chiffres du code reçu par SMS.",
  "Enter the digits from the SMS.",
  "Bindal lim yi nekk ci SMS bi."
 ],
 "badphone": [
  "Entrez les 9 chiffres de votre numéro sénégalais, en commençant par 7.",
  "Enter your 9-digit Senegalese number starting with 7.",
  "Bindal 9 lim yu sa nimero telefon bu Senegaal. Tàmbalil ak 7."
 ],
 "missing": [
  "Indiquez votre nom et celui du commerce.",
  "Enter your name and business name.",
  "Bindal sa tur ak turu sa bitig."
 ],
 "short": [
  "Choisissez un mot de passe d’au moins 12 caractères.",
  "Choose a password with at least 12 characters.",
  "Tànnal baatu jàll bu am 12 araf walla lu ko ëpp."
 ],
 "long": [
  "Ce mot de passe est trop long. Raccourcissez-le.",
  "This password is too long. Shorten it.",
  "Sa baatu jàll dafa gudd lool. Gàttalal ko."
 ],
 "offline": [
  "Pas de connexion. Vérifiez Internet et réessayez.",
  "No connection. Check your internet and try again.",
  "Amul jokkoo. Seetal sa internet te jéemaat."
 ],
 "unavailable": [
  "Service SMS indisponible. Réessayez plus tard ou utilisez l’e-mail.",
  "SMS unavailable. Try later or use email.",
  "SMS doxul léegi. Jéemaatal ci kanam walla jëfandikoo imeel."
 ],
 "limited": [
  "Trop de demandes. Patientez avant de réessayer.",
  "Too many requests. Please wait before trying again.",
  "Laaj yi bari nañu. Xaaral tuuti bala ngay jéemaat."
 ],
 "locked": [
  "Limite de tentatives atteinte. Demandez un nouveau code.",
  "Attempt limit reached. Request a new code.",
  "Jeexal nga say jéem. Laajal beneen kood."
 ],
 "changed": [
  "Mot de passe modifié. Connectez-vous.",
  "Password changed. Sign in.",
  "Sa baatu jàll soppeeku na. Duggalaat."
 ],
 "verified": [
  "Compte vérifié. Rechargez la page pour ouvrir votre commerce.",
  "Account verified. Reload to open your shop.",
  "Dëggal nañu sa kont. Yeesalaatal xët wi ngir ubbi sa bitig."
 ],
 "show": [
  "Afficher",
  "Show",
  "Wone"
 ],
 "hide": [
  "Masquer",
  "Hide",
  "Nëbb"
 ]
};
function setupWaAccount(){
 const form=$("waAccountForm"),section=$("waAccountSection");
 if(!form||form.dataset.sms14)return;
 form.dataset.sms14="1"; form.noValidate=true;
 const phone=$("waAccountNumber"),code=$("waAccountCode"),fields=$("waAccountFields"),names=$("waAccountNames"),name=$("waName"),shop=$("waBusiness");
 const submit=$("waAccountSubmit"),back=$("waAccountBack"),edit=$("waAccountEdit"),signup=$("waSignup"),recover=$("waLogin");
 let language=$("language")?.value||"fr";
 const tr=k=>sms14Copy[k][({fr:0,en:1,wo:2})[language]??0];
 const mark=el=>{el.dataset.samaUserText="";return el};
 function make(tag,id,parent){const n=mark(document.createElement(tag));n.id=id;parent.append(n);return n}
 const label=id=>mark(document.querySelector('label[for="'+id+'"]'));
 const title=mark(section.querySelector("h2")),info=mark(form.querySelector(".muted"));
 [recover,signup,back,edit,submit].forEach(mark);
 $("forgotPasswordForm").insertBefore(recover,$("backToLogin"));
 const chooser=make("select","sms14Language",section);
 chooser.setAttribute("aria-label","Langue · Làkk · Language");
 for(const [id,name] of [["fr","Français"],["wo","Wolof"],["en","English"]])chooser.add(new Option(name,id));
 chooser.value=language;section.insertBefore(chooser,title);
 chooser.onchange=()=>{language=chooser.value;render()};
 const time=make("div","sms14Time",$("waAccountChallenge"));time.setAttribute("role","timer");time.setAttribute("aria-live","off");
 const pwdBox=make("div","sms14Pwd",fields),pwdLabel=make("label","sms14Label",pwdBox),pwd=make("input","sms13Password",pwdBox),reveal=make("button","sms14Reveal",pwdBox);
 pwdLabel.htmlFor=pwd.id;pwd.type="password";pwd.autocomplete="new-password";pwd.maxLength=72;reveal.type="button";reveal.setAttribute("aria-controls",pwd.id);
 const resend=make("button","sms14Resend",form);resend.type="button";resend.className="text-button";
 form.insertBefore(resend,$("waAccountMessage"));code.setAttribute("aria-describedby","sms14Time waAccountMessage");code.autocapitalize="off";
 let mode="",pending="",challenge="",lastSignup="",busy=false,until=0,expires=0,attempts=0,timer=0,notice="",error=false,canPhone=false,seq=0;
 const creating=()=>mode==="signup";
 const retry=()=>creating()&&!!lastSignup&&lastSignup===waAccountPhone(phone.value);
 const seconds=end=>Math.max(0,Math.ceil((end-Date.now())/1000));
 const clock=n=>Math.floor(n/60)+":"+String(n%60).padStart(2,"0");
 const text=(el,s)=>{if(el.textContent!==s)el.textContent=s};
 function say(k="",bad=false){
  notice=k;error=bad;setMessage("waAccountMessage",k?tr(k):"",bad);
 }
 function tick(){
  const wait=seconds(until),left=seconds(expires),timed=!!pending&&!creating();
  const stop=timed&&(!left||attempts>=5);
  time.hidden=!timed||attempts>=5;
  text(time,timed?tr("valid")+" · "+clock(left):"");
  if(stop&&!busy){
   const k=attempts>=5?"locked":"expired";
   if(notice!==k&&notice!=="limited"&&notice!=="unavailable"&&notice!=="offline")say(k,true);
   code.value=pwd.value="";
  }
  code.disabled=!pending||stop;pwd.disabled=pwdBox.hidden||stop;reveal.disabled=stop;
  resend.hidden=!pending;resend.disabled=busy||wait>0;
  text(resend,wait?tr("wait")+" "+clock(wait):tr("resend"));
  submit.disabled=busy||stop||(!pending&&wait>0);
  text(submit,busy?tr(pending&&!resending?"checking":"sending"):pending?tr(creating()?"verify":"save"):wait?tr("wait")+" "+clock(wait):tr(retry()?"resend":"send"));
  if(!wait&&(!timed||stop)){clearInterval(timer);timer=0}
 }
 let resending=false;
 function schedule(){
  clearInterval(timer);timer=0;
  if(mode&&(seconds(until)||seconds(expires)))timer=setInterval(tick,500);
  tick();
 }
 function render(){
  text(signup,tr("signup"));text(recover,tr("recovery"));
  if(canPhone)text(label("loginEmail"),tr("login"));
  if(!mode)return;
  section.lang=language;
  text(title,tr(mode));text(info,tr(pending?(creating()?"sent":"maybe"):creating()?"intro":"who"));
  text(label("waName"),tr("name"));text(label("waBusiness"),tr("shop"));text(label("waAccountNumber"),tr("phone"));text(label("waAccountCode"),tr(creating()?"enter":"eight"));
  text(back,tr("back"));text(edit,tr("edit"));
  text(pwdLabel,tr(creating()?"password":"newpass"));pwd.placeholder=tr("hint");
  text(reveal,tr(pwd.type==="password"?"show":"hide"));
  if(notice)say(notice,error);
  tick();
 }
 function stage(number=""){
  pending=number;attempts=0;
  if(!pending){expires=0;challenge=""}
  code.value=pwd.value="";pwd.type="password";
  pwdBox.hidden=creating()?!!number||retry():!number;
  code.maxLength=creating()?10:8;code.required=!!number;
  names.hidden=!creating()||!!number;name.disabled=shop.disabled=!creating();
  phone.readOnly=!!pending;edit.hidden=$("waAccountChallenge").hidden=!pending;
  say();render();schedule();
 }
 reveal.onclick=()=>{pwd.type=pwd.type==="password"?"text":"password";text(reveal,tr(pwd.type==="password"?"show":"hide"))};
 phone.oninput=()=>{if(creating()&&!pending){pwdBox.hidden=retry();if(pwdBox.hidden)pwd.value="";tick()}};
 function visible(btn,yes){btn.hidden=!yes;btn.style.display=yes?"":"none"}
 visible(signup,false);visible(recover,false);
 async function refresh(){
  const id=++seq;
  try{
   const ready=await sms13Ready();if(seq!==id)return;
   visible(signup,ready.signup);visible(recover,ready.recovery);
   if(ready.phone){canPhone=true;$("loginEmail").type="text";$("loginEmail").autocomplete="username"}
   render();
  }catch{}
 }
 refresh();window.addEventListener("online",refresh);$("language")?.addEventListener("change",()=>{chooser.value=language=$("language").value;render()});
 document.addEventListener("visibilitychange",()=>{if(mode&&!document.hidden)tick()});
 for(const [btn,next] of [[signup,"signup"],[recover,"recovery"]])btn.onclick=()=>{
  if(busy||btn.hidden)return;
  mode=next;form.reset();
  if(creating()){name.value=$("fullName").value;shop.value=$("businessName").value}
  showAuth("waAccountSection");stage();(creating()?name:phone).focus();
 };
 function close(){clearInterval(timer);timer=0;mode=pending=challenge="";expires=0;form.reset();pwd.type="password";pwd.value=code.value=""}
 back.onclick=()=>{if(!busy){const panel=creating()?"signupSection":"forgotPasswordForm";close();showAuth(panel)}};
 edit.onclick=()=>{if(!busy){stage();phone.focus();phone.select()}};
 async function perform(again){
  if(busy||!mode||again&&!pending)return;
  const request=again||!pending,number=waAccountPhone(phone.value),lang=language;
  const fail=(k,el)=>{say(k,true);el?.focus()};
  if(!navigator.onLine)return fail("offline");
  if(request&&seconds(until))return;
  if(!number||pending&&number!==pending)return fail("badphone",phone);
  if(creating()&&!pending&&(!name.value.trim()||!shop.value.trim()))return fail("missing",name.value.trim()?shop:name);
  const token=code.value.trim();
  if(!request){
   if(!creating()&&(!seconds(expires)||attempts>=5)){tick();return}
   if(!(creating()?/^\d{6,10}$/:/^\d{8}$/).test(token))return fail("digits",code);
  }
  if(creating()?request&&!again&&!retry():!request){
   if(pwd.value.trim().length<12)return fail("short",pwd);
   if(new TextEncoder().encode(pwd.value).length>72)return fail("long",pwd);
  }
  busy=fields.disabled=edit.disabled=back.disabled=true;resending=again;say();tick();
  try{
   if(request){
    if(!(await sms13Ready())[mode])return fail("unavailable");
    if(creating()){
     const result=again||retry()?await supabaseClient.auth.resend({type:"sms",phone:number}):await supabaseClient.auth.signUp({phone:number,password:pwd.value,options:{channel:"sms",data:{...globalThis.SamaAcquisition1245?.metadata(),business_name:shop.value.trim(),full_name:name.value.trim(),language:lang}}});
     if(result.error||result.data?.session)throw result.error||Error();
     lastSignup=number;
    }else{
     const started=Date.now(),data=await sms13Recover({action:"request",phone:number,lang});
     if(!data.challenge)throw Error();challenge=data.challenge;expires=started+300000;
    }
    until=Date.now()+60000;phone.value=number;stage(number);
   }else{
    code.value="";
    if(creating()){
     const {data,error:authError}=await supabaseClient.auth.verifyOtp({phone:number,token,type:"sms"});
     if(authError||!data?.session||!data.user?.id)throw authError||Error();
     currentUser=data.user;lastSignup="";close();await loadUserBusiness();
    }else{
     const data=await sms13Recover({action:"reset",phone:number,code:token,challenge,password:pwd.value});
     if(!data.ok)throw Error();
     close();showAuth("loginSection");$("loginEmail").value=number;setMessage("loginMessage",tr("changed"));$("loginPassword").focus();
    }
   }
  }catch(err){
   if(currentUser?.id)say("verified",true);
   else if(err?.status===429){until=Date.now()+60000;say("limited",true)}
   else if(!navigator.onLine||err?.name==="TypeError"||err?.name==="TimeoutError")say("offline",true);
   else if(request||err?.status>=500)say("unavailable",true);
   else{if(!creating()&&err?.status===400)attempts++;say(attempts>=5?"locked":"wrong",true)}
  }finally{
   busy=fields.disabled=edit.disabled=back.disabled=resending=false;
   if(mode){schedule();if(pending&&!code.disabled)code.focus()}
  }
 }
 resend.onclick=()=>perform(true);
 form.onsubmit=e=>{e.preventDefault();return perform(false)};
}

function showAuth(panel = "loginSection") {
  for (const id of ["loginSection","signupSection","waAccountSection","forgotPasswordForm","resetPasswordForm",
                    "profileSelectionSection","profilePinSection"]) {
    $(id)?.classList.toggle("hidden", id !== panel);
  }
  for (const id of ["loginPassword","authPassword","newPassword","confirmNewPassword","sms13Password","waAccountCode"]) {
    if ($(id)) $(id).value = "";
  }
  for (const id of ["loginMessage","signupMessage","forgotPasswordMessage","resetPasswordMessage"]) {
    setMessage(id, "");
  }
  const authScreen = $("authScreen");
  const appShell = $("appShell");

  if (authScreen) {
    authScreen.hidden = false;
    authScreen.style.removeProperty("display");
    authScreen.setAttribute("aria-hidden", "false");
    authScreen.classList.remove("hidden");
  }

  if (appShell) {
    appShell.hidden = true;
    appShell.setAttribute("aria-hidden", "true");
    appShell.classList.add("hidden");
  }
}

function showApp() {
  drawOutlets();
  drawQuickShop();
  const authScreen = $("authScreen");
  const appShell = $("appShell");

  if (authScreen) {
    authScreen.hidden = true;
    authScreen.style.setProperty("display", "none", "important");
    authScreen.setAttribute("aria-hidden", "true");
    authScreen.classList.add("hidden");
  }

  if (appShell) {
    appShell.hidden = false;
    appShell.style.removeProperty("display");
    appShell.setAttribute("aria-hidden", "false");
    appShell.classList.remove("hidden");
  }
}


function switchAuthMode() {
  showAuth("signupSection");
  $("fullName")?.focus();
}

let signupRetryUntil = 0;
let signupRetryTimer = null;
let signupInFlight = false;
function signupRetrySeconds(error) {
  const message = String(error?.message || "");
  const match = message.match(/(\d+)\s*seconds?/i);
  if (error?.code === "over_email_send_rate_limit" || /for security purposes|rate limit/i.test(message) || error?.status === 429) {
    return match ? Math.max(1, Number(match[1])) : 60;
  }
  return 0;
}
function renderSignupRetry() {
  const seconds = Math.max(0, Math.ceil((signupRetryUntil - Date.now()) / 1000));
  const button = $("signupButton");
  if (!button) return;
  let lang = "fr";
  try { lang = localStorage.getItem("sama_language") || "fr"; } catch {}
  const labels = {
    fr: ["Réessayer dans", "Pour votre sécurité, patientez avant de réessayer. Vérifiez aussi votre boîte mail.", "Créer mon compte", "Vous pouvez réessayer."],
    en: ["Retry in", "For your security, please wait before retrying. Also check your inbox.", "Create my account", "You can try again."],
    wo: ["Jéemaat ci", "Ngir sa kaaraange, xaar tuuti te seetal sa email.", "Sos sama kont", "Mën nga jéemaat."]
  };
  const copy = labels[lang] || labels.fr;
  if (seconds > 0) {
    button.disabled = true;
    button.textContent = copy[0] + " " + String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
    if (signupRetryTimer === null) setMessage("signupMessage", copy[1]);
  } else {
    clearInterval(signupRetryTimer);
    signupRetryTimer = null;
    signupRetryUntil = 0;
    button.disabled = signupInFlight;
    button.textContent = copy[2];
    setMessage("signupMessage", copy[3]);
  }
}

async function signup(event) {
  event.preventDefault();
  if (signupInFlight || Date.now() < signupRetryUntil) return;

  const fullName = $("fullName")?.value.trim();
  const businessName = $("businessName")?.value.trim();
  const email = $("authEmail")?.value.trim();
  const password = $("authPassword")?.value;

  if (!fullName || !businessName || !email || !password) {
    setMessage("signupMessage", "Remplis tous les champs.", true);
    return;
  }

  if (password.length < 8) {
    setMessage(
      "signupMessage",
      "Le mot de passe doit contenir au moins 8 caractères.",
      true
    );
    return;
  }

  const button = $("signupButton");

  signupInFlight = true;
  if (button) button.disabled = true;

  setMessage("signupMessage", "Création de ton compte...");

  try {
    const { data, error } = await supabaseClient.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: location.origin + location.pathname,
        data: {
          ...globalThis.SamaAcquisition1245?.metadata(),
          business_name: businessName,
          full_name: fullName
        }
      }
    });

    if (error) throw error;
    globalThis.SamaAcquisition1245?.clear();

    $("authPassword").value = "";
    $("loginEmail").value = email;
    if (data.session) {
      currentUser = data.user;

      await finishOnboarding(businessName, fullName);
    } else {
      setMessage(
        "signupMessage",
        "Compte créé ! Vérifie ta boîte mail et confirme ton adresse. Ensuite, connecte-toi pour terminer la création de ton entreprise."
      );
    }

  } catch (error) {
    console.error("Inscription :", error);
    const seconds = signupRetrySeconds(error);
    if (seconds) {
      signupRetryUntil = Date.now() + seconds * 1000;
      renderSignupRetry();
      signupRetryTimer = setInterval(renderSignupRetry, 250);
      return;
    }

    setMessage(
      "signupMessage",
      error.message || "Impossible de créer le compte.",
      true
    );

  } finally {
    signupInFlight = false;
    if (button) button.disabled = Date.now() < signupRetryUntil;
  }
}


async function login(event) {
  event.preventDefault();

  const email = $("loginEmail")?.value.trim();
  const password = $("loginPassword")?.value;

  if (!email || !password) {
    setMessage(
      "loginMessage",
      "Entre ton email et ton mot de passe.",
      true
    );
    return;
  }

  const button = $("loginButton");

  if (button) button.disabled = true;

  setMessage("loginMessage", "Connexion en cours...");

  try {
    const { data, error } =
      await supabaseClient.auth.signInWithPassword({
        ...(waAccountPhone(email)?{phone:waAccountPhone(email)}:{email}),
        password
      });

    if (error) throw error;

    currentUser = data.user;
    $("loginPassword").value = "";

    // Charger le commerce et les informations du compte.
    await loadUserBusiness();

    // Ne pas demander le PIN propriétaire ici.
    // Le choix du profil sera fait ensuite.

  } catch (error) {
    console.error("Connexion :", error);

    setMessage(
      "loginMessage",
      error.message || "Connexion impossible.",
      true
    );

  } finally {
    if (button) button.disabled = false;
  }
}


async function finishOnboarding(businessName, fullName) {
  const { data: businessId, error } = await supabaseClient.rpc(
    "create_business",
    {
      p_business_name: businessName,
      p_full_name: fullName
    }
  );

  if (error) {
    throw new Error(
      error.message || "La création de l'entreprise a échoué."
    );
  }

  if (!businessId) {
    throw new Error(
      "Supabase n'a pas retourné l'identifiant de l'entreprise."
    );
  }

  currentBusinessId = businessId;
  currentBusinessName = businessName;
  window.samaNewOwnerBusiness = businessId;

  localStorage.removeItem("sama_pending_business");
  localStorage.removeItem("sama_pending_name");

  await loadSubscription();
  await saveCachedAccountContext();
  await showProfileSelection();
}



let outletDirectory = [];
function outletKey(){return "sama.shop."+currentUser.id}
function preferredOutlet(rows){
  let key;
  try { key=localStorage.getItem(outletKey()); } catch {}
  return rows.find(row=>row.business_id===key) || rows[0];
}
function drawOutletPicker(){
  const box=$("shopPicker"), pick=$("shopSelect");
  box.hidden=true;
  if(!(window.samaOnline?.()??navigator.onLine) || outletDirectory.length<2 || !outletDirectory.some(r=>r.business_id===currentBusinessId))return;
  pick.replaceChildren();
  for(const row of outletDirectory)pick.add(new Option(row.name,row.business_id,false,row.business_id===currentBusinessId));
  box.hidden=false;
  pick.onchange=async()=>{
    const next=pick.value; pick.value=currentBusinessId;
    if(next===currentBusinessId)return;
    pick.disabled=true;
    try {
      if(!(window.samaOnline?.()??navigator.onLine) || window.__samaSyncRunning || (await all("sync_queue")).some(o=>o.business_id===currentBusinessId))
        throw Error("Terminez la synchronisation avant de changer de boutique.");
      const {data,error}=await supabaseClient.rpc("sama_directory");
      if(error || !data?.some(r=>r.business_id===next))throw Error("Accès indisponible. Actualisez la liste.");
      localStorage.setItem(outletKey(),next);
      window.SamaStaffSession.logoutProfile();
      location.reload();
    }catch(e){setMessage("profileSelectionMessage",e.message,true);pick.disabled=false}
  };
}
let quickShopBusy=false;
function quickShopAllowed(){
 return window.SamaStaffSession?.getActiveProfile?.()?.role==="owner" && getEffectiveSubscriptionPlan()==="premium" && subscriptionAllowsNewWrites(currentSubscription) && outletDirectory.length>1;
}
function drawQuickShop(){
 const box=$("quickShop"),pick=$("quickShopSelect");
 if(!box||!pick)return;
 box.hidden=!quickShopAllowed();
 if(box.hidden)return;
 pick.replaceChildren();
 for(const row of outletDirectory)pick.add(new Option(row.name,row.business_id,false,row.business_id===currentBusinessId));
 pick.disabled=quickShopBusy||!(window.samaOnline?.()??navigator.onLine);
 if(!(window.samaOnline?.()??navigator.onLine))setMessage("quickShopMessage","Changement de boutique disponible avec Internet.");
}
async function switchQuickShop(next){
 const session=window.SamaStaffSession,profile=session?.getActiveProfile(),source=currentBusinessId;
 if(quickShopBusy||!quickShopAllowed()||next===source||!outletDirectory.some(r=>r.business_id===next))return;
 const msg=(text,error=false)=>setMessage("quickShopMessage",text,error);
 if(!(window.samaOnline?.()??navigator.onLine)||!session.getSessionToken()){msg("Connexion requise pour changer de boutique.",true);return;}
 if(posBusy||registerBusy||purchaseBusy||inventoryBusy||supplierPaymentBusy||window.__samaSyncRunning){msg("Terminez l’opération en cours.",true);return;}
 if(posCart.size||purchaseRows.length||inventoryDraft.size){msg("Enregistrez ou videz les opérations en cours avant de changer de boutique.",true);return;}
 quickShopBusy=true;drawQuickShop();
 const shell=$("appShell"),veil=$("quickShopVeil");
 const same=()=>source===currentBusinessId&&profile===session.getActiveProfile();
 let committed=false;
 try{
 if(shell)shell.inert=true;if(veil)veil.hidden=false;
 if((await all("sync_queue")).some(o=>o.business_id===source))throw Error("Terminez la synchronisation avant de changer de boutique.");
 if(!same())throw Error("Espace modifié.");
 const {data:directory,error:dirError}=await supabaseClient.rpc("sama_directory");
 const row=directory?.find(r=>r.business_id===next);
 if(dirError||!row)throw Error("Accès indisponible. Actualisez la liste.");
 const {data:sub,error:subError}=await supabaseClient.from("subscriptions").select("plan,status,current_period_end,trial_ends_at,base_plan,promo_plan,promo_started_at,promo_ends_at,plan_started_at,upgrade_window_ends_at,billing_period,period_months").eq("business_id",next).maybeSingle();
 if(subError||!subscriptionAllowsNewWrites(sub)||!same())throw Error("Accès indisponible. Actualisez la liste.");
 const grant=await session.requestShopSession(next);
 if(!same()||!(window.samaOnline?.()??navigator.onLine)||window.__samaSyncRunning||posBusy||registerBusy||purchaseBusy||inventoryBusy||supplierPaymentBusy)throw Error("Espace modifié.");
 if((await all("sync_queue")).some(o=>o.business_id===source)||!same())throw Error("Terminez la synchronisation avant de changer de boutique.");
 // Clear old profile views before binding the destination. No token is stored in browser storage.
 committed=true;
 session.logoutProfile();
 currentBusinessId=next;currentBusinessName=row.name;currentSubscription=sub;outletDirectory=directory;
 session.acceptShopSession(grant,next);
 try{localStorage.setItem(outletKey(),next);await saveCachedAccountContext();}catch{}
 document.querySelectorAll(".view").forEach(v=>{const active=v.id==="view-dashboard";v.hidden=!active;v.classList.toggle("active",active);v.classList.toggle("hidden",!active);});
 document.querySelectorAll("[data-view]").forEach(b=>b.classList.toggle("active",b.dataset.view==="dashboard"));
 await startApplication();
 msg("Boutique sélectionnée.");
 }catch(e){
 if(committed){session.logoutProfile();await showProfileSelection();}
 else msg(e.message||"Changement de boutique impossible.",true);
 }finally{quickShopBusy=false;if(shell)shell.inert=false;if(veil)veil.hidden=true;drawQuickShop();}
}
function setupQuickShop(){
 const pick=$("quickShopSelect");if(!pick)return;
 pick.addEventListener("change",()=>{const next=pick.value;pick.value=currentBusinessId;void switchQuickShop(next);});
 window.addEventListener("sama:profile-changed",drawQuickShop);
 window.addEventListener("online",drawQuickShop);window.addEventListener("offline",drawQuickShop);
}

let outletRevision=0;
async function drawOutlets(action="list",name=null,shop=null){
  const box=$("outletPanel"), body=$("outletBody"), msg=$("outletMessage");
  const revision=++outletRevision;
  box.hidden=true;body.replaceChildren();
  if(window.SamaStaffSession?.getActiveProfile()?.role!=="owner" || !currentBusinessId)return;
  const managed=outletDirectory.some(r=>r.business_id===currentBusinessId && r.managed);
  if(!managed && getEffectiveSubscriptionPlan()!=="premium")return;
  box.hidden=false;
  if(!(window.samaOnline?.()??navigator.onLine)){msg.textContent="Connecte-toi pour gérer les boutiques.";return}
  if(managed){msg.textContent="Abonnement géré par la boutique principale. Pour changer de boutique, revenez aux profils.";return}
  msg.textContent="Chargement…";
  try{
    const {data,error}=await supabaseClient.rpc("sama_outlets",{p_root:currentBusinessId,p_token:checkoutOwnerSession(),p_action:action,p_name:name,p_shop:shop});
    if(revision!==outletRevision)return;
    if(error)throw error;
    if(data.parent){msg.textContent="Boutique rattachée. Revenez aux profils pour changer de boutique.";return}
    if(data.changed){
      const result=await supabaseClient.rpc("sama_directory");
      if(revision!==outletRevision)return;
      if(result.error)throw Error("Enregistré. Rechargez pour actualiser la liste.");
      outletDirectory=result.data;
      drawQuickShop();
      transferAccess();
      void loadGroup(true);
    }
    msg.textContent=(data.changed?"Boutique enregistrée. ":"")+"Pour changer de boutique, revenez à la sélection du profil.";
    for(const row of data.shops){
      const line=document.createElement("p");
      line.textContent=row.name+" · "+(row.managed?"Premium inclus":row.linked?"Abonnement distinct":"Non rattachée");
      if(!row.linked){
        const btn=document.createElement("button");btn.type="button";btn.textContent="Rattacher";
        btn.onclick=()=>{if(confirm("Rattacher "+row.name+" en conservant son abonnement et son équipe ?"))drawOutlets("link",null,row.id)};
        line.append(btn);
      }
      body.append(line);
    }
    const form=document.createElement("form");
    form.innerHTML='<label>Nouvelle boutique<input required minlength="2" maxlength="80" placeholder="Ex. Boutique Médina"></label><small>Premium inclus. Le code propriétaire initial est celui du siège. Les équipes et les stocks sont distincts.</small><button>Créer la boutique</button>';
    form.onsubmit=e=>{e.preventDefault();drawOutlets("create",form.querySelector("input").value.trim())};
    body.append(form);
  }catch(e){
    if(revision!==outletRevision)return;
    msg.textContent=e.message||"Connexion indisponible.";
    const retry=document.createElement("button");retry.type="button";retry.textContent="Actualiser";retry.onclick=()=>drawOutlets();body.append(retry);
  }
}
window.addEventListener("sama:profile-changed",()=>drawOutlets());

async function restoreOfflineChooser(){
  if((window.samaOnline?.()??navigator.onLine))return false;
  const remembered=storedAccount();
  if(!remembered)return false;
  const cached=await getCachedAccountContext(remembered.user.id);
  if(!cached || cached.user_id!==remembered.user.id || storedAccount()?.sid!==remembered.sid)return false;
  if(!subscriptionAllowsNewWrites(cached.subscription)){
    showAuth();
    setMessage("loginMessage",offlineCopy("Synchronisation requise. Reconnecte-toi à Internet pour vérifier ton abonnement.","Go online to verify your subscription.","Jokkal ci internet ngir wóor sa abonmaa."),true);
    return true;
  }
  currentUser=remembered.user;
  currentBusinessId=cached.business_id;
  currentBusinessName=cached.business_name||"";
  currentSubscription=cached.subscription||null;
  outletDirectory=[];
  await showProfileSelection();
  setMessage("profileSelectionMessage","Hors connexion · Choisis un espace déjà ouvert avec son PIN sur cet appareil.");
  return true;
}

async function loadUserBusiness() {
  outletDirectory=[];
  // Supabase conserve la session sur cet appareil. En cas de coupure réseau,
  // le contexte local restaure l'écran des profils sans redemander l'email.
  if (!currentUser?.id) {
    const { data, error: authError } = await supabaseClient.auth.getUser();
    if (authError) throw authError;
    currentUser = data?.user || null;
  }

  if (!currentUser?.id) {
    currentBusinessId = null;
    currentBusinessName = "";
    currentSubscription = null;
    showAuth();
    setMessage(
      "loginMessage",
      "Ta session a expiré. Connecte-toi à nouveau pour continuer.",
      true
    );
    return;
  }

  try {
    if (!(window.samaOnline?.()??navigator.onLine)) throw new Error("Hors connexion");
    const {data:memberships,error}=await supabaseClient.rpc("sama_directory");
    outletDirectory=memberships||[];

    if (error) throw error;

    if (memberships && memberships.length > 0) {
      currentBusinessId = preferredOutlet(memberships).business_id;
      const { data: business, error: businessError } = await supabaseClient
        .from("businesses")
        .select("name")
        .eq("id", currentBusinessId)
        .single();

      if (businessError) throw businessError;
      currentBusinessName = business.name;
    } else {
      const meta = currentUser.user_metadata || {};
      const pendingName = typeof meta.business_name === "string" ? meta.business_name.trim() : "";
      const fullName = typeof meta.full_name === "string" ? meta.full_name : "";

      if (!pendingName) {
        const name = window.prompt("Quel est le nom de ton entreprise ?");
        if (!name || !name.trim()) {
          setMessage(
            "loginMessage",
            "Entre le nom de ton entreprise pour continuer.",
            true
          );
          return;
        }
        await finishOnboarding(name.trim(), fullName);
        return;
      }

      await finishOnboarding(pendingName, fullName);
      return;
    }

    await loadSubscription();
    await saveCachedAccountContext();
    await showProfileSelection();
  } catch (onlineError) {
    console.warn("Restauration du commerce sans réseau :", onlineError);
    const cached = await getCachedAccountContext(currentUser.id);
    if (!cached) throw onlineError;

    currentBusinessId = cached.business_id;
    currentBusinessName = cached.business_name || "";
    currentSubscription = cached.subscription || null;

    await showProfileSelection();
    setMessage(
      "profileSelectionMessage",
      "Hors connexion · Choisis un espace déjà ouvert avec son PIN sur cet appareil.",
      true
    );
  }
}

/* ============================================================
   ABONNEMENTS
   ============================================================ */

async function loadSubscription() {
  const { data, error } = await supabaseClient
    .from("subscriptions")
    .select("plan,status,current_period_end,trial_ends_at,base_plan,promo_plan,promo_started_at,promo_ends_at,plan_started_at,upgrade_window_ends_at,billing_period,period_months")
    .eq("business_id", currentBusinessId)
    .maybeSingle();

  if (error) throw error;

  currentSubscription = data;
  if(db && currentUser?.id && currentBusinessId) await saveCachedAccountContext();
}

/* Free trial reminders: informational only, never start a payment. */
function subscriptionAllowsNewWrites(sub, now=Date.now()) {
  if (!sub || !["trial","active"].includes(sub.status)) return false;
  const promoStart=Date.parse(sub.promo_started_at), promoEnd=Date.parse(sub.promo_ends_at);
  if(sub.promo_plan && Number.isFinite(promoStart) && Number.isFinite(promoEnd) && now>=promoStart && now<promoEnd) return true;
  const end=Date.parse(sub.status==="trial"?sub.trial_ends_at:sub.current_period_end);
  return Number.isFinite(end) && now<end;
}
function requireCurrentSubscriptionWrite(messageId) {
  if(subscriptionAllowsNewWrites(currentSubscription)) return true;
  setMessage(messageId,"Abonnement expiré ou non vérifié. Les nouvelles opérations sont bloquées.",true);
  return false;
}

function trialCountdownState(subscription, now = Date.now()) {
  if (subscription?.status !== "trial") return null;
  const end = Date.parse(subscription.trial_ends_at);
  if (!Number.isFinite(end)) return null;
  const remaining = Math.max(0, end - now);
  const day = 86400000;
  return { end, remaining, days: Math.ceil(remaining/day),
    hours: Math.ceil(remaining/3600000),
    percent: Math.min(100, Math.max(0, (1-remaining/(7*day))*100)),
    state: remaining===0?"expired":remaining<=day?"urgent":remaining<=3*day?"warning":"active" };
}

function renderTrialReminder() {
  const panel = $("trialReminder");
  if (!panel) return;
  const profile = window.SamaStaffSession?.getActiveProfile?.();
  const trial = trialCountdownState(currentSubscription);
  if (!profile || !currentBusinessId) {
    panel.hidden=true; return;
  }
  // Once the server marks an expired trial past_due, don't confuse a paid subscription
  // with a trial: retain the reminder only if there has never been a paid period.
  const expiredTrial = !trial && currentSubscription?.status==="past_due" &&
    !currentSubscription.plan_started_at && !currentSubscription.current_period_end &&
    Date.parse(currentSubscription.trial_ends_at)<=Date.now();
  const state=trial || (expiredTrial?{state:"expired",end:Date.parse(currentSubscription.trial_ends_at),remaining:0,days:0,hours:0,percent:100}:null);
  if (!state) { panel.hidden=true; return; }
  panel.dataset.trialBusiness=currentBusinessId;
  panel.hidden=false; panel.dataset.state=state.state;
  const count=$("trialRemaining"), detail=$("trialReminderText"), date=$("trialEndsAt"), progress=$("trialProgress"), fill=$("trialProgressFill"), button=$("trialChoosePlan");
  const nextCount=state.state==="expired"?"Essai terminé":state.remaining<=86400000?String(state.hours)+" h":String(state.days)+" / 7";
  const nextDetail=state.state==="expired"?"Choisissez un abonnement pour reprendre les nouvelles opérations.":state.state==="urgent"?"Dernier rappel : votre essai se termine dans moins de 24 heures.":state.state==="warning"?"Votre essai se termine dans les 3 prochains jours.":"Profitez de votre essai gratuit Starter.";
  if(count && count.dataset.last!==nextCount){count.dataset.last=nextCount;count.textContent=nextCount;}
  if(detail && detail.dataset.last!==nextDetail){detail.dataset.last=nextDetail;detail.textContent=nextDetail;}
  if(date){const value=new Intl.DateTimeFormat("fr-FR",{timeZone:"Africa/Dakar",dateStyle:"medium",timeStyle:"short"}).format(new Date(state.end));if(date.textContent!==value)date.textContent=value;}
  if(progress)progress.setAttribute("aria-valuenow",String(Math.round(state.percent)));
  if(fill)fill.style.width=state.percent+"%";
  if(button){button.hidden=profile.role!=="owner";button.onclick=()=>{if(window.SamaStaffSession?.getActiveProfile?.()?.role!=="owner")return;$("subscriptionTab")?.click();};}
}

function renderSubscription() {
  const target = $("subscriptionInfo");
  const banner = $("subscriptionBanner");
  const statusCard = $("subscriptionStatusCard");
  renderTrialReminder();
  if (!target || !banner) return;

  banner.classList.remove("hidden");
  banner.hidden = false;

  if (!currentSubscription) {
    target.textContent = "Aucun abonnement trouvé.";
    if (statusCard) statusCard.dataset.state = "neutral";
  } else {
    const sub = currentSubscription;
    const planNames = {
      starter: "Starter",
      business: "Business",
      premium: "Premium"
    };
    const now = Date.now();
    const promoStart = sub.promo_started_at ? new Date(sub.promo_started_at).getTime() : 0;
    const promoEnd = sub.promo_ends_at ? new Date(sub.promo_ends_at).getTime() : 0;
    const promoIsActive = Boolean(sub.promo_plan && promoStart && promoEnd && now >= promoStart && now < promoEnd);
    const effectivePlan = promoIsActive ? sub.promo_plan : sub.plan;

    if (sub.status === "trial" && sub.trial_ends_at && new Date(sub.trial_ends_at).getTime() > now) {
      if (statusCard) statusCard.dataset.state = "trial";
      const trialDays=Math.round((Date.parse(sub.trial_ends_at)-Date.parse(sub.trial_started_at))/86400000);
      target.textContent = (trialDays>0?"Ton essai gratuit de "+trialDays+" jours est en cours. Il se termine le ":"Fin de l’essai le ") +
        new Date(sub.trial_ends_at).toLocaleDateString("fr-FR") + ".";
    } else if (promoIsActive) {
      if (statusCard) statusCard.dataset.state = "active";
      target.textContent = "Promotion gratuite active : forfait " +
        (planNames[effectivePlan] || effectivePlan) + " jusqu'au " +
        new Date(sub.promo_ends_at).toLocaleDateString("fr-FR") + ".";
    } else if (sub.status === "active" && sub.current_period_end && new Date(sub.current_period_end).getTime() > now) {
      if (statusCard) statusCard.dataset.state = "active";
      target.textContent = "Abonnement " + (planNames[effectivePlan] || effectivePlan) +
        " actif jusqu'au " + new Date(sub.current_period_end).toLocaleDateString("fr-FR") + ".";
      if (sub.plan !== "premium" && sub.upgrade_window_ends_at && new Date(sub.upgrade_window_ends_at).getTime() > now) {
        const locale=$("language")?.value;
        target.textContent += (locale==="en"?" Prorated pricing ends on ":locale==="wo"?" Xaymab diir bi des day jeex ci ":" Le tarif au prorata s’applique jusqu’au ") + new Date(sub.upgrade_window_ends_at).toLocaleString("fr-FR") + ".";
      }
      if (sub.promo_plan && sub.promo_started_at && new Date(sub.promo_started_at).getTime() > now) {
        target.textContent += " Ensuite : 7 jours gratuits " +
          (planNames[sub.promo_plan] || sub.promo_plan) + " à partir du " +
          new Date(sub.promo_started_at).toLocaleDateString("fr-FR") + ".";
      }
    } else {
      if (statusCard) statusCard.dataset.state = "expired";
      target.textContent = "Abonnement arrivé à échéance. Choisis un forfait pour réactiver ton commerce.";
    }
  }

  const profile = window.SamaStaffSession?.getActiveProfile?.();
  const plans = $("subscriptionPlans");
  if (plans) plans.hidden = profile?.role !== "owner";

  const sub = currentSubscription;
  const now = Date.now();
  const active = Boolean(sub?.status === "active" && sub.current_period_end && new Date(sub.current_period_end).getTime() > now);
  const upgradeOpen = Boolean(active && sub.plan !== "premium" && sub.upgrade_window_ends_at && new Date(sub.upgrade_window_ends_at).getTime() > now);
  const renewalOpen = Boolean(active && new Date(sub.current_period_end).getTime() - now <= 7 * 24 * 60 * 60 * 1000);
  const rank = { starter: 1, business: 2, premium: 3 };
  const currentRank = rank[sub?.plan] || 0;
  const billingSelect = $("subscriptionBillingPeriod");
  if (billingSelect) {
    billingSelect.disabled = false;
    if (upgradeOpen) billingSelect.value = sub.billing_period || "monthly";
  }
  document.querySelectorAll("[data-unitech-plan]").forEach((button) => {
    const targetRank = rank[button.dataset.unitechPlan] || 0;
    const defaultLabels = { starter: "Choisir Starter →", business: "Choisir Business →", premium: "Choisir Premium →" };
    button.textContent = defaultLabels[button.dataset.unitechPlan] || "Choisir →";
    if (!active) { button.disabled = false; return; }
    button.disabled = !(targetRank > currentRank || (targetRank === currentRank && renewalOpen));
    if (!upgradeOpen && targetRank > currentRank) {
      const name = button.dataset.unitechPlan === "premium" ? "Premium" : "Business";
      button.textContent = "Passer à " + name + " →";
    }
    if (upgradeOpen && targetRank > currentRank) button.textContent = "Passer à " + button.dataset.unitechPlan.charAt(0).toUpperCase() + button.dataset.unitechPlan.slice(1) + " au prorata →";
    else if (button.dataset.unitechPlan === sub.plan && renewalOpen) button.textContent = "Renouveler " + button.dataset.unitechPlan.charAt(0).toUpperCase() + button.dataset.unitechPlan.slice(1) + " →";
  });
  const help = $("subscriptionBillingHelp");
  if (help) help.textContent = "Les remises sont appliquées automatiquement au montant total.";
  if (upgradeOpen && help) help.textContent = "Vous êtes dans les 72 heures suivant l’achat : choisissez votre durée et consultez le montant à payer avant confirmation.";
  else if (active && help) {
    help.textContent="Passez à une formule supérieure au tarif normal. Les jours restants ne sont pas déduits."+(renewalOpen?" Vous pouvez aussi renouveler votre forfait actuel.":"");
  }
  if(active && sub.plan==="premium" && help) help.textContent=renewalOpen ?
    "Tu peux renouveler Premium dès maintenant." : "Premium est le forfait le plus complet. Renouvellement disponible 7 jours avant l’échéance.";
  updateSubscriptionPricing();
}
function checkoutOwnerSession() {
  const session=window.SamaStaffSession;
  const token=session?.getActiveProfile?.()?.role==="owner" && session.getSessionToken();
  if(!token) throw new Error("Rouvre ton profil propriétaire pour continuer.");
  return token;
}
async function startUnitechPayCheckout(plan, button, selectedPeriod, confirmedAmount) {
  const message = $("subscriptionPaymentMessage");
  if(outletDirectory.some(r=>r.business_id===currentBusinessId && r.managed)){message.textContent="Paiement depuis la boutique principale uniquement.";return}
  if (!supabaseClient || !currentBusinessId) {
    if (message) message.textContent = "Session ou commerce introuvable. Reconnecte-toi.";
    return;
  }

  const profile = window.SamaStaffSession?.getActiveProfile?.();
  if (profile?.role !== "owner") {
    if (message) message.textContent = "Seul le propriétaire peut gérer l'abonnement.";
    return;
  }

  const shop=currentBusinessId;
  function checkOwner(){
    if(currentBusinessId!==shop || window.SamaStaffSession?.getActiveProfile?.()!==profile || profile.role!=="owner")
      throw new Error("Le commerce ou le profil a changé. Relance le paiement.");
  }
  const originalText = button?.textContent || "Continuer";
  if (button) {
    button.disabled = true;
    button.textContent = "Préparation du paiement…";
  }
  if (message) {
    message.textContent = "Préparation du paiement sécurisé…";
    message.scrollIntoView({ block: "nearest", behavior: "auto" });
  }

  try {
    if (!(window.samaOnline?.()??navigator.onLine)) throw new Error("Connexion Internet requise pour le paiement.");
    const { data: sessionData, error: sessionError } =
      await supabaseClient.auth.getSession();
    if (sessionError) throw sessionError;
    const accessToken = sessionData?.session?.access_token;
    if (!accessToken) throw new Error("Ta session a expiré. Reconnecte-toi.");

    checkOwner();
    const ownerSession=checkoutOwnerSession();
    const response = await fetch(
      SUPABASE_URL + "/functions/v1/unitechpay-create-checkout",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "apikey": SUPABASE_KEY,
          "Authorization": "Bearer " + accessToken
        },
        body: JSON.stringify({
          plan: plan,
          business_id: shop,
          billing_period: selectedPeriod || $("subscriptionBillingPeriod")?.value || "monthly",
          owner_session: ownerSession,
          confirmed_amount: confirmedAmount
        }),
        signal: typeof AbortSignal.timeout==="function" ? AbortSignal.timeout(30000) : undefined
      }
    );

    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success || !result.checkout_url) {
      throw new Error(result.error || "Impossible de préparer le paiement.");
    }

    checkOwner();
    if(checkoutOwnerSession()!==ownerSession)throw new Error("Session modifiée. Relance le paiement.");
    if(result.sandbox!==false && result.sandbox!=="false"){
      const warning=result.sandbox===true || result.sandbox==="true"
        ? "UnitechPay indique un mode test."
        : "Mode de paiement non confirmé.";
      if(!window.confirm(warning+" N’utilise pas de données de paiement réelles. Continuer vers UnitechPay ?")){
        if(message)message.textContent="Redirection annulée.";
        if(button){button.disabled=false;button.textContent=originalText}
        return;
      }
    }
    // Indication locale uniquement, jamais utilisée pour ouvrir des droits.
    if(result.order_reference && (result.sandbox===true || result.sandbox==="true")){
      try{sessionStorage.setItem("sama-test:"+shop+":"+result.order_reference,"1")}catch{}
    }
    window.location.assign(result.checkout_url);
  } catch (error) {
    console.error("Paiement UnitechPay :", error);
    if (message) message.textContent = error.name === "TimeoutError" ? "Le serveur de paiement ne répond pas. Réessaie." : (error.message || "Erreur lors de la création du paiement.");
    if (button) {
      button.disabled = false;
      button.textContent = originalText;
    }
  }
}

function paymentReturnMessage(result,shop,reference){
  const test=result.sandbox===true || result.sandbox==="true" || result.livemode===false;
  let marked=false;
  try{marked=sessionStorage.getItem("sama-test:"+shop+":"+reference)==="1"}catch{}
  if(test||marked)return "Simulation terminée. Ce test ne confirme aucun encaissement réel.";
  return "Opération terminée. Mode de paiement non vérifié. Consulte ton abonnement.";
}
async function verifyUnitechPayPayment(orderReference, button) {
  const shop=currentBusinessId;
  const message = $("subscriptionPaymentMessage");
  if (!orderReference || !currentBusinessId) {
    if (message) message.textContent = "Référence de paiement introuvable.";
    return;
  }

  if (button) {
    button.disabled = true;
    button.textContent = "Vérification en cours…";
  }
  if (message) message.textContent = "Vérification sécurisée auprès d'UnitechPay…";

  try {
    const { data: sessionData, error: sessionError } = await supabaseClient.auth.getSession();
    if (sessionError) throw sessionError;
    const accessToken = sessionData?.session?.access_token;
    if (!accessToken) throw new Error("Ta session a expiré. Reconnecte-toi.");

    if(currentBusinessId!==shop)return;
    const response = await fetch(SUPABASE_URL + "/functions/v1/unitechpay-verify-payment", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": SUPABASE_KEY,
        "Authorization": "Bearer " + accessToken
      },
      body: JSON.stringify({
        business_id: currentBusinessId,
        order_reference: orderReference
      })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) {
      throw new Error(result.error || result.message || "Vérification du paiement impossible.");
    }

    if (result.status === "completed") {
      if(currentBusinessId!==shop)return;
      await loadSubscription();
      if(currentBusinessId!==shop)return;
      renderSubscription();
      if(message)message.textContent=paymentReturnMessage(result,shop,orderReference);
    } else {
      if (message) message.textContent = result.message || "Paiement pas encore confirmé. Réessaie dans quelques instants.";
    }
  } catch (error) {
    console.error("Vérification UnitechPay :", error);
    if (message) message.textContent = error.message || "Erreur pendant la vérification du paiement.";
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = "Vérifier mon paiement";
    }
  }
}

function updateSubscriptionPricing() {
  const sub = currentSubscription;
  const now = Date.now();
  const upgradeOpen = Boolean(sub?.status === "active" && sub.upgrade_window_ends_at && new Date(sub.upgrade_window_ends_at).getTime() > now && sub.current_period_end && new Date(sub.current_period_end).getTime() > now);
  const period = $("subscriptionBillingPeriod")?.value || "monthly";
  const config = {
    monthly: { months: 1, discount: 0, suffix: "/ mois" },
    quarterly: { months: 3, discount: 0.05, suffix: "pour 3 mois" },
    yearly: { months: 12, discount: 0.10, suffix: "pour 12 mois" }
  }[period];
  if (!config) return;
  document.querySelectorAll(".subscription-plan-card").forEach((card) => {
    const plan=card.querySelector("[data-unitech-plan]")?.dataset.unitechPlan;
    const ranks={starter:1,business:2,premium:3};
    const upgrade=upgradeOpen && ranks[plan]>ranks[sub.plan];
    const price = Number(card.dataset.monthlyPrice || 0);
    const value = Math.round(price * config.months * (1 - config.discount));
    const strong = card.querySelector(".subscription-price strong");
    const suffix = card.querySelector(".subscription-price small");
    if (strong) strong.textContent = new Intl.NumberFormat("fr-FR").format(value);
    if (suffix) suffix.textContent = config.suffix;
    const note = card.querySelector(".subscription-plan-note");
    if (note) note.textContent = upgrade ? "Tarif normal · crédit déduit sur le devis" : period === "monthly" ? "Facturation mensuelle" :
      (period === "quarterly" ? "3 mois • remise de 5 %" : "12 mois • remise de 10 %");
  });
}

let subscriptionQuoteSequence = 0;
function openSubscriptionCheckoutDialog(plan, sourceButton) {
  if (window.SamaStaffSession?.getActiveProfile?.()?.role !== "owner") return;
  const dialog = $("subscriptionCheckoutDialog");
  if (!dialog || typeof dialog.showModal !== "function") {
    setMessage("subscriptionPaymentMessage", "Navigateur incompatible avec la confirmation de paiement.", true);
    return;
  }
  const prices = {starter:3000,business:5000,premium:10000};
  const periods = [{id:"monthly",months:1,discount:0},{id:"quarterly",months:3,discount:.05},{id:"yearly",months:12,discount:.10}];
  if (!prices[plan] || dialog.open) return;
  const businessId = currentBusinessId;
  const language = document.getElementById("language")?.value || "fr";
  const copy = {
    fr:{title:"Choisissez votre durée",monthly:"1 mois",quarterly:"3 mois",yearly:"12 mois",save:"Économie",loading:"Calcul sécurisé du montant…",credit:"Déduction appliquée",due:"Montant à payer",keep:"Votre échéance actuelle est conservée.",restart:"La nouvelle période commence à la confirmation du paiement.",pay:"Continuer vers le paiement",cancel:"Annuler",error:"Impossible de calculer le montant.",base:"Tarif de la formule",net:"Montant au prorata",remaining:"Seule la différence pour la période restante est facturée."},
    en:{title:"Choose your billing period",monthly:"1 month",quarterly:"3 months",yearly:"12 months",save:"Savings",loading:"Calculating your secure quote…",credit:"Credit applied",due:"Amount due",keep:"Your current expiry date is retained.",restart:"The new period begins when payment is confirmed.",pay:"Continue to payment",cancel:"Cancel",error:"Unable to calculate the amount.",base:"Plan price",net:"Prorated amount",remaining:"Only the difference for the remaining period is charged."},
    wo:{title:"Tànnal diiru abonmaa bi",monthly:"1 weer",quarterly:"3 weer",yearly:"12 weer",save:"Wàññi",loading:"Mi ngi xayma xaalis bi…",credit:"Xaalis bi ñu wàññi",due:"Xaalis bi war a fay",keep:"Bésu jeexital bi du soppi.",restart:"Diir bu bees bi dina tàmbali bu fay bi dëggalee.",pay:"Kontine ci fay bi",cancel:"Neenal",error:"Mëneesul xayma xaalis bi.",base:"Njëgu abonmaa bi",net:"Xaymab diir bi des",remaining:"Wuute bi ci diir bi des rekk ngay fay."}
  }[language] || {};
  const format = n => new Intl.NumberFormat(language==="en"?"en-GB":"fr-FR").format(n)+" FCFA";
  const heading=$("subscriptionCheckoutTitle"), choices=$("subscriptionCheckoutChoices"), quote=$("subscriptionCheckoutQuote"), confirm=$("subscriptionCheckoutConfirm"), cancel=$("subscriptionCheckoutCancel");
  heading.textContent = (plan.charAt(0).toUpperCase()+plan.slice(1))+" — "+copy.title;
  confirm.textContent=copy.pay; cancel.textContent=copy.cancel;
  confirm.disabled=true; quote.textContent="";
  choices.replaceChildren();
  let chosen=null, approvedAmount=null;
  async function refreshQuote(period) {
    const sequence=++subscriptionQuoteSequence;
    chosen=period; approvedAmount=null; confirm.disabled=true; quote.textContent=copy.loading;
    try {
      if (!(window.samaOnline?.()??navigator.onLine)) throw new Error(copy.error);
      const {data,error}=await supabaseClient.auth.getSession();
      if(error || !data?.session?.access_token) throw new Error(copy.error);
      const response=await fetch(SUPABASE_URL+"/functions/v1/unitechpay-create-checkout",{
        method:"POST",headers:{"Content-Type":"application/json","apikey":SUPABASE_KEY,"Authorization":"Bearer "+data.session.access_token},
        body:JSON.stringify({business_id:businessId,plan,billing_period:period,owner_session:checkoutOwnerSession(),quote_only:true}),
        signal:typeof AbortSignal.timeout==="function"?AbortSignal.timeout(20000):undefined
      });
      const result=await response.json();
      if(!dialog.open || sequence!==subscriptionQuoteSequence || currentBusinessId!==businessId) return;
      if(!response.ok || !result.success || !Number.isSafeInteger(result.amount) || result.amount<=0) throw new Error(result.error || copy.error);
      quote.replaceChildren();
      const line=(label,value)=>{const row=document.createElement("div");row.className="subscription-quote-line";const l=document.createElement("span"),v=document.createElement("strong");l.textContent=label;v.textContent=value;row.append(l,v);quote.append(row);};
      if(result.is_upgrade && !result.upgrade_restarts_period) {
        line(copy.net,format(result.amount));
      } else {
        line(copy.base,format(result.full_price));
        if(result.is_upgrade && result.credit_amount>0) line(copy.credit,"− "+format(result.credit_amount));
      }
      line(copy.due,format(result.amount));
      if(result.is_upgrade){const note=document.createElement("p");note.textContent=result.upgrade_restarts_period?copy.restart:copy.keep+" "+copy.remaining;
        if(result.upgrade_restarts_period && result.credit_amount===0)note.textContent+=" "+(language==="en"?"The new plan replaces your current plan without credit for unused days.":language==="wo"?"Abonmaa bu bees bi mooy wuutu bu léegi bi. Bés yi des duñu leen wàññi.":"Le nouveau forfait remplace le forfait actuel sans déduction des jours restants.");
        quote.append(note);}
      approvedAmount=result.amount;confirm.disabled=false;
    } catch(error) {
      if(dialog.open && sequence===subscriptionQuoteSequence) quote.textContent=error.message || copy.error;
    }
  }
  for(const period of periods){
    const label=document.createElement("label");label.className="subscription-duration-option";
    const input=document.createElement("input");input.type="radio";input.name="subscription-checkout-period";input.value=period.id;
    const info=document.createElement("span"),title=document.createElement("strong"),detail=document.createElement("small"),price=document.createElement("strong");
    title.textContent=copy[period.id];detail.textContent=period.discount?copy.save+" "+format(Math.round(prices[plan]*period.months*period.discount)):"";
    info.append(title,detail);price.textContent=format(Math.round(prices[plan]*period.months*(1-period.discount)));
    label.append(input,info,price);choices.append(label);input.addEventListener("change",()=>refreshQuote(period.id));
  }
  cancel.onclick=()=>dialog.close();
  dialog.onclose=()=>{subscriptionQuoteSequence++;confirm.disabled=true;};
  confirm.onclick=()=>{
    if(!chosen || approvedAmount===null || currentBusinessId!==businessId || sourceButton.disabled) return;
    const period=chosen, amount=approvedAmount;
    dialog.close();
    startUnitechPayCheckout(plan,sourceButton,period,amount);
  };
  dialog.showModal();
  const selected=$("subscriptionBillingPeriod")?.value || "monthly";
  const initial=choices.querySelector('input[value="'+selected+'"]');
  if(initial){initial.checked=true;refreshQuote(selected);}
}

function initUnitechPayUI() {
  const billingSelect = $("subscriptionBillingPeriod");
  if (billingSelect && !billingSelect.dataset.listenerReady) {
    billingSelect.dataset.listenerReady = "true";
    billingSelect.addEventListener("change", updateSubscriptionPricing);
  }
  updateSubscriptionPricing();
  const plans = $("subscriptionPlans");
  if (plans && !plans.dataset.listenerReady) {
    plans.dataset.listenerReady = "true";
    plans.addEventListener("click", (event) => {
      const button = event.target.closest("[data-unitech-plan]");
      if (!button || button.disabled) return;
      openSubscriptionCheckoutDialog(button.dataset.unitechPlan, button);
    });
  }

  const params = new URLSearchParams(window.location.search);
  const message = $("subscriptionPaymentMessage");
  const orderReference = params.get("order_reference");

  if (params.get("payment_return") === "1") {
    if (message) {
      message.textContent = orderReference
        ? "Retour du paiement reçu. Vérification sécurisée en cours…"
        : "Retour du paiement reçu. L'abonnement sera activé uniquement après confirmation sécurisée d'UnitechPay.";
    }

    if (orderReference && message && !message.parentElement.querySelector("[data-verify-unitechpay]")) {
      const verifyButton = document.createElement("button");
      verifyButton.type = "button";
      verifyButton.textContent = "Vérifier mon paiement";
      verifyButton.dataset.verifyUnitechpay = "true";
      verifyButton.style.marginTop = "10px";
      verifyButton.style.padding = "10px 14px";
      verifyButton.style.borderRadius = "8px";
      verifyButton.style.border = "1px solid #1d765d";
      verifyButton.style.background = "#123c32";
      verifyButton.style.color = "#ffffff";
      verifyButton.addEventListener("click", () => verifyUnitechPayPayment(orderReference, verifyButton));
      message.insertAdjacentElement("afterend", verifyButton);
      verifyUnitechPayPayment(orderReference, verifyButton);
    }
  } else if (params.get("payment_cancel") === "1") {
    if (message) message.textContent = "Paiement annulé. Aucun abonnement n'a été modifié.";
  }
}
/* ============================================================
   PARAMÈTRES DE TRANSMISSION DES RAPPORTS
   SEUL LE PROPRIÉTAIRE PEUT LES MODIFIER
   ============================================================ */


async function loadBusinessSettings() {
  const form = $("businessSettingsForm");
  if (!form) return;

  const profile = window.SamaStaffSession?.getActiveProfile?.();
  if (!profile || profile.role !== "owner") {
    form.hidden = true;
    setMessage("businessSettingsMessage", "Seul le propriétaire peut consulter et modifier ces informations.", true);
    return;
  }

  form.hidden = false;
  setMessage("businessSettingsMessage", "Chargement des informations…");
  try {
    const response = await window.SamaStaff.getBusinessProfile();
    if(profile!==window.SamaStaffSession?.getActiveProfile?.())return;
    const business = response?.business || {};
    const fields = {
      businessSettingName: business.name,
      businessSettingType: business.business_type,
      businessSettingPhone: business.phone,
      businessSettingEmail: business.email,
      businessSettingAddress: business.address,
      businessSettingCity: business.city,
      businessSettingNinea: business.ninea,
      businessSettingRccm: business.rccm,
      businessSettingFooter: business.receipt_footer
    };
    Object.entries(fields).forEach(([id, value]) => {
      if ($(id)) $(id).value = value || "";
    });
    if ($("businessSettingCountry")) $("businessSettingCountry").value = business.country_code === "SN" ? "Sénégal" : (business.country_code || "—");
    if ($("businessSettingCurrency")) $("businessSettingCurrency").value = business.currency === "XOF" ? "Franc CFA (XOF)" : (business.currency || "—");
    setMessage("businessSettingsMessage", "");
  } catch (error) {
    console.error("Chargement du commerce :", error);
    setMessage("businessSettingsMessage", error.message || "Impossible de charger les informations du commerce.", true);
  }
}

async function saveBusinessSettings(event) {
  event.preventDefault();
  const profile = window.SamaStaffSession?.getActiveProfile?.();
  if (!profile || profile.role !== "owner") {
    setMessage("businessSettingsMessage", "Seul le propriétaire peut modifier ces informations.", true);
    return;
  }

  const button = $("saveBusinessSettings");
  if (button) button.disabled = true;
  const changes = {
    name: $("businessSettingName")?.value.trim() || "",
    business_type: $("businessSettingType")?.value.trim() || "",
    phone: $("businessSettingPhone")?.value.trim() || "",
    email: $("businessSettingEmail")?.value.trim() || "",
    address: $("businessSettingAddress")?.value.trim() || "",
    city: $("businessSettingCity")?.value.trim() || "",
    ninea: $("businessSettingNinea")?.value.trim() || "",
    rccm: $("businessSettingRccm")?.value.trim() || "",
    receipt_footer: $("businessSettingFooter")?.value.trim() || ""
  };

  try {
    const response = await window.SamaStaff.updateBusinessProfile(changes);
    const business = response?.business || {};
    currentBusinessName = business.name || changes.name;
    if ($("businessLabel")) $("businessLabel").textContent = currentBusinessName;
    setMessage("businessSettingsMessage", "Les informations du commerce ont été enregistrées.");
  } catch (error) {
    console.error("Enregistrement du commerce :", error);
    setMessage("businessSettingsMessage", error.message || "Impossible d'enregistrer les informations.", true);
  } finally {
    if (button) button.disabled = false;
  }
}

// Owner recovery uses the normal authenticated gateway and local outbox.
let archiveEpoch=0, archiveSelection=null;
function closeArchive(){
 archiveEpoch++;
 archiveSelection=null;
 for(const id of ["archiveList","archiveProduct","archiveState","archiveSummary","archivePreview"])$(id)?.replaceChildren();
 if($("archiveView"))$("archiveView").hidden=true;
 if($("archivePanel"))$("archivePanel").hidden=true;
}
function archiveCurrent(ctx){
 return ctx && ctx.epoch===archiveEpoch && ctx.shop===currentBusinessId &&
   ctx.profile?.role==="owner" && ctx.profile===window.SamaStaffSession?.getActiveProfile?.() &&
   !!window.SamaStaffSession.getSessionToken();
}
function validShopArchive(a,shop,id){
 const keys=["categories","products","sales","sale_items","sale_returns","expenses","stock_movements","cash_registers","cash_movements","customers","suppliers","stock_purchases","stock_purchase_payments","inventory_reports","daily_reports","weekly_reports","business_periodic_reports","commerce_records","credit_receipts"];
 if(!shop||!id||a?.format!=="sama-1171"||a.business_id!==shop||a.id!==id||!a.counts||!a.data||Object.keys(a.data).length!==keys.length)return false;
 if(!keys.every(k=>Array.isArray(a.data[k])&&a.data[k].length===a.counts[k]))return false;
 const sales=new Set(a.data.sales.map(s=>s.id));
 return keys.every(k=>a.data[k].every(r=>k==="sale_items"?sales.has(r?.sale_id):r?.business_id===shop));
}
function archivePreview(){
 const c=archiveSelection;
 $("archiveRestore").disabled=true;
 $("archivePreview").textContent="";
 if(!archiveCurrent(c))return;
 const item=c.products.get($("archiveProduct").value);
 if(!item)return;
 const line=p=>p.name+" · "+formatMoney(p.sale_price)+" · seuil "+p.low_stock_threshold;
 $("archivePreview").textContent="Actuel · "+line(item.live)+"\nSauvegarde · "+line(item.old);
 $("archiveRestore").disabled=!item.live.updated_at||line(item.live)===line(item.old);
}
async function runArchive(action){
 const profile=window.SamaStaffSession?.getActiveProfile?.(),shop=currentBusinessId;
 const panel=$("archivePanel");
 if(!panel)return;
 if(!shop||profile?.role!=="owner"){closeArchive();return}
 const state=$("archiveState"),list=$("archiveList"),view=$("archiveView");
 const selected=archiveSelection;
 const ref=list.value;
 const item=selected?.products.get($("archiveProduct").value);
 if(action==="backup_restore"&&(!archiveCurrent(selected)||!item||selected.copy.id!==ref||$("archiveRestore").disabled||
   !confirm("Restaurer cette fiche dans "+currentBusinessName+" ?\n"+$("archivePreview").textContent)))return;
 const ctx={profile,shop,epoch:++archiveEpoch};
 const guard=()=>{if(!archiveCurrent(ctx))throw Error("Session modifiée.")};
 panel.hidden=false;archiveSelection=null;view.hidden=true;
 const buttons=[list,$("archiveRead"),$("archiveCreate"),$("archiveRestore"),$("backupRun")];
 buttons.forEach(b=>b.disabled=true);
 state.textContent="Vérification…";
 let restored=false;
 try{
  if(!(window.samaOnline?.()??navigator.onLine)||!window.SamaStaffSession.getSessionToken())throw Error("Rouvrez l’espace propriétaire avec Internet.");
  if(["backup_create","backup_restore"].includes(action)){
    await restorePending(shop,true);guard();
    const pending=(await all("sync_queue")).some(o=>o.business_id===shop);
    guard();
    if(pending||window.__samaSyncRunning)throw Error("Terminez la synchronisation de cette boutique avant de continuer.");
  }
  const data=await window.SamaGateway.call(action,{ref:ref||null,...(action==="backup_restore"?{product_id:item.live.id,version:item.live.updated_at}:{})});
  guard();
  if(data?.business_id!==shop)throw Error("Copie non vérifiée.");
  if(action==="backup_restore"){
   if(data.product?.id!==item.live.id)throw Error("Restauration non confirmée.");
   restored=true;
   if(!await syncProductsFromCloud())throw Error();
   guard();await render();guard();
   state.textContent="Fiche restaurée. Le stock actuel est conservé.";
  }else if(action==="backup_read"){
   if(!validShopArchive(data,shop,ref))throw Error("Copie incomplète ou incompatible.");
   const live=await window.SamaGateway.call("get_products");guard();
   const now=new Map(live.filter(p=>p.business_id===shop&&p.is_active).map(p=>[p.id,p]));
   const products=new Map(data.data.products.filter(p=>p.is_active&&now.has(p.id)).map(old=>[old.id,{old,live:now.get(old.id)}]));
   const select=$("archiveProduct");
   select.replaceChildren(new Option(products.size?"Choisir un produit":"Aucun produit actif commun",""));
   for(const [id,p] of products)select.add(new Option(p.live.name+" · "+id.slice(0,6),id));
   const n=data.counts;
   $("archiveSummary").textContent=n.products+" produits · "+n.sales+" ventes · "+n.expenses+" dépenses · "+n.cash_registers+" caisses · "+n.stock_purchases+" achats · "+n.daily_reports+" rapports journaliers";
   archiveSelection={...ctx,copy:data,products};view.hidden=false;
   state.textContent="Copie vérifiée. Aucune modification appliquée.";
  }else{
   if(!Array.isArray(data.history))throw Error("Historique indisponible.");
   list.replaceChildren();
   for(const row of data.history)list.add(new Option(new Date(row.saved_at).toLocaleString("fr-FR",{timeZone:"Africa/Dakar"})+" · "+(row.kind==="daily"?"Automatique":"Manuelle"),row.id));
   if(data.created)list.value=data.created;
   state.textContent=data.created?"Copie manuelle enregistrée.":list.value?"Choisissez une copie à vérifier.":"Aucune copie disponible.";
  }
 }catch(e){
   if(ctx.epoch===archiveEpoch)state.textContent=restored?"Fiche restaurée sur le serveur. Actualisez les produits.":e.message||"Vérification impossible.";
 }finally{
   if(ctx.epoch===archiveEpoch){
    buttons.forEach(b=>b.disabled=false);
    $("archiveRead").disabled=!list.value;
    archivePreview();
   }
 }
}
$("archiveList")?.addEventListener("change",()=>{archiveSelection=null;$("archiveView").hidden=true;$("archiveState").textContent=""});
$("archiveProduct")?.addEventListener("change",archivePreview);
for(const [id,action] of [["archiveCreate","backup_create"],["archiveRead","backup_read"],["archiveRestore","backup_restore"]])
 $(id)?.addEventListener("click",()=>runArchive(action));
$("archiveDownload")?.addEventListener("click",()=>{
 const c=archiveSelection;
 if(!archiveCurrent(c)||!confirm("Fichier non chiffré contenant les données commerciales et les coordonnées clients. Enregistrez-le dans un espace privé. Continuer ?"))return;
 const url=URL.createObjectURL(new Blob([JSON.stringify(c.copy)],{type:"application/json"}));
 const a=document.createElement("a");a.href=url;a.download="SAMA-"+c.copy.saved_at.slice(0,10)+"-"+c.copy.id.slice(0,8)+".json";
 a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
});

let backupEpoch=0;
function resetShopBackup(){
 closeArchive();
 ++backupEpoch;
 for(const id of ["backupShop","backupState","backupCount"])if($(id))$(id).textContent="";
 if($("backupRun"))$("backupRun").disabled=false;
 if($("backupReview"))$("backupReview").hidden=true;
}
async function checkShopBackup(run){
 const session=window.SamaStaffSession,owner=session?.getActiveProfile(),shop=currentBusinessId;
 if(!shop||owner?.role!=="owner"){resetShopBackup();return}
 const button=$("backupRun"),state=$("backupState"),count=$("backupCount"),review=$("backupReview");
 if(!button||button.disabled)return;
 const epoch=++backupEpoch,t=offlineCopy;
 const same=()=>epoch===backupEpoch&&shop===currentBusinessId&&owner===session.getActiveProfile();
 const guard=()=>{if(!same())throw Error()};
 const inspect=async()=>{
   guard();
   const queue=(await all("sync_queue")).filter(op=>op.business_id===shop);
   guard();
   const blocked=queue.filter(op=>op.status==="blocked").length;
   count.textContent=t("En attente","Pending","Ci xaar")+" · "+(queue.length-blocked)+"   /   "+t("À vérifier","Check","Seetal")+" · "+blocked;
   review.hidden=!queue.length;
   return queue.length;
 };
 $("backupShop").textContent=currentBusinessName;
 count.textContent="";review.hidden=true;button.disabled=run;
 state.textContent=t("Vérification…","Checking…","Seet…");
 const pending=t("Gardez cet appareil. Vérifiez les opérations restantes avec le profil d’origine.","Keep this device. Review remaining operations with the original profile.","Bul far dara. Seetal liggéey yi des ak profil bi leen def.");
 try{
   await restorePending(shop,true);
   const n=await inspect();
   if(!run){
     state.textContent=n?pending:t("Lancez la vérification avec Internet.","Connect to check your data.","Jokkoo ak internet ngir seet.");
     return;
   }
   if(!await verifyConnection()||!session.getSessionToken()){
     guard();state.textContent=t("Connectez-vous à Internet et rouvrez le profil propriétaire avec le PIN.","Go online and reopen the owner profile with your PIN.","Jokkoo ak internet te ubbiwaat pàccu boroom bitig bi ak PIN.");return;
   }
   guard();
   state.textContent=t("Synchronisation… Gardez cet écran ouvert.","Syncing… Keep this screen open.","Jokkoo… Bul tëj xët wi.");
   await syncPendingOperations(true);
   if(await inspect()){state.textContent=pending;return}
   const marker=async()=>(await getLocalRecord("app_context","write:"+shop))?.version;
   const start=await marker();
   for(const task of [syncProductsFromCloud,syncSalesFromCloud,syncExpensesFromCloud]){
     guard();
     if(!await task())throw Error();
   }
   guard();
   const book=await window.samaOwnerBookSync(shop,owner);
   guard();
   await render();
   if(await inspect()){state.textContent=pending;return}
   if(!book||start!==await marker()||!samaOnline())throw Error();
   guard();
   state.textContent=t("Produits, ventes, dépenses et crédits synchronisés","Products, sales, expenses and credits synced","Yëf yi, jaay yi, génne yi ak bor yi jokkoo nañu")+" · "+new Date().toLocaleTimeString("fr-FR",{timeZone:"Africa/Dakar"});
 }catch{
   if(same())state.textContent=t("Vérification incomplète. Gardez les données sur cet appareil et réessayez.","Check incomplete. Keep your data on this device and retry.","Seet bi matul. Bul far dara ci jumtukaay bii. Jéemaat.");
 }finally{
   if(epoch===backupEpoch){if(same())button.disabled=false;else resetShopBackup()}
 }
}
$("backupRun")?.addEventListener("click",()=>checkShopBackup(true));
$("backupReview")?.addEventListener("click",()=>{
 if(window.SamaStaffSession?.getActiveProfile()?.role==="owner")void showSyncRecovery();
});
window.addEventListener("sama:profile-changed",resetShopBackup);
$("language")?.addEventListener("change",()=>{
 if($("backupRun")?.closest(".settings-panel")?.classList.contains("active"))void checkShopBackup(false);
});

function setupSettingsNavigation() {
  document.querySelectorAll("[data-settings-panel]").forEach((button) => {
    button.addEventListener("click", () => {
      const name = button.dataset.settingsPanel;
      document.querySelectorAll("[data-settings-panel]").forEach((item) =>
        item.classList.toggle("active", item === button)
      );
      document.querySelectorAll("[data-settings-content]").forEach((panel) => {
        const active = panel.dataset.settingsContent === name;
        panel.hidden = !active;
        panel.classList.toggle("active", active);
      });
      closeArchive();
      if (name === "backup") {
        void checkShopBackup(false);
        void runArchive("backup_list");
      }
      if (name === "business") loadBusinessSettings();
      if (name === "team") loadStaffSettings();
      if (name === "security") loadSecuritySettings();
      if (name === "reports") loadReportSettings();
      if (name === "weekly") window.SamaFeatures?.loadWeeklyRecipientsSettings?.();
    });
  });
}

async function loadSecuritySettings() {
  const profile = window.SamaStaffSession?.getActiveProfile?.();
  const forms = ["securityPasswordForm", "securityOwnerPinForm"];
  const pinList = $("securityStaffPinList");
  if (!profile || profile.role !== "owner") {
    forms.forEach(id => { if ($(id)) $(id).hidden = true; });
    if (pinList) pinList.textContent = "Seul le propriétaire peut gérer les PIN des collaborateurs.";
    setMessage("securityPasswordMessage", "Seul le propriétaire peut gérer ces paramètres.", true);
    return;
  }
  forms.forEach(id => { if ($(id)) $(id).hidden = false; });
  setMessage("securityPasswordMessage", "");
  setMessage("securityOwnerPinMessage", "");
  setMessage("securityDevicesMessage","");
  loadSecurityDevices();
  if (!pinList) return;
  pinList.textContent = "Chargement des collaborateurs…";
  try {
    const response = await window.SamaStaff.listStaff();
    if(profile!==window.SamaStaffSession?.getActiveProfile?.())return;
    const profiles = Array.isArray(response) ? response : response?.staff || response?.data?.staff || [];
    const valid = profiles.filter(item => ["manager", "cashier", "viewer"].includes(item.role));
    const labels = { manager: "Manager", cashier: "Caissier", viewer: "Consultation" };
    pinList.innerHTML = valid.length ? valid.map(item =>
      '<div class="security-staff-pin-row" data-security-staff="' + escapeSettingsText(item.id) + '">' +
      '<div class="security-staff-pin-person"><strong>' + escapeSettingsText(item.full_name || "Collaborateur") + '</strong><span>' + labels[item.role] + (item.without_pin ? " · Sans PIN" : "") + ' · ' + (item.is_active === false ? "Désactivé" : "Actif") + '</span></div>' +
      '<div class="security-staff-pin-action"><input type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" autocomplete="new-password" data-security-staff-pin placeholder="Nouveau PIN (4 chiffres)" aria-label="Nouveau PIN">' +
      '<button type="button" class="secondary-button" data-security-staff-pin-save>Enregistrer le PIN</button></div></div>'
    ).join("") : '<p class="muted">Aucun collaborateur enregistré.</p>';

    // Attacher directement l'action à chaque bouton nouvellement affiché.
    pinList.querySelectorAll("[data-security-staff-pin-save]").forEach(button => {
      button.addEventListener("click", () => saveSecurityStaffPin(button));
    });
  } catch (error) {
    pinList.textContent = error.message || "Impossible de charger les collaborateurs.";
  }
}

 
let deviceListEpoch=0;
async function loadSecurityDevices(){
 const list=$("securityDevicesList"),session=window.SamaStaffSession,owner=session?.getActiveProfile(),shop=currentBusinessId;
 const epoch=++deviceListEpoch,t=offlineCopy;
 if(!list||!shop||owner?.role!=="owner")return;
 const valid=()=>epoch===deviceListEpoch&&shop===currentBusinessId&&owner===session.getActiveProfile();
 const message=(text,bad=false)=>setMessage("securityDevicesMessage",text,bad);
 list.textContent=t("Chargement des appareils…","Loading devices…","Ñu ngi seet jumtukaay yi…");
 try{
  const response=await window.SamaStaff.listDevices();
  if(!valid())return;
  if(!Array.isArray(response?.devices))throw Error();
  const current=response.current_device_id;
  const devices=response.devices.slice().sort((a,b)=>Number(b.device_id===current)-Number(a.device_id===current)||Number(!!a.revoked_at)-Number(!!b.revoked_at));
  list.replaceChildren();
  if(!devices.length)list.textContent=t("Aucun appareil enregistré.","No registered devices.","Amul jumtukaay buñu bind.");
  const add=(el,tag,cls,value)=>{
    const child=document.createElement(tag);child.className=cls;child.textContent=value;
    child.setAttribute("data-sama-user-text","");el.append(child);return child;
  };
  for(const d of devices){
   const here=d.device_id===current,blocked=!!d.revoked_at;
   const row=add(list,"div","security-device-row","");
   const info=add(row,"div","security-device-info","");
   const label=(d.device_name||t("Appareil","Device","Jumtukaay"))+" · "+d.device_id.slice(-6).toUpperCase();
   add(info,"strong","",label);
   add(info,"span",here?"security-device-current":"",here?t("Cet appareil","This device","Jumtukaay bii"):blocked?t("🔒 Bloqué","🔒 Blocked","🔒 Tëj na"):t("Autorisé","Allowed","Saaf na"));
   const stamp=new Date(blocked?d.revoked_at:d.last_seen_at);
   if(Number.isFinite(stamp.getTime()))add(info,"span","",(blocked?t("Bloqué le ","Blocked on ","Tëj na "):t("Dernier accès ","Last access ","Dugg bu mujj "))+stamp.toLocaleString(document.documentElement.lang==="en"?"en-GB":"fr-FR",{dateStyle:"short",timeStyle:"short",timeZone:"Africa/Dakar"})+" · Dakar");
   if(here||!current)continue;
   const button=add(row,"button","secondary-button",blocked?t("Autoriser","Allow","May mu dugg"):t("Bloquer","Block","Tëj"));
   button.type="button";button.style.minHeight="48px";
   button.onclick=async()=>{
    if(!valid()||button.disabled)return;
    const question=blocked?t("Autoriser à nouveau cet appareil ? Il faudra se reconnecter avec le PIN.","Allow this device again? PIN sign-in is required.","May ko mu duggaat ak PIN?"):t("Bloquer tous les profils sur cet appareil pour cette boutique ?","Block all profiles on this device for this shop?","Tëj profil yépp ci jumtukaay bii ngir bitig bii?");
    if(!window.confirm(label+"\n"+question)||!valid())return;
    button.disabled=true;
    try{
     const result=await window.SamaStaff.changeDevice(d.device_id,blocked);
     if(!valid())return;
     if(!result?.success)throw Error();
     message(blocked?t("Appareil autorisé. Une connexion avec le PIN est nécessaire.","Device allowed. Sign in with the PIN.","Duggaat ak PIN bi."):t("Appareil bloqué. Les sessions serveur sont fermées.","Device blocked. Server sessions closed.","Tëj nañu jumtukaay bi."));
     await loadSecurityDevices();
    }catch{if(valid()){button.disabled=false;message(t("Modification non confirmée. Actualisez la liste.","Change not confirmed. Refresh the list.","Yeesalal lim bi."),true)}}
   };
  }
 }catch{if(valid())list.textContent=t("Liste indisponible. Vérifiez Internet et rouvrez le profil propriétaire.","Check your connection and reopen the owner profile.","Seetal internet te ubbiwaat pàccu boroom bitig bi.")}
}
$("refreshDevices")?.addEventListener("click",()=>loadSecurityDevices());
$("language")?.addEventListener("change",()=>{
 if($("securityDevicesList")?.closest(".settings-panel")?.classList.contains("active"))void loadSecurityDevices();
});
window.addEventListener("sama:profile-changed",()=>{
 ++deviceListEpoch;
 $("securityDevicesList")?.replaceChildren();
 if($("securityDevicesMessage"))$("securityDevicesMessage").textContent="";
});

// Never clear queued business operations when disabling local PIN access.
function eraseDeviceGrants(database,user,shop,device){
 const prefix=["pin102",user,shop,device,""].join(":");
 return new Promise((resolve,reject)=>{
   const tx=database.transaction("app_context","readwrite");
   tx.oncomplete=()=>resolve();
   tx.onabort=()=>reject(tx.error);
   tx.objectStore("app_context").delete(IDBKeyRange.bound(prefix,prefix+"\uffff"));
 });
}
let checkingDevice=false;
async function checkRemoteDevice(){
 const session=window.SamaStaffSession,user=currentUser?.id,shop=currentBusinessId;
 if(checkingDevice||!session||!user||!shop||!db||!navigator.onLine||document.hidden)return;
 const device=session.getDeviceId();
 const same=()=>user===currentUser?.id&&shop===currentBusinessId&&device===session.getDeviceId();
 checkingDevice=true;
 try{
   const result=await window.SamaStaff.deviceStatus(device);
   if(!same()||!result?.success||result.blocked!==true)return;
   const open=!!session.getActiveProfile()||!!session.getSessionToken?.();
   if(open)session.logoutProfile();
   try{await eraseDeviceGrants(db,user,shop,device)}
   finally{
    if(same()&&!session.getActiveProfile()){
     if(open)await showProfileSelection();
     if(same())setMessage("profileSelectionMessage",offlineCopy("Appareil bloqué. Contactez le propriétaire.","Device blocked. Contact the owner.","Jumtukaay bi tëj na. Waxal ak boroom bitig bi."),true);
    }
   }
 }catch{/* Unreachable is not evidence of a block. */}
 finally{checkingDevice=false}
}
window.addEventListener("online",checkRemoteDevice);
window.addEventListener("sama:reconnected",checkRemoteDevice);
window.addEventListener("sama:profile-changed",checkRemoteDevice);
document.addEventListener("visibilitychange",checkRemoteDevice);
setInterval(()=>{if(window.SamaStaffSession?.getActiveProfile?.())void checkRemoteDevice()},90000);

async function saveSecurityPassword(event) {
  event.preventDefault();
  const profile = window.SamaStaffSession?.getActiveProfile?.();
  if (!profile || profile.role !== "owner") {
    setMessage("securityPasswordMessage", "Accès réservé au propriétaire.", true);
    return;
  }
  const currentPassword = $("securityCurrentPassword")?.value || "";
  const newPassword = $("securityNewPassword")?.value || "";
  const confirmation = $("securityConfirmPassword")?.value || "";
  if (newPassword.length < 8) {
    setMessage("securityPasswordMessage", "Le nouveau mot de passe doit contenir au moins 8 caractères.", true);
    return;
  }
  if (newPassword !== confirmation) {
    setMessage("securityPasswordMessage", "Les deux nouveaux mots de passe ne correspondent pas.", true);
    return;
  }
  const button = $("securityPasswordButton");
  if (button) button.disabled = true;
  try {
    let email = currentUser?.email || "";
    if (!email) {
      const { data, error } = await supabaseClient.auth.getUser();
      if (error) throw error;
      email = data?.user?.email || "";
    }
    if (!email) throw new Error("Adresse e-mail du compte introuvable.");
    const { error: loginError } = await supabaseClient.auth.signInWithPassword({
      email, password: currentPassword
    });
    if (loginError) throw new Error("Le mot de passe actuel est incorrect.");
    const { error: updateError } = await supabaseClient.auth.updateUser({ password: newPassword });
    if (updateError) throw updateError;
    $("securityPasswordForm")?.reset();
    setMessage("securityPasswordMessage", "Mot de passe du compte modifié avec succès.");
  } catch (error) {
    setMessage("securityPasswordMessage", error.message || "Modification du mot de passe impossible.", true);
  } finally {
    if (button) button.disabled = false;
  }
}

async function saveSecurityOwnerPin(event) {
  event.preventDefault();
  const profile = window.SamaStaffSession?.getActiveProfile?.();
  if (!profile || profile.role !== "owner") {
    setMessage("securityOwnerPinMessage", "Accès réservé au propriétaire.", true);
    return;
  }
  const currentPin = $("securityCurrentPin")?.value || "";
  const newPin = $("securityNewPin")?.value || "";
  const confirmation = $("securityConfirmPin")?.value || "";
  if (!/^\d{4}$/.test(currentPin) || !/^\d{4}$/.test(newPin)) {
    setMessage("securityOwnerPinMessage", "Chaque code PIN doit contenir exactement 4 chiffres.", true);
    return;
  }
  if (newPin !== confirmation) {
    setMessage("securityOwnerPinMessage", "Les deux nouveaux PIN ne correspondent pas.", true);
    return;
  }
  if (newPin === currentPin) {
    setMessage("securityOwnerPinMessage", "Choisis un PIN différent de l'ancien.", true);
    return;
  }
  const button = $("securityOwnerPinButton");
  if (button) button.disabled = true;
  try {
    await window.SamaStaff.changeOwnerPin(currentPin, newPin);
    $("securityOwnerPinForm")?.reset();
    if(profile!==window.SamaStaffSession.getActiveProfile())return;
    await logout();
    setMessage("profileSelectionMessage", "PIN modifié. Rouvre ton espace propriétaire avec le nouveau PIN.");
  } catch (error) {
    setMessage("securityOwnerPinMessage", error.message || "Modification du PIN impossible.", true);
  } finally {
    if (button) button.disabled = false;
  }
}

async function saveSecurityStaffPin(button) {
  const row = button.closest("[data-security-staff]");
  const profile = window.SamaStaffSession?.getActiveProfile?.();
  if (!row || !profile || profile.role !== "owner") {
    setMessage("securityStaffPinMessage", "Seul le propriétaire peut modifier ces PIN.", true);
    return;
  }

  const input = row.querySelector("[data-security-staff-pin]");
  const pin = String(input?.value ?? "").trim();
  const validPin = pin.length === 4 && Array.from(pin).every(char => {
    const code = char.charCodeAt(0);
    return code >= 48 && code <= 57;
  });
  if (!validPin) {
    setMessage("securityStaffPinMessage", "Le PIN saisi contient " + pin.length + " caractère(s). Saisis 4 chiffres de 0 à 9.", true);
    input?.focus();
    return;
  }

  button.disabled = true;
  setMessage("securityStaffPinMessage", "Enregistrement du nouveau PIN…");
  try {
    const result = await window.SamaStaff.changeStaffPin(row.dataset.securityStaff, pin);
    if (result?.success !== true) {
      throw new Error(result?.error || "Le serveur n'a pas confirmé la modification du PIN.");
    }
    input.value = "";
    await loadSecuritySettings();
    setMessage("securityStaffPinMessage", "PIN du collaborateur modifié avec succès. Le nouveau code est enregistré.");
  } catch (error) {
    console.error("Modification du PIN collaborateur :", error);
    setMessage("securityStaffPinMessage", error.message || "Modification du PIN impossible.", true);
  } finally {
    button.disabled = false;
  }
}

function setupSecuritySettings() {
  $("securityPasswordForm")?.addEventListener("submit", saveSecurityPassword);
  $("securityOwnerPinForm")?.addEventListener("submit", saveSecurityOwnerPin);
}

function getEffectiveSubscriptionPlan() {
  const sub = currentSubscription;
  if (!sub) return "starter";
  const now = Date.now();
  const start = sub.promo_started_at ? new Date(sub.promo_started_at).getTime() : 0;
  const end = sub.promo_ends_at ? new Date(sub.promo_ends_at).getTime() : 0;
  const promoActive = Boolean(sub.promo_plan && start && end && now >= start && now < end);
  return String(promoActive ? sub.promo_plan : sub.plan || "starter").toLowerCase();
}

function isStarterSubscription() {
  return getEffectiveSubscriptionPlan() === "starter";
}

function updateStaffRoleAvailability() {
  const select = $("staffRole");
  if (!select) return;
  const starter = isStarterSubscription();
  Array.from(select.options).forEach(option => {
    if (option.value === "cashier" || option.value === "viewer") {
      option.disabled = starter;
      option.hidden = starter;
    }
  });
  if (starter && select.value !== "manager") select.value = "manager";
}

function updateStaffPinVisibility() {
  updateStaffRoleAvailability();
  const role = $("staffRole")?.value;
  const fields = $("staffPinFields");
  const pin = $("staffPin");
  const direct = $("staffDirect")?.checked === true;
  if (fields) fields.hidden = direct;
  if ($("staffDirectWarning")) $("staffDirectWarning").hidden = !direct;
  if (pin) {
    pin.required = !direct;
    pin.disabled = direct;
    if (direct) pin.value = "";
  }
}

let journalEpoch=0;
function journalAllowed(){
 return window.SamaStaffSession?.getActiveProfile?.()?.role==="owner" &&
  ["business","premium"].includes(getEffectiveSubscriptionPlan()) && subscriptionAllowsNewWrites(currentSubscription);
}
function resetJournal(){
 journalEpoch++;
 $("journalBody")?.replaceChildren();
 if($("teamJournal"))$("teamJournal").hidden=true;
}
function openJournal(profiles,shop,owner,from,to){
 if(!journalAllowed()||shop!==currentBusinessId||owner!==window.SamaStaffSession.getActiveProfile())return;
 const root=$("journalBody"),t=offlineCopy,epoch=++journalEpoch;
 const valid=()=>epoch===journalEpoch&&shop===currentBusinessId&&owner===window.SamaStaffSession.getActiveProfile()&&journalAllowed();
 const make=(parent,tag,text="")=>{
   const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;
 };
 const labels={
   sale:"🛒 "+t("Vente","Sale","Jaay"),expense:"💸 "+t("Dépense","Expense","Génne"),
   return:"↩️ "+t("Retour","Return","Delloo"),open:"🔓 "+t("Ouverture de caisse","Register opened","Ubbi kees"),
   close:"🔒 "+t("Clôture de caisse","Register closed","Tëj kees"),
   create:"📦 "+t("Produit ajouté","Product added","Yëf bu bees"),
   edit:"✏️ "+t("Produit modifié","Product edited","Soppi yëf"),
   archive:"📥 "+t("Produit retiré","Product archived","Dindi yëf")
 };
 const none=t("Non attribué","Unassigned","Kenn féñul");
 const noStaff=t("Propriétaire ou non attribué","Owner or unassigned","Boroom bitig walla kenn féñul");
 root.replaceChildren();$("teamJournal").hidden=false;
 make(root,"small",t("Produits · heure de confirmation par le serveur.","Products · time confirmed by the server.","Yëf yi · waxtu wi serveur bi feddali."));
 const filters=make(root,"div");
 filters.style.cssText="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:8px;margin:10px 0";
 function select(title,pairs){
   const el=make(filters,"select");el.setAttribute("aria-label",title);
   el.style.cssText="width:100%;min-width:0;min-height:46px;font-size:16px";
   for(const [value,name] of pairs)make(el,"option",name).value=value;
   el.onchange=()=>load(null,[]);return el;
 }
 const allKinds=t("Toutes les actions","All actions","Jëf yépp");
 const kind=select(allKinds,[["all",allKinds],...["sale","expense","return","open","close"].map(k=>[k,labels[k]]),["product","📦 "+t("Produits","Products","Yëf yi")]]);
 const everyone=t("Tous les profils","All profiles","Profil yépp");
 const person=select(everyone,[["all",everyone],["none",noStaff],...profiles.filter(p=>p.id).map(p=>[p.id,p.full_name||none])]);
 const note=make(root,"p");note.setAttribute("role","status");
 const feed=make(root,"div"),pager=make(root,"div");
 pager.style.cssText="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0";
 function button(label,handler){
   const b=make(pager,"button",label);b.type="button";b.className="secondary-button";
   b.style.cssText="min-height:46px;flex:1";b.onclick=handler;
 }
 const date=new Intl.DateTimeFormat($("language").value==="en"?"en-GB":"fr-FR",{timeZone:"Africa/Dakar",dateStyle:"short",timeStyle:"medium",hourCycle:"h23"});
 function line(e){
   const card=make(feed,"article");card.style.cssText="background:#fff;border:1px solid #d5e5dd;border-radius:14px;padding:12px;margin-top:8px;overflow-wrap:anywhere;display:grid;gap:5px;color:#123c32";
   const who=e.person||(e.staff_id?none:e.details?t("Propriétaire","Owner","Boroom bitig"):noStaff);
   make(card,"strong",labels[e.kind]+" · "+who);
   make(card,"small",date.format(new Date(e.event_at))+" · Dakar");
   if(e.label)make(card,"div",String(e.label));
   if(e.items)make(card,"div",e.items);
   const d=e.details;
   if(e.amount!=null){
     const was=d?.price!=null&&d.price!==e.amount?formatMoney(d.price)+" → ":"";
     make(card,"strong",(d?t("Prix","Price","Njëg")+" · ":"")+was+formatMoney(e.amount));
   }
   if(d?.stock!=null)make(card,"div","Stock · "+(d.before!=null&&d.before!==d.stock?d.before+" → ":"")+d.stock);
 }
 let seq=0;
 async function load(cursor,history){
   if(!valid())return;
   const turn=++seq;
   feed.replaceChildren();pager.replaceChildren();note.textContent=t("Chargement…","Loading…","Xaaral…");
   try{
     const data=await window.SamaGateway.call("get_team_activity",{journal:true,kind:kind.value,actor:person.value,from,to,cursor});
     if(!valid()||seq!==turn)return;
     if(!Array.isArray(data?.events))throw Error();
     const events=data.events;
     note.textContent=events.length?t("Page","Page","Xët")+" "+(history.length+1):t("Aucune opération pour ce choix.","No matching activity.","Amul jëf bu méngoo.");
     for(const e of events)line(e);
     if(history.length)button(t("‹ Retour","‹ Back","‹ Dellu"),()=>load(history.at(-1),history.slice(0,-1)));
     if(data.more&&events.length){
       const {id,event_at,kind}=events.at(-1);
       button(t("Suite ›","Next ›","Li ci topp ›"),()=>load({id,event_at,kind},[...history,cursor]));
     }
     if(turn>1&&root.getBoundingClientRect().top<0)root.scrollIntoView({block:"start"});
   }catch{
     if(!valid()||seq!==turn)return;
     feed.replaceChildren();pager.replaceChildren();
     note.textContent=t("Journal indisponible.","Activity log unavailable.","Jaar-jaar bi jotul.");
     button(t("Réessayer","Retry","Jéemaat"),()=>load(cursor,history));
   }
 }
 void load(null,[]);
}

let teamActivityRequest=0;
function clearTeamActivity(){
  teamActivityRequest++;
  resetJournal();
  if($("businessTeamActivity")) $("businessTeamActivity").hidden=true;
  for(const id of ["teamActivitySummary","teamActivityList","teamActivityStatus"]) if($(id)) $(id).textContent="";
}
async function loadTeamActivity(){
  const section=$("businessTeamActivity");
  if(!section)return;
  if(window.SamaStaffSession?.getActiveProfile?.()?.role!=="owner" || !["business","premium"].includes(getEffectiveSubscriptionPlan()) || !subscriptionAllowsNewWrites(currentSubscription,Date.now())){clearTeamActivity();return;}
  section.hidden=false;
  resetJournal();
  const request=++teamActivityRequest,businessId=currentBusinessId,actor=window.SamaStaffSession.getActiveProfile();
  const summary=$("teamActivitySummary"),list=$("teamActivityList"),status=$("teamActivityStatus");
  summary.textContent="";list.textContent="";status.textContent="Chargement de l’activité…";
  if(!(window.samaOnline?.()??navigator.onLine)){status.textContent="Connectez-vous à Internet pour consulter l’activité de l’équipe.";return;}
  try{
    const count=[1,7,30].includes(Number($("teamActivityPeriod")?.value))?Number($("teamActivityPeriod").value):1;
    const start=new Date(getDakarDateKey()+"T00:00:00Z");start.setUTCDate(start.getUTCDate()-count+1);
    const end=new Date(getDakarDateKey()+"T00:00:00Z");end.setUTCDate(end.getUTCDate()+1);
    const data=await window.SamaGateway.call("get_team_activity",{from:start.toISOString(),to:end.toISOString()});
    if(request!==teamActivityRequest||businessId!==currentBusinessId||actor!==window.SamaStaffSession?.getActiveProfile?.()||!journalAllowed())return;
    const rows=Array.isArray(data)?data:[];
    openJournal(rows,businessId,actor,start.toISOString(),end.toISOString());
    const sum=k=>rows.reduce((a,r)=>a+Number(r[k]||0),0);
    const metrics=[["Ventes confirmées",sum("sales_count")],["Chiffre d'affaires brut",formatMoney(sum("sales_total"))],["Dépenses",formatMoney(sum("expenses_total"))],["Retours et remboursements",formatMoney(sum("returns_total"))]];
    summary.innerHTML=metrics.map(([label,value])=>'<div><small>'+escapeHTML(label)+'</small><strong>'+escapeHTML(value)+'</strong></div>').join("");
    const labels={manager:"Gestionnaire",cashier:"Caissier",viewer:"Consultation",owner:offlineCopy("Propriétaire ou non attribué","Owner or unassigned","Boroom bitig walla kenn féñul")};
    list.innerHTML=rows.map(r=>{
      const fields=[["Nombre de ventes",r.sales_count],["Total des ventes",formatMoney(r.sales_total)],["Dépenses",formatMoney(r.expenses_total)],["Retours et remboursements",formatMoney(r.returns_total)],["Ouvertures de caisse",r.opened_count],["Clôtures de caisse",r.closed_count]];
      return '<article class="team-activity-card"><div class="team-activity-person"><div class="team-activity-avatar" aria-hidden="true">'+escapeHTML((r.full_name||"SB").slice(0,2).toUpperCase())+'</div><div><strong data-sama-user-text>'+escapeHTML(r.full_name||labels.owner)+'</strong><small>'+escapeHTML(labels[r.role]||r.role)+'</small></div><span class="team-activity-state" data-active="'+String(r.is_active!==false)+'">'+(r.is_active===false?"Désactivé":"Actif")+'</span></div><div class="team-activity-fields">'+fields.map(([label,value])=>'<div><small>'+escapeHTML(label)+'</small><strong>'+escapeHTML(value??0)+'</strong></div>').join("")+'</div><small class="muted"><span>Dernière activité</span> : '+escapeHTML(r.last_seen_at?new Date(r.last_seen_at).toLocaleString($("language")?.value==="en"?"en-GB":"fr-FR",{timeZone:"Africa/Dakar"}):"—")+'</small></article>';
    }).join("");
    status.textContent="";
  }catch(error){if(request===teamActivityRequest&&businessId===currentBusinessId)status.textContent=error.message||"Activité de l’équipe indisponible.";}
}
async function loadStaffSettings(networkSaved=false) {
  window.dispatchEvent(new CustomEvent("sama:team-open",{detail:{networkSaved:networkSaved===true}}));
  const list = $("staffSettingsList");
  if (!list) return;
  const profile = window.SamaStaffSession?.getActiveProfile?.();
  if (!profile || profile.role !== "owner") {
    list.textContent = "Seul le propriétaire peut gérer les profils.";
    clearTeamActivity();
    return;
  }
  list.textContent = "Chargement des profils…";
  loadTeamActivity();
  try {
    const response = await window.SamaStaff.listStaff();
    if(profile!==window.SamaStaffSession?.getActiveProfile?.())return;
    const profiles = Array.isArray(response) ? response :
      response?.staff || response?.data?.staff || [];
    const validProfiles = profiles.filter(item =>
      ["manager", "cashier", "viewer"].includes(item.role)
    );
    const labels = {manager:"Gestionnaire", cashier:"Caissier", viewer:"Consultation"};
    const active = validProfiles.filter(p=>p.is_active !== false).length;
    list.innerHTML = validProfiles.length ? 
      '<div class="teamTotals"><span>Actifs <b>'+active+'</b></span><span>Désactivés <b>'+(validProfiles.length-active)+'</b></span></div>' +
      validProfiles.map(item =>
      '<details class="teamCard" data-staff-row="'+escapeSettingsText(item.id)+'"><summary>'+
      '<span class="teamName"><strong>'+escapeSettingsText(item.full_name || "Sans nom")+'</strong><small>'+labels[item.role]+'</small></span>'+
      '<span class="staff-status" data-active="' + String(item.is_active !== false) + '">' + (item.is_active === false ? "Désactivé" : "Actif") + '</span>' +
      '<span class="teamManage">Gérer</span></summary><div class="teamEdit">'+
      '<label>Nom complet<input type="text" maxlength="100" data-staff-name value="' + escapeSettingsText(item.full_name || "") + '"></label>' +
      '<label>Rôle<select data-staff-role>' +
      '<option value="manager"' + (item.role === "manager" ? " selected" : "") + '>Gestionnaire</option>' +
      (isStarterSubscription()
        ? (item.role === "manager" ? "" : '<option value="' + escapeSettingsText(item.role) + '" selected disabled>' + (item.role === "cashier" ? "Caissier — indisponible en Starter" : "Consultation — indisponible en Starter") + '</option>')
        : '<option value="cashier"' + (item.role === "cashier" ? " selected" : "") + '>Caissier</option>' +
          '<option value="viewer"' + (item.role === "viewer" ? " selected" : "") + '>Consultation</option>') +
      '</select></label>' +
      '<button type="button" class="secondary-button" data-staff-update>Enregistrer les modifications</button>' +
      '<button type="button" class="secondary-button" data-staff-toggle' +
        (isStarterSubscription() && item.role !== "manager" && item.is_active === false ? ' disabled title="Disponible à partir du forfait Business"' : '') + '>' +
        (isStarterSubscription() && item.role !== "manager" && item.is_active === false ? "Indisponible en Starter" : (item.is_active === false ? "Réactiver" : "Désactiver")) + '</button>' +
      '<button type="button" class="teamRemove" data-remove>Supprimer de l’équipe</button></div></details>'
    ).join("") : '<p class="muted">Aucun collaborateur enregistré pour le moment.</p>';
  } catch (error) {
    list.textContent = error.message || "Impossible de charger les profils.";
  }
}

function escapeSettingsText(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#039;"
  })[char]);
}

function setupTeamSettings() {
  setupBusinessAnalytics();
  setupAdvancedInventory();
  setupPurchases();
  setupPos();
  setupSupplierDebts();
  setupInventoryReports();
  $("teamActivityPeriod")?.addEventListener("change",loadTeamActivity);
  $("teamActivityRefresh")?.addEventListener("click",loadTeamActivity);
  $("language")?.addEventListener("change",()=>{
    if($("businessTeamActivity")&&!$("businessTeamActivity").hidden)void loadTeamActivity();
  });
  window.addEventListener("sama:profile-changed",clearTeamActivity);
  $("staffDirect")?.addEventListener("change", updateStaffPinVisibility);
  $("staffRole")?.addEventListener("change", updateStaffPinVisibility);
  updateStaffPinVisibility();

  $("staffSettingsList")?.addEventListener("click", async (event) => {
    const row = event.target.closest("[data-staff-row]");
    if (!row) return;
    const staffId = row.dataset.staffRow;
    const updateButton = event.target.closest("[data-staff-update]");
    const toggleButton = event.target.closest("[data-staff-toggle]");

    if (event.target.closest("[data-remove]")) {
      if (window.SamaStaffSession?.getActiveProfile?.()?.role !== "owner") return;
      const dialog = $("teamConfirm");
      dialog.querySelector("strong").textContent = row.querySelector(".teamName strong").textContent;
      dialog.querySelector("form").reset();
      dialog.querySelector("[role=alert]").textContent = "";
      const business = currentBusinessId;
      const form = dialog.querySelector("form");
      form.onsubmit = async e => {
        e.preventDefault();
        if (business !== currentBusinessId || window.SamaStaffSession?.getActiveProfile?.()?.role !== "owner") return dialog.close();
        const btn = form.querySelector("[type=submit]");
        btn.disabled = true;
        dialog.oncancel = e=>e.preventDefault();
        form.querySelector("[type=button]").disabled = true;
        try {
          await window.SamaStaff.removeMember(staffId, form.elements.pin.value);
          dialog.close();
          if (business !== currentBusinessId) return;
          const cleanup = await Promise.allSettled([
            deleteLocal("staff_profiles",staffId), window.SamaStaffSession.clearRemoved(staffId)
          ]);
          setMessage("staffSettingsMessage",cleanup.some(r=>r.status==="rejected") ?
            "Profil retiré. Actualisez les profils avant de travailler hors ligne." : "Collaborateur retiré de l’équipe.");
          await loadStaffSettings();
        } catch(err) {
          dialog.querySelector("[role=alert]").textContent = err.message;
        } finally {
          form.reset();
          btn.disabled = false;
          form.querySelector("[type=button]").disabled = false;
          dialog.oncancel = null;
        }
      };
      form.querySelector("[type=button]").onclick = ()=>dialog.close();
      dialog.onclose = ()=>form.reset();
      dialog.showModal();
      return;
    }
    if (updateButton || toggleButton) {
      const profile = window.SamaStaffSession?.getActiveProfile?.();
      if (!profile || profile.role !== "owner") {
        setMessage("staffSettingsMessage", "Seul le propriétaire peut modifier les profils.", true);
        return;
      }
      const changes = {};
      if (updateButton) {
        const full_name = row.querySelector("[data-staff-name]")?.value.trim();
        const role = row.querySelector("[data-staff-role]")?.value;
        if (!full_name || !["manager", "cashier", "viewer"].includes(role)) {
          setMessage("staffSettingsMessage", "Vérifie le nom et le rôle du collaborateur.", true);
          return;
        }
        changes.full_name = full_name;
        changes.role = role;
      } else {
        changes.is_active = row.querySelector(".staff-status")?.dataset.active === "false";
      }
      const actionButton = updateButton || toggleButton;
      actionButton.disabled = true;
      try {
        await window.SamaStaff.updateStaff(staffId, changes);
        setMessage("staffSettingsMessage", updateButton ? "Profil modifié avec succès." : (changes.is_active ? "Collaborateur réactivé." : "Collaborateur désactivé."));
        await loadStaffSettings();
      } catch (error) {
        setMessage("staffSettingsMessage", error.message || "Modification du profil impossible.", true);
      } finally {
        actionButton.disabled = false;
      }
      return;
    }

    // Les PIN sont gérés dans Paramètres > Sécurité.
    return;
  });

  $("staffCreateForm")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const profile = window.SamaStaffSession?.getActiveProfile?.();
    if (!profile || profile.role !== "owner") {
      setMessage("staffSettingsMessage", "Seul le propriétaire peut créer des profils.", true);
      return;
    }
    const name = $("staffFullName")?.value.trim();
    const role = $("staffRole")?.value;
    const pin = $("staffPin")?.value || "";
    if (!name || !["manager", "cashier", "viewer"].includes(role)) return;
    const direct = $("staffDirect")?.checked === true;
    if (!direct && !/^\d{4}$/.test(pin)) {
      setMessage("staffSettingsMessage", "Saisis un PIN de 4 chiffres.", true);
      return;
    }
    const button = $("staffCreateButton");
    if (button) button.disabled = true;
    try {
      await window.SamaStaff.createStaff(name, role, pin, direct);
      $("staffCreateForm").reset();
      updateStaffPinVisibility();
      setMessage("staffSettingsMessage", "Profil créé avec succès.");
      await loadStaffSettings();
    } catch (error) {
      setMessage("staffSettingsMessage", error.message || "Création du profil impossible.", true);
    } finally {
      if (button) button.disabled = false;
    }
  });
}

// Keep the dormant controls available for a future rollout. Manual sharing is independent.
const rdWhatsAppEnabled=true;
function setupReportSettings() {
  $("rdRefresh").onclick=()=> $("rdFields").disabled?loadReportSettings():rdRun(async()=>"Historique actualisé.",true);
  if(rdWhatsAppEnabled){
  for(const slot of document.querySelectorAll("template[data-rd-whatsapp]"))slot.replaceWith(slot.content);
  $("rdRequest").onclick=()=>rdVerify(true);
  $("rdConfirm").onclick=()=>rdVerify(false);
  $("reportPhone").oninput=()=>{$("rdChallenge").hidden=true;$("rdCode").value="";updateReportChannelFields()};

  $("reportChannel")?.addEventListener(
    "change",
    updateReportChannelFields
  );

  }
  $("reportSettingsForm")?.addEventListener(
    "submit",
    saveReportSettings
  );
}

function setReportTabVisibility(visible) {
  if(!visible&&rdOwner)rdClear();
  const tab = $("reportSettingsTab");
  if (!tab) return;

  tab.hidden = !visible;
  tab.classList.toggle("hidden", !visible);
  tab.setAttribute("aria-hidden", String(!visible));

  const settingsView = $("view-settings");
  if (!visible && settingsView?.classList.contains("active")) {
    settingsView.classList.add("hidden");
    settingsView.classList.remove("active");
    settingsView.hidden = true;
  }
}

function setReportFieldVisibility(inputId, visible) {
  const input = $(inputId);
  if (!input) return;

  const container =
    input.closest("[data-report-field]") ||
    input.closest("label") ||
    input.parentElement;

  if (!container) return;

  container.hidden = !visible;
  container.classList.toggle("hidden", !visible);
}

function rdPhone() {
  let n=$("reportPhone").value.trim().replace(/[\s().-]/g,"").replace(/^00/,"+");
  if(/^7\d{8}$/.test(n)) n="221"+n;
  return /^\+?[1-9]\d{9,14}$/.test(n)?"+"+n.replace(/^\+/,""):"";
}
let rdData={},rdSerial=0,rdOwner=null,rdBusiness=null;
function rdValid(){
  return rdOwner?.role==="owner" && rdOwner===window.SamaStaffSession?.getActiveProfile?.() && rdBusiness===currentBusinessId;
}
function rdClear(){
  rdSerial++;rdOwner=null;rdBusiness=null;rdData={};
  $("reportSettingsForm")?.reset();
  if(!$("rdFields"))return;
  $("rdFields").disabled=true;
  $("rdHistory").replaceChildren();
  $("reportSettingsMessage").textContent="";
  if(!rdWhatsAppEnabled)return;
  if(!$("rdChallenge"))return;
  $("rdChallenge").hidden=true;
  $("rdCode").value="";
  $("reportSettingsMessage").textContent="";
  $("rdProof").textContent="";
  $("rdAvailability").textContent="";
}
function updateReportChannelFields() {
  if(!rdWhatsAppEnabled)return;
  const ch=$("reportChannel").value;
  for(const [key,show] of [["Phone",ch!=="email"],["Email",ch!=="whatsapp"]]){
    const group=$("report"+key+"Group");
    group.hidden=!show;group.classList.toggle("hidden",!show);
    $("report"+key).required=show;
    $("report"+key).disabled=!show;
  }
  const verified=!!rdPhone()&&rdData.verified_phone===rdPhone();
  $("rdProof").textContent=verified?"Numéro vérifié":"Numéro à vérifier";
  $("rdProof").dataset.tone=verified?"ok":"wait";
  $("rdRequest").hidden=verified;
  $("rdRequest").disabled=!rdPhone();
  $("rdCode").disabled=ch==="email";
  if(ch==="email"||verified)$("rdCode").value="";
  $("rdAvailability").setAttribute("role","status");
  if(verified||ch==="email")$("rdChallenge").hidden=true;
  const notes=[];
  if(ch!=="email"&&!verified)notes.push(rdData.otpReady?"Un code sera envoyé sur WhatsApp.":"Seul un numéro déjà confirmé sur votre compte peut être vérifié. Les codes WhatsApp sont indisponibles.");
  if(ch!=="email"&&!rdData.reportsReady)notes.push("Envoi WhatsApp en attente d’activation. L’e-mail reste disponible.");
  $("rdAvailability").hidden=!notes.length;
  $("rdAvailability").replaceChildren(...notes.map(text=>{
    const span=document.createElement("span");span.textContent=text+" ";return span;
  }));
}
function rdRenderHistory(){
  const root=$("rdHistory");root.replaceChildren();
  const states={unconfirmed:"Sans confirmation",archived:"Archivé sans envoi",missing:"À générer",pending:"En attente",sending:"En cours",sent:"Envoyé",accepted:"Accepté par Meta",failed:"Échec",rejected:"Refusé",incomplete:"Données incomplètes",invalid_settings:"Réglages modifiés",unknown:"Livraison incertaine",read:"Lu",delivered:"Livré",expired:"Délai dépassé"};
  const visible=(rdData.history||[]).filter(item=>rdWhatsAppEnabled||item.channel==="email");
  if(!visible.length)root.textContent="Aucun envoi enregistré.";
  const emails=visible.filter(i=>i.channel==="email");
  if(emails.length){
    const summary=document.createElement("p");
    const total=state=>emails.filter(i=>i.state===state).length;
    summary.textContent=total("sent")+" acceptés · "+total("failed")+" en échec · "+(total("pending")+total("unconfirmed")+total("missing"))+" à vérifier";
    root.append(summary);
  }
  for(const item of visible){
    const mail=item.channel==="email",row=document.createElement("div");
    row.className="rd-row";
    const add=(tag,value)=>{const el=document.createElement(tag);el.textContent=value;row.append(el);return el};
    const kind=({daily_reports:"Journalier",weekly_reports:"Hebdomadaire",business_periodic_reports:"Périodique"})[item.source]||"Rapport";
    add("strong",(mail?"E-mail":"WhatsApp")+" · "+kind);
    const weekly=mail&&item.source==="weekly_reports";
    const failed=mail?["failed","missing"].includes(item.state):item.state==="rejected";
    const state=item.state==="pending"&&!mail&&Date.now()-Date.parse(item.at)>86400000?"expired":item.state;
    add("span",mail&&state==="sent"?"Accepté par le service e-mail":states[state]||"À vérifier").dataset.tone=failed||state==="failed"?"bad":["sent","accepted","delivered","read"].includes(state)?"ok":"wait";
    add("small",new Date(item.at).toLocaleString("fr-FR",{dateStyle:"medium",timeStyle:"short",timeZone:"Africa/Dakar"})+(!mail&&item.code?" · Meta "+item.code:""));
    if(mail&&item.date)add("small",(weekly?"Semaine terminée le ":"Journée du ")+item.date.split("-").reverse().join("/"));
    if(failed||mail&&["pending","unconfirmed"].includes(state)){
      const b=add("button",state==="missing"?"Générer et envoyer":"Relancer");b.type="button";b.className="rd-minor";
      b.disabled=!weekly&&(!rdData.enabled||(mail?rdData.channel==="whatsapp"||!rdData.recipient_email:(!rdData.reportsReady||rdData.channel==="email")));
      if(b.disabled)add("small",mail?"Activez l’e-mail pour relancer cet envoi.":"Relance disponible après activation de WhatsApp.");
      b.onclick=()=>{if(!rdValid()||!confirm((weekly?"Envoyer le rapport de la semaine du "+item.date+" au propriétaire et aux destinataires hebdomadaires":"Relancer ce rapport vers "+(mail?rdData.recipient_email:rdData.recipient_phone))+" ?"+(mail?" Vérifiez la réception avant de relancer.":"")))return;
        rdRun(async()=>{
          if(mail){
            const {data,error}=await invokeReportOnce(supabaseClient,weekly?"generate-weekly-report":"send-cash-report",{headers:{"x-sama-session":window.SamaStaffSession.getSessionToken()},body:weekly?{business_id:rdBusiness,week_end:item.date}:{report_id:item.id}});
            if(error)throw error;
            const state=reportDeliveryState(data,weekly);
            if(state==="unknown"||state==="failed")throw Error(reportDeliveryMessage(state));
            return reportDeliveryMessage(state);
          }
          const reply=await window.SamaGateway.call("save_report_settings",{operation:"retry_wa",source:item.source,report_id:item.id});
          if(!reply?.queued)throw Error(reportDeliveryMessage("unknown"));
          return "Relance WhatsApp mise en attente.";
        },true);
      };
    }
    root.append(row);
  }
}
async function rdRun(task,refresh=false){
  if(!rdValid()||$("rdFields").disabled)return;
  const serial=rdSerial;
  const alive=()=>serial===rdSerial&&rdValid();
  $("rdFields").disabled=true;$("rdRefresh").disabled=true;
  $("rdHistory").inert=true;
  setMessage("reportSettingsMessage","Traitement en cours…");
  try{
    if(!(window.samaOnline?.()??navigator.onLine))throw new Error("Connexion Internet nécessaire.");
    const message=await task(alive);
    if(!alive())return;
    if(refresh){
      const fresh=await window.SamaGateway.call("get_report_settings");
      if(!alive())return;
      rdData=fresh||{};rdRenderHistory();updateReportChannelFields();
    }
    setMessage("reportSettingsMessage",message||"");
  }catch(e){if(alive())setMessage("reportSettingsMessage",e.message||"Opération impossible.",true)}
  finally{if(alive()){$("rdFields").disabled=false;$("rdRefresh").disabled=false;$("rdHistory").inert=false}}
}
async function rdVerify(start){
  await rdRun(async alive=>{
    const phone=rdPhone(),code=$("rdCode").value.trim();
    if(!phone)throw new Error("Indiquez le numéro avec son indicatif, par exemple +221.");
    if(!start&&!/^\d{6}$/.test(code))throw new Error("Saisissez les six chiffres.");
    const data=await window.SamaGateway.call("save_report_settings",{operation:start?"request_code":"confirm_code",recipient_phone:phone,...(start?{}:{code})});
    if(!alive()||rdPhone()!==phone)return;
    $("rdCode").value="";
    if(data?.verified){rdData.verified_phone=phone;updateReportChannelFields();return "Numéro vérifié. Enregistrez vos paramètres."}
    if(!data?.requested)throw new Error("Vérification indisponible.");
    $("rdChallenge").hidden=false;
    return "Consultez WhatsApp pour saisir le code.";
  });
}
async function loadReportSettings(){
  rdClear();
  const profile=window.SamaStaffSession?.getActiveProfile?.();
  isBusinessOwner=profile?.role==="owner";
  setReportTabVisibility(isBusinessOwner);
  if(!isBusinessOwner)return;
  rdOwner=profile;rdBusiness=currentBusinessId;
  const serial=rdSerial;
  $("rdRefresh").disabled=true;
  try{
    const data=await window.SamaGateway.call("get_report_settings");
    if(!rdValid()||serial!==rdSerial)return;
    rdData=data||{};
    if(rdWhatsAppEnabled){
      $("reportChannel").value=data?.channel||"email";
      $("reportPhone").value=data?.recipient_phone||(currentUser?.phone_confirmed_at?waAccountPhone("+"+currentUser.phone.replace(/^\+/,"")):"");
    }
    $("reportEmail").value=data?.recipient_email||"";
    $("reportAutoEnabled").checked=!!data?.enabled&&(rdWhatsAppEnabled||data.channel!=="whatsapp");
    updateReportChannelFields();rdRenderHistory();
    $("rdFields").disabled=false;$("rdHistory").inert=false;
  }catch(e){if(rdValid()&&serial===rdSerial)setMessage("reportSettingsMessage",e.message||"Chargement impossible.",true)}
  finally{if(rdValid()&&serial===rdSerial)$("rdRefresh").disabled=false}
}
async function saveReportSettings(event){
  event.preventDefault();
  await rdRun(async()=>{
    const channel=rdWhatsAppEnabled?$("reportChannel").value:"email",enabled=$("reportAutoEnabled").checked;
    const phone=rdWhatsAppEnabled?rdPhone():"",email=$("reportEmail").value.trim();
    if(!["email","whatsapp","both"].includes(channel))throw Error("Canal invalide.");
    if(channel!=="email"&&(!phone||(enabled&&phone!==rdData.verified_phone)))throw new Error("Vérifiez le numéro avant d’activer WhatsApp.");
    if(channel!=="email"&&enabled&&!rdData.reportsReady)throw new Error("WhatsApp est en attente d’activation. Conservez l’e-mail.");
    await window.SamaGateway.call("save_report_settings",{channel,recipient_email:channel==="whatsapp"?"":email,recipient_phone:channel==="email"?"":phone,enabled});
    return "Paramètres enregistrés.";
  },true);
}

/* SAMA BUSINESS — FRAGMENT 14
   INITIALISATION DE LA SESSION PROPRIÉTAIRE */


/* ============================================================
   FRAGMENT 27 — PREMIÈRE CONFIGURATION DU PIN PROPRIÉTAIRE
   ============================================================ */

async function ensureOwnerSession() {
  const staffSession = window.SamaStaffSession;

  if (!staffSession || !window.SamaStaff) {
    throw new Error("Module de sécurité indisponible.");
  }

  if (
    staffSession.getSessionToken() &&
    staffSession.getActiveProfile()?.role === "owner"
  ) {
    return true;
  }

  const pin = window.prompt(
    "Crée ton premier PIN propriétaire à 4 chiffres."
  );

  if (!pin || !/^\d{4}$/.test(pin)) {
    throw new Error("Le PIN doit contenir exactement 4 chiffres.");
  }

  const confirmation = window.prompt(
    "Confirme ton nouveau PIN propriétaire."
  );

  if (confirmation !== pin) {
    throw new Error("Les deux codes PIN ne correspondent pas.");
  }

  // Enregistrer le premier PIN sur Supabase.
  await window.SamaStaff.setOwnerPin(pin);

  // Ouvrir la session propriétaire.
  await staffSession.loginOwner(pin);

  if (
    !staffSession.getSessionToken() ||
    staffSession.getActiveProfile()?.role !== "owner"
  ) {
    throw new Error("La session propriétaire n'a pas pu être ouverte.");
  }

  return true;
}



/* ============================================================
   DÉMARRAGE DE L'APPLICATION
   ============================================================ */

/* ============================================================
   RÉCUPÉRATION CONTRÔLÉE DES ANCIENNES DONNÉES LOCALES
   - propriétaire uniquement
   - sauvegarde JSON obligatoire avant rattachement
   - aucune donnée déjà attribuée à un autre commerce n'est modifiée
   - les opérations orphelines sans enregistrement local associé
     restent non attribuées et ne seront jamais synchronisées
   ============================================================ */

let legacyRecoveryBackupReadyForBusiness = null;
let legacyRecoveryBackupSnapshotSignature = null;

function isActiveBusinessOwner() {
  const profile = window.SamaStaffSession?.getActiveProfile?.();
  return Boolean(profile && profile.role === "owner" && currentBusinessId);
}

function readLegacyRecoverySnapshot() {
  return new Promise((resolve, reject) => {
    if (!db) {
      reject(new Error("La base locale n'est pas ouverte."));
      return;
    }

    const stores = ["products", "sales", "expenses", "sync_queue"];
    const tx = db.transaction(stores, "readonly");
    const snapshot = {};

    stores.forEach((storeName) => {
      const request = tx.objectStore(storeName).getAll();
      request.onsuccess = () => {
        snapshot[storeName] = request.result || [];
      };
      request.onerror = () => {
        try { tx.abort(); } catch (_) {}
      };
    });

    tx.oncomplete = () => resolve(snapshot);
    tx.onerror = () => reject(tx.error || new Error("Lecture locale impossible."));
    tx.onabort = () => reject(tx.error || new Error("Lecture locale annulée."));
  });
}

function buildLegacyRecoverySnapshot(snapshot, businessId) {
  const result = {
    products: (snapshot.products || []).filter((record) =>
      !record.business_id || record.business_id === businessId
    ),
    sales: (snapshot.sales || []).filter((record) =>
      !record.business_id || record.business_id === businessId
    ),
    expenses: (snapshot.expenses || []).filter((record) =>
      !record.business_id || record.business_id === businessId
    ),
    sync_queue: []
  };

  const ids = {
    product: new Set(result.products.map((record) => record.id)),
    sale: new Set(result.sales.map((record) => record.id)),
    expense: new Set(result.expenses.map((record) => record.id))
  };

  result.sync_queue = (snapshot.sync_queue || []).filter((operation) =>
    operation.business_id === businessId ||
    (!operation.business_id && operationMatchesLocalBusinessRecord(operation, ids))
  );

  return result;
}

function summarizeLegacyLocalData(snapshot) {
  const businessStores = ["products", "sales", "expenses"];
  const summary = {
    products: 0,
    sales: 0,
    expenses: 0,
    queue: 0,
    recoverableQueue: 0,
    otherBusiness: 0,
    unmatchedQueue: 0
  };

  const ids = {
    product: new Set(),
    sale: new Set(),
    expense: new Set()
  };

  businessStores.forEach((storeName) => {
    (snapshot[storeName] || []).forEach((record) => {
      if (!record.business_id) {
        summary[storeName] += 1;
      } else if (record.business_id !== currentBusinessId) {
        summary.otherBusiness += 1;
      }

      if (!record.business_id || record.business_id === currentBusinessId) {
        if (storeName === "products") ids.product.add(record.id);
        if (storeName === "sales") ids.sale.add(record.id);
        if (storeName === "expenses") ids.expense.add(record.id);
      }
    });
  });

  (snapshot.sync_queue || []).forEach((operation) => {
    if (operation.business_id) return;

    summary.queue += 1;
    const payload = operation.payload || {};

    const matchesLocalRecord =
      (operation.entity === "product" && ids.product.has(payload.product_id)) ||
      (operation.entity === "sale" && ids.sale.has(payload.sale_id)) ||
      (operation.entity === "expense" && ids.expense.has(payload.expense_id));

    if (matchesLocalRecord) summary.recoverableQueue += 1;
    else summary.unmatchedQueue += 1;
  });

  return summary;
}

async function refreshLegacyRecoveryPanel() {
  const panel = $("legacyRecoveryPanel");
  if (!panel) return;

  if (!isActiveBusinessOwner()) {
    panel.classList.add("hidden");
    return;
  }

  try {
    const snapshot = await readLegacyRecoverySnapshot();
    const summary = summarizeLegacyLocalData(snapshot);
    const orphanCount = summary.products + summary.sales + summary.expenses;
    const queueCount = summary.queue;

    if (orphanCount === 0 && summary.recoverableQueue === 0 && queueCount === 0) {
      panel.classList.add("hidden");
      return;
    }

    panel.classList.remove("hidden");

    const summaryNode = $("legacyRecoverySummary");
    if (summaryNode) {
      summaryNode.textContent =
        "Données sans commerce : " +
        summary.products + " produit(s), " +
        summary.sales + " vente(s), " +
        summary.expenses + " dépense(s). " +
        summary.queue + " opération(s) hors connexion sans commerce.";
    }

    const warningNode = $("legacyRecoveryWarning");
    if (warningNode) {
      warningNode.textContent =
        "Avant le rattachement, vérifie que toutes ces anciennes données appartiennent bien à " +
        currentBusinessName +
        ". Les " + summary.otherBusiness +
        " enregistrement(s) déjà associés à un autre commerce ne seront pas touchés. " +
        summary.unmatchedQueue +
        " opération(s) sans enregistrement local correspondant resteront bloquées et non attribuées.";
    }

    const applyButton = $("legacyRecoveryApply");
    if (applyButton) {
      applyButton.disabled =
        (orphanCount === 0 && summary.recoverableQueue === 0) ||
        legacyRecoveryBackupReadyForBusiness !== currentBusinessId;
    }
  } catch (error) {
    console.error("Inspection des anciennes données locales :", error);
    panel.classList.remove("hidden");
    if ($("legacyRecoverySummary")) {
      $("legacyRecoverySummary").textContent =
        "Impossible d'inspecter les anciennes données locales.";
    }
  }
}

async function downloadLegacyLocalBackup() {
  if (!isActiveBusinessOwner()) {
    throw new Error("Seul le propriétaire peut sauvegarder les anciennes données.");
  }

  const snapshot = await readLegacyRecoverySnapshot();
  const scopedSnapshot = buildLegacyRecoverySnapshot(snapshot, currentBusinessId);
  const backup = {
    format: "sama-business-local-backup",
    version: 1,
    exported_at: new Date().toISOString(),
    business_id_review_target: currentBusinessId,
    business_name_review_target: currentBusinessName,
    data: scopedSnapshot
  };

  const blob = new Blob(
    [JSON.stringify(backup, null, 2)],
    { type: "application/json" }
  );
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "sama-business-sauvegarde-locale-" +
    new Date().toISOString().replace(/[:.]/g, "-") + ".json";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);

  legacyRecoveryBackupReadyForBusiness = currentBusinessId;
  legacyRecoveryBackupSnapshotSignature = JSON.stringify(scopedSnapshot);
  if ($("legacyRecoveryMessage")) {
    $("legacyRecoveryMessage").textContent =
      "Sauvegarde préparée. Tu peux maintenant confirmer le rattachement.";
  }
  if ($("legacyRecoveryApply")) $("legacyRecoveryApply").disabled = false;
}

function operationMatchesLocalBusinessRecord(operation, ids) {
  const payload = operation?.payload || {};
  if (operation?.entity === "product") return ids.product.has(payload.product_id);
  if (operation?.entity === "sale") return ids.sale.has(payload.sale_id);
  if (operation?.entity === "expense") return ids.expense.has(payload.expense_id);
  return false;
}

async function recoverLegacyLocalData() {
  if (!isActiveBusinessOwner()) {
    throw new Error("Seul le propriétaire peut récupérer ces données.");
  }

  if (legacyRecoveryBackupReadyForBusiness !== currentBusinessId) {
    throw new Error("Télécharge d'abord une sauvegarde de sécurité.");
  }

  const targetBusinessId = currentBusinessId;
  const targetBusinessName = currentBusinessName;

  const confirmed = window.confirm(
    "Confirmer le rattachement au commerce « " + targetBusinessName + " » ?\n\n" +
    "Tu confirmes que TOUTES les anciennes données sans business_id affichées " +
    "appartiennent à ce commerce. Les données déjà attribuées à un autre commerce " +
    "ne seront pas modifiées.\n\nCette action ne supprime aucune donnée."
  );

  if (!confirmed) return;
  if (!isActiveBusinessOwner() || currentBusinessId !== targetBusinessId) {
    throw new Error("Le commerce actif a changé. Relance la récupération.");
  }

  await new Promise((resolve, reject) => {
    const stores = ["products", "sales", "expenses", "sync_queue"];
    const tx = db.transaction(stores, "readwrite");
    const snapshot = {};
    let loaded = 0;
    let abortReason = null;

    const applyUpdates = () => {
      if (!isActiveBusinessOwner() || currentBusinessId !== targetBusinessId) {
        abortReason = new Error("Le commerce actif a changé. Relance la récupération.");
        tx.abort();
        return;
      }

      if (
        !legacyRecoveryBackupSnapshotSignature ||
        JSON.stringify(buildLegacyRecoverySnapshot(snapshot, targetBusinessId)) !== legacyRecoveryBackupSnapshotSignature
      ) {
        abortReason = new Error(
          "Les données locales ont changé depuis la sauvegarde. Télécharge une nouvelle sauvegarde avant de continuer."
        );
        tx.abort();
        return;
      }

      const ids = {
        product: new Set((snapshot.products || [])
          .filter((record) => !record.business_id || record.business_id === targetBusinessId)
          .map((record) => record.id)),
        sale: new Set((snapshot.sales || [])
          .filter((record) => !record.business_id || record.business_id === targetBusinessId)
          .map((record) => record.id)),
        expense: new Set((snapshot.expenses || [])
          .filter((record) => !record.business_id || record.business_id === targetBusinessId)
          .map((record) => record.id))
      };

      ["products", "sales", "expenses"].forEach((storeName) => {
        const store = tx.objectStore(storeName);
        (snapshot[storeName] || []).forEach((record) => {
          if (!record.business_id) {
            store.put({ ...record, business_id: targetBusinessId });
          }
        });
      });

      const queueStore = tx.objectStore("sync_queue");
      (snapshot.sync_queue || []).forEach((operation) => {
        if (
          !operation.business_id &&
          operationMatchesLocalBusinessRecord(operation, ids)
        ) {
          queueStore.put({
            ...operation,
            business_id: targetBusinessId,
            updatedAt: new Date().toISOString()
          });
        }
      });
    };

    stores.forEach((storeName) => {
      const request = tx.objectStore(storeName).getAll();
      request.onsuccess = () => {
        snapshot[storeName] = request.result || [];
        loaded += 1;
        if (loaded === stores.length) applyUpdates();
      };
      request.onerror = () => {
        try { tx.abort(); } catch (_) {}
      };
    });

    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error || new Error("Récupération locale impossible."));
    tx.onabort = () => reject(abortReason || tx.error || new Error("Récupération locale annulée."));
  });

  legacyRecoveryBackupReadyForBusiness = null;
  legacyRecoveryBackupSnapshotSignature = null;

  if ($("legacyRecoveryMessage")) {
    $("legacyRecoveryMessage").textContent =
      "Récupération terminée. Les données associées à un autre commerce n'ont pas été modifiées.";
  }

  await refreshLegacyRecoveryPanel();
  await render();
}

async function startApplication() {
  const profile=window.SamaStaffSession?.getActiveProfile(),business=currentBusinessId;
  const current=()=>profile && business===currentBusinessId && profile===window.SamaStaffSession?.getActiveProfile();
  if(!current())return;
  renderActiveProfile();
  try {
    if (!db) await openDB();

    
/* Envoyer les opérations locales en attente au démarrage */

try {
  await syncPendingOperations();
} catch (error) {
  console.warn(
    "Synchronisation différée au démarrage :",
    error
  );
}

    if(!current())return;
    rdClear(); // Historique chargé à la demande dans les paramètres.
    showApp();
    updateProfileAccessUI();
    updateReportsNavigation();
    await refreshLegacyRecoveryPanel();

    if ($("businessLabel")) {
      $("businessLabel").textContent = currentBusinessName;
    }

    if(!current())return;
    renderSubscription();
    initUnitechPayUI();

    // Les écritures sont terminées. Chaque lecture fusionne son propre magasin.
    if(current() && (window.samaOnline?.()??navigator.onLine)){
      await Promise.all([syncProductsFromCloud,syncSalesFromCloud,syncExpensesFromCloud].map(async sync=>{
        if(!current())return;
        try { await sync(); }
        catch(error){console.warn("Actualisation différée",error)}
      }));
    }

    if(!current())return;
    await render();

    if(!current())return;
    await refreshCashInterface();
    await refreshConnectionStatus();

    if(!current())return;
    if (canCurrentProfileViewReports() && window.SamaFeatures?.loadReports) {
      try {
        await window.SamaFeatures.loadReports();
      } catch (error) {
        console.error("Chargement des rapports :", error);
      }
    }

  } catch (error) {
    console.error("Démarrage SAMA BUSINESS :", error);

    setMessage(
      "loginMessage",
      error.message || "Impossible de démarrer l'application.",
      true
    );
  }
}


/* SAMA BUSINESS — CHANGEMENT DE PROFIL
   Ferme uniquement la session PIN du profil courant.
   Le compte Supabase reste connecté pour permettre
   de choisir ensuite Propriétaire, Manager ou Caissier. */

function renderActiveProfile() {
  const profile = window.SamaStaffSession?.getActiveProfile?.();
  const button = $("activeProfileButton");
  const label = button?.querySelector(".active-profile-button-label");
  const nameNode = $("activeProfileName");
  const roleNode = $("activeProfileRole");
  const panel = $("activeProfilePanel");
  if (!button || !label || !nameNode || !roleNode) return;

  for(const el of [label,nameNode])el.toggleAttribute("data-sama-user-text",!!profile);
  if (!profile) {
    label.textContent = "Profil";
    nameNode.textContent = "Aucun profil actif";
    roleNode.textContent = "";
    if (panel) panel.classList.add("hidden");
    button.setAttribute("aria-expanded", "false");
    return;
  }

  const roleLabels = {
    owner: "Propriétaire",
    manager: "Manager",
    cashier: "Caissier",
    viewer: "Consultation"
  };
  const fallbackName = profile.role === "owner"
    ? (currentUser?.user_metadata?.full_name || currentUser?.email || "Propriétaire")
    : roleLabels[profile.role] || "Profil";
  const fullName = profile.full_name || profile.name || fallbackName;
  label.textContent = fullName;
  nameNode.textContent = fullName;
  roleNode.textContent = roleLabels[profile.role] || "Profil actif";
}

function toggleActiveProfilePanel() {
  const button = $("activeProfileButton");
  const panel = $("activeProfilePanel");
  if (!button || !panel) return;
  const willOpen = panel.classList.contains("hidden");
  panel.classList.toggle("hidden", !willOpen);
  button.setAttribute("aria-expanded", String(willOpen));
}

async function logout() {
  try {
    if (window.SamaStaffSession) {
      window.SamaStaffSession.logoutProfile();
    }

    window.samaSelectedProfile = null;
    window.samaOwnerPinSetupPending = false;
    isBusinessOwner = false;

    // Revenir au sélecteur des profils sans fermer
    // le compte principal ni interrompre la session Supabase.
    await showProfileSelection();

  } catch (error) {
    console.error("Erreur lors du changement de profil :", error);

    alert(
      "Impossible de revenir au choix des profils : " +
      error.message
    );
  }
}


/* ============================================================
   RECHERCHE RAPIDE DES PRODUITS
   ============================================================ */

let posCatalog=[],posCart=new Map(),posBusy=false,posTicket=null;
// Only discard interface state. IndexedDB entries and outstanding writes stay intact.
function clearProfileViews(){
  posCart.clear();posCatalog=[];posTicket=null;
  editingProductId=null;editingProductRevision=null;
  for(const id of ["saleForm","posForm","productForm","expenseForm","cashMoveForm","openCashForm","closeCashForm","securityOwnerPinForm","staffCreateForm","securityPasswordForm","businessSettingsForm","reportSettingsForm"])$(id)?.reset();
  for(const id of ["staffPin","securityCurrentPin","securityNewPin","securityConfirmPin","profilePinInput","profilePinConfirm","countedAmount","saleProductSearch","posSearch"]){
    const input=$(id);if(input)input.value="";
  }
  for(const id of ["salesList","expensesList","productsList","recent","saleProductResults","posLines","posProducts","staffSettingsList","securityStaffPinList","securityDevicesList","teamActivityList"])$(id)?.replaceChildren();
  for(const id of ["profit","revenue","expenses","expectedCash","cashDifference","cashStatus","posTotal","posChange","posStatus","saleMessage","cashMessage"]){
    const el=$(id);if(el&&!el.children.length)el.textContent="—";
  }
  if($("posLastTicket"))$("posLastTicket").hidden=true;
  $("syncRecovery")?.close();
}
window.addEventListener("sama:profile-changed",clearProfileViews);

function posAllowed(){return ["owner","manager","cashier"].includes(window.SamaStaffSession?.getActiveProfile?.()?.role)&&["business","premium"].includes(getEffectiveSubscriptionPlan())&&subscriptionAllowsNewWrites(currentSubscription);}
function posTotal(){return [...posCart.values()].reduce((n,r)=>n+r.quantity*r.price,0);}
function posPaymentState(total, method, value) {
  const cash=method==="cash";
  const received=cash && String(value).trim()!=="" ? Number(value) : total;
  const valid=Number.isSafeInteger(total) && total>0 &&
    ["cash","wave","orange_money","other"].includes(method) &&
    Number.isSafeInteger(received) && received>=total;
  return {valid,received:cash?received:null,change:cash&&valid?received-total:0};
}
function posChange(){
  const total=posTotal(), method=$("posPayment").value;
  const state=posPaymentState(total,method,$("posReceived").value);
  $("posTotal").textContent=formatMoney(total);
  $("posCash").hidden=method!=="cash";
  $("posReceived").disabled=method!=="cash";
  $("posChange").textContent=formatMoney(state.change);
  $("posSubmit").disabled=posBusy || !posCart.size || !state.valid;
  $("posShortfall").hidden=method!=="cash" || !posCart.size || state.valid;
}
function changePos(id,qty){
  if(registerBusy||posBusy||!posAllowed())return;
  if(qty===0){posCart.delete(id);drawPos();return;}
  const p=posCatalog.find(x=>x.id===id);
  if(!p || !Number.isSafeInteger(qty) || qty<1 || !Number.isFinite(Number(p.stock)) ||
      qty>Number(p.stock) || qty>1000000 || (!posCart.has(id)&&posCart.size>=100) ||
      !Number.isSafeInteger(Number(p.price)) || Number(p.price)<=0){
    setMessage("posStatus","Stock, prix ou quantité invalide.",true);
    drawPos();return;
  }
  posCart.set(id,{id,name:p.name,quantity:qty,price:Number(p.price)});
  setMessage("posStatus","");
  drawPos();
}
function drawPos(){const hub=$("posHub");if(!hub)return;const allowed=posAllowed();hub.hidden=!allowed;$("simpleSalePanel").hidden=allowed||window.SamaStaffSession?.getActiveProfile?.()?.role==="viewer";if(!allowed){posCart.clear();return;}
const q=($("posSearch").value||"").toLowerCase();$("posProducts").innerHTML=posCatalog.filter(p=>Number(p.stock)>0&&String(p.name).toLowerCase().includes(q)).slice(0,60).map(p=>'<button type="button" class="pos-product" data-pos-product="'+escapeHTML(p.id)+'"><span class="pos-add">+</span><strong data-sama-user-text>'+escapeHTML(p.name)+'</strong><b>'+escapeHTML(formatMoney(p.price))+'</b><small>Stock : '+escapeHTML(Math.max(0,Number(p.stock)-(posCart.get(p.id)?.quantity||0)))+'</small></button>').join("")||'<p class="muted">Aucun produit disponible correspondant.</p>';
$("posLines").innerHTML=[...posCart.values()].map(r=>'<div class="pos-line"><strong data-sama-user-text>'+escapeHTML(r.name)+'</strong><div class="pos-line-controls"><button type="button" data-pos-minus="'+escapeHTML(r.id)+'">−</button><input type="number" min="1" max="1000000" step="1" aria-label="Quantité" data-pos-qty="'+escapeHTML(r.id)+'" value="'+r.quantity+'"><button type="button" data-pos-product="'+escapeHTML(r.id)+'">+</button><b>'+escapeHTML(formatMoney(r.quantity*r.price))+'</b><button type="button" data-pos-remove="'+escapeHTML(r.id)+'" aria-label="Retirer">×</button></div></div>').join("")||'<p class="muted">Panier vide.</p>';posChange();}

function buildPosReceipt(sale, businessName, selectedLanguage, translate) {
  const lang=["fr","en","wo"].includes(selectedLanguage)?selectedLanguage:"fr";
  const tr=v=>escapeHTML(translate?.(v,lang)||v);
  const amount=v=>v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v))?escapeHTML(formatMoney(v)):tr("Non renseigné");
  const date=new Date(sale.date);
  const dateText=sale.date&&!Number.isNaN(date.getTime())?escapeHTML(date.toLocaleString(lang==="en"?"en-GB":"fr-FR",{timeZone:"Africa/Dakar"})):tr("Non renseigné");
  const items=Array.isArray(sale.items)?sale.items:[];
  const method=({cash:"Espèces",orange_money:"Orange Money",wave:"Wave",other:"Autres moyens"})[sale.payment]||sale.payment||"Non renseigné";
  const pending=sale.sync_status==="pending";
  return '<!doctype html><html lang="'+lang+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+tr("Ticket de vente")+'</title><style>body{font:13px Arial,sans-serif;color:#123c32;max-width:360px;margin:20px auto;padding:0 10px}header,footer{text-align:center}h1{font-size:19px;margin:8px 0;overflow-wrap:anywhere}h2{font-size:16px;margin:8px 0}p{margin:6px 0}small{overflow-wrap:anywhere}table{width:100%;border-collapse:collapse;margin:12px 0;table-layout:fixed}td,th{padding:7px 3px;border-bottom:1px solid #ddd;text-align:right;overflow-wrap:anywhere}td:first-child,th:first-child{text-align:left;width:40%}.total{border-block:2px solid #123c32;padding:9px 0;display:flex;justify-content:space-between;gap:6px;font-weight:bold}.pending{border:1px dashed #333;padding:8px;margin:10px 0;font-weight:bold}footer{border-top:1px solid #aaa;margin-top:14px;padding-top:8px}@media print{body{margin:0;padding:0;max-width:none}tr{break-inside:avoid}}</style></head><body><header><small>SAMA BUSINESS</small><h1>'+escapeHTML(businessName||"SAMA BUSINESS")+'</h1><h2>'+tr("Ticket de vente")+'</h2></header><p>'+tr("Date de vente")+' : '+dateText+'</p><small>'+tr("Référence de vente")+' : '+escapeHTML(sale.id)+'</small>'+
    (pending?'<p class="pending">'+tr("Document provisoire — vente en attente de synchronisation")+'</p>':'')+
    '<table><thead><tr><th>'+tr("Produit")+'</th><th>'+tr("Quantité")+'</th><th>'+tr("Prix unitaire")+'</th><th>'+tr("Total")+'</th></tr></thead><tbody>'+items.map(r=>'<tr><td>'+escapeHTML(r.productName||"")+'</td><td>'+escapeHTML(r.quantity)+'</td><td>'+amount(r.unitPrice)+'</td><td>'+amount(r.lineTotal)+'</td></tr>').join("")+'</tbody></table><div class="total"><span>'+tr("Total à payer")+'</span><span>'+amount(sale.total)+'</span></div><p>'+tr("Mode de paiement")+' : '+tr(method)+'</p>'+
    (sale.payment==="cash"&&sale.received!=null?'<p>'+tr("Montant reçu du client")+' : '+amount(sale.received)+'<br>'+tr("Monnaie à rendre")+' : '+amount(sale.change)+'</p>':'')+
    (pending?'<p>'+tr("Synchronisation en attente")+'</p>':'')+
    '<footer>'+tr("Merci pour votre achat !")+'</footer></body></html>';
}
function printPosTicket(sale){
  if(!sale||sale.business_id!==currentBusinessId||!posAllowed()||sale.sync_status==="rejected"||sale.sync_status==="blocked")return;
  const popup=window.open("","_blank");
  if(!popup){$("posStatus").textContent="Autorisez les fenêtres surgissantes pour imprimer.";return;}
  popup.document.write(buildPosReceipt(sale,currentBusinessName,$("language")?.value,window.samaTranslateLabel));
  popup.document.close();popup.print();
}
async function submitPos(e){e.preventDefault();if(posBusy||!posAllowed()||!posCart.size||!requireCurrentSubscriptionWrite("posStatus"))return;const total=posTotal(),payment=$("posPayment").value,received=$("posReceived").value;const tender=posPaymentState(total,payment,received);if(!tender.valid){setMessage("posStatus","Montant ou paiement invalide.",true);return;}
const profile=window.SamaStaffSession.getActiveProfile();
const sameSession=()=>currentBusinessId===business&&profile===window.SamaStaffSession.getActiveProfile();
posBusy=true;posChange();const business=currentBusinessId,id=uuid(),date=new Date().toISOString(),rows=[...posCart.values()].map(r=>({...r})),items=rows.map(r=>({productId:r.id,productName:r.name,quantity:r.quantity,unitPrice:r.price,unitCost:0,lineTotal:r.quantity*r.price}));const sale={id,business_id:business,productName:items.map(r=>r.productName).join(" + "),quantity:items.reduce((n,r)=>n+r.quantity,0),items,total,payment,received:tender.received,change:tender.change,date,sync_status:"pending"};const operation={id:uuid(),business_id:business,operator_id:profile.id,operator_role:profile.role,operator_name:profile.full_name,entity:"sale",action:"create_cart_sale",payload:{sale_id:id,lines:rows.map(r=>({product_id:r.id,quantity:r.quantity,expected_unit_price:r.price})),payment_method:payment,occurred_at:date},status:"pending",attempts:0,createdAt:date,updatedAt:date};
let saved=false;try{await new Promise((resolve,reject)=>{const tx=db.transaction(["products","sales","sync_queue","app_context"],"readwrite"),store=tx.objectStore("products");let remaining=rows.length,failure;for(const [i,r] of rows.entries()){const req=store.get(r.id);req.onsuccess=()=>{
 if(!sameSession()||!posAllowed()){
   failure=new Error(offlineCopy("Accès modifié. Vente annulée.","Access changed. Sale cancelled.","Sañ-sañ yi soppeeku nañu. Jaay bi neen na."));
   tx.abort();return;
 }
 const p=req.result;if(!p||p.business_id!==business||!Number.isFinite(Number(p.stock))||Number(p.stock)<r.quantity||Number(p.price)!==r.price){failure=new Error("Stock ou prix modifié : actualisez la vente.");tx.abort();return;}items[i].unitCost=Number(p.cost||0);items[i].productName=p.name;store.put({...p,stock:Number(p.stock)-r.quantity});if(--remaining===0){tx.objectStore("sales").put(sale);savePending(tx,operation);}};}tx.oncomplete=resolve;tx.onabort=()=>reject(failure||tx.error);tx.onerror=()=>reject(failure||tx.error);});
  saved=true;
  if(!sameSession())return;
  posCart.clear();$("posForm").reset();posTicket=sale;
  window.dispatchEvent(new CustomEvent("sama:sale-recorded",{detail:{sale,profile}}));
  $("posLastTicket").hidden=false;
  setMessage("posStatus","Vente enregistrée sur cet appareil. Synchronisation en attente.");
  if((window.samaOnline?.()??navigator.onLine)){
    await syncPendingOperations();
    if(!sameSession())return;
    const pending=(await all("sync_queue")).find(r=>r.id===operation.id);
    if(!sameSession())return;
    if(pending?.status==="blocked"){
      posTicket=null;$("posLastTicket").hidden=true;
      setMessage("posStatus","Vente en conflit : vérification manuelle nécessaire.",true);
    }else if(!pending){
      posTicket={...sale,sync_status:"synced"};
      setMessage("posStatus","Vente enregistrée et synchronisée avec succès.");
    }
    await Promise.allSettled([syncProductsFromCloud(),syncSalesFromCloud()]);
  }
  if(sameSession())await render();
  if(sameSession())await refreshCashInterface();
} catch(err) {
  if(sameSession() && (!saved || posTicket?.sync_status==="pending"))
    setMessage("posStatus",saved?"Vente enregistrée localement. Actualisation différée.":err.message||"Enregistrement impossible.",!saved);
} finally {posBusy=false;drawPos();}}
async function printLastPosTicket(){
  const ticket=posTicket;
  if(!ticket || !posAllowed())return;
  const current=await getLocalRecord("sales",ticket.id);
  if(ticket!==posTicket || !posAllowed())return;
  if(!current || current.business_id!==currentBusinessId || ["rejected","blocked"].includes(current.sync_status)){
    posTicket=null;$("posLastTicket").hidden=true;
    setMessage("posStatus","Ticket indisponible. Vérifiez l’historique des ventes.",true);
    return;
  }
  printPosTicket({...ticket,sync_status:current.sync_status||"synced"});
}
function setupPos(){const hub=$("posHub");if(!hub)return;hub.addEventListener("click",e=>{const b=e.target.closest("[data-pos-product],[data-pos-minus],[data-pos-remove]");if(!b)return;const id=b.dataset.posProduct||b.dataset.posMinus||b.dataset.posRemove;changePos(id,b.dataset.posRemove?0:(posCart.get(id)?.quantity||0)+(b.dataset.posMinus?-1:1));});hub.addEventListener("change",e=>{if(e.target.dataset.posQty)changePos(e.target.dataset.posQty,e.target.value.trim()===""?NaN:Number(e.target.value));});$("posSearch").addEventListener("input",drawPos);$("posPayment").addEventListener("change",posChange);$("posReceived").addEventListener("input",posChange);$("posForm").addEventListener("submit",guardRegisterAction(submitPos,"posStatus",true));$("posNew").addEventListener("click",()=>{if(!registerBusy&&!posBusy&&(!posCart.size||confirm(window.samaTranslateLabel?.("Vider le panier ?",$("language")?.value)||"Vider le panier ?"))){posCart.clear();$("posForm").reset();$("posStatus").textContent="";drawPos();}});$("posHistory").addEventListener("click",()=>{$("posHistoryPanel").open=true;$("posHistoryPanel").scrollIntoView({behavior:"smooth"})});$("posLastTicket").addEventListener("click",()=>printLastPosTicket().catch(()=>setMessage("posStatus","Ticket indisponible. Vérifiez l’historique des ventes.",true)));window.addEventListener("sama:profile-changed",()=>{posCart.clear();posCatalog=[];posTicket=null;$("posForm").reset();$("posStatus").textContent="";$("posSearch").value="";$("posLastTicket").hidden=true;drawPos();});}

async function renderSaleProductResults(query = "", products = null) {
  const target = $("saleProductResults");

  if (!target) return;

  const availableProducts = products || await all("products");

  const search = String(query)
    .trim()
    .toLocaleLowerCase("fr");

  const results = availableProducts.filter((product) => {
    return Number(product.stock) > 0 &&
      String(product.name || "")
        .toLocaleLowerCase("fr")
        .includes(search);
  }).slice(0, 30);

  if (!results.length) {
    target.innerHTML =
      '<p class="muted">Aucun produit disponible correspondant.</p>';
    return;
  }

  target.innerHTML = results.map((product) => `
    <button
      type="button"
      class="record sale-product-option"
      data-sale-product-id="${escapeHTML(product.id)}"
    >
      <strong data-sama-user-text>${escapeHTML(product.name)}</strong>
      <span>${formatMoney(product.price)}</span>
      <small class="muted">
        Stock disponible : ${escapeHTML(product.stock)}
      </small>
    </button>
  `).join("");
}

/* ============================================================
   TABLEAU DE BORD
   ============================================================ */

let businessAnalyticsRequest=0;
let businessAnalyticsLastKey="";
let businessAnalyticsLastTime=0;
function canViewBusinessAnalytics(){
  return ["owner","manager"].includes(window.SamaStaffSession?.getActiveProfile?.()?.role) && ["business","premium"].includes(getEffectiveSubscriptionPlan()) && subscriptionAllowsNewWrites(currentSubscription);
}
function clearBusinessAnalytics(){
  businessAnalyticsRequest++;businessAnalyticsLastKey="";businessAnalyticsLastTime=0;
  if($("businessAnalytics"))$("businessAnalytics").hidden=true;
  if($("businessAnalyticsBody"))$("businessAnalyticsBody").hidden=true;
  for(const id of ["businessAnalyticsMetrics","businessAnalyticsTop","businessAnalyticsPayments","businessAnalyticsChart","businessAnalyticsChartDetail","businessAnalyticsStatus","businessAnalyticsRange"])if($(id))$(id).textContent="";
}
function getBusinessAnalyticsBounds(mode,day=getDakarDateKey()){
  const end=new Date(day+"T00:00:00Z");end.setUTCDate(end.getUTCDate()+1);
  const start=new Date(day+"T00:00:00Z");
  if(mode==="month")start.setUTCDate(1);else start.setUTCDate(start.getUTCDate()-(mode==="30"?29:6));
  return {from:start.toISOString(),to:end.toISOString()};
}
function businessAnalyticsDelta(current,previous){
  const a=Number(current),b=Number(previous);
  return Number.isFinite(a)&&Number.isFinite(b)&&b>0?(a-b)/b*100:null;
}
async function loadBusinessAnalytics(force=false){
  const panel=$("businessAnalytics"),body=$("businessAnalyticsBody"),status=$("businessAnalyticsStatus");
  if(!panel||!body||!status)return;
  if(!canViewBusinessAnalytics()){clearBusinessAnalytics();return;}
  panel.hidden=false;
  if(!(window.samaOnline?.()??navigator.onLine)){clearBusinessAnalytics();panel.hidden=false;status.textContent="Connectez-vous à Internet pour consulter les analyses avancées.";return;}
  const mode=$("businessAnalyticsPeriod")?.value||"7",bounds=getBusinessAnalyticsBounds(mode),businessId=currentBusinessId,profile=window.SamaStaffSession.getActiveProfile();
  const key=[businessId,profile.id,mode,bounds.from,bounds.to].join(":");
  if(!force&&key===businessAnalyticsLastKey&&Date.now()-businessAnalyticsLastTime<15000)return;
  const request=++businessAnalyticsRequest;businessAnalyticsLastKey=key;businessAnalyticsLastTime=Date.now();
  body.hidden=true;status.textContent="Chargement des analyses…";
  try{
    const data=await window.SamaGateway.call("get_business_dashboard",bounds);
    if(request!==businessAnalyticsRequest||currentBusinessId!==businessId||!canViewBusinessAnalytics()||window.SamaStaffSession.getActiveProfile()?.id!==profile.id)return;
    if(!data?.periods?.current||!data?.periods?.previous)throw new Error("Analyses indisponibles.");
    const current=data.periods.current,previous=data.periods.previous;
    const locale=$("language")?.value==="en"?"en-GB":"fr-FR";
    const numberFormat=new Intl.NumberFormat(locale,{maximumFractionDigits:1});
    const dateFormat=new Intl.DateTimeFormat(locale,{day:"numeric",month:"short",year:"numeric",timeZone:"Africa/Dakar"});
    $("businessAnalyticsRange").textContent=dateFormat.format(new Date(bounds.from))+" – "+dateFormat.format(new Date(Date.parse(bounds.to)-86400000));
    const margin=Number(current.net)>0?Number(current.profit)/Number(current.net)*100:null;
    const average=Number(current.sales_count)>0?Number(current.gross)/Number(current.sales_count):null;
    const metrics=[["Chiffre d'affaires net",formatMoney(current.net),businessAnalyticsDelta(current.net,previous.net)],["Bénéfice net",formatMoney(current.profit),businessAnalyticsDelta(current.profit,previous.profit)],["Dépenses",formatMoney(current.expenses),businessAnalyticsDelta(current.expenses,previous.expenses)],["Nombre de ventes",numberFormat.format(current.sales_count),businessAnalyticsDelta(current.sales_count,previous.sales_count)],["Panier moyen brut",average===null?"—":formatMoney(average),null],["Marge nette",margin===null?"—":numberFormat.format(margin)+" %",null]];
    $("businessAnalyticsMetrics").innerHTML=metrics.map(([label,value,delta])=>'<article><small>'+escapeHTML(label)+'</small><strong>'+escapeHTML(value)+'</strong>'+(delta===null?'':'<span class="business-analytics-delta">'+escapeHTML((delta>0?"+":"")+numberFormat.format(delta)+" %")+'</span>')+'</article>').join("");
    const chart=$("businessAnalyticsChart"),detail=$("businessAnalyticsChartDetail"),days=Array.isArray(data.days)?data.days:[],peak=Math.max(1,...days.map(d=>Math.abs(Number(d.net)||0)));
    chart.replaceChildren();detail.textContent="";
    for(const [i,d] of days.entries()){
      const amount=Number(d.net)||0,date=new Date(d.date+"T12:00:00Z"),btn=document.createElement("button");btn.type="button";btn.className="business-chart-day";btn.title=dateFormat.format(date)+" : "+formatMoney(amount);btn.setAttribute("aria-label",btn.title);
      const track=document.createElement("span");track.className="business-chart-track";
      const bar=document.createElement("span");bar.className="business-chart-bar";bar.dataset.negative=String(amount<0);bar.style.height=Math.abs(amount)/peak*48+"%";track.append(bar);
      const label=document.createElement("small");label.textContent=days.length<=7||i===0||i===days.length-1||i%7===0?String(date.getUTCDate()):"";
      btn.append(track,label);btn.addEventListener("click",()=>{chart.querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",String(b===btn)));detail.textContent=btn.title;});btn.setAttribute("aria-pressed","false");chart.append(btn);
    }
    const renderRows=(id,rows,display)=>{const target=$(id);target.innerHTML=rows.length?rows.map(display).join(""):'<p class="muted">Aucune donnée disponible</p>';};
    const tops=Array.isArray(data.top_products)?data.top_products:[],topPeak=Math.max(1,...tops.map(r=>Number(r.amount)||0));
    renderRows("businessAnalyticsTop",tops,r=>'<div class="business-analytics-row"><div><strong>'+escapeHTML(r.name||"Produit")+'</strong><strong>'+escapeHTML(formatMoney(r.amount))+'</strong></div><small>'+escapeHTML(numberFormat.format(r.quantity))+' <span>unités vendues</span></small><div class="business-analytics-meter"><span style="width:'+Math.max(0,Math.min(100,Number(r.amount)/topPeak*100))+'%"></span></div></div>');
    const payments=Array.isArray(data.payments)?data.payments:[],payTotal=payments.reduce((n,r)=>n+Number(r.amount||0),0),labels={cash:"Espèces",wave:"Wave",orange_money:"Orange Money",other:"Autre"};
    renderRows("businessAnalyticsPayments",payments,r=>{const share=payTotal>0?Number(r.amount)/payTotal*100:0;return '<div class="business-analytics-row"><div><strong>'+escapeHTML(labels[r.payment_method]||"Autre")+'</strong><strong>'+escapeHTML(formatMoney(r.amount))+'</strong></div><small>'+escapeHTML(numberFormat.format(share))+' %</small><div class="business-analytics-meter"><span style="width:'+Math.max(0,Math.min(100,share))+'%"></span></div></div>';});
    status.textContent="";body.hidden=false;
  }catch(error){if(request===businessAnalyticsRequest){businessAnalyticsLastKey="";status.textContent=error.message||"Analyses indisponibles.";}}
}

let groupRequest=0, groupStamp=0;
function clearGroup(){
  groupRequest++;groupStamp=0;
  $("groupReport").hidden=true;
  $("groupResults").replaceChildren();
  $("groupNotice").textContent="";
}
function groupAllowed(){
  return outletDirectory.length>1 && currentBusinessId && canViewBusinessAnalytics()
    && getEffectiveSubscriptionPlan()==="premium" && window.SamaStaffSession.getActiveProfile()?.role==="owner"
    && !outletDirectory.some(r=>r.business_id===currentBusinessId && r.managed);
}
function showGroupReport(report){
  const area=$("groupResults"),totals=report.totals;
  const add=(parent,tag,value,cls="")=>{
    const el=document.createElement(tag);el.textContent=value;el.className=cls;parent.append(el);return el;
  };
  const money=n=>n==null?"—":Number(n).toLocaleString($("language")?.value==="en"?"en-GB":"fr-FR")+" "+(report.currency==="XOF"?"FCFA":report.currency||"");
  const change=(a,b)=>b>0?((a-b)>0?"+":"")+((a-b)*100/b).toFixed(1).replace(".",",")+" %":"Sans base de comparaison";
  const day=v=>v.split("-").reverse().join("/");
  const included=report.shops.filter(s=>!s.excluded);
  const missing=report.shops.length-included.length;
  $("groupNotice").textContent=(missing?"Total partiel · ":"")+included.length+" / "+report.shops.length+" boutiques · "+day(report.start)+" au "+day(report.end)+" · Données synchronisées";
  const grid=add(area,"div","","groupGrid");
  for(const [label,value] of [["CA net",money(totals.net)],["Bénéfice net",money(totals.profit)],["Dépenses",money(totals.expenses)],["Ventes",totals.sales],["Stocks faibles",totals.alerts],["Références en stock",totals.stock_products??"—"],["Quantités en stock",totals.stock_units??"—"],["Caisses ouvertes",totals.open_registers??"—"],["Caisses fermées",totals.closed_registers??"—"],["Caisses non ouvertes",totals.unopened_registers??"—"],["Espèces comptées à la clôture",money(totals.cash_counted)],["Évolution du CA",change(totals.net,totals.previous)]]){
    const card=add(grid,"div","");add(card,"small",label);add(card,"strong",value);
  }
  add(area,"p","Évolution par rapport à la période précédente de même durée. Les alertes reflètent le stock actuel.");
  add(area,"p","Stocks actuels et caisses du jour, indépendamment de la période sélectionnée.");
  for(const shop of [...included.sort((a,b)=>b.current.net-a.current.net),...report.shops.filter(s=>s.excluded)]){
    const box=add(area,"details","");
    box.open=true;
    const heading=add(box,"summary","");
    const name=add(heading,"span",shop.name);name.setAttribute("data-sama-user-text","");if(shop.main)add(heading,"small","Siège");
    add(heading,"strong",shop.excluded?"Exclue · "+shop.excluded:money(shop.current.net));
    if(shop.excluded){add(box,"p","Cette boutique ne figure pas dans les totaux.");continue}
    const c=shop.current;
    add(box,"p",c.sales_count+" ventes · CA net "+change(c.net,shop.previous.net)+" · Bénéfice "+money(c.profit));
    add(box,"p","Dépenses "+money(c.expenses)+" · Coût des marchandises "+money(c.cost)+" · Retours "+money(c.refunds));
    add(box,"p","Références en stock : "+(shop.stock_products??"—")+" · Quantités en stock : "+(shop.stock_units??"—"));
    add(box,"p","Caisse du jour : "+(shop.cash_status==="open"?"Ouverte":shop.cash_status==="closed"?"Fermée":Object.hasOwn(shop,"cash_status")?"Non ouverte":"Non renseignée"));
    add(box,"p","Espèces comptées à la clôture : "+money(shop.cash_counted));
    add(box,"b","Stock faible · "+shop.alerts+(shop.alerts>5?" (5 plus faibles affichés)":""));
    for(const item of shop.items||[]){const line=add(box,"p","");add(line,"span",item.name).setAttribute("data-sama-user-text","");add(line,"span"," · "+item.qty+" ");add(line,"span","en stock");}
  }
}
async function loadGroup(force=false){
  if(!groupAllowed()){clearGroup();return}
  if(!force && Date.now()-groupStamp<60000)return;
  clearGroup();
  const request=groupRequest,root=currentBusinessId;
  $("groupReport").hidden=false;
  const note=$("groupNotice");
  if(!(window.samaOnline?.()??navigator.onLine)){note.textContent="Revenez en ligne pour consulter les totaux.";return}
  groupStamp=Date.now();
  note.textContent="Calcul des résultats…";
  try{
    const {data,error}=await supabaseClient.rpc("sama_group_report",{p_root:root,p_token:checkoutOwnerSession(),p_period:$("groupPeriod").value});
    if(request!==groupRequest || root!==currentBusinessId || !groupAllowed())return;
    if(data?.child){clearGroup();return}
    if(error || !data?.shops?.length)throw Error();
    showGroupReport(data);
  }catch{
    if(request!==groupRequest)return;
    $("groupResults").replaceChildren();
    note.textContent="Données indisponibles. Vérifiez votre connexion et votre accès Premium depuis la boutique principale.";
  }
}
function setupGroup(){
  $("groupPeriod").addEventListener("change",()=>loadGroup(true));
  $("groupRefresh").addEventListener("click",()=>loadGroup(true));
  window.addEventListener("sama:profile-changed",clearGroup);
  for(const event of ["online","offline"])window.addEventListener(event,()=>loadGroup(true));
}

function setupBusinessAnalytics(){
  setupGroup();
  $("businessAnalyticsPeriod")?.addEventListener("change",()=>loadBusinessAnalytics(true));
  $("businessAnalyticsRefresh")?.addEventListener("click",()=>loadBusinessAnalytics(true));
  window.addEventListener("sama:profile-changed",clearBusinessAnalytics);
  window.addEventListener("offline",()=>loadBusinessAnalytics(true));
}

function renderSamaDashboardVisuals(sales) {
  const now=new Date(), lang=$("language")?.value||"fr";
  const hour=Number(new Intl.DateTimeFormat("en-GB",{timeZone:"Africa/Dakar",hour:"2-digit",hourCycle:"h23"}).format(now));
  const greeting=hour<12?"Bonjour, bienvenue dans votre espace.":hour<18?"Bon après-midi, bienvenue dans votre espace.":"Bonsoir, bienvenue dans votre espace.";
  const welcome=$("samaWelcome");if(welcome && welcome.dataset.source!==greeting){welcome.dataset.source=greeting;welcome.textContent=greeting;}
  const date=$("samaDashboardDate");if(date)date.textContent=new Intl.DateTimeFormat(lang==="en"?"en-GB":"fr-FR",{timeZone:"Africa/Dakar",weekday:"long",day:"numeric",month:"long",year:"numeric"}).format(now);
  const chart=$("samaTrendChart"),total=$("samaTrendTotal");if(!chart||!total)return;
  const today=getDakarDateKey(now);
  const days=Array.from({length:7},(_,i)=>{const d=new Date(today+"T12:00:00Z");d.setUTCDate(d.getUTCDate()-6+i);return {key:getDakarDateKey(d),label:new Intl.DateTimeFormat(lang==="en"?"en-GB":"fr-FR",{weekday:"short",timeZone:"Africa/Dakar"}).format(d),amount:0};});
  const map=new Map(days.map(d=>[d.key,d]));
  for(const sale of sales){const date=new Date(sale.date);const value=Number(sale.total);if(!Number.isFinite(date.getTime())||!Number.isFinite(value)||value<0)continue;const day=map.get(getDakarDateKey(date));if(day)day.amount+=value;}
  const peak=Math.max(1,...days.map(d=>d.amount));total.textContent=formatMoney(days.reduce((sum,d)=>sum+d.amount,0));
  chart.replaceChildren();
  for(const day of days){const item=document.createElement("div");item.className="sama-trend-day";const value=document.createElement("span");value.className="sama-trend-value";value.textContent=new Intl.NumberFormat(lang==="en"?"en-GB":"fr-FR",{notation:"compact",maximumFractionDigits:1}).format(day.amount);const track=document.createElement("div");track.className="sama-trend-track";const bar=document.createElement("div");bar.className="sama-trend-bar";bar.style.height=(day.amount/peak*100)+"%";track.append(bar);const label=document.createElement("small");label.textContent=day.label;item.title=day.key+" : "+formatMoney(day.amount);item.append(value,track,label);chart.append(item);}
}

async function render() {
  if (!db) return;

  const business=currentBusinessId, profile=window.SamaStaffSession?.getActiveProfile?.();
  if(!business || !profile)return;
  const cashier=profile.role==="cashier";
  const [products,sales,expenses] = await Promise.all([
    all("products"), profile.role==="viewer" ? [] : all("sales"), cashier ? [] : all("expenses")
  ]);
  if (business!==currentBusinessId || profile!==window.SamaStaffSession.getActiveProfile())return;

  // Les opérations définitivement rejetées restent dans l'historique local
  // pour audit, mais ne doivent entrer dans aucun total comptable.
  const acceptedSales = sales.filter((sale) => sale.sync_status !== "rejected");
  const acceptedExpenses = expenses.filter((expense) => expense.sync_status !== "rejected");

  window.SamaPilot?.inventory(business,profile,products,acceptedSales);
  const todaySales = dayRecords(acceptedSales);
  const todayExpenses = dayRecords(acceptedExpenses);

  const todayReturns = acceptedSales.flatMap((sale) =>
    (Array.isArray(sale.returns) ? sale.returns : []).map((item) => ({
      ...item,
      saleUnitCost: Number(sale.items?.find(line=>line.id===item.sale_item_id)?.unitCost ?? sale.unitCost ?? 0)
    }))
  ).filter((item) => {
    const date = item.created_at ? new Date(item.created_at) : null;
    return date && !Number.isNaN(date.getTime()) && getDakarDateKey(date) === getDakarDateKey();
  });

  const returnsTotal = todayReturns.reduce(
    (sum, item) => sum + Number(item.refund_amount || 0),
    0
  );

  const returnedCost = todayReturns
    .filter((item) => item.restock === true)
    .reduce((sum, item) => sum + Number(item.saleUnitCost || 0) * Number(item.quantity || 0), 0);

  const grossRevenue = todaySales.reduce(
    (sum, sale) => sum + Number(sale.total || 0),
    0
  );
  const revenue = grossRevenue - returnsTotal;

  const expenseTotal = todayExpenses.reduce(
    (sum, expense) => sum + Number(expense.amount || 0),
    0
  );

  const grossCostOfGoods = todaySales.reduce(
    (sum, sale) =>
      sum +
      (Array.isArray(sale.items)&&sale.items.length?sale.items.reduce((n,line)=>n+Number(line.unitCost||0)*Number(line.quantity||0),0):Number(sale.unitCost||0)*Number(sale.quantity||0)),
    0
  );
  const costOfGoods = grossCostOfGoods - returnedCost;

  const profit = revenue - costOfGoods - expenseTotal;

  const stockCount = products.reduce(
    (sum, product) => sum + Number(product.stock || 0),
    0
  );

  if ($("revenue")) {
    $("revenue").textContent = formatMoney(revenue);
  }

  if ($("expenses")) {
    $("expenses").textContent = cashier ? "—" : formatMoney(expenseTotal);
  }

  if ($("profit")) {
    $("profit").textContent = cashier ? "—" : formatMoney(profit);
  }

  if ($("stockCount")) {
    $("stockCount").textContent = stockCount;
  }

  renderSamaDashboardVisuals(acceptedSales);
  void loadBusinessAnalytics();
  void loadGroup();
  window.dispatchEvent(new Event("sama:performance"));
  transferAccess();
  renderProducts(products);
  showRestock(products,acceptedSales);
  renderSales(acceptedSales);
  renderExpenses(acceptedExpenses);
  renderAlerts(products);
  renderRecent(acceptedSales, acceptedExpenses);

  const select = $("saleProduct");

  if (select) {
    const previous = select.value;

    select.innerHTML =
      '<option value="">Choisir un produit</option>';

    products.forEach((product) => {
      if (Number(product.stock) <= 0) return;

      const option = document.createElement("option");

      option.value = product.id;

      option.textContent =
        `${product.name} — ${formatMoney(product.price)} ` +
        `(Stock : ${product.stock})`;

      select.appendChild(option);
    });

    if (previous) select.value = previous;
  }

  posCatalog=products;drawPos();
  await renderSaleProductResults("", products);
}

let inventoryReportRequest=0,inventoryReportRows=[],inventoryReportsBusy=false;
function clearInventoryReports(){inventoryReportRequest++;inventoryReportRows=[];inventoryReportsBusy=false;if($("inventoryReportsPanel"))$("inventoryReportsPanel").hidden=true;for(const id of ["inventoryReportsList","inventoryReportsStatus"])if($(id))$(id).textContent="";if($("inventoryReportsMore"))$("inventoryReportsMore").hidden=true;}
function inventoryReportDate(value){return new Date(value).toLocaleString($("language")?.value==="en"?"en-GB":"fr-FR",{timeZone:"Africa/Dakar"});}
const inventoryCauses=new Map();
function countCause(p){
  return p.delta>0?"surplus":p.delta<0?(["loss","damage","expired"].includes(p.cause)?p.cause:"variance"):"matched";
}
function countLabel(key){
  return {loss:offlineCopy("Perte","Loss","Lu réer"),damage:offlineCopy("Casse","Damage","Lu yàqu"),expired:offlineCopy("Péremption","Expired","Lu weesu àppam"),variance:offlineCopy("Écart non précisé","Unspecified shortage","Ñàkk buñ leeralul"),surplus:offlineCopy("Excédent","Surplus","Lu ëpp"),matched:offlineCopy("Conforme","Matched","Dëpp na")}[key];
}
function countGroups(lines){
  const groups=new Map();let unknown=0;
  for(const p of lines){
    if(!Number(p.delta))continue;
    const key=countCause(p),g=groups.get(key)||{units:0,value:0};
    g.units+=Math.abs(p.delta);g.value+=Math.abs(p.value_delta||0);
    if(!Number(p.unit_cost))unknown++;
    groups.set(key,g);
  }
  const rows=Array.from(groups,([key,g])=>[countLabel(key),g.units+" "+offlineCopy("unités","units","yëf")+" · "+formatMoney(g.value)]);
  if(unknown)rows.push([offlineCopy("Total partiel · prix d’achat manquants ou nuls","Partial total · missing or zero costs","Njëg yi matul · am na yu amul njëg"),unknown]);
  return rows;
}
function countDraft(){
  const products=new Map(inventoryData.products.map(p=>[p.id,p]));
  return Array.from(inventoryDraft,([product_id,value])=>{
    const p=products.get(product_id),counted=Number(value),delta=counted-Number(p?.stock_quantity);
    return {product_id,counted,delta,expected_updated_at:p?.updated_at,unit_cost:p?.purchase_cost,value_delta:delta*Number(p?.purchase_cost||0),cause:countCause({delta,cause:inventoryCauses.get(product_id)})};
  });
}
function countRecap(rows){
  return [offlineCopy("Produits comptés","Products counted","Produi yi ñu lim")+" · "+rows.length+"/100",...countGroups(rows).map(r=>r.join(" · "))].join("\n");
}
function renderInventoryPreview(){
  $("inventoryPreview").textContent=inventoryDraft.size?countRecap(countDraft()):"";
}
function inventoryReportSummary(r){const s=r.snapshot||{};return [["Produits comptés",s.counted],["Produits conformes",s.matched],["Produits manquants",s.missing],["Produits excédentaires",s.excess],["Valeur des pertes",formatMoney(s.losses)],["Valeur des excédents",formatMoney(s.surpluses)],["Écart financier net",formatMoney(s.net)],...countGroups(s.lines||[])];}
function renderInventoryReports(){
  $("inventoryReportsList").innerHTML=inventoryReportRows.length?inventoryReportRows.map(r=>'<article class="periodic-report-record"><div class="report-record-header"><div><strong>Rapport d’inventaire</strong><small class="muted">'+escapeHTML(inventoryReportDate(r.created_at))+'</small><small class="muted">'+escapeHTML(r.actor_name)+'</small></div><div class="report-record-total"><strong>'+escapeHTML(formatMoney(r.snapshot?.net||0))+'</strong><small>Écart financier net</small></div></div><button type="button" class="button secondary" data-inventory-pdf="'+escapeHTML(r.id)+'">Exporter PDF</button><details class="periodic-report-details"><summary>Voir le rapport</summary><div class="periodic-report-kpis">'+inventoryReportSummary(r).map(([k,v])=>'<div><small>'+escapeHTML(k)+'</small><strong>'+escapeHTML(v??"—")+'</strong></div>').join("")+'</div><p><span>Motif obligatoire</span> : '+escapeHTML(r.reason)+'</p><div class="inventory-report-table"><table><thead><tr><th>Produit</th><th>Stock théorique</th><th>Quantité comptée</th><th>Écart</th><th>'+escapeHTML(offlineCopy("Motif","Reason","Li ko waral"))+'</th><th>Écart financier net</th></tr></thead><tbody>'+(r.snapshot?.lines||[]).map(p=>'<tr><td>'+escapeHTML(p.name)+'</td><td>'+escapeHTML(p.expected)+'</td><td>'+escapeHTML(p.counted)+'</td><td>'+escapeHTML(p.delta)+'</td><td>'+escapeHTML(countLabel(countCause(p)))+'</td><td>'+escapeHTML(p.delta&&!Number(p.unit_cost)?'—':formatMoney(p.value_delta))+'</td></tr>').join("")+'</tbody></table></div><p class="muted">Valorisation au prix d’achat.</p></details></article>').join(""):'<p class="muted">Aucun rapport d’inventaire disponible.</p>';
}
async function loadInventoryReports(more=false){
  const panel=$("inventoryReportsPanel"),status=$("inventoryReportsStatus");if(!panel||!status)return;
  if(!canViewBusinessAnalytics()){clearInventoryReports();return;}
  panel.hidden=false;if(!(window.samaOnline?.()??navigator.onLine)){clearInventoryReports();panel.hidden=false;status.textContent="Connectez-vous à Internet pour consulter les rapports d’inventaire.";return;}
  if(inventoryReportsBusy)return;
  const request=++inventoryReportRequest,business=currentBusinessId,profile=window.SamaStaffSession.getActiveProfile()?.id;
  inventoryReportsBusy=true;status.textContent="Chargement des rapports…";$("inventoryReportsMore").hidden=true;
  if(!more){inventoryReportRows=[];$("inventoryReportsList").textContent="";}
  try{const before=more?inventoryReportRows.at(-1)?.created_at:null;const rows=await window.SamaGateway.call("get_inventory_reports",before?{before}:{});
    if(request!==inventoryReportRequest||currentBusinessId!==business||!canViewBusinessAnalytics()||window.SamaStaffSession.getActiveProfile()?.id!==profile)return;
    if(!Array.isArray(rows))throw new Error("Rapports indisponibles.");
    inventoryReportRows=[...inventoryReportRows,...rows];renderInventoryReports();$("inventoryReportsMore").hidden=rows.length<50;status.textContent="";
  }catch(error){if(request===inventoryReportRequest)status.textContent=error.message||"Rapports indisponibles.";}
  finally{if(request===inventoryReportRequest)inventoryReportsBusy=false;}
}
function exportInventoryReport(r){
  if(!r||!canViewBusinessAnalytics())return;
  const lang=$("language")?.value||"fr",tr=v=>escapeHTML(window.samaTranslateLabel?.(v,lang)||v);
  const popup=window.open("","_blank");if(!popup){$("inventoryReportsStatus").textContent="Autorisez les fenêtres surgissantes pour exporter le PDF.";return;}
  const headings=["Produit","Stock théorique","Quantité comptée","Écart",offlineCopy("Motif","Reason","Li ko waral"),"Prix d'achat (FCFA)","Écart financier net"];
  const summary=inventoryReportSummary(r).map(([k,v])=>'<tr><td>'+tr(k)+'</td><td>'+escapeHTML(v??"—")+'</td></tr>').join("");
  const lines=(r.snapshot?.lines||[]).map(p=>'<tr>'+[p.name,p.expected,p.counted,p.delta,countLabel(countCause(p)),Number(p.unit_cost)?formatMoney(p.unit_cost):"—",p.delta&&!Number(p.unit_cost)?"—":formatMoney(p.value_delta)].map(v=>'<td>'+escapeHTML(v)+'</td>').join("")+'</tr>').join("");
  popup.document.open();popup.document.write('<!doctype html><html lang="'+escapeHTML(lang)+'"><meta charset="utf-8"><title>'+tr("Rapport d’inventaire")+'</title><style>body{font:12px Arial,sans-serif;color:#123c32;margin:32px}header{border-bottom:3px solid #1d765d;padding-bottom:12px}h1{font-size:24px}h2{font-size:16px}table{width:100%;border-collapse:collapse;margin:12px 0}td,th{padding:8px;border-bottom:1px solid #dce7e0;text-align:left;overflow-wrap:anywhere}th{background:#edf5f0}tr{break-inside:avoid}@page{size:A4;margin:15mm}@media print{body{margin:0}thead{display:table-header-group}}</style><body><header><strong>SAMA BUSINESS</strong><h1>'+tr("Rapport d’inventaire")+'</h1><p>'+escapeHTML(inventoryReportDate(r.created_at))+' · '+escapeHTML(r.actor_name)+'</p><p>'+tr("Motif obligatoire")+' : '+escapeHTML(r.reason)+'</p><small>'+escapeHTML(r.id)+'</small></header><h2>'+tr("Synthèse financière")+'</h2><table>'+summary+'</table><h2>'+tr("Inventaire physique")+'</h2><table><thead><tr>'+headings.map(h=>'<th>'+tr(h)+'</th>').join("")+'</tr></thead><tbody>'+lines+'</tbody></table><p>'+tr("Valorisation au prix d’achat.")+'</p></body></html>');popup.document.close();popup.focus();popup.print();
}
function refreshReportArchiveAccess(){
  const role=window.SamaStaffSession?.getActiveProfile?.()?.role;
  const manager=["owner","manager"].includes(role);
  const advanced=manager&&["business","premium"].includes(getEffectiveSubscriptionPlan());
  const permissions={daily:canCurrentProfileViewReports(),weekly:manager,periodic:advanced,inventory:canViewBusinessAnalytics()};
  document.querySelectorAll("#view-reports [data-report-archive],#view-reports .reports-shortcuts [data-report-shortcut]").forEach(node=>{
    const key=node.dataset.reportArchive||node.dataset.reportShortcut;
    node.hidden=!permissions[key];
    if(node.hidden&&node.tagName==="DETAILS")node.open=false;
  });
}
function openReportArchive(key){
  refreshReportArchiveAccess();
  const archive=[...document.querySelectorAll("[data-report-archive]")].find(el=>el.dataset.reportArchive===key);
  if(!archive||archive.hidden)return;
  document.querySelectorAll("[data-report-archive]").forEach(el=>{if(el!==archive)el.open=false;});
  archive.open=true;
  archive.scrollIntoView({behavior:"smooth",block:"start"});
  if(key==="inventory"&&!inventoryReportRows.length)void loadInventoryReports();
}
window.samaOpenReportArchive=openReportArchive;
function setupReportHub(){
  const hub=$("view-reports");if(!hub)return;
  hub.addEventListener("click",e=>{const button=e.target.closest("[data-report-shortcut]");if(button)openReportArchive(button.dataset.reportShortcut);});
  hub.querySelectorAll("[data-report-archive]").forEach(el=>el.addEventListener("toggle",()=>{if(!el.open)return;hub.querySelectorAll("[data-report-archive]").forEach(other=>{if(other!==el)other.open=false;});if(el.dataset.reportArchive==="inventory"&&!inventoryReportRows.length)void loadInventoryReports();}));
  document.querySelector('[data-view="reports"]')?.addEventListener("click",()=>{refreshReportArchiveAccess();hub.querySelectorAll("[data-report-archive]").forEach(el=>el.open=false);hub.scrollIntoView({block:"start"});});
  window.addEventListener("sama:profile-changed",()=>{hub.querySelectorAll("[data-report-archive]").forEach(el=>el.open=false);for(const id of ["reportsList","weeklyReportsList","periodicReportsList","reportsLatestActions"])$(id)?.replaceChildren();if($("reportsLatestDescription"))$("reportsLatestDescription").textContent="Synthèse des ventes et de la caisse";refreshReportArchiveAccess();});
}

function setupInventoryReports(){
  setupReportHub();
  $("inventoryReportsRefresh")?.addEventListener("click",()=>loadInventoryReports());
  $("inventoryReportsMore")?.addEventListener("click",()=>loadInventoryReports(true));
  $("inventoryReportsList")?.addEventListener("click",e=>{const button=e.target.closest("[data-inventory-pdf]");if(button)exportInventoryReport(inventoryReportRows.find(r=>r.id===button.dataset.inventoryPdf));});
  document.querySelector('[data-view="reports"]')?.addEventListener("click",()=>loadInventoryReports());
  window.addEventListener("sama:profile-changed",clearInventoryReports);
  window.addEventListener("offline",()=>{if(!$("inventoryReportsPanel")?.hidden)loadInventoryReports();});
}

let inventoryRequest=0,inventoryData=null,inventoryDraft=new Map(),inventoryBusy=false;
function countKey(){
 const profile=window.SamaStaffSession?.getActiveProfile?.();
 return currentUser?.id&&currentBusinessId&&profile?.id?
  "sama:count113:"+JSON.stringify([currentUser.id,currentBusinessId,profile.role,profile.id]):null;
}
function countNotice(text){$("countNotice").textContent=text;}
function showCountState(){
 const mode=inventoryData?.mode;
 countNotice(mode==="sending"?offlineCopy("Envoi à vérifier dans Rapports avant toute nouvelle validation.","Check Reports before resubmitting.","Xoolal Rapoor yi bala ngay dellu yónnee."):
 mode==="queued"?offlineCopy("Validé sur cet appareil. Envoi en attente de connexion et de synchronisation.","Confirmed locally. Waiting for connection and sync.","Dëggal nañu ko fii. Xaaral jokkoo gi."):
 inventoryData?.saved?offlineCopy("Brouillon enregistré sur cet appareil.","Draft saved on this device.","Denc nañu ko ci appareil bii."):"");
}
function storeCount(mode="draft"){
 const view=inventoryData;
 if(!view?.key||view.key!==countKey()||!canViewBusinessAnalytics())return false;
 try{
  const reason=$("inventoryReason").value;
  if(mode==="draft")view.mode="draft";
  const items=view.products.filter(p=>inventoryDraft.has(p.id)).map(p=>({
   product:{id:p.id,name:p.name,stock_quantity:p.stock_quantity,updated_at:p.updated_at,purchase_cost:p.purchase_cost,sale_price:p.sale_price,low_stock_threshold:p.low_stock_threshold},
   value:inventoryDraft.get(p.id),cause:inventoryCauses.get(p.id)
  }));
  const raw=items.length||reason?JSON.stringify({mode,reason,items}):null;
  if(localStorage.getItem(view.key)!==view.saved){
   countNotice(offlineCopy("Comptage modifié ailleurs. Rouvrez l’application.","Count changed elsewhere. Reopen the app.","Ubbiwaatal aplikasiyoŋ bi."));return false;
  }
  if(raw)localStorage.setItem(view.key,raw);else localStorage.removeItem(view.key);
  view.saved=raw;view.mode=mode;showCountState();return true;
 }catch{
  countNotice(offlineCopy("Sauvegarde impossible. Ne fermez pas l’application.","Save failed. Keep the app open.","Denc bi antuwul. Bul tëj aplikasiyoŋ bi."));return false;
 }
}
function restoreCount(data,raw){
 const saved=JSON.parse(raw);
 if(!saved)return;
 const catalog=new Map(data.products.map(p=>[p.id,p]));
 for(const {product,value,cause} of saved.items){
  // Preserve the version actually counted, even after a cloud refresh.
  catalog.set(product.id,product);
  inventoryDraft.set(product.id,value);
  if(cause)inventoryCauses.set(product.id,cause);
 }
 data.products=[...catalog.values()];data.mode=saved.mode;
 $("inventoryReason").value=saved.reason;
 $("inventoryCountList").closest("details").open=true;
}
async function localCountCatalog(){
 const products=(await all("products")).filter(p=>p.updated_at&&p.is_active!==false&&p.business_id===currentBusinessId)
  .map(p=>({...p,stock_quantity:p.stock,purchase_cost:p.cost,sale_price:p.price,low_stock_threshold:p.threshold}));
 return {products,local:true};
}
async function resumeCount(){
 if(inventoryBusy||!canViewBusinessAnalytics()||!window.SamaStaffSession.getSessionToken?.()||!(window.samaOnline?.()??navigator.onLine))return;
 const key=countKey();
 if(!key||JSON.parse(localStorage.getItem(key))?.mode!=="queued")return;
 if(!inventoryData)await loadAdvancedInventory();
 if(inventoryData?.key===key&&inventoryData.mode==="queued")await submitAdvancedInventory(true);
}
function clearAdvancedInventory(){
  countNotice("");
  inventoryRequest++;inventoryData=null;inventoryDraft.clear();inventoryCauses.clear();$("inventoryPreview").textContent="";
  if($("advancedInventory"))$("advancedInventory").hidden=true;
  if($("inventoryContent"))$("inventoryContent").hidden=true;
  for(const id of ["inventoryMetrics","inventoryCountList","inventoryMovements","inventoryStatus"])if($(id))$(id).textContent="";
  if($("inventoryReason"))$("inventoryReason").value="";
  if($("inventorySearch"))$("inventorySearch").value="";
}
function renderInventoryCountRows(){
  if(!inventoryData)return;
  $("inventoryHelp").textContent=offlineCopy("Comptez les articles encore vendables. En cas de manque, choisissez un motif par produit.","Count sellable items. Choose one reason per shortage.","Limal yi ñu mën a jaay. Su dara dee ñàkk, tànnal li ko waral.");
  const query=($("inventorySearch")?.value||"").trim().toLocaleLowerCase();
  const rows=inventoryData.products.filter(p=>p.is_active!==false&&String(p.name).toLocaleLowerCase().includes(query));
  $("inventoryCountList").innerHTML=rows.length?rows.map(p=>'<div class="inventory-count-row"><div><strong data-sama-user-text>'+escapeHTML(p.name)+'</strong><small><span>Stock théorique</span> : '+escapeHTML(p.stock_quantity)+'</small></div><div><label for="count-'+escapeHTML(p.id)+'">Quantité comptée</label><input id="count-'+escapeHTML(p.id)+'" data-count-product="'+escapeHTML(p.id)+'" type="number" min="0" max="1000000000" step="1" inputmode="numeric" value="'+escapeHTML(inventoryDraft.get(p.id)||"")+'"><small data-inventory-delta="'+escapeHTML(p.id)+'"></small></div></div>').join(""):'<p class="muted">Aucun produit trouvé.</p>';
  for(const p of rows)if(inventoryDraft.has(p.id))updateInventoryDelta(p.id);
  renderInventoryPreview();
}
function updateInventoryDelta(id){
  const target=document.querySelector('[data-inventory-delta="'+id+'"]'),p=inventoryData?.products.find(r=>r.id===id),value=inventoryDraft.get(id);
  if(!p||!target)return;
  const d=Number(value)-Number(p.stock_quantity),row=target.closest(".inventory-count-row");
  row.querySelector("select")?.remove();
  target.textContent=value===undefined?"":(d>0?"+":"")+d;
  if(value===undefined||d>=0){inventoryCauses.delete(id);return;}
  const select=document.createElement("select");
  select.dataset.countCause=id;
  select.style.cssText="grid-column:1/-1;width:100%;min-height:44px";
  select.setAttribute("aria-label",offlineCopy("Motif","Reason","Li ko waral")+" · "+p.name);
  for(const key of ["variance","loss","damage","expired"])select.add(new Option(countLabel(key),key));
  select.value=inventoryCauses.get(id)||"variance";
  row.append(select);
}
async function loadAdvancedInventory(force=false){
  const panel=$("advancedInventory"),status=$("inventoryStatus");
  if(!panel||!status)return;
  if(!canViewBusinessAnalytics()){clearAdvancedInventory();return;}
  panel.hidden=false;
  if(inventoryBusy)return;
  const businessId=currentBusinessId,profile=window.SamaStaffSession.getActiveProfile(),key=countKey();
  if(!key)return;
  if(!force&&inventoryData?.key===key&&(!inventoryData.local||inventoryData.saved||inventoryDraft.size||!(window.samaOnline?.()??navigator.onLine)||!window.SamaStaffSession.getSessionToken?.()))return;
  const request=++inventoryRequest;
  try{
    if(force&&inventoryData?.key===key&&(inventoryDraft.size||inventoryData.saved||$("inventoryReason").value)){
      if(!confirm(offlineCopy("Effacer ce comptage local et recharger le stock ?","Discard this count and reload stock?","Far lim bii te yeesal stok bi ?")))return;
      if(localStorage.getItem(key)===inventoryData.saved)localStorage.removeItem(key);
    }
    inventoryData=null;inventoryDraft.clear();inventoryCauses.clear();$("inventoryReason").value="";
    countNotice("");$("inventoryPreview").textContent="";$("inventoryContent").hidden=true;status.textContent="Chargement du stock…";
    let data;
    if((window.samaOnline?.()??navigator.onLine)&&window.SamaStaffSession.getSessionToken?.()){
      try{
        data=await window.SamaGateway.call("get_inventory_overview");
        if(data?.truncated&&request===inventoryRequest){
          data.products=await window.SamaGateway.call("get_products");data.truncated=false;
        }
      }catch(error){
        if(isPermanentSyncFailure(error))throw error;
        data=await localCountCatalog();
      }
    }else data=await localCountCatalog();
    if(request!==inventoryRequest||businessId!==currentBusinessId||!canViewBusinessAnalytics()||window.SamaStaffSession.getActiveProfile()?.id!==profile.id)return;
    if(!Array.isArray(data?.products))throw new Error("Inventaire indisponible.");
    if(countKey()!==key)return;
    const saved=localStorage.getItem(key);
    $("inventoryMetrics").hidden=!!saved;
    restoreCount(data,saved);
    inventoryData={...data,businessId,profileId:profile.id,key,saved};
    showCountState();
    const active=data.products.filter(p=>p.is_active!==false),sum=fn=>active.reduce((n,p)=>n+fn(p),0);
    const metrics=[["Références actives",active.length],["Produits en stock",sum(p=>Number(p.stock_quantity)||0)],["Valeur du stock au coût",formatMoney(sum(p=>Number(p.stock_quantity)*Number(p.purchase_cost)))],["Valeur de vente potentielle",formatMoney(sum(p=>Number(p.stock_quantity)*Number(p.sale_price)))],["Stock bas",active.filter(p=>Number(p.stock_quantity)>0&&Number(p.stock_quantity)<=Number(p.low_stock_threshold??5)).length],["Rupture",active.filter(p=>Number(p.stock_quantity)<=0).length]];
    $("inventoryMetrics").innerHTML=metrics.map(([label,value])=>'<article><small>'+escapeHTML(label)+'</small><strong>'+escapeHTML(value)+'</strong></article>').join("");
    renderInventoryCountRows();
    const names=new Map(data.products.map(p=>[p.id,p.name])),staff=new Map((data.staff||[]).map(p=>[p.id,p.full_name])),labels={opening:"Stock initial",sale:"Vente",adjustment:"Correction",return:"Retour",purchase:"Entrée de stock"};
    $("inventoryMovements").innerHTML=(data.movements||[]).map(m=>'<div class="inventory-movement"><div><strong>'+escapeHTML(names.get(m.product_id)||"Produit archivé")+'</strong><small><span>'+escapeHTML(labels[m.movement_type]||m.movement_type)+'</span> · '+escapeHTML(new Date(m.occurred_at).toLocaleString("fr-FR",{timeZone:"Africa/Dakar"}))+'</small><small>'+escapeHTML(staff.get(m.performed_by_staff_id)||"—")+'</small>'+(m.reason?'<small>'+escapeHTML(m.reason)+'</small>':'')+'</div><strong data-negative="'+String(Number(m.quantity_delta)<0)+'">'+escapeHTML((Number(m.quantity_delta)>0?"+":"")+m.quantity_delta)+'</strong></div>').join("")||'<p class="muted">Aucun mouvement enregistré.</p>';
    status.textContent=data.truncated?"Affichage limité aux 500 premières références : les totaux sont partiels.":"";
    if(data.local){
      status.textContent=data.products.length?offlineCopy("Stock local · produits déjà synchronisés uniquement.","Local stock · synced products only.","Stok bi ci appareil bi · produi yi jot a jokkoo rekk."):offlineCopy("Connectez-vous pour charger les produits.","Connect to load products.","Jokkoole ngir yeb produi yi.");
      $("inventoryMovements").textContent=offlineCopy("Historique en ligne uniquement.","History available online only.","Jokkoole ngir gis jaar-jaaru stok bi.");
    }
    $("inventoryContent").hidden=false;
  }catch(error){if(request===inventoryRequest)status.textContent=error.message||"Inventaire indisponible.";}
}
async function submitAdvancedInventory(automatic=false){
  if(inventoryBusy||!inventoryData||!canViewBusinessAnalytics())return;
  const online=(window.samaOnline?.()??navigator.onLine)&&!!window.SamaStaffSession.getSessionToken?.();
  if(automatic&&(!online||inventoryData.mode!=="queued"))return;
  const status=$("inventoryStatus"),button=$("inventorySubmit"),reason=$("inventoryReason").value.trim();
  const draft=countDraft(),lines=draft.map(({product_id,counted,expected_updated_at,cause})=>({product_id,counted,expected_updated_at,cause}));
  if(lines.length>100){status.textContent="Limite de 100 produits par validation dépassée.";return;}
  if(!lines.length||reason.length<5||reason.length>200||lines.some(r=>!Number.isSafeInteger(r.counted)||r.counted<0||r.counted>1000000000||!r.expected_updated_at)){status.textContent="Vérifiez les quantités et le motif du comptage.";return;}
  const businessId=currentBusinessId,request=inventoryRequest,profileId=inventoryData.profileId;
  const view=inventoryData;
  const same=()=>view.key===countKey()&&request===inventoryRequest&&businessId===currentBusinessId&&profileId===window.SamaStaffSession.getActiveProfile()?.id&&canViewBusinessAnalytics();
  if(!same()||inventoryData.businessId!==businessId)return;
  inventoryBusy=true;button.disabled=true;$("inventoryContent").inert=true;
  try{
    if(!online){
      if(confirm(countRecap(draft)+"\n"+offlineCopy("Envoyer automatiquement dès la reconnexion de cet espace ?","Submit automatically when this profile reconnects?","Yónnee bés bu espace bii jokkoowaat ?")))storeCount("queued");
      return;
    }
    const pending=(await all("sync_queue")).some(o=>o.business_id===businessId&&["sale","product","purchase","return","credit"].includes(o.entity));
    if(!same())return;
    if(pending){status.textContent="Synchronisez les opérations en attente avant de valider l’inventaire.";return;}
    if(!automatic&&view.mode==="sending"&&!confirm(offlineCopy("Avez-vous vérifié dans Rapports que cet inventaire est absent ?","Have you checked that this count is absent from Reports?","Ndax seet nga ne lim bi nekkul ci Rapoor yi ?")))return;
    if(!automatic&&!confirm(countRecap(draft)+"\n"+offlineCopy("Confirmer la correction des stocks comptés ?","Confirm stock changes?","Ndax nga dëggal coppite yi ?")))return;
    if(automatic){
      const catalog=await window.SamaGateway.call("get_products");
      if(!same()||!Array.isArray(catalog))return;
      const live=new Map(catalog.map(p=>[p.id,p]));
      const changed=draft.filter(p=>{const now=live.get(p.product_id);return !now||now.updated_at!==p.expected_updated_at||Number(now.stock_quantity)!==p.counted-p.delta;});
      if(changed.length){
        if(storeCount())status.textContent=offlineCopy("Stock modifié. Recomptez après actualisation · ","Stock changed. Refresh and recount · ","Stok bi soppeeku na. Yeesal te limaat · ")+changed.map(p=>view.products.find(x=>x.id===p.product_id).name).join(", ");
        return;
      }
    }
    if(!same()||!storeCount("sending"))return;
    status.textContent="Enregistrement...";
    const result=await window.SamaGateway.call("submit_inventory_count",{lines,reason});
    if(!result?.report_id)throw new Error("Inventaire indisponible.");
    if(localStorage.getItem(view.key)===view.saved)localStorage.removeItem(view.key);
    if(!same())return;
    countNotice("");
    inventoryDraft.clear();inventoryCauses.clear();inventoryData=null;clearInventoryReports();
    $("inventoryReason").value="";$("inventoryContent").hidden=true;$("inventoryPreview").textContent="";
    try{await syncProductsFromCloud();if(same())await render();}catch{
      if(same())status.textContent=offlineCopy("Inventaire enregistré. Actualisez le stock.","Saved. Refresh stock.","Denc nañu ko. Yeesalal stok bi.");return;
    }
    if(!same())return;
    inventoryBusy=false;await loadAdvancedInventory(true);
    if(request+1===inventoryRequest&&businessId===currentBusinessId)status.textContent="Inventaire enregistré. Rapport disponible dans Rapports. "+status.textContent;
  }catch(error){if(same())status.textContent=error.message||"Inventaire indisponible.";}
  finally{inventoryBusy=false;button.disabled=false;$("inventoryContent").inert=false;}
}

let transferVersion=0;
function transferAllowed(){
 return outletDirectory.length>1 && canViewBusinessAnalytics() && getEffectiveSubscriptionPlan()==="premium" && window.SamaStaffSession.getActiveProfile()?.role==="owner";
}
function resetTransfers(){
 transferVersion++;
 $("transferBox").hidden=true;
 $("transferContent").replaceChildren();
 $("transferStatus").textContent="";
 $("transferOpen").disabled=false;
}
function transferAccess(){
 if(!transferAllowed())resetTransfers();
 else $("transferBox").hidden=false;
}
function setupTransfers(){
 $("transferOpen").onclick=()=>openTransfers();
 window.addEventListener("sama:profile-changed",resetTransfers);
 window.addEventListener("offline",()=>{resetTransfers();transferAccess();if(transferAllowed())$("transferStatus").textContent="Connexion requise.";});
}
async function openTransfers(notice=""){
 if(!transferAllowed())return resetTransfers();
 const version=++transferVersion, business=currentBusinessId, profile=window.SamaStaffSession.getActiveProfile();
 const valid=()=>version===transferVersion && currentBusinessId===business && transferAllowed() && profile===window.SamaStaffSession.getActiveProfile();
 const area=$("transferContent"),status=$("transferStatus"),open=$("transferOpen");
 area.replaceChildren();status.textContent="Chargement…";open.disabled=true;
 async function call(args){
   if(!(window.samaOnline?.()??navigator.onLine) || !valid())throw Error("Connexion et profil propriétaire requis.");
   const {data,error}=await supabaseClient.rpc("sama_transfer",{p_business:business,p_token:checkoutOwnerSession(),...args});
   if(error)throw error;
   return data;
 }
 let data;
 try{data=await call({});}
 catch(e){if(valid())status.textContent=notice+" "+e.message;return}
 finally{if(valid())open.disabled=false}
 if(!valid())return;
 status.textContent=notice||"Stock serveur · Les transferts nécessitent une connexion.";
 function add(parent,tag,value=""){
   const node=document.createElement(tag);node.textContent=value;parent.append(node);return node;
 }
 function select(parent,title,rows){
   const input=add(add(parent,"label",title),"select");
   input.required=true;input.add(new Option("Choisir…",""));
   for(const r of rows)input.add(new Option(r.name+(r.sku?" · "+r.sku:"")+(r.stock!=null?" · Stock "+r.stock:""),r.id));
   return input;
 }
 function amount(parent,title,min,max){
   const q=add(add(parent,"label",title),"input");
   Object.assign(q,{type:"number",inputMode:"numeric",min:String(min),max:String(max),required:true,step:"1"});return q;
 }
 let busy=false;
 async function save(args,question,form){
   if(busy||!valid()||!confirm(question))return;
   busy=true;open.disabled=true;
   const msg=form.querySelector('[role="status"]');
   msg.textContent="Vérification…";
   let done=false;
   try{
     if(window.__samaSyncRunning||(await all("sync_queue")).some(o=>o.business_id===business))throw Error("Terminez la synchronisation de cette boutique.");
     await call(args);done=true;
     if(!valid())return;
     area.replaceChildren();status.textContent="Transfert enregistré. Mise à jour du stock…";
     await syncProductsFromCloud();
     if(!valid())return;
     await render();
     if(valid()){void loadGroup(true);await openTransfers("Transfert enregistré · Stock actualisé.");}
   }catch(e){
     if(!valid())return;
     if(done)status.textContent="Transfert enregistré. Synchronisez le stock avant toute vente.";
     else msg.textContent=e.code==="P0001"||e.message?.startsWith("Terminez")?e.message:"Vérifiez l’historique avant de réessayer. "+e.message;
   }finally{busy=false;if(valid())open.disabled=false}
 }
 function submit(form,text,action){
   add(form,"button",text).type="submit";
   add(form,"p").setAttribute("role","status");
   form.onsubmit=e=>{e.preventDefault();action()};
 }
 if(data.peers.length){
   const section=add(area,"details");add(section,"summary","Nouvel envoi");
   const form=add(section,"form"),destination=select(form,"Boutique destinataire",data.peers);
   const list=add(form,"div"),rows=[],key=crypto.randomUUID();
   const more=add(form,"button","+ Ajouter un produit");more.type="button";
   function row(){
     if(rows.length>=50)return;
     const line=add(list,"fieldset"),product=select(line,"Produit à expédier",data.products.filter(p=>p.stock>=1)),q=amount(line,"Quantité",1,99999999);
     product.onchange=()=>q.max=String(Math.floor(data.products.find(p=>p.id===product.value)?.stock||0));
     const entry={product,q};rows.push(entry);
     const remove=add(line,"button","Retirer");remove.type="button";
     remove.onclick=()=>{if(rows.length>1){rows.splice(rows.indexOf(entry),1);line.remove()}};
   }
   row();more.onclick=row;
   add(form,"p","Le stock de départ diminue dès l’envoi. La réception se confirme dans la boutique destinataire.");
   submit(form,"Confirmer l’envoi",()=>save({p_action:"send",p_id:key,p_target:destination.value,p_items:rows.map(r=>({id:r.product.value,qty:Number(r.q.value)}))},"Expédier vers "+destination.selectedOptions[0].text+" ?\n"+rows.map(r=>r.product.selectedOptions[0].text+" × "+r.q.value).join("\n"),form));
 }else add(area,"p","Aucune autre boutique Premium active.");
 add(area,"h3","Historique · "+data.history.length+" / 100");
 if(!data.history.length)add(area,"p","Aucun transfert enregistré.");
 for(const t of data.history){
   const entry=add(area,"details"),date=v=>new Date(v).toLocaleString("fr-FR",{timeZone:"Africa/Dakar"});
   const gaps=t.receipt?.some(r=>r.qty!==t.lines.find(l=>l.id===r.source)?.qty);
   add(entry,"summary",(t.incoming?"De ":"Vers ")+t.partner+" · "+(t.received_at?(gaps?"Reçu avec écart":"Reçu"):t.incoming?"À réceptionner":"En transit"));
   add(entry,"small",date(t.sent_at)+" · "+t.id.slice(0,8));
   for(const l of t.lines){
     const r=t.receipt?.find(v=>v.source===l.id);
     add(entry,"p",l.name+" × "+l.qty+(r?" → "+r.name+" × "+r.qty+" · Manque "+(l.qty-r.qty):""));
   }
   if(t.received_at)add(entry,"p","Réception le "+date(t.received_at)+(t.note?" · "+t.note:""));
   if(!t.incoming||t.received_at)continue;
   const form=add(entry,"form");
   add(form,"p","Associez chaque article à un produit existant ici. Créez les produits manquants avant la réception. Seules les unités reçues seront ajoutées.");
   const rows=t.lines.map(l=>{
     const line=add(form,"fieldset");add(line,"legend",l.name+" · "+l.qty+" envoyés");
     return {source:l.id,product:select(line,"Produit dans cette boutique",data.products),q:amount(line,"Quantité reçue",0,l.qty)};
   });
   const note=add(add(form,"label","Motif obligatoire en cas de manque"),"textarea");note.maxLength=300;
   submit(form,"Clôturer la réception",()=>save({p_action:"receive",p_id:t.id,p_items:rows.map(r=>({source:r.source,id:r.product.value,qty:Number(r.q.value)})),p_note:note.value.trim()},"Réception définitive. Les unités manquantes resteront en écart.\n"+rows.map(r=>r.product.selectedOptions[0].text+" + "+r.q.value).join("\n"),form));
 }
}

function setupAdvancedInventory(){
  setupTransfers();
  $("inventoryRefresh")?.addEventListener("click",()=>loadAdvancedInventory(true));
  $("inventorySearch")?.addEventListener("input",renderInventoryCountRows);
  $("inventoryCountList")?.addEventListener("input",event=>{const id=event.target.dataset.countProduct;if(!id)return;const value=event.target.value;if(value==="")inventoryDraft.delete(id);else inventoryDraft.set(id,value);updateInventoryDelta(id);renderInventoryPreview();storeCount();});
  $("inventoryCountList")?.addEventListener("change",e=>{const id=e.target.dataset.countCause;if(id&&inventoryDraft.has(id)){inventoryCauses.set(id,e.target.value);renderInventoryPreview();storeCount();}});
  $("language")?.addEventListener("change",()=>{if(restockView)void render();if(inventoryData)renderInventoryCountRows();if(inventoryReportRows.length)renderInventoryReports();});
  $("inventoryReason")?.addEventListener("input",()=>storeCount());
  $("inventorySubmit")?.addEventListener("click",()=>submitAdvancedInventory());
  window.addEventListener("sama:profile-changed",clearAdvancedInventory);
  // A fresh PIN session may be needed after offline login. Wait for the
  // product view and subscription to be ready before draining its queue.
  let checkedProfile=null;
  window.addEventListener("sama:profile-changed",()=>{checkedProfile=null;});
  window.addEventListener("sama:inventory-ready",()=>{
    const profile=window.SamaStaffSession?.getActiveProfile?.();
    if(!profile||profile===checkedProfile||!canViewBusinessAnalytics()||!window.SamaStaffSession.getSessionToken?.())return;
    checkedProfile=profile;
    try{
      if(JSON.parse(localStorage.getItem(countKey()))?.mode==="queued")void syncPendingOperations();
    }catch{countNotice(offlineCopy("Lecture du comptage impossible.","Cannot read count.","Mëneesul a jàng lim bi."));}
  });
  window.addEventListener("offline",()=>loadAdvancedInventory());
  document.querySelector('[data-view="products"]')?.addEventListener("click",()=>loadAdvancedInventory());
}

let supplierDebtRequest=0,supplierDebtRows=[],supplierPaymentBusy=false;
function refreshSupplierDebtAccess(){const panel=$("supplierDebtPanel");if(!panel)return;panel.hidden=!purchaseAllowed();if(panel.hidden){supplierDebtRequest++;supplierDebtRows=[];$("supplierDebtList").replaceChildren();$("supplierDebtTotal").textContent=formatMoney(0);}}
async function loadSupplierDebts(){
 refreshSupplierDebtAccess();if(!purchaseAllowed())return;
 const status=$("supplierDebtStatus"),list=$("supplierDebtList"),request=++supplierDebtRequest,business=currentBusinessId;
 if(!(window.samaOnline?.()??navigator.onLine)){list.replaceChildren();status.textContent="Connexion Internet nécessaire.";return;}
 status.textContent="Chargement...";
 try{const rows=await window.SamaGateway.call("get_supplier_debts");if(request!==supplierDebtRequest||business!==currentBusinessId||!purchaseAllowed())return;
 if(!Array.isArray(rows))throw Error("Historique indisponible.");supplierDebtRows=rows;$("supplierDebtTotal").textContent=formatMoney(supplierDebtRows.reduce((n,r)=>n+Number(r.remaining),0));
 list.innerHTML=supplierDebtRows.map(r=>'<details class="reports-archive"><summary><span class="reports-archive-copy"><strong>'+escapeHTML(r.supplier_name)+'</strong><small>'+escapeHTML(r.invoice_reference||inventoryReportDate(r.created_at))+'</small></span><strong>'+escapeHTML(formatMoney(r.remaining))+'</strong></summary><div class="reports-archive-body"><div class="report-line"><span>Montant initial</span><strong>'+escapeHTML(formatMoney(r.total))+'</strong></div><div class="report-line"><span>Déjà payé</span><strong>'+escapeHTML(formatMoney(r.paid))+'</strong></div>'+ (r.payments||[]).map(p=>'<div class="report-line"><span>'+escapeHTML(inventoryReportDate(p.created_at))+' · '+escapeHTML(({cash:"Espèces",wave:"Wave",orange_money:"Orange Money",other:"Autre"})[p.payment_method]||p.payment_method)+'</span><strong>'+escapeHTML(formatMoney(p.amount))+'</strong></div>').join("")+(Number(r.remaining)>0?'<form data-supplier-payment="'+escapeHTML(r.id)+'"><label>Montant du règlement (FCFA)<input name="amount" type="number" min="1" max="'+escapeHTML(r.remaining)+'" step="1" required></label><label>Mode de paiement<select name="method"><option value="cash">Espèces</option><option value="wave">Wave</option><option value="orange_money">Orange Money</option><option value="other">Autre</option></select></label><button type="submit">Enregistrer le règlement</button><p role="status"></p></form>':'<p class="success">Dette soldée</p>')+'</div></details>').join("")||'<p class="muted">Aucune dette fournisseur enregistrée.</p>';status.textContent="";return true;
 }catch(e){if(request===supplierDebtRequest)status.textContent=e.message||"Historique indisponible.";}
}
// Même référence après rechargement ou nouvelle tentative dans un autre onglet.
function supplierPaymentReference(business,purchase,balance,amount,method){
 const id=["supplier-payment",business,purchase,balance,amount,method].join(":");
 return new Promise((resolve,reject)=>{
   const tx=db.transaction("app_context","readwrite"),store=tx.objectStore("app_context");
   const read=store.get(id);
   let key;
   read.onsuccess=()=>{
     key=read.result?.key||crypto.randomUUID();
     if(!read.result)store.put({id,key});
   };
   tx.oncomplete=()=>resolve(key);
   tx.onabort=()=>reject(Error("Référence non enregistrée. Vérifiez le stockage du téléphone."));
 });
}
function supplierPaymentPreview(balance,amount,method){
 const label={cash:"Espèces",wave:"Wave",orange_money:"Orange Money",other:"Autre"}[method];
 if(!label||!Number.isSafeInteger(balance)||!Number.isSafeInteger(amount)||amount<1||amount>balance)
   throw Error("Vérifiez le montant et le mode de règlement.");
 return formatMoney(amount)+" · "+label+"\nReste à payer après règlement · "+formatMoney(balance-amount)+"\n"+
   (method==="cash"?"Sortie de caisse · "+formatMoney(amount):"Aucun retrait de la caisse.");
}
async function submitSupplierPayment(e){
 const form=e.target.closest("[data-supplier-payment]");
 if(!form)return;
 e.preventDefault();
 if(supplierPaymentBusy||!purchaseAllowed())return;
 const status=form.querySelector('[role="status"]'),button=form.querySelector("button");
 if(!(window.samaOnline?.()??navigator.onLine)){status.textContent="Connexion Internet nécessaire.";return}
 const id=form.dataset.supplierPayment,amount=Number(form.elements.amount.value),method=form.elements.method.value;
 const row=supplierDebtRows.find(x=>x.id===id),balance=Number(row?.remaining);
 const business=currentBusinessId,profile=window.SamaStaffSession.getActiveProfile();
 const same=()=>business===currentBusinessId&&profile===window.SamaStaffSession.getActiveProfile()&&purchaseAllowed();
 let sent=false,confirmed=false;
 supplierPaymentBusy=true;
 button.disabled=true;
 try{
   const preview=supplierPaymentPreview(balance,amount,method);
   if(!confirm("Confirmer le règlement à "+row.supplier_name+" ?\n"+preview))return;
   status.textContent="Vérification du solde…";
   const key=await supplierPaymentReference(business,id,balance,amount,method);
   if(!same())return;
   const debts=await window.SamaGateway.call("get_supplier_debts");
   if(!same())return;
   if(!Array.isArray(debts)||Number(debts.find(x=>x.id===id)?.remaining)!==balance){
     await loadSupplierDebts();
     if(same())await refreshCashInterface();
     if(same())$("supplierDebtStatus").textContent="Solde modifié. Vérifiez l’historique avant de payer à nouveau.";
     return;
   }
   sent=true;
   const result=await window.SamaGateway.call("pay_supplier",{id:key,purchase_id:id,amount,method});
   if(!same())return;
   if(result?.id!==key)throw Error("Confirmation absente.");
   confirmed=true;
   const refreshed=await loadSupplierDebts();
   if(!same())return;
   await refreshCashInterface();
   if(!same())return;
   const current=supplierDebtRows.find(x=>x.id===id);
   const message=result.replayed?"Règlement déjà enregistré.":"Règlement enregistré.";
   $("supplierDebtStatus").textContent=message+(refreshed&&current?
     " Reste à payer · "+formatMoney(current.remaining):" Actualisez l’historique avant de continuer.");
 }catch(err){
   if(!same())return;
   status.textContent=err.message||"Opération impossible.";
   if(sent)$("supplierDebtStatus").textContent=confirmed?"Règlement enregistré. Actualisez la caisse.":
     "Vérifiez l’historique avant toute nouvelle tentative.";
 }finally{supplierPaymentBusy=false;button.disabled=confirmed;}
}
function setupSupplierDebts(){
 $("supplierDebtRefresh")?.addEventListener("click",loadSupplierDebts);
 document.querySelector('[data-view="products"]')?.addEventListener("click",loadSupplierDebts);
 $("supplierDebtList")?.addEventListener("submit",submitSupplierPayment);
 window.addEventListener("sama:profile-changed",()=>{supplierDebtRequest++;supplierDebtRows=[];$("supplierDebtList")?.replaceChildren();refreshSupplierDebtAccess();});
}

// One IndexedDB transaction for stock, refund, cash snapshot and replay.
async function saveTrade(entity,payload,profile,business,order=null){
  const purchase=entity==="purchase";
  const same=()=>business===currentBusinessId && profile===window.SamaStaffSession.getActiveProfile();
  if(!same() || !profile?.id || !business || !subscriptionAllowsNewWrites(currentSubscription) ||
    (purchase?!purchaseAllowed():entity!=="return" || !canOperateRegister(profile.role)))
    throw Error("Espace ou forfait non autorisé.");
  const needsRegister=!purchase || payload.payment==="cash";
  const register=needsRegister?await window.SamaFeatures.getTodayRegister():null;
  const now=new Date(),date=now.toISOString(),day=register?.business_date||getDakarDateKey(now);
  if(needsRegister && (!register?.id || register.status!=="open" ||
      register.business_id!==business || Date.parse(register.opened_at)>now.getTime()))
    throw Error("Ouvre la caisse du jour avant cette opération.");
  const id=purchase?payload.id:payload.return_id;
  const op={id,business_id:business,operator_id:profile.id,operator_role:profile.role,operator_name:profile.full_name,
    entity,action:purchase?"submit_purchase":"process_sale_return",status:"pending",attempts:0,createdAt:date,updatedAt:date,
    payload:{...payload,occurred_at:date,register_id:register?.id||null}};
  await new Promise((resolve,reject)=>{
    let failure;
    const tx=db.transaction(["products","sales","sync_queue","app_context"],"readwrite");
    const queue=tx.objectStore("sync_queue"),ctx=tx.objectStore("app_context");
    tx.oncomplete=resolve;
    tx.onabort=()=>reject(failure||tx.error||Error("Enregistrement local interrompu."));
    const stop=message=>{failure=Error(message);tx.abort()};
    const read=(store,key,fn)=>{
      const req=store.get(key);
      req.onsuccess=()=>{
        if(!same())return stop("Espace modifié.");
        try{fn(req.result)}catch(e){stop(e.message)}
      };
    };
    const stock=(productId,qty,cost)=>{
      const products=tx.objectStore("products");
      read(products,productId,p=>{
        const old=Number(p?.stock),total=old+qty;
        if(!p || p.business_id!==business || p.is_active===false || !Number.isSafeInteger(total) || old<0 || total<=0)
          return stop("Produit indisponible. Actualise le stock.");
        if(purchase){
          const value=old*Number(p.cost||0)+qty*cost;
          if(!Number.isSafeInteger(value))return stop("Montant invalide.");
          p.cost=Math.round(value/total);
        }
        products.put({...p,stock:total});
      });
    };
    const write=()=>{
      if(purchase){
        if(order)read(ctx,order.id,prior=>{
          if(!purchaseAllowed())return stop("Accès refusé.");
          ctx.put(receiveOrder(prior,order.revision,payload,business,date));
        });
        for(const line of payload.lines)stock(line.product_id,line.quantity,line.unit_cost);
        op.amount=payload.lines.reduce((n,line)=>n+line.quantity*line.unit_cost,0);
        if(needsRegister){
          const key="cash-purchases:"+business+":"+day;
          read(ctx,key,prior=>ctx.put({id:key,total:Number(prior?.total||0)+op.amount}));
        }
        savePending(tx,op);
        return;
      }
      const sales=tx.objectStore("sales");
      read(sales,payload.sale_id,sale=>{
        const item=sale?.items?.find(x=>x.id===payload.sale_item_id),qty=payload.quantity;
        if(!item || sale.payment==="credit" || sale.business_id!==business || sale.status!=="completed" || sale.returnsIncomplete ||
          !Number.isSafeInteger(qty) || qty<1 || qty+Number(item.returnedQuantity||0)>Number(item.quantity) ||
          (sale.returns||[]).some(x=>x.id===id))return stop("Quantité déjà retournée ou détail indisponible.");
        const amount=Number(item.unitPrice)*qty;
        if(!Number.isSafeInteger(amount)||amount<=0)return stop("Remboursement invalide.");
        const row={...payload,id,business_id:business,product_id:item.productId,refund_amount:amount,created_at:date};
        item.returnedQuantity=Number(item.returnedQuantity||0)+qty;
        item.returnedAmount=Number(item.returnedAmount||0)+amount;
        item.returns=[...(item.returns||[]),row];
        sale.returns=[...(sale.returns||[]),row];
        sale.returnedQuantity=Number(sale.returnedQuantity||0)+qty;
        sale.returnedAmount=Number(sale.returnedAmount||0)+amount;
        sales.put(sale);
        if(payload.restock)stock(item.productId,qty);
        const key="cash-returns:"+business+":"+day;
        read(ctx,key,prior=>{
          if(!prior && !register.local_new && !(window.samaOnline?.()??navigator.onLine))return stop("Actualise les retours de caisse avant de rembourser.");
          ctx.put({id:key,data:[...(prior?.data||[]),row]});
        });
        op.productId=item.productId;op.amount=amount;
        savePending(tx,op);
      });
    };
    read(queue,id,prior=>{
      if(prior)return stop("Opération déjà enregistrée sur cet appareil.");
      if(!needsRegister)return write();
      read(ctx,"cash-local:"+business+":"+day,local=>{
        if(local?.register && (local.register.id!==register.id||local.register.status!=="open"))return stop("Caisse modifiée.");
        write();
      });
    });
  });
  return op;
}

async function refreshTradeStatus(queueRead){
  const panel=$("tradePending");
  if(!panel)return;
  const profile=window.SamaStaffSession?.getActiveProfile?.(),business=currentBusinessId;
  const expanded=panel.open && panel.dataset.profile===profile?.id;
  panel.dataset.profile=profile?.id||"";
  panel.hidden=true;panel.replaceChildren();
  if(!profile || !business || !db || profile.role==="viewer")return;
  const rows=(await (queueRead?.then ? queueRead : all("sync_queue"))).filter(r=>r.business_id===business && ["purchase","return"].includes(r.entity)
    && (profile.role!=="cashier" || profile.id===r.operator_id));
  if(!rows.length || business!==currentBusinessId || profile!==window.SamaStaffSession.getActiveProfile())return;
  const summary=document.createElement("summary");
  summary.dataset.samaI18n="sync-purchases"; summary.dataset.samaCount=String(rows.length); summary.textContent="Achats et retours à synchroniser ("+rows.length+")";
  panel.append(summary);
  for(const r of rows){
    const line=document.createElement("p");
    line.textContent=[r.entity==="return"?"Retour":"Achat · "+r.payload.supplier,formatMoney(r.amount),r.operator_name,
      new Date(r.createdAt).toLocaleString("fr-FR"),r.status==="blocked"?"Conflit · "+r.lastError:"En attente"].filter(Boolean).join(" · ");
    panel.append(line);
    if(r.status==="blocked" && profile.id===r.operator_id && (window.samaOnline?.()??navigator.onLine)){
      const retry=document.createElement("button");
      retry.type="button";retry.className="secondary-button";
      retry.textContent="Réessayer avec la même référence";
      retry.onclick=async()=>{
        if(profile!==window.SamaStaffSession.getActiveProfile() || business!==currentBusinessId || window.__samaSyncRunning)return;
        retry.disabled=true;
        try{
          const row=await getLocalRecord("sync_queue",r.id);
          if(!row || row.status!=="blocked" || row.business_id!==business || row.operator_id!==profile.id)return;
          await put("sync_queue",{...row,status:"pending",nextAttemptAt:null});
          await resumeProfileSync();
        }finally{await refreshConnectionStatus()}
      };
      panel.append(retry);
    }
  }
  panel.open=expanded||rows.some(r=>r.status==="blocked");
  panel.hidden=false;
}


let purchaseCatalog=[],purchaseRows=[],purchaseKey=null,purchaseBusy=false,purchaseHistoryRows=[];
function purchaseAllowed(){return canViewBusinessAnalytics();}
function refreshPurchaseAccess(){const allowed=purchaseAllowed();for(const id of ["purchaseHub","purchaseHistory"])if($(id))$(id).hidden=!allowed;if(!allowed){if($("purchasePanel"))$("purchasePanel").hidden=true;purchaseRows=[];purchaseKey=null;purchaseHistoryRows=[];$("purchaseHistoryList")?.replaceChildren();}}
function drawPurchaseLines(){const list=$("purchaseLines");if(!list)return;list.innerHTML=purchaseRows.map((r,i)=>'<div class="purchase-line"><label>Produit<select data-purchase-field="product_id" data-index="'+i+'" required><option value="">Choisir un produit</option>'+purchaseCatalog.map(p=>'<option value="'+escapeHTML(p.id)+'"'+(p.id===r.product_id?' selected':'')+'>'+escapeHTML(p.name)+'</option>').join("")+'</select></label><div class="purchase-line-fields"><label>Quantité<input type="number" min="1" max="1000000" step="1" required data-purchase-field="quantity" data-index="'+i+'" value="'+escapeHTML(r.quantity)+'"></label><label>Prix d’achat unitaire<input type="number" min="0" max="1000000000" step="1" required data-purchase-field="unit_cost" data-index="'+i+'" value="'+escapeHTML(r.unit_cost)+'"></label></div><button type="button" class="button secondary" data-purchase-remove="'+i+'">Retirer</button></div>').join("");updatePurchaseTotal();}
function updatePurchaseTotal(){$("purchaseTotal").textContent=formatMoney(purchaseRows.reduce((n,r)=>n+(Number(r.quantity)||0)*(Number(r.unit_cost)||0),0));}
function orderMode(on){
 $("purchaseSubmit").hidden=on;
 $("orderSave").hidden=!on;
 $("purchasePayment").hidden=on;
 document.querySelector('label[for="purchasePayment"]').hidden=on;
 $("purchasePanel").querySelector("h2").textContent=on?offlineCopy("Bon de commande","Purchase order","Kayitu komànd"):offlineCopy("Bon d’approvisionnement","Stock receipt","Dugal stok");
}
function openPurchase(id="",asOrder=false,voiceDraft=null){if(purchaseBusy||!purchaseAllowed())return;if(purchaseRows.length&& !$("purchasePanel").hidden){if(asOrder!==$("purchaseSubmit").hidden)alert(offlineCopy("Fermez le bon en cours avant de changer d’opération.","Close the current form first.","Tëjal kayit bi njëkk."));$("purchasePanel").scrollIntoView({block:"start"});return;}orderMode(asOrder);const p=purchaseCatalog.find(p=>p.id===id);purchaseRows=[{product_id:id,quantity:String(voiceDraft?.quantity??1),unit_cost:p?String(voiceDraft?.cost??p.cost):""}];purchaseKey=null;$("purchaseForm").reset();$("purchaseStatus").textContent="";$("purchasePanel").hidden=false;drawPurchaseLines();$("purchasePanel").scrollIntoView({behavior:"smooth",block:"start"});}
async function loadPurchaseHistory(){if(!purchaseAllowed()||!(window.samaOnline?.()??navigator.onLine))return;const business=currentBusinessId;try{const rows=await window.SamaGateway.call("get_purchases");if(business!==currentBusinessId||!purchaseAllowed())return;purchaseHistoryRows=rows||[];$("purchaseSuppliers").innerHTML=[...new Set(purchaseHistoryRows.map(r=>r.supplier_name))].map(n=>'<option value="'+escapeHTML(n)+'"></option>').join("");$("purchaseHistoryList").innerHTML=purchaseHistoryRows.map(r=>'<details class="reports-archive"><summary><span class="reports-archive-copy"><strong>'+escapeHTML(r.supplier_name)+'</strong><small>'+escapeHTML(inventoryReportDate(r.created_at))+' · '+escapeHTML(r.payment_method==="credit"?"À crédit":r.payment_method)+'</small></span><strong>'+escapeHTML(formatMoney(r.total))+'</strong></summary><div class="reports-archive-body">'+r.lines.map(l=>'<div class="report-line"><span>'+escapeHTML(l.name)+' × '+escapeHTML(l.quantity)+'</span><strong>'+escapeHTML(formatMoney(l.subtotal))+'</strong></div>').join("")+'<button type="button" class="button secondary" data-purchase-pdf="'+escapeHTML(r.id)+'">Exporter PDF</button></div></details>').join("")||'<p class="muted">Aucun approvisionnement enregistré.</p>';}catch(e){$("purchaseHistoryList").textContent=e.message||"Historique indisponible.";}}
function printPurchase(r){if(!r||!purchaseAllowed())return;const p=window.open("","_blank");if(!p)return;const esc=escapeHTML;p.document.write('<!doctype html><meta charset="utf-8"><title>Bon d’approvisionnement</title><style>body{font:14px Arial;margin:30px;color:#123c32}table{width:100%;border-collapse:collapse}td,th{padding:10px;border-bottom:1px solid #ddd;text-align:left}@page{size:A4;margin:15mm}</style><h1>SAMA BUSINESS</h1><h2>Bon d’approvisionnement</h2><p>'+esc(r.supplier_name)+' · '+esc(inventoryReportDate(r.created_at))+'</p><p>'+esc(r.invoice_reference||r.id)+' · '+esc(r.payment_method)+'</p><table><tr><th>Produit</th><th>Quantité</th><th>Prix unitaire</th><th>Total</th></tr>'+r.lines.map(l=>'<tr>'+[l.name,l.quantity,formatMoney(l.unit_cost),formatMoney(l.subtotal)].map(v=>'<td>'+esc(v)+'</td>').join("")+'</tr>').join("")+'</table><h2>'+esc(formatMoney(r.total))+'</h2>');p.document.close();p.print();}
function purchasePayload(rows, supplier, invoice, payment) {
  if (!supplier || supplier.length>120 || invoice.length>100 ||
      !["cash","wave","orange_money","other","credit"].includes(payment))
    throw new Error("Vérifiez le fournisseur, la facture et le paiement.");
  const lines = rows.map(r=>({product_id:r.product_id,quantity:Number(r.quantity),unit_cost:Number(r.unit_cost)}));
  if (!lines.length || lines.length>100 || rows.some(r=>String(r.unit_cost??"").trim()==="") ||
      lines.some(r=>!r.product_id || !Number.isSafeInteger(r.quantity) || r.quantity<1 || r.quantity>1000000 ||
        !Number.isSafeInteger(r.unit_cost) || r.unit_cost<0 || r.unit_cost>1000000000) ||
      !Number.isSafeInteger(lines.reduce((n,r)=>n+r.quantity*r.unit_cost,0)))
    throw new Error("Vérifiez les produits, quantités et prix.");
  if (new Set(lines.map(r=>r.product_id)).size!==lines.length)
    throw new Error("Regroupez les quantités du même produit sur une seule ligne.");
  return {supplier,invoice,payment,lines};
}

async function submitPurchase(event) {
  event.preventDefault();
  if (purchaseBusy || !purchaseAllowed()) return;
  if($("purchaseSubmit").hidden)return createSupplierOrder();
  const message=(text,error=false)=>setMessage("purchaseStatus",text,error);

  const business=currentBusinessId, profile=window.SamaStaffSession.getActiveProfile();
  const same=()=>business===currentBusinessId && profile===window.SamaStaffSession.getActiveProfile();
  let payload;
  try {
    payload=purchasePayload(purchaseRows,$("purchaseSupplier").value.trim(),$("purchaseInvoice").value.trim(),$("purchasePayment").value);
  } catch(e) { return message(e.message,true); }
  if (!confirm("Valider cet approvisionnement ?")) return;
  purchaseBusy=true;
  const controls=Array.from($("purchaseForm").elements).filter(el=>!el.disabled);
  controls.forEach(el=>el.disabled=true);
  let confirmed=false;
  try {
    purchaseKey=purchaseKey||uuid();
    const op=await saveTrade("purchase",{id:purchaseKey,...payload},profile,business);
    confirmed=true;
    await refreshConnectionStatus();
    if (!same())return;
    purchaseRows=[];purchaseKey=null;
    $("purchaseForm").reset();
    drawPurchaseLines();
    inventoryData=null;
    message("Achat enregistré sur cet appareil. Synchronisation en attente.");
    if((window.samaOnline?.()??navigator.onLine))await syncPendingOperations();
    if(!same())return;
    const pending=await getLocalRecord("sync_queue",op.id);
    if(!same())return;
    if(!pending)message("Approvisionnement synchronisé.");
    else if(pending.status==="blocked")message("Conflit · "+pending.lastError+" Ne ressaisis pas le bon.",true);
    if(!pending)await syncProductsFromCloud();
    if(!same())return;
    await render();
    if(!same())return;
    await refreshCashInterface();
    if((window.samaOnline?.()??navigator.onLine) && same())await Promise.all([loadAdvancedInventory(!inventoryData?.saved),loadPurchaseHistory(),loadSupplierDebts()]);
  } catch(err) {
    if(same())message(confirmed?"Achat enregistré sur cet appareil. Ne ressaisis pas le bon.":err.message,true);
  } finally {
    controls.forEach(el=>el.disabled=false);
    purchaseBusy=false;
  }
}
// Orders stay local to this shop and device. Each receipt is a normal synced purchase.
function receiveOrder(order,revision,payload,shop,date){
 if(!order||order.kind!=="supplier-order"||order.business_id!==shop||order.revision!==revision||
    order.supplier!==payload.supplier||order.closed||!payload.lines.length)
  throw Error(offlineCopy("Commande modifiée. Actualisez la liste.","Order changed. Reload orders.","Yeesalal limu komànd yi."));
 const lines=order.lines.map(r=>({...r}));
 const seen=new Set();
 for(const item of payload.lines){
  const r=lines.find(x=>x.product_id===item.product_id);
  if(!r||seen.has(item.product_id)||r.unit_cost!==item.unit_cost||!Number.isSafeInteger(item.quantity)||
     item.quantity<1||item.quantity>r.quantity-r.received)
   throw Error(offlineCopy("Vérifiez les quantités reçues.","Check received quantities.","Seetaatal li nga jot."));
  seen.add(item.product_id);r.received+=item.quantity;
 }
 return {...order,revision:revision+1,lines,closed:lines.every(r=>r.received===r.quantity),
  receipts:[...order.receipts,{id:payload.id,date,lines:payload.lines}]};
}
let orderEpoch=0;
function openSupplierOrders(){
 if(!purchaseAllowed())return;
 const box=$("supplierOrders");box.hidden=false;box.open=true;
 box.scrollIntoView({block:"start"});void drawOrders();
}
async function createSupplierOrder(){
 if(purchaseBusy||!purchaseAllowed())return;
 const shop=currentBusinessId,profile=window.SamaStaffSession.getActiveProfile(),t=offlineCopy;
 const same=()=>shop===currentBusinessId&&profile===window.SamaStaffSession.getActiveProfile()&&purchaseAllowed();
 const form=$("purchaseForm");
 if(!form.reportValidity())return;
 try{
  const data=purchasePayload(purchaseRows,$("purchaseSupplier").value.trim(),$("purchaseInvoice").value.trim(),"other");
  const lines=data.lines.map(line=>{
   const p=purchaseCatalog.find(p=>p.business_id===shop&&p.id===line.product_id&&p.is_active!==false);
   if(!p)throw Error(t("Produit indisponible.","Unavailable product.","Produi bi amul."));
   return {...line,name:p.name,received:0};
  });
  if(!confirm(t("Créer la commande sans modifier le stock ni la caisse ?","Create order without changing stock or cash?","Sos komànd bi te bañ a soppi stok ak kese bi ?")))return;
  purchaseBusy=true;form.inert=true;
  const code=uuid();
  await put("app_context",{id:"supplier-order:"+code,kind:"supplier-order",business_id:shop,revision:0,
   number:code.slice(0,8).toUpperCase(),supplier:data.supplier,ref:data.invoice,lines,receipts:[],closed:false,date:new Date().toISOString()});
  if(!same())return;
  purchaseRows=[];purchaseKey=null;form.reset();drawPurchaseLines();$("purchasePanel").hidden=true;openSupplierOrders();
 }catch(e){if(same())setMessage("purchaseStatus",e.message,true);}
 finally{form.inert=false;purchaseBusy=false;}
}
async function drawOrders(){
 const box=$("supplierOrders"),epoch=++orderEpoch,t=offlineCopy;
 if(!box)return;
 const body=box.querySelector("div"),shop=currentBusinessId,profile=window.SamaStaffSession.getActiveProfile();
 const same=()=>epoch===orderEpoch&&shop===currentBusinessId&&profile===window.SamaStaffSession.getActiveProfile()&&purchaseAllowed();
 if(!purchaseAllowed()){body.replaceChildren();box.hidden=true;box.open=false;return;}
 box.hidden=false;
 box.querySelector("summary").textContent=t("Commandes fournisseurs","Supplier orders","Komànd yi");
 $("orderSave").textContent=t("Commander sans entrer en stock","Order without receiving","Komànde te bañ a yokk stok");
 if(!box.open)return;
 body.replaceChildren();
 function add(parent,tag,text){
  const e=document.createElement(tag);if(text!=null)e.textContent=text;if(tag==="button")e.type="button";
  parent.append(e);return e;
 }
 const create=add(body,"button",t("＋ Nouvelle commande","+ New order","+ Komànd bu bees"));
 create.onclick=()=>{if(same())openPurchase("",true);};
 add(body,"p",t("Suivi sur cet appareil. À la livraison, saisissez uniquement les quantités reçues maintenant.","Tracked on this device. Enter only items received now.","Komànd yi ci appareil bii lañu nekk. Bindal li nga jot léegi rekk."));
 const status=add(body,"p");status.setAttribute("role","status");
 try{
  const [records,pending]=await Promise.all([all("app_context"),all("sync_queue")]);
  if(!same())return;
  const orders=records.filter(r=>r.kind==="supplier-order"&&r.business_id===shop).sort((a,b)=>Number(a.closed)-Number(b.closed)||b.date.localeCompare(a.date));
  if(!orders.length)status.textContent=t("Aucune commande.","No orders.","Amul komànd.");
  for(const o of orders){
   const card=add(body,"article"),title=t("Bon de commande","Purchase order","Kayitu komànd")+" · "+o.number;
   add(card,"strong",o.supplier+" · "+o.number);
   const stage=o.closed?t("Livrée","Delivered","Jot nañu lépp"):o.revision?t("Livraison partielle","Partially delivered","Jot nañu ci"):t("En attente","Pending","Ci xaar");
   add(card,"p",o.date.slice(0,10)+" · "+stage+" · "+formatMoney(o.lines.reduce((s,r)=>s+r.quantity*r.unit_cost,0)));
   const outstanding=o.receipts.map(x=>pending.find(q=>q.business_id===shop&&q.id===x.id)).filter(Boolean);
   if(outstanding.length)add(card,"p",outstanding.some(q=>q.status==="blocked")?t("Conflit de synchronisation. Ne ressaisissez pas la livraison.","Sync conflict. Do not receive twice.","Jokkoo bi am na jafe-jafe. Bul ko bindaat."):t("Réception en attente de synchronisation.","Receipt pending sync.","Xaaral jokkoo gi."));
   const share=add(card,"button",t("Partager le bon","Share order","Séddoo komànd bi"));
   const text=orderMessage(title+" · "+o.date.slice(0,10)+"\n"+o.supplier+" "+o.ref,o.lines.map(r=>({name:r.name,qty:r.quantity})));
   share.onclick=async()=>{
    if(!same())return;
    if(navigator.share)try{await navigator.share({text});return;}catch(e){if(e.name==="AbortError")return;}
    if(!same())return;
    const copy=card.querySelector("textarea")||add(card,"textarea");copy.readOnly=true;copy.value=text;copy.select();
   };
   const panel=add(card,"details");add(panel,"summary",t(o.closed?"Détail":"Réceptionner",o.closed?"Details":"Receive",o.closed?"Gis":"Jot"));
   const inputs=[];
   for(const r of o.lines){
    const left=r.quantity-r.received;
    const label=add(panel,"label",r.name+" · "+r.received+"/"+r.quantity+" · "+formatMoney(r.unit_cost));
    if(!left)continue;
    const el=add(label,"input");
    Object.assign(el,{type:"number",min:"0",max:String(left),step:"1",inputMode:"numeric",placeholder:t("Reçu maintenant","Received now","Li nga jot")+" (0–"+left+")"});
    inputs.push({el,r,left});
   }
   if(o.closed)continue;
   add(panel,"button",t("Tout le reste","All remaining","Li des lépp")).onclick=()=>inputs.forEach(x=>x.el.value=x.left);
   const pay=add(add(panel,"label",t("Paiement","Payment","Fey")),"select");
   pay.innerHTML=$("purchasePayment").innerHTML;pay.selectedIndex=-1;
   const receive=add(panel,"button",t("Confirmer la réception","Confirm receipt","Dëggal li nga jot"));receive.className="receive";
   const message=add(panel,"p");message.setAttribute("role","status");
   receive.onclick=async()=>{
    if(purchaseBusy||!same())return;
    let saved=false;
    try{
     if(inputs.some(x=>!x.el.validity.valid)||!pay.value)throw Error(t("Vérifiez les quantités et le paiement.","Check quantities and payment.","Seetaatal lim bi ak fey gi."));
     const rows=inputs.filter(x=>Number(x.el.value)>0).map(({r,el})=>({...r,quantity:Number(el.value)}));
     const payload={...purchasePayload(rows,o.supplier,"BC-"+o.number+"-"+(o.revision+1),pay.value),id:uuid()};
     if(!confirm(orderMessage(title,rows.map(r=>({name:r.name,qty:r.quantity})))+"\n"+pay.selectedOptions[0].textContent+" · "+formatMoney(rows.reduce((n,r)=>n+r.quantity*r.unit_cost,0))+"\n"+t("Ajouter au stock ?","Add to stock?","Yokk ci stok bi ?")))return;
     purchaseBusy=true;panel.inert=true;
     await saveTrade("purchase",payload,profile,shop,{id:o.id,revision:o.revision});
     saved=true;
     if(!same())return;
     if(!inventoryDraft.size&&!inventoryData?.saved)inventoryData=null;
     await render();
     if(window.samaOnline?.()&&shop===currentBusinessId&&profile===window.SamaStaffSession.getActiveProfile()){
      await syncPendingOperations();
      if(shop!==currentBusinessId||profile!==window.SamaStaffSession.getActiveProfile())return;
      await refreshCashInterface();
     }
     if(shop===currentBusinessId&&profile===window.SamaStaffSession.getActiveProfile())await drawOrders();
    }catch(e){if(same())message.textContent=saved?t("Réception enregistrée. Ne la ressaisissez pas.","Saved. Do not repeat.","Denc nañu ko. Bul ko defaat."):e.message;}
    finally{panel.inert=false;purchaseBusy=false;}
   };
  }
 }catch(e){if(same())status.textContent=e.message;}
}

function setupPurchases(){
 $("supplierOrders")?.addEventListener("toggle",drawOrders);
 $("orderSave")?.addEventListener("click",createSupplierOrder);
 $("language")?.addEventListener("change",drawOrders);
 window.addEventListener("sama:profile-changed",()=>{
  orderEpoch++;$("supplierOrders").open=false;$("supplierOrders").hidden=true;$("supplierOrders").querySelector("div").replaceChildren();
 });
$("purchaseOpen")?.addEventListener("click",()=>openPurchase());
$("purchaseCancel")?.addEventListener("click",()=>{if(purchaseBusy)return;if(confirm("Fermer le bon d’approvisionnement ?")){$("purchasePanel").hidden=true;purchaseRows=[];purchaseKey=null;}});
$("purchaseAdd")?.addEventListener("click",()=>{if(purchaseBusy||purchaseRows.length>=100)return;purchaseRows.push({product_id:"",quantity:"1",unit_cost:""});purchaseKey=null;drawPurchaseLines();});
$("purchaseLines")?.addEventListener("input",e=>{const field=e.target.dataset.purchaseField,i=Number(e.target.dataset.index);if(!field||!purchaseRows[i])return;purchaseRows[i][field]=e.target.value;purchaseKey=null;if(field==="product_id"){purchaseRows[i].unit_cost=String(purchaseCatalog.find(p=>p.id===e.target.value)?.cost??"");drawPurchaseLines();}else updatePurchaseTotal();});
$("purchaseLines")?.addEventListener("click",e=>{const b=e.target.closest("[data-purchase-remove]");if(b&&!purchaseBusy&&purchaseRows.length>1){purchaseRows.splice(Number(b.dataset.purchaseRemove),1);purchaseKey=null;drawPurchaseLines();}});
$("purchaseForm")?.addEventListener("input",e=>{if(!e.target.dataset.purchaseField)purchaseKey=null;});
$("purchaseForm")?.addEventListener("submit",submitPurchase);
$("purchaseRefresh")?.addEventListener("click",loadPurchaseHistory);$("purchaseHistory")?.addEventListener("toggle",()=>{if($("purchaseHistory").open)loadPurchaseHistory();});$("purchaseHistoryList")?.addEventListener("click",e=>{const b=e.target.closest("[data-purchase-pdf]");if(b)printPurchase(purchaseHistoryRows.find(r=>r.id===b.dataset.purchasePdf));});
$("catalogSearch")?.addEventListener("input",()=>{const q=$("catalogSearch").value.toLowerCase();document.querySelectorAll("#productsList .product-record").forEach(el=>{el.hidden=!el.textContent.toLowerCase().includes(q);});});
$("purchaseHub")?.addEventListener("click",e=>{const b=e.target.closest("[data-product-jump]");if(!b)return;const t=$(b.dataset.productJump);if(t){const details=t.closest("details");if(details)details.open=true;t.scrollIntoView({behavior:"smooth",block:"start"});}});
window.addEventListener("sama:profile-changed",()=>{purchaseRows=[];purchaseKey=null;purchaseHistoryRows=[];purchaseCatalog=[];$("purchaseStatus").textContent="";$("purchaseSuppliers").replaceChildren();$("purchaseLines").replaceChildren();$("purchasePanel").hidden=true;$("purchaseForm").reset();$("purchaseHistoryList").replaceChildren();refreshPurchaseAccess();});
}

// V113.3 — estimates only. Sharing never changes stock or records a purchase.
function replenishment(products,sales,shop,horizon,now){
 const sold=new Map(),start=Date.parse(new Date(now).toISOString().slice(0,10))-27*86400000;
 let incomplete=false;
 for(const sale of sales){
  const time=Date.parse(sale.date);
  if(sale.business_id!==shop||sale.sync_status==="rejected"||["cancelled","canceled","void","refunded"].includes(sale.status)||!(time>=start&&time<=now))continue;
  if(sale.returnsIncomplete)incomplete=true;
  for(const line of sale.items?.length?sale.items:[sale]){
   const id=line.productId;
   if(!id)continue;
   const net=Number(line.quantity)-Number(line.returnedQuantity||0);
   if(Number.isFinite(net)&&net>0)sold.set(id,(sold.get(id)||0)+net);
  }
 }
 const rows=[];
 for(const p of products){
  if(p.business_id!==shop||p.is_active===false||!Number.isFinite(Number(p.stock)))continue;
  const stock=Number(p.stock),units=sold.get(p.id)||0,threshold=Math.max(0,Number(p.threshold??5)||0);
  const days=units?Math.max(0,stock)*28/units:null;
  const target=Math.max(Math.ceil(units*horizon/28),Math.floor(threshold)+1);
  const qty=Math.max(0,Math.ceil(target-stock));
  rows.push({id:p.id,name:p.name,stock,units,days,qty,cost:Number(p.cost)||0,
   rank:stock<=0?0:qty?1:2});
 }
 rows.sort((a,b)=>a.rank-b.rank||(a.days??Infinity)-(b.days??Infinity)||a.name.localeCompare(b.name));
 return {rows,incomplete};
}
function orderMessage(title,lines){
 return [title,...lines.map(r=>"• "+String(r.name).replace(/[\r\n]+/g," ")+" × "+r.qty)].join("\n");
}
let restockView=null;
function resetRestock(){
 restockView=null;
 const box=$("restockBox");
 if(box){box.ontoggle=null;box.hidden=true;box.open=false;box.replaceChildren();}
}
window.addEventListener("sama:profile-changed",resetRestock);
function showRestock(products,sales){
 const box=$("restockBox"),t=offlineCopy;
 if(!box||!canViewBusinessAnalytics()){resetRestock();return;}
 const shop=currentBusinessId,profile=window.SamaStaffSession.getActiveProfile();
 if(restockView?.shop!==shop||restockView.profile!==profile)resetRestock();
 const state=restockView??={shop,profile,horizon:14,changes:new Map(),all:false};
 const active=()=>restockView===state&&shop===currentBusinessId&&profile===window.SamaStaffSession.getActiveProfile()&&canViewBusinessAnalytics();
 const refresh=()=>{if(active())showRestock(products,sales);else resetRestock();};
 const {rows,incomplete}=replenishment(products,sales,shop,state.horizon,Date.now());
 const needs=rows.filter(r=>r.qty>0).length;
 box.hidden=false;box.replaceChildren();
 function add(parent,tag,label,cls){
  const el=document.createElement(tag);
  if(label!=null)el.textContent=label;
  if(cls)el.className=cls;
  if(tag==="button")el.type="button";
  parent.append(el);return el;
 }
 add(box,"summary","🛒 "+t("Réapprovisionnement","Restock","Yeesal stok bi")+" · "+needs);
 box.ontoggle=()=>{if(box.open&&box.childElementCount===1)refresh();};
 if(!box.open)return;
 const body=add(box,"div",null,"inventory-body");
 const label=add(body,"label",t("Prévoir pour","Cover for","Dencal")+" ");
 const period=add(label,"select");
 for(const n of [7,14,30])period.add(new Option(n+" "+t("jours","days","fan"),n,false,n===state.horizon));
 period.onchange=()=>{state.horizon=Number(period.value);state.changes.clear();refresh();};
 add(body,"p",t("Estimation sur 28 jours de ventes locales, retours déduits. La quantité proposée couvre la période et dépasse le seuil d’alerte. Sans ventes, seul le seuil sert de repère. Un historique incomplet peut fausser le calcul.","Based on 28 days of local sales minus returns. Suggested stock covers the period and exceeds the alert threshold. Without sales only the threshold applies. Partial history affects estimates.","Jaay yi ci 28 fan yi ak li ñu delloo lañu lim. Bu amul jaay, dayo bi nga tëral rekk lañuy jëfandikoo. Su lim bi matul, xayma bi mën na juum."),"muted");
 if(incomplete)add(body,"p",t("Certains retours restent à vérifier.","Some returns need checking.","Seetaatal yi ñu delloo."));
 const toggle=add(body,"button",state.all?t("À acheter","To buy","Yi ñuy jënd"):t("Tous les produits","All products","Produi yépp"),"secondary-button");
 toggle.onclick=()=>{state.all=!state.all;refresh();};
 add(body,"small",t("Mettez 0 pour retirer un produit. Changer la durée réinitialise les quantités.","Enter 0 to remove an item. Changing the period resets quantities.","Bindal 0 ngir dindi produi. Soo soppee diir bi, lim bi dina tàmbaliwaat."));
 const list=add(body,"div",null,"inventory-count-list");
 const selected=()=>rows.map(r=>({...r,qty:state.changes.get(r.id)??r.qty})).filter(r=>r.qty>0);
 const total=add(body,"p"),share=add(body,"button",t("Partager la liste","Share list","Séddoo lim bi"),"button primary");
 const buy=add(body,"button",t("Préparer une commande","Prepare an order","Waajal komànd bi"),"button secondary");
 buy.onclick=()=>{
   if(!active()||purchaseBusy||buy.disabled)return;
   if(purchaseRows.length&&!$("purchasePanel").hidden){$("purchasePanel").scrollIntoView({block:"start"});return;}
   const lines=selected();
   if(lines.length>100){alert(t("100 produits maximum par bon.","Up to 100 products per order.","100 produi rekk ci komànd bi."));return;}
   openPurchase("",true);
   purchaseRows=lines.map(r=>({product_id:r.id,quantity:String(r.qty),unit_cost:String(r.cost)}));
   drawPurchaseLines();
 };
 const preview=add(body,"textarea");preview.readOnly=true;preview.rows=5;preview.hidden=true;
 preview.setAttribute("aria-label",t("Liste à copier","Copy list","Lim bi"));
 const title=t("Liste d’achats","Shopping list","Li ñuy jënd");
 function update(){
  const lines=selected(),partial=lines.some(r=>r.cost<=0);
  const bad=Array.from(list.querySelectorAll("input")).some(input=>!input.validity.valid);
  buy.disabled=share.disabled=bad||!lines.length;
  preview.hidden=true;preview.value="";
  total.textContent=bad?t("Vérifiez les quantités.","Check quantities.","Seetaatal lim yi."):!lines.length?t("Liste vide","Empty list","Lim bi neen na"):
   lines.length+" "+t("références","products","produi")+" · "+(partial?t("Budget partiel","Partial budget","Njëg bi matul"):t("Budget estimé","Estimated budget","Xayma"))+" "+formatMoney(lines.reduce((sum,r)=>sum+Math.max(0,r.cost)*r.qty,0));
 }
 for(const r of rows){
  if(!state.all&&!r.qty&&!state.changes.has(r.id))continue;
  const row=add(list,"div",null,"inventory-count-row"),info=add(row,"div");
  add(info,"strong",(r.stock<=0?"🔴 ":r.qty?"🟠 ":"")+r.name);
  const duration=r.stock<=0?t("Rupture","Out of stock","Jeex na"):r.days===null?t("Durée inconnue","Unknown duration","Xameesul diir bi"):(r.days<1?"< 1":"≈ "+Math.floor(r.days))+" "+t("jours restants","days left","fan yi des");
  add(info,"div",duration);
  add(info,"small",t("Stock","Stock","Stok")+" "+r.stock+" · "+t("Vendus","Sold","Jaay")+" "+r.units);
  const field=add(row,"label",t("À acheter","To buy","Yi ñuy jënd")),input=add(field,"input");
  Object.assign(input,{type:"number",inputMode:"numeric",min:"0",max:"1000000000",step:"1",value:state.changes.get(r.id)??r.qty});
  input.setAttribute("aria-label",field.textContent+" · "+r.name);
  input.oninput=()=>{state.changes.set(r.id,input.validity.valid?Number(input.value):0);update();};
 }
 update();
 share.onclick=async()=>{
  if(!active()||share.disabled)return;
  const text=orderMessage(title,selected());
  if(navigator.share)try{await navigator.share({text});return;}catch(e){if(e.name==="AbortError")return;}
  if(!active()||!preview.isConnected)return;
  preview.hidden=false;preview.value=text;preview.focus();preview.select();
 };
}

function renderProducts(products) {
  purchaseCatalog=products;refreshPurchaseAccess();if(!$("supplierOrders")?.open||!purchaseAllowed())void drawOrders();refreshSupplierDebtAccess();
  if(!canViewBusinessAnalytics())clearAdvancedInventory();else if($('view-products')?.classList.contains('active'))void loadAdvancedInventory();
  window.dispatchEvent(new CustomEvent("sama:inventory-ready"));
  const target = $("productsList");

  if (!target) return;

  const activeRole = window.SamaStaffSession?.getActiveProfile?.()?.role;
  const canManageProducts = ["owner", "manager"].includes(activeRole);
  const productForm = $("productForm");
  if (productForm) productForm.hidden = !canManageProducts;

  if (!products.length) {
    target.innerHTML =
      '<p class="muted">Aucun produit enregistré.</p>';
    return;
  }

  target.innerHTML = products.map((product) => `
    <div class="record product-record">
      <div>
        <strong data-sama-user-text>${escapeHTML(product.name)}</strong>
        <div>
          ${formatMoney(product.price)}
          · Stock : ${escapeHTML(product.stock)}
        </div>
        ${activeRole === "cashier" ? "" : '<small class="muted">Coût d’achat : ' + formatMoney(product.cost) + '</small>'}
      </div>

${!canManageProducts ? "" : `
      <details class="item-tools"><summary data-sama-user-text>${offlineCopy("Actions","Actions","Tànn")} ▾</summary>
      <div class="record-actions">
        <button
          type="button"
          class="button secondary"
          data-edit-product="${escapeHTML(product.id)}"
        >Modifier</button>

        <button
          type="button"
          class="button secondary"
          ${purchaseAllowed()?'data-purchase-product':'data-adjust-stock-toggle'}="${escapeHTML(product.id)}"
        >${purchaseAllowed()?"Réapprovisionner":"Corriger le stock"}</button>

        <button
          type="button"
          class="button danger"
          data-delete-product="${escapeHTML(product.id)}"
        >Supprimer</button>
      </div>
      </details>
      <form class="stock-adjust-form" data-adjust-stock-form="${escapeHTML(product.id)}" hidden>
        <label>Nouvelle quantité</label>
        <input type="number" min="0" step="1" value="${escapeHTML(product.stock)}" required>
        <label>Motif obligatoire</label>
        <input type="text" maxlength="240" minlength="5" placeholder="Ex. : inventaire physique, perte, casse..." required>
        <button type="submit" class="button primary">Confirmer la correction</button>
        <p class="muted" data-adjust-stock-message></p>
      </form>`}
    </div>
  `).join("");

  target.querySelectorAll("[data-purchase-product]").forEach(button=>button.addEventListener("click",()=>openPurchase(button.dataset.purchaseProduct)));
  target.querySelectorAll("[data-adjust-stock-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      const productId = button.getAttribute("data-adjust-stock-toggle");
      const form = target.querySelector(`[data-adjust-stock-form="${productId}"]`);
      if (form) form.hidden = !form.hidden;
    });
  });

  target.querySelectorAll("[data-adjust-stock-form]").forEach((form) => {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const productId = form.getAttribute("data-adjust-stock-form");
      const fields = form.querySelectorAll("input");
      const quantity = Number(fields[0]?.value);
      const reason = String(fields[1]?.value || "").trim();
      const message = form.querySelector("[data-adjust-stock-message]");
      const submit = form.querySelector('button[type="submit"]');

      if (!(window.samaOnline?.()??navigator.onLine)) {
        if (message) message.textContent = "Connexion Internet nécessaire pour enregistrer une correction traçable.";
        return;
      }
      if (!Number.isSafeInteger(quantity) || quantity < 0 || reason.length < 5 || reason.length > 240) {
        if (message) message.textContent = "Vérifie la quantité et indique un motif de 5 à 240 caractères.";
        return;
      }

      try {
        if (submit) submit.disabled = true;
        if (message) message.textContent = "Enregistrement...";
        await window.SamaGateway.call("adjust_stock", {
          product_id: productId,
          new_quantity: quantity,
          reason
        });
        await syncProductsFromCloud();
        await render();
      } catch (error) {
        console.error("Correction de stock :", error);
        if (message) message.textContent = error.message || "Correction impossible.";
        if (submit) submit.disabled = false;
      }
    });
  });
}

function renderSales(sales) {
  const target = $("salesList");
  if (!target) return;

  const sorted = [...sales].sort((a, b) => new Date(b.date) - new Date(a.date));
  if (!sorted.length) {
    target.innerHTML = '<p class="muted">Aucune vente enregistrée.</p>';
    return;
  }

  const profile = window.SamaStaffSession?.getActiveProfile?.();
  const canProcessReturns = canOperateRegister(profile?.role) && subscriptionAllowsNewWrites(currentSubscription);
  const paymentLabels = {
    credit: offlineCopy("À crédit","On credit","Ci bor"),
    cash: "Espèces",
    wave: "Wave",
    orange_money: "Orange Money",
    other: "Autres moyens"
  };

  target.innerHTML = sorted.slice(0, 30).map((sale) => {
    const items = Array.isArray(sale.items) && sale.items.length
      ? sale.items
      : (sale.itemId ? [{
          id: sale.itemId,
          productName: sale.productName || "Produit",
          quantity: Number(sale.quantity || 0),
          returnedQuantity: Number(sale.returnedQuantity || 0),
          returnedAmount: Number(sale.returnedAmount || 0),
          returns: sale.returns || []
        }] : []);
    const saleReturnedQty = items.reduce((sum, item) => sum + Number(item.returnedQuantity || 0), 0);
    const saleReturnedAmount = Number(sale.returnedAmount || 0);
    const lineMarkup = items.map((item) => {
      const soldQty = Number(item.quantity || 0);
      const returnedQty = Number(item.returnedQuantity || 0);
      const remainingQty = Math.max(0, soldQty - returnedQty);
      const itemReturns = Array.isArray(item.returns) ? item.returns : [];
      const canReturnLine = sale.payment!=="credit" && !sale.returnsIncomplete && Boolean(item.id) && sale.status === "completed" && remainingQty > 0;

      return `
        <div class="sale-return-line">
          <div class="sale-record-heading">
            <strong data-sama-user-text>${escapeHTML(item.productName || "Produit")}</strong>
            <span data-sama-i18n="quantity" data-sama-count="${escapeHTML(soldQty)}">${soldQty} unité(s)</span>
          </div>
          ${returnedQty > 0 ? `
            <div class="sale-return-summary">
              <span>Retourné : ${returnedQty}/${soldQty}</span>
              <strong>Remboursé : ${formatMoney(item.returnedAmount || 0)}</strong>
            </div>
            <details class="sale-return-history">
              <summary>Historique de cette ligne (${itemReturns.length})</summary>
              ${itemReturns.map((row) => `
                <div class="sale-return-history-row">
                  <div><strong>${escapeHTML(row.quantity)} unité(s) · ${formatMoney(row.refund_amount)}</strong>
                    <small class="muted">${new Date(row.created_at).toLocaleString("fr-FR")}</small></div>
                  <span>${escapeHTML(paymentLabels[row.refund_method] || row.refund_method)}</span>
                  <span data-sama-user-text>${escapeHTML(row.reason)}</span>
                  <small class="muted">${row.restock ? "Remis en stock" : "Non remis en stock"}</small>
                </div>
              `).join("")}
            </details>
          ` : ""}
          ${sale.returnsIncomplete && canProcessReturns ? '<p class="muted">Détail des retours incomplet. Actualisez avant un nouveau retour.</p>' : ""}
          ${canReturnLine && canProcessReturns ? `
            <details class="sale-return-details">
              <summary>Retourner cette ligne</summary>
              <form class="sale-return-form" data-sale-return>
                <input type="hidden" name="sale_id" value="${escapeHTML(sale.id)}">
                <input type="hidden" name="sale_item_id" value="${escapeHTML(item.id)}">
                <label>Quantité à retourner
                  <input name="quantity" type="number" min="1" max="${remainingQty}" step="1" value="1" required>
                </label>
                <label>Mode de remboursement
                  <select name="refund_method" required>
                    <option value="cash">Espèces</option>
                    <option value="wave">Wave</option>
                    <option value="orange_money">Orange Money</option>
                    <option value="other">Autres moyens</option>
                  </select>
                </label>
                <label class="checkbox-label">
                  <input name="restock" type="checkbox" checked>
                  Produit revendable : remettre en stock
                </label>
                <label>Motif du retour
                  <textarea name="reason" rows="2" minlength="5" maxlength="240" required placeholder="Ex. Produit défectueux, erreur de vente…"></textarea>
                </label>
                <p class="muted sale-return-hint">Le montant est calculé à partir du prix unitaire d'origine. Caisse ouverte et connexion Internet requises. Un transfert Wave ou Orange Money doit être exécuté séparément auprès du prestataire.</p>
                <button type="submit">Confirmer le remboursement</button>
                <p class="message" data-return-message aria-live="polite"></p>
              </form>
            </details>
          ` : ""}
          ${remainingQty === 0 && returnedQty > 0 ? '<small class="sale-return-complete">Ligne entièrement retournée</small>' : ""}
        </div>
      `;
    }).join("");

    return `
      <article class="record sale-record">
        <div class="sale-record-heading">
          <strong>${escapeHTML(items.length > 1 ? "Vente · " + items.length + " articles" : (sale.productName || "Vente"))}</strong>
          <span class="sale-record-total">${formatMoney(sale.total)}</span>
        </div>
        <div>${escapeHTML(sale.quantity)} unité(s) · ${escapeHTML(paymentLabels[sale.payment] || sale.payment || "Paiement")}</div>
        <small class="muted">${new Date(sale.date).toLocaleString("fr-FR")}</small>
        ${posAllowed() && sale.payment!=="credit" ? `<button type="button" data-sale-doc="print" data-id="${escapeHTML(sale.id)}">${offlineCopy("Ticket","Receipt","Tike")}</button>
        ${canViewBusinessAnalytics() && sale.sync_status!=="pending" ? `<button type="button" data-sale-doc="bill" data-id="${escapeHTML(sale.id)}">${offlineCopy("Facture","Invoice","Faktuur")}</button>`:""}`:""}
        ${sale===sorted[0] && canProcessReturns && sale.status==="completed" && sale.payment!=="credit" && !sale.returnsIncomplete && sale.items?.some(i=>Number(i.quantity)>Number(i.returnedQuantity||0)) && items.every(i=>i.id) ? `<button type="button" data-undo-sale>${offlineCopy("Corriger la dernière vente","Correct last sale","Jubbal njaay mi mujj")}</button>`:""}
        ${canProcessReturns && sale.payment!=="credit" && !items.some(i=>i.id) ? '<p class="muted">Le retour sera disponible après synchronisation du détail des articles.</p>' : ""}
        ${saleReturnedQty > 0 ? `
          <div class="sale-return-summary">
            <span data-sama-i18n="returned-total" data-sama-count="${escapeHTML(saleReturnedQty)}">Total retourné : ${saleReturnedQty} unité(s)</span>
            <strong>Total remboursé : ${formatMoney(saleReturnedAmount)}</strong>
          </div>
        ` : ""}
        ${lineMarkup || '<p class="muted">Détail des articles indisponible pour cette vente.</p>'}
      </article>
    `;
  }).join("");

  target.querySelectorAll("[data-sale-doc]").forEach(b=>b.onclick=()=>{
    if(profile===window.SamaStaffSession.getActiveProfile())window.SamaSaleDocument?.(b.dataset.saleDoc,b.dataset.id);
  });
  const undo=target.querySelector("[data-undo-sale]");
  if(undo)undo.onclick=()=>{
    if(profile!==window.SamaStaffSession.getActiveProfile())return;
    const sale=sorted[0], forms=undo.closest("article").querySelectorAll("form[data-sale-return]");
    if(!confirm(offlineCopy("Préparer l’annulation ? Confirmez ensuite chaque ligne séparément. Aucun transfert mobile automatique.","Prepare cancellation? Confirm each line separately. No automatic mobile transfers.","Waajal neenal njaay mi? Dëggalal rëdd bu nekk. Xaalis du dellu ci telefon bi boppam.")+"\n"+sale.items.filter(i=>i.quantity>Number(i.returnedQuantity||0)).map(i=>(i.quantity-Number(i.returnedQuantity||0))+" × "+i.productName).join("\n")+"\n"+formatMoney(sale.total-Number(sale.returnedAmount||0))))return;
    for(const f of forms){
      f.closest("details").open=true;
      f.elements.quantity.value=f.elements.quantity.max;
      f.elements.refund_method.value=sale.payment;
      f.elements.reason.value=offlineCopy("Erreur de vente","Sale error","Njuumte ci njaay");
    }
    forms[0]?.scrollIntoView({block:"center"});
  };
  target.querySelectorAll("form[data-sale-return]").forEach((form) => {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const button = form.querySelector('button[type="submit"]');
      const message = form.querySelector("[data-return-message]");
      const data = new FormData(form);
      const quantity = Number(data.get("quantity"));
      const reason = String(data.get("reason") || "").trim();
      const refundMethod = String(data.get("refund_method") || "");
      const restock = form.elements.restock.checked;

      if (!Number.isSafeInteger(quantity) || quantity <= 0 || reason.length < 5) {
        if (message) {
          message.textContent = "Vérifiez la quantité et indiquez un motif de 5 caractères minimum.";
          message.style.color = "#b42318";
        }
        return;
      }
      if(button?.disabled || profile!==window.SamaStaffSession.getActiveProfile())return;
      const sourceSale=sorted.find(s=>s.id===data.get("sale_id"));
      const line=sourceSale?.items?.find(i=>i.id===data.get("sale_item_id")) || (sourceSale?.itemId===data.get("sale_item_id")?sourceSale:null);
      if (!line||!window.confirm(offlineCopy("Enregistrer ce retour dans l’historique ?","Record this return?","Denc ndelloo li?")+"\n"+quantity+" × "+line.productName+" · "+formatMoney(quantity*line.unitPrice)+" · "+refundMethod+"\n"+reason)) {
        return;
      }

      if (button) button.disabled = true;
      if (message) {
        message.textContent = "Enregistrement sécurisé du retour…";
        message.style.color = "#1d765d";
      }

      let recorded=false;
      const business=currentBusinessId;
      try {
        const op=await saveTrade("return",{
          return_id: uuid(),
          sale_id: String(data.get("sale_id")),
          sale_item_id: String(data.get("sale_item_id")),
          quantity,
          refund_method: refundMethod,
          restock,reason
        },profile,business);
        recorded=true;
        if((window.samaOnline?.()??navigator.onLine))await syncPendingOperations();
        if(profile!==window.SamaStaffSession.getActiveProfile() || business!==currentBusinessId)return;
        const pending=await getLocalRecord("sync_queue",op.id);
        if(!pending && (window.samaOnline?.()??navigator.onLine)){
          await syncSalesFromCloud();
          await syncProductsFromCloud();
        }
        if(profile!==window.SamaStaffSession.getActiveProfile() || business!==currentBusinessId)return;
        await render();
        await refreshCashInterface();
        await refreshConnectionStatus();
      } catch (error) {
        if (message) {
          message.textContent = recorded?"Retour enregistré sur cet appareil. Ne rembourse pas une deuxième fois.":error.message;
          message.style.color = "#b42318";
        }
        if(recorded)return;
        if (button) button.disabled = false;
      }
    });
  });
}

function renderExpenses(expenses) {
  const target = $("expensesList");

  if (!target) return;

  const sorted = [...expenses].sort(
    (a, b) => new Date(b.date) - new Date(a.date)
  );

  if (!sorted.length) {
    target.innerHTML =
      '<p class="muted">Aucune dépense enregistrée.</p>';
    return;
  }

  target.innerHTML = sorted.slice(0, 30).map((expense) => `
    <div class="record">
      <strong>${escapeHTML(expense.name)}</strong>
      <div>${formatMoney(expense.amount)}</div>
      <small class="muted">
        ${new Date(expense.date).toLocaleString("fr-FR")}
      </small>
    </div>
  `).join("");
}

function renderAlerts(products) {
  const target = $("alerts");

  if (!target) return;

  const low = products.filter(
    (product) =>
      Number(product.stock) <=
      Number(product.threshold || 0)
  );

  target.innerHTML = low.length
    ? low.map((product) => `
      <div class="warning">
        Stock faible :
        <strong data-sama-user-text>${escapeHTML(product.name)}</strong>
        <span data-sama-i18n="stock-remaining" data-sama-count="${escapeHTML(product.stock)}">— ${escapeHTML(product.stock)} restant(s)</span>
      </div>
    `).join("")
    : '<p class="muted">Aucune alerte de stock.</p>';
}

function renderRecent(sales, expenses) {
  const target = $("recent");

  if (!target) return;

  const items = [
    ...sales.map((item) => ({
      label: "Vente :",
      detail: item.productName || "Produit",
      amount: item.total,
      date: item.date
    })),

    ...expenses.map((item) => ({
      label: "Dépense :",
      detail: item.name,
      amount: -Number(item.amount),
      date: item.date
    }))
  ].sort((a, b) => new Date(b.date) - new Date(a.date));

  target.innerHTML = items.length
    ? items.slice(0, 8).map((item) => `
      <div class="record">
        <strong><span>${escapeHTML(item.label)}</span> ${escapeHTML(item.detail)}</strong>
        <div>${formatMoney(item.amount)}</div>
        <small class="muted">
          ${new Date(item.date).toLocaleString("fr-FR")}
        </small>
      </div>
    `).join("")
    : '<p class="muted">Aucune opération récente.</p>';
}

/* ============================================================
   PRODUITS
   ============================================================ */




/* ============================================================
   FRAGMENT 26 — AJOUT ET MODIFICATION DE PRODUITS
   Enregistrement local + synchronisation différée
   ============================================================ */

let productSaving=false;
function setupProductSteps(form){
  if(!form)return;
  const order=["productName","productPrice","productCost","productStock","productBarcode"];
  const next=input=>order.slice(order.indexOf(input.id)+1).map(id=>$(id))
    .find(field=>field && !field.disabled && !field.closest("[hidden]"));
  function advance(input){
    if(productSaving || form.inert || !input.reportValidity())return;
    if(input.id==="productName" && !input.value.trim()){
      input.value="";
      input.reportValidity();
      return;
    }
    const field=next(input);
    if(field){field.focus();return;}
    // Un lecteur peut terminer la saisie du code par Entrée.
    if(input.id==="productBarcode" && input.value.trim()){
      $("productSubmit").focus();
      return;
    }
    if(form.requestSubmit)form.requestSubmit($("productSubmit"));
    else $("productSubmit").click();
  }
  form.addEventListener("keydown",event=>{
    if(event.key!=="Enter" || event.isComposing || event.keyCode===229 ||
       event.defaultPrevented || !order.includes(event.target.id))return;
    event.preventDefault();
    if(event.target.id==="productBarcode")event.stopPropagation();
    if(!event.repeat)advance(event.target);
  },true);
  for(const button of form.querySelectorAll("[data-advance]")){
    const input=$(button.dataset.advance);
    const update=()=>{
      const more=!!next(input);
      input.enterKeyHint=more?"next":"done";
      button.hidden=!more;
      button.setAttribute("aria-label",offlineCopy("Suivant","Next","Bi ci topp"));
    };
    input.addEventListener("focus",update);
    button.tabIndex=-1;
    button.addEventListener("mousedown",event=>event.preventDefault());
    button.addEventListener("click",()=>advance(input));
    update();
  }
}
async function addProduct(event) {
  event.preventDefault();
  if(productSaving)return;
  if(!requireCurrentSubscriptionWrite("productMessage")) return;

  const productActor=window.SamaStaffSession?.getActiveProfile?.(),productRole=productActor?.role;
  if (!["owner", "manager"].includes(productRole)) {
    setMessage("productMessage", "Ce profil ne peut pas ajouter ou modifier des produits.", true);
    return;
  }

  const name = $("productName")?.value.trim();
  const price = Number($("productPrice")?.value);
  const cost = Number($("productCost")?.value || 0);
  const stock = Number($("productStock")?.value);

  if (
    !name ||
    !Number.isSafeInteger(price) ||
    price <= 0 ||
    !Number.isSafeInteger(cost) ||
    cost < 0 ||
    !Number.isFinite(stock) ||
    stock < 0
  ) {
    setMessage(
      "productMessage",
      "Vérifie le nom, les prix et le stock.",
      true
    );
    return;
  }

  const productId = editingProductId || uuid();
  const isEditing = Boolean(editingProductId);
  if(isEditing && !editingProductRevision){setMessage('productMessage','Actualisez les produits avec Internet avant de modifier ce produit.',true);return;}

  const localProduct = {
    id: productId,
    business_id: currentBusinessId,
    name,
    price,
    cost,
    stock,
    threshold: 5,
    date: new Date().toISOString()
  };

  const action = isEditing
    ? "update_product"
    : "create_product";

  const payload = {
    product_id: productId,
    name,
    sale_price: price,
    purchase_cost: cost,
    stock_quantity: stock,
    low_stock_threshold: 5,
    ...(isEditing?{expected_updated_at:editingProductRevision}:{})
  };

  const barcode=posAllowed()?$("productBarcode").value.trim():"";
  const same=()=>currentBusinessId===localProduct.business_id&&productActor===window.SamaStaffSession.getActiveProfile();
  productSaving=true;$("productForm").inert=true;
  try {
    if(barcode)await window.SamaProductCodes.bindCode(barcode,productId,false);
    if(!same())return;
    // Si Internet est indisponible, conserver le produit localement.
    if (!(window.samaOnline?.()??navigator.onLine)) {
      await queueSyncOperation("product", action, payload,localProduct,productActor);

      setMessage(
        "productMessage",
        "Produit enregistré sur le téléphone. Synchronisation en attente."
      );
    } else {
      try {
        if (!window.SamaGateway) {
          throw new Error("Gateway sécurisé indisponible.");
        }

        const result = await window.SamaGateway.call(
          action,
          payload
        );

        if (!result?.product?.id) {
          throw new Error("Le serveur n'a pas confirmé le produit.");
        }

        await put("products", fromCloudProduct(result.product));

        setMessage(
          "productMessage",
          "Produit enregistré et synchronisé."
        );

      } catch (networkError) {
        // Ne pas mettre en attente les erreurs de droits ou de validation.
        const message = String(networkError?.message || "").toLowerCase();

        const permanentError =
          message.includes("permission") ||
          message.includes("autorisé") ||
          message.includes("interdit") ||
          message.includes("invalid") ||
          message.includes("invalide") ||
          message.includes("role") ||
          message.includes("rôle");

        if (permanentError || isPermanentSyncFailure(networkError)) {
          if(getHttpStatus(networkError)===409){await syncProductsFromCloud();await render();}
          throw networkError;
        }

        // Une erreur réseau temporaire déclenche la file d'attente.
        await queueSyncOperation("product", action, payload,localProduct,productActor);

        setMessage(
          "productMessage",
          "Produit conservé sur le téléphone. Synchronisation en attente."
        );
      }
    }

    if(!same())return;
    if(barcode){
      try{await window.SamaProductCodes.bindCode(barcode,productId,true)}
      catch(e){
        if(!same())return;
        setMessage("productMessage",offlineCopy("Produit enregistré sans code. ","Product saved without barcode. ","Denc nañu produi bi te amul kood. ")+(e?.userMessage||offlineCopy("Modifiez la fiche.","Edit the product.","Soppi produi bi.")),true);
      }
    }
    if(!same())return;
    editingProductId = null;
    editingProductRevision = null;

    $("productForm")?.reset();

    if ($("productSubmit")) {
      $("productSubmit").textContent = "Enregistrer le produit";
    }

    await render();

  } catch (error) {
    if(!same())return;

    setMessage(
      "productMessage",
      error?.userMessage || error?.message || "Impossible d'enregistrer le produit.",
      true
    );
  } finally {productSaving=false;$("productForm").inert=false;}
}




async function editProduct(productId) {
  const productActor=window.SamaStaffSession?.getActiveProfile?.(),productRole=productActor?.role;
  if (!["owner", "manager"].includes(productRole)) return;

  const products = await all("products");

  const product = products.find(
    (item) => item.id === productId
  );

  if (!product) return;

  editingProductId = productId;
  editingProductRevision = product.updated_at || null;

  void window.SamaProductCodes?.edit(productId);
  $("productName").value = product.name;
  $("productPrice").value = product.price;
  $("productCost").value = product.cost;
  $("productStock").value = product.stock;

  const submit = $("productForm")?.querySelector(
    'button[type="submit"]'
  );

  if (submit) {
    submit.textContent = "Enregistrer les modifications";
  }

  window.dispatchEvent(new Event("sama:edit-product"));
  $("productForm")?.scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
}



/* ============================================================
   SAMA BUSINESS — FRAGMENT 22
   SUPPRESSION HORS CONNEXION
   DÉSACTIVATION SÉCURISÉE SUR SUPABASE
   ============================================================ */

async function deleteProduct(productId) {
  if(!requireCurrentSubscriptionWrite("productMessage")) return;
  const productActor=window.SamaStaffSession?.getActiveProfile?.(),productRole=productActor?.role;
  if (!["owner", "manager"].includes(productRole)) return;

  const product = (await all("products")).find(
    item => item.id === productId
  );

  if (
    !product ||
    !confirm(
      `Retirer « ${product.name} » de l'inventaire ?`
    )
  ) {
    return;
  }

  try {
    if (!(window.samaOnline?.()??navigator.onLine)) {
      await queueSyncOperation("product","deactivate_product",{product_id:productId},product,productActor);
      setMessage(
        "productMessage",
        "Produit retiré du téléphone. Désactivation sur le serveur en attente."
      );

    } else {
      if (!window.SamaGateway) {
        throw new Error("Gateway sécurisé indisponible.");
      }

      await window.SamaGateway.call(
        "deactivate_product",
        {
          product_id: productId
        }
      );

      await deleteLocal("products", productId);

      setMessage(
        "productMessage",
        "Produit retiré de l'inventaire."
      );
    }

    await render();

  } catch (error) {
    console.error("Désactivation du produit :", error);

    setMessage(
      "productMessage",
      "Opération impossible : " + error.message,
      true
    );
  }
}




/* ============================================================
   SAMA BUSINESS — FRAGMENT 8
   VENTES ET DÉPENSES VIA LE GATEWAY SÉCURISÉ
   ============================================================ */

/* ============================================================
   VENTES
   ============================================================ */

/* ============================================================
   VENTES ET DÉPENSES — ENREGISTREMENT LOCAL-FIRST
   Chaque opération reçoit un UUID stable avant tout envoi.
   Le même UUID est réutilisé à chaque reprise réseau.
   ============================================================ */

async function addSale(event) {
  event.preventDefault();
  if(!requireCurrentSubscriptionWrite("saleMessage")) return;

  const productId = $("saleProduct")?.value;
  const quantity = Number($("saleQty")?.value);
  const payment = $("salePayment")?.value || "cash";

  if (!productId || !Number.isSafeInteger(quantity) || quantity <= 0 || !currentBusinessId) {
    setMessage("saleMessage", "Choisis un produit et une quantité entière valide.", true);
    return;
  }
  if (!window.SamaGateway || !window.SamaStaffSession) {
    setMessage("saleMessage", "Le service sécurisé n'est pas disponible.", true);
    return;
  }
  const saleBusiness=currentBusinessId;
  const saleProfile = window.SamaStaffSession.getActiveProfile?.();
  if (!canOperateRegister(saleProfile?.role)) {
    setMessage("saleMessage", "Ce profil n'est pas autorisé à enregistrer une vente.", true);
    return;
  }
  if (!["cash", "wave", "orange_money", "other"].includes(payment)) {
    setMessage("saleMessage", "Mode de paiement invalide.", true);
    return;
  }

  const products = await all("products");
  const product = products.find((item) => item.id === productId);
  if (!product) {
    setMessage("saleMessage", "Produit introuvable.", true);
    return;
  }
  if (Number(product.stock) < quantity) {
    setMessage("saleMessage", "Stock insuffisant pour cette vente.", true);
    return;
  }

  if (currentBusinessId!==saleBusiness || saleProfile!==window.SamaStaffSession.getActiveProfile()) return;
  const saleId = uuid();
  const occurredAt = new Date().toISOString();
  const sale = {
    id: saleId,
    business_id: currentBusinessId,
    productId,
    productName: product.name,
    quantity,
    unitPrice: Number(product.price),
    unitCost: Number(product.cost || 0),
    total: Number(product.price) * quantity,
    payment,
    date: occurredAt,
    sync_status: "pending"
  };
  const payload = {
    sale_id: saleId,
    product_id: productId,
    quantity,
    payment_method: payment,
    occurred_at: occurredAt,
    expected_unit_price: Number(product.price)
  };
  const operation = {
    id: uuid(),
    business_id: currentBusinessId,
    operator_id: saleProfile.id,
    operator_role: saleProfile.role,
    operator_name: saleProfile.full_name,
    entity: "sale",
    action: "create_sale_idempotent",
    payload,
    status: "pending",
    attempts: 0,
    lastError: null,
    nextAttemptAt: null,
    createdAt: occurredAt,
    updatedAt: occurredAt
  };

  try {
    // Vente, stock local et file sont enregistrés dans une seule transaction IndexedDB.
    await new Promise((resolve, reject) => {
      const tx = db.transaction(["products", "sales", "sync_queue","app_context"], "readwrite");
      const productStore = tx.objectStore("products");
      const salesStore = tx.objectStore("sales");
      const queueStore = tx.objectStore("sync_queue");
      let failure=null;
      const request=productStore.get(productId);
      request.onsuccess=()=>{
        if(currentBusinessId!==saleBusiness || saleProfile!==window.SamaStaffSession.getActiveProfile() ||
           !canOperateRegister(saleProfile.role) || !subscriptionAllowsNewWrites(currentSubscription)){
          failure=new Error(offlineCopy("Accès modifié. Vente annulée.","Access changed. Sale cancelled.","Sañ-sañ yi soppeeku nañu. Jaay bi neen na."));
          tx.abort();return;
        }
        const fresh=request.result;
        if(!fresh || fresh.business_id!==sale.business_id || Number(fresh.stock)<quantity || !Number.isFinite(Number(fresh.stock)) || Number(fresh.price)!==sale.unitPrice){
          failure=new Error("Stock ou prix modifié : actualisez la vente.");tx.abort();return;
        }
        sale.unitCost=Number(fresh.cost||0);sale.productName=fresh.name;
        productStore.put({...fresh,stock:Number(fresh.stock)-quantity});
        salesStore.put(sale);savePending(tx,operation);
      };
      tx.oncomplete = resolve;
      tx.onerror = () => reject(failure||tx.error);
      tx.onabort = () => reject(failure||tx.error);
    });

    if(currentBusinessId!==saleBusiness||saleProfile!==window.SamaStaffSession.getActiveProfile())return;
    $("saleForm")?.reset();
    $("saleProduct").value="";
    window.dispatchEvent(new CustomEvent("sama:sale-recorded",{detail:{sale,profile:saleProfile}}));

    if ((window.samaOnline?.()??navigator.onLine)) {
      await syncPendingOperations();
      try {
        await syncProductsFromCloud();
        await syncSalesFromCloud();
      } catch (error) { console.warn("Actualisation différée :", error); }
      const remaining = (await all("sync_queue")).find((item) => item.id === operation.id);
      const stillPending=Boolean(remaining);
      if(remaining?.status==="blocked"){setMessage("saleMessage","Vente en conflit : vérification manuelle nécessaire.",true);await render();await refreshCashInterface();return;}
      setMessage(
        "saleMessage",
        stillPending
          ? "Vente enregistrée sur cet appareil. Synchronisation en attente."
          : "Vente enregistrée et synchronisée avec succès."
      );
    } else {
      setMessage("saleMessage", "Vente enregistrée hors connexion. Elle sera synchronisée automatiquement au retour d’Internet.");
    }

    await render();
    await refreshCashInterface();
  } catch (error) {
    console.error("Enregistrement local de la vente :", error);
    setMessage("saleMessage", "Impossible d'enregistrer la vente localement : " + (error.message || "Erreur inconnue."), true);
  }
}


async function addExpense(event) {
  event.preventDefault();
  if(!requireCurrentSubscriptionWrite("expenseMessage")) return;

  const name = $("expenseName")?.value.trim();
  const amount = Number($("expenseAmount")?.value);
  const payment = $("expensePayment")?.value || "cash";
  const profile = window.SamaStaffSession?.getActiveProfile?.();

  if (!name || name.length > 120 || !Number.isSafeInteger(amount) || amount <= 0 ||
      !currentBusinessId || !["cash", "wave", "orange_money", "other"].includes(payment)) {
    setMessage("expenseMessage", "Vérifie les informations de la dépense.", true);
    return;
  }
  if (!window.SamaGateway || !window.SamaStaffSession) {
    setMessage("expenseMessage", "Le service sécurisé n'est pas disponible.", true);
    return;
  }
  if (!["owner", "manager"].includes(profile?.role)) {
    setMessage("expenseMessage", "Seul le propriétaire ou le responsable peut enregistrer une dépense.", true);
    return;
  }

  const business=currentBusinessId;
  const same=()=>business===currentBusinessId&&profile===window.SamaStaffSession?.getActiveProfile?.();
  const unchanged=()=>name===$("expenseName")?.value.trim()&&amount===Number($("expenseAmount")?.value)&&payment===$("expensePayment")?.value;
  if(payment==="cash"){
    let register;
    try{register=await window.SamaFeatures.getTodayRegister()}catch{register=undefined}
    if(!same())return;
    if(register?.status!=="open"||register.business_id!==business){
      const warning=offlineCopy("Aucune caisse ouverte confirmée. Cette dépense peut être absente du rapport de caisse. Enregistrer quand même ?","No open register confirmed. This expense may be missing from the cash report. Save anyway?","Kees bu ubbeeku wóorul. Génne gi mën na ñàkk ci rapoor bi. Denc ko?");
      if(!confirm(warning))return;
    }
  }
  if(!same()||!requireCurrentSubscriptionWrite("expenseMessage"))return;
  if(!unchanged())return setMessage("expenseMessage",offlineCopy("Dépense modifiée. Vérifiez puis validez.","Expense changed. Review and confirm.","Génne gi soppeeku na. Seetal te dëggal."),true);
  let saved=false;
  const expenseId = uuid();
  const occurredAt = new Date().toISOString();
  const expense = {
    id: expenseId,
    business_id: currentBusinessId,
    name,
    amount,
    category: "",
    payment,
    date: occurredAt,
    sync_status: "pending"
  };
  const payload = {
    expense_id: expenseId,
    name,
    amount,
    category: "",
    payment_method: payment,
    occurred_at: occurredAt
  };
  const operation = {
    id: uuid(),
    business_id: currentBusinessId,
    entity: "expense",
    operator_id:profile.id,operator_role:profile.role,operator_name:profile.full_name,
    action: "create_expense_idempotent",
    payload,
    status: "pending",
    attempts: 0,
    lastError: null,
    nextAttemptAt: null,
    createdAt: occurredAt,
    updatedAt: occurredAt
  };

  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(["expenses", "sync_queue","app_context"], "readwrite");
      tx.objectStore("expenses").put(expense);
      savePending(tx,operation);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });

    saved=true;
    if(!same())return;
    if(unchanged())$("expenseForm")?.reset();
    const online=window.samaOnline?.()??navigator.onLine;
    if(online){
      await syncPendingOperations();
      if(!same())return;
      try{await syncExpensesFromCloud()}catch(error){console.warn("Actualisation différée",error)}
    }
    if(!same())return;
    const queued=(await all("sync_queue")).find(item=>item.business_id===business&&item.id===operation.id);
    if(!same())return;
    const blocked=queued?.status==="blocked";
    const message=blocked
      ?offlineCopy("Dépense refusée. Vérifiez la synchronisation avant de la ressaisir.","Expense rejected. Check sync before entering it again.","Nanguñu génne gi. Seetal jokkoo bi bala ngay bindaat.")
      :queued?offlineCopy("Dépense enregistrée sur cet appareil. Synchronisation en attente.","Expense saved on device. Sync pending.","Denc nañu génne gi ci telefon bi. Xaar jokkoo.")
      :offlineCopy("Dépense enregistrée et synchronisée.","Expense saved and synced.","Denc nañu génne gi te jokkoo na.");
    setMessage("expenseMessage",message,blocked);
    await render();
    if(same())await refreshCashInterface();
  }catch(error){
    if(!same())return;
    setMessage("expenseMessage",saved
      ?offlineCopy("Dépense déjà enregistrée sur cet appareil. Ne la ressaisissez pas. Vérifiez la synchronisation.","Expense already saved on device. Do not enter it again. Check sync.","Denc nañu génne gi. Bul ko bindaat. Seetal jokkoo bi.")
      :offlineCopy("Échec de l’enregistrement local. Vérifiez la dépense.","Could not save locally. Review the expense.","Denc bi antuwul. Seetal génne gi."),true);
  }
}

function canCurrentProfileViewReports() {
  const role = window.SamaStaffSession?.getActiveProfile?.()?.role;
  // Le caissier peut consulter les rapports journaliers en lecture seule.
  // Les rapports hebdomadaires et paramètres restent protégés.
  return (!isStarterSubscription() || ["owner","manager"].includes(role)) && ["owner", "manager", "viewer", "cashier"].includes(role);
}

function updateProfileAccessUI() {
  const role = window.SamaStaffSession?.getActiveProfile?.()?.role;
  isBusinessOwner = role === "owner";
  setReportTabVisibility(isBusinessOwner);
  const subscriptionTab = $("subscriptionTab");
  if (subscriptionTab) {
    const owner = role === "owner";
    subscriptionTab.hidden = !owner;
    subscriptionTab.classList.toggle("hidden", !owner);
    subscriptionTab.setAttribute("aria-hidden", owner ? "false" : "true");
  }

  const isViewer = role === "viewer";
  const cashier = role === "cashier";
  const expenseTab = document.querySelector('[data-view="expenses"]');
  if (expenseTab) {
    expenseTab.hidden=cashier;
    expenseTab.classList.toggle("hidden",cashier);
    expenseTab.setAttribute("aria-hidden",String(cashier));
  }
  if (cashier) {
    $("expensesList")?.replaceChildren();
    $("recent")?.replaceChildren();
    $("expenseForm")?.reset();
  }
  for (const id of ["revenue","expenses","profit"]) {
    const card=$(id)?.closest(".metric-card");
    const hide=(cashier && id!=="revenue") || (isViewer && id!=="expenses");
    if(card){card.hidden=hide;card.classList.toggle("hidden",hide);}
  }
  const trend=$("samaTrendChart")?.closest(".sama-trend-panel");
  if(trend){trend.hidden=isViewer;trend.style.display=isViewer?"none":"";}
  if(isViewer) {
    $("salesList")?.replaceChildren();
    $("recent")?.replaceChildren();
  }
  const canManageProducts = ["owner", "manager"].includes(role);

  const expenseForm = $("expenseForm");
  if (expenseForm) expenseForm.hidden = !canManageProducts;
  const openCashForm = $("openCashForm");
  const closeCashForm = $("closeCashForm");
  if (openCashForm && isViewer) openCashForm.hidden = true;
  if (closeCashForm && isViewer) closeCashForm.hidden = true;

  const salesTab = document.querySelector('[data-view="sales"]');
  const salesBlocked = !canOperateRegister(role);
  if (salesTab) {
    salesTab.hidden = salesBlocked;
    salesTab.classList.toggle("hidden", salesBlocked);
    salesTab.setAttribute("aria-hidden", salesBlocked ? "true" : "false");
  }

  const saleForm = $("saleForm");
  if (saleForm) saleForm.hidden = salesBlocked;

  const productForm = $("productForm");
  if (productForm) productForm.hidden = !canManageProducts;

  if ((salesBlocked && $("view-sales")?.classList.contains("active")) || (cashier && $("view-expenses")?.classList.contains("active"))) {
    document.querySelectorAll("[data-view]").forEach((item) =>
      item.classList.toggle("active", item.dataset.view === "dashboard")
    );
    document.querySelectorAll(".view").forEach((view) => {
      const active = view.id === "view-dashboard";
      view.classList.toggle("active", active);
      view.classList.toggle("hidden", !active);
      view.hidden = !active;
    });
  }
}

function updateReportsNavigation() {
  const tab = document.querySelector('[data-view="reports"]');
  if (!tab) return;

  const allowed = canCurrentProfileViewReports();
  tab.hidden = !allowed;
  tab.classList.toggle("hidden", !allowed);
  tab.setAttribute("aria-hidden", allowed ? "false" : "true");

  if (!allowed && $("view-reports")?.classList.contains("active")) {
    const dashboardTab = document.querySelector('[data-view="dashboard"]');
    const dashboardView = $("view-dashboard");
    const reportsView = $("view-reports");

    tab.classList.remove("active");
    dashboardTab?.classList.add("active");
    reportsView?.classList.remove("active");
    reportsView?.classList.add("hidden");
    reportsView?.setAttribute("hidden", "");
    dashboardView?.classList.add("active");
    dashboardView?.classList.remove("hidden");
    dashboardView?.removeAttribute("hidden");
  }
}

/* ============================================================
   NAVIGATION
   ============================================================ */

function setupNavigation() {
  setInterval(renderTrialReminder, 60000);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)renderTrialReminder();});
  const initial =
    document.querySelector("[data-view].active")?.dataset.view ||
    "dashboard";

  document.querySelectorAll(".view").forEach((view) => {
    const selected = view.id === "view-" + initial;

    view.classList.toggle("active", selected);
    view.classList.toggle("hidden", !selected);
    view.hidden = !selected;
  });

  document.querySelectorAll("[data-view]").forEach((button) => {
    button.addEventListener("click", () => {
      const viewName = button.dataset.view;

      const activeRole = window.SamaStaffSession?.getActiveProfile?.()?.role;
      if ((viewName === "sales" && activeRole === "viewer") || (viewName === "expenses" && activeRole === "cashier")) {
        updateProfileAccessUI();
        return;
      }
      // Le consultant peut consulter dépenses, caisse et rapports en lecture seule.

      if (viewName === "reports" && !canCurrentProfileViewReports()) {
        updateReportsNavigation();
        return;
      }

       if (viewName === "settings") {
  if (window.SamaStaffSession?.getActiveProfile?.()?.role !== "owner") {
    alert("Seul le propriétaire peut accéder à ces paramètres.");
    setReportTabVisibility(false);
    return;
  }
}

      document.querySelectorAll("[data-view]").forEach((item) => {
        item.classList.toggle("active", item === button);
      });

      document.querySelectorAll(".view").forEach((view) => {
        const selected = view.id === "view-" + viewName;

        view.classList.toggle("active", selected);
        view.classList.toggle("hidden", !selected);
        view.hidden = !selected;
      });

      if (
        viewName === "reports" &&
        window.SamaFeatures?.loadReports
      ) {
        window.SamaFeatures.loadReports();
      }

      if (viewName === "cash") {
        refreshCashInterface();
      }

      if (viewName === "subscription") {
        initUnitechPayUI();
        loadSubscription()
          .then(() => renderSubscription())
          .catch((error) => {
            const message = $("subscriptionPaymentMessage");
            if (message) message.textContent =
              "Impossible d'actualiser l'abonnement. Vérifie ta connexion puis réessaie.";
            console.error("Actualisation abonnement :", error);
          });
      }

      if (viewName === "settings") {
        loadBusinessSettings();
        loadStaffSettings();
        window.SamaFeatures?.loadWeeklyRecipientsSettings?.();
      }
    });
  });
}

/* ============================================================
   TRADUCTIONS
   ============================================================ */

const translations = {
  fr: {},

  en: {
    "Bonjour": "Hello",
    "Votre commerce, mieux organisé.": "Your business, better organized.",
    "ESPACE COMMERÇANT": "BUSINESS SPACE",
    "Voici la situation de votre commerce.": "Here is your business overview.",
    "Langue": "Language",
    "Votre abonnement": "Your subscription",
    "Chargement de votre abonnement…": "Loading your subscription…",
    "Chiffre d'affaires": "Revenue",
    "Dépenses": "Expenses",
    "Résultat estimé": "Estimated profit",
    "Articles en stock": "Items in stock",
    "Aujourd'hui": "Today",
    "Unités disponibles": "Available units",
    "Ventes - coûts - dépenses": "Sales - costs - expenses",
    "Accueil": "Home",
    "Ventes": "Sales",
    "Produits": "Products",
    "Vue d'ensemble": "Overview",
    "Actualiser": "Refresh",
    "Alertes de stock": "Low-stock alerts",
    "Dernières opérations": "Recent activity",
    "Aucune alerte de stock.": "No stock alerts.",
    "Aucune opération récente.": "No recent activity.",
    "Aucune opération enregistrée.": "No activity recorded.",
    "Vos données seront progressivement synchronisées avec votre espace sécurisé.": "Your data will be synchronized with your secure account.",
    "Nouvelle vente": "New sale",
    "Produit": "Product",
    "Quantité": "Quantity",
    "Paiement": "Payment",
    "Espèces": "Cash",
    "Autre": "Other",
    "Enregistrer la vente": "Save sale",
    "Historique des ventes": "Sales history",
    "Aucune vente enregistrée.": "No sales recorded.",
    "Produits et stocks": "Products and stock",
    "Nom du produit": "Product name",
    "Prix de vente (FCFA)": "Selling price (FCFA)",
    "Coût unitaire (FCFA)": "Unit cost (FCFA)",
    "Stock initial": "Initial stock",
    "Ajouter le produit": "Add product",
    "Inventaire": "Inventory",
    "Aucun produit enregistré.": "No products recorded.",
    "Enregistrer une dépense": "Record an expense",
    "Motif": "Description",
    "Montant (FCFA)": "Amount (FCFA)",
    "Enregistrer la dépense": "Save expense",
    "Historique des dépenses": "Expense history",
    "Aucune dépense enregistrée.": "No expenses recorded.",
    "Déconnexion": "Log out",
    "Modifier": "Edit",
    "Supprimer": "Delete",
    "Coût d'achat :": "Purchase cost:",
    "Stock :": "Stock:",
    "unité(s)": "unit(s)",
    "restant(s)": "remaining",
    "Stock faible :": "Low stock:",
    "Essai gratuit de 7 jours — fin le": "7-day free trial — ends on",
    "Ton essai gratuit est en cours.": "Your free trial is active.",
    "Créer votre compte": "Create your account",
    "Démarrez avec 7 jours d'essai gratuit.": "Start with a 7-day free trial.",
    "Votre nom": "Your name",
    "Nom du commerce": "Business name",
    "Adresse e-mail": "Email address",
    "Mot de passe": "Password",
    "Créer mon compte": "Create my account",
    "Se connecter": "Log in",
    "Vous avez déjà un compte ?": "Already have an account?",
    "Pas encore de compte ?": "Don't have an account yet?",
    "Votre nom complet": "Your full name",
    "8 caractères minimum": "At least 8 characters",
    "Ex. Boutique Camara": "e.g. Camara Shop",
    "Ex. Baguette": "e.g. Baguette",
    "Ex. Électricité": "e.g. Electricity",
    "Choisir un produit": "Choose a product",
    "Aucune vente.": "No sales.",
    "Aucun produit.": "No products.",
    "Aucune dépense.": "No expenses.",
    "Connexion": "Connection",
    "Mot de passe oublié ?": "Forgot password?",
    "Vous n'avez pas de compte ?": "Don't have an account?",
    "Créer un compte": "Create an account",
    "Nom complet": "Full name",
    "Mot de passe oublié": "Forgot password",
    "Entrez votre adresse e-mail pour recevoir un lien de réinitialisation.": "Enter your email address to receive a reset link.",
    "Envoyer le lien": "Send link",
    "Retour à la connexion": "Back to login",
    "Nouveau mot de passe": "New password",
    "Confirmer le mot de passe": "Confirm password",
    "Enregistrer le nouveau mot de passe": "Save new password",
    "Choisir votre espace": "Choose your workspace",
    "Sélectionnez votre profil pour continuer.": "Select your profile to continue.",
    "👑 Espace propriétaire": "👑 Owner workspace",
    "Retour": "Back",
    "Authentification": "Authentication",
    "Entrez votre code PIN pour accéder à votre espace.": "Enter your PIN to access your workspace.",
    "Code PIN": "PIN code",
    "Confirmer le nouveau PIN": "Confirm new PIN",
    "Valider et accéder": "Confirm and continue",
    "Retour au choix du profil": "Back to profile selection",
    "Votre commerce": "Your business",
    "Changer de profil": "Switch profile",
    "Déconnexion du compte": "Log out of account",
    "Caisse": "Cash register",
    "Rapports": "Reports",
    "Paramètres": "Settings",
    "Tableau de bord": "Dashboard",
    "Vue générale de votre commerce": "Your business overview",
    "Bénéfice net": "Net profit",
    "Produits en stock": "Products in stock",
    "Activité récente": "Recent activity",
    "Télécharger une sauvegarde": "Download a backup",
    "Rechercher un produit": "Search for a product",
    "Mode de paiement": "Payment method",
    "Autres moyens": "Other methods",
    "Produits et stock": "Products and stock",
    "Gérer les articles de votre commerce": "Manage your business products",
    "Ajouter un produit": "Add product",
    "Prix d'achat (FCFA)": "Purchase price (FCFA)",
    "Quantité en stock": "Stock quantity",
    "Enregistrer le produit": "Save product",
    "Liste des produits": "Product list",
    "Suivre les charges de votre commerce": "Track your business expenses",
    "Nouvelle dépense": "New expense",
    "Gestion de la caisse": "Cash register management",
    "Ouverture, suivi et clôture journalière": "Daily opening, monitoring and closing",
    "Ouvrir la caisse": "Open cash register",
    "Montant initial (FCFA)": "Opening amount (FCFA)",
    "Clôturer la caisse": "Close cash register",
    "Vérifiez le montant réellement présent dans la caisse avant la clôture.": "Check the actual cash in the register before closing.",
    "Montant théorique": "Expected amount",
    "Montant compté (FCFA)": "Counted amount (FCFA)",
    "Rapports journaliers": "Daily reports",
    "Historique des clôtures et résultats de votre commerce": "Business closing history and results",
    "Configurez votre commerce et les outils de gestion.": "Configure your business and management tools.",
    "Informations générales": "General information",
    "Équipe et accès": "Team and access",
    "Profils et rôles": "Profiles and roles",
    "Transmission journalière": "Daily report delivery",
    "Rapports hebdomadaires": "Weekly reports",
    "Destinataires et envoi": "Recipients and delivery",
    "Sécurité": "Security",
    "Codes PIN et accès": "PIN codes and access",
    "Préférences": "Preferences",
    "Langue et affichage": "Language and display",
    "Informations du commerce": "Business information",
    "Rôle": "Role",
    "Manager": "Manager",
    "Caissier": "Cashier",
    "Consultation (lecture seule)": "Viewer (read-only)",
    "Code PIN (4 chiffres)": "PIN code (4 digits)",
    "Créer le profil": "Create profile",
    "Profils enregistrés": "Saved profiles",
    "Chargement des profils…": "Loading profiles…",
    "Paramètres des rapports journaliers": "Daily report settings",
    "Choisissez comment transmettre les rapports après la clôture.": "Choose how reports are delivered after closing.",
    "Canal de transmission": "Delivery channel",
    "Activer la transmission automatique": "Enable automatic delivery",
    "Enregistrer les paramètres": "Save settings",
    "Seul le propriétaire peut gérer les destinataires.": "Only the owner can manage recipients.",
    "Destinataire hebdomadaire ajouté.": "Weekly recipient added.",
    "Destinataire retiré.": "Recipient removed.",
    "Aucun rapport de clôture enregistré.": "No closing report recorded.",
    "Rapport introuvable.": "Report not found.",
    "Entreprise introuvable.": "Business not found.",
    "Gateway sécurisé indisponible.": "Secure gateway unavailable.",
    "Une caisse est déjà ouverte aujourd'hui.": "A cash register is already open today.",
    "La date de fin doit être un dimanche.": "The end date must be a Sunday.",
    "Adresse email invalide.": "Invalid email address.",
    "Caisse ouverte avec succès.": "Cash register opened successfully.",
    "Rapport envoyé.": "Report sent.",
    "En attente de clôture": "Awaiting closing",
    "Enregistrer les modifications": "Save changes",
    "Aucun autre profil enregistré.": "No other profile saved.",
    "Remplis tous les champs.": "Fill in all fields.",
    "Le mot de passe doit contenir au moins 8 caractères.": "Password must contain at least 8 characters.",
    "Création de ton compte...": "Creating your account...",
    "Entre ton email et ton mot de passe.": "Enter your email and password.",
    "Connexion en cours...": "Logging in...",
    "Seul le propriétaire peut créer des profils.": "Only the owner can create profiles.",
    "Le code PIN doit contenir exactement 4 chiffres.": "PIN must contain exactly 4 digits.",
    "Profil créé avec succès.": "Profile created successfully.",
    "Création du profil impossible.": "Unable to create profile.",
    "Impossible de charger les paramètres.": "Unable to load settings.",
    "Enregistrement en cours...": "Saving...",
    "Paramètres enregistrés avec succès.": "Settings saved successfully.",
    "Enregistrement impossible.": "Unable to save.",
    "Vérifie le nom, les prix et le stock.": "Check the name, prices and stock.",
    "Produit enregistré et synchronisé.": "Product saved and synced.",
    "Produit introuvable.": "Product not found.",
    "Stock insuffisant pour cette vente.": "Insufficient stock for this sale.",
    "Vente enregistrée sur cet appareil. Synchronisation en attente.": "Sale saved on this device. Waiting to sync.",
    "Dépense enregistrée sur cet appareil. Synchronisation en attente.": "Expense saved on this device. Waiting to sync.",
    "Vérifie les informations de la dépense.": "Check the expense details.",
    "Entre ton adresse email.": "Enter your email address.",
    "Mot de passe modifié avec succès. Tu peux maintenant te connecter.": "Password changed successfully. You can now log in.",
    "Sélectionne d'abord un profil.": "Select a profile first.",
    "Authentification impossible.": "Authentication failed.",
    "Impossible de charger les profils.": "Unable to load profiles.",
    "Erreur de chargement.": "Loading error.",
    "Erreur de démarrage.": "Startup error.",
    "Aucun paiement enregistré.": "No payments recorded.",
    "Résumé financier de la semaine": "Weekly financial summary",
    "Jours clôturés": "Days closed",
    "Répartition des paiements reçus": "Received payment breakdown",
    "Répartition des dépenses": "Expense breakdown",
    "État du rapport": "Report status",
    "Complétude": "Completeness",
    "Transmission email": "Email delivery",
    "Complet": "Complete",
    "Incomplet": "Incomplete",
    "Envoyé": "Sent",
    "Échec": "Failed",
    "En attente": "Pending",
    "Rapport hebdomadaire": "Weekly report",
    "Semaine complète": "Full week",
    "Rapport incomplet": "Incomplete report",
    "Email envoyé": "Email sent",
    "Email en attente": "Email pending",
    "Détails de la clôture": "Closing details",
    "Date commerciale": "Business date",
    "Ouverture": "Opening",
    "Fermeture": "Closing",
    "Fond de caisse initial": "Opening cash balance",
    "Total des ventes": "Total sales",
    "Répartition des paiements": "Payment breakdown",
    "Total des dépenses": "Total expenses",
    "Résultat financier": "Financial result",
    "Contrôle de caisse": "Cash register reconciliation",
    "Espèces attendues": "Expected cash",
    "Espèces comptées": "Counted cash",
    "Écart de caisse": "Cash difference",
    "Statut email": "Email status",
    "Non envoyé": "Not sent",
    "Échec de l'envoi": "Delivery failed",
    "Envoi en cours": "Sending",
    "Envoyé le": "Sent on",
    "Masquer les détails": "Hide details",
    "Voir le rapport": "View report",
    "Renvoyer email": "Resend email",
    "Stock disponible :": "Available stock:",
    "Rupture": "Out of stock",
    "Stock bas": "Low stock",
    "Dépense :": "Expense:",
    "Rapport journalier": "Daily report",
    "Rapports périodiques": "Periodic reports",
    "Exporter PDF": "Export PDF",
    "Synthèse financière": "Financial summary",
    "Chiffre d'affaires brut": "Gross revenue",
    "Retours et remboursements": "Returns and refunds",
    "Nombre de retours": "Number of returns",
    "Chiffre d'affaires net": "Net revenue",
    "Remboursements espèces": "Cash refunds",
    "Nombre de ventes": "Number of sales",
    "Coût des marchandises": "Cost of goods sold",
    "Bénéfice brut": "Gross profit",
    "Valeur du stock au coût": "Stock value at cost",
    "Dépenses par moyen de paiement": "Expenses by payment method",
    "Paiements reçus": "Payments received",
    "Produits les plus vendus": "Best-selling products",
    "Clôtures de caisse": "Cash register closings",
    "Montant": "Amount",
    "Stock restant": "Remaining stock",
    "Généré le": "Generated on",
    "Aucun rapport disponible.": "No report available.",
    "Gestion des produits": "Product management",
    "Corriger le stock": "Adjust stock",
    "Nouvelle quantité": "New quantity",
    "Raison de la correction": "Reason for adjustment",
    "Enregistrer la correction": "Save adjustment",
    "Correction enregistrée.": "Adjustment saved.",
    "Historique des retours": "Returns history",
    "Raison du retour": "Return reason",
    "Remboursement": "Refund",
    "Remettre en stock": "Restock item",
    "Abonnement actif": "Subscription active",
    "Propriétaire": "Owner",
    "Gestionnaire": "Manager",
    "Synchronisation terminée.": "Synchronization complete.",
    "Hors connexion": "Offline",
    "En attente de synchronisation": "Waiting to sync",
    "Erreur de synchronisation": "Synchronization error",
    "Réessayer": "Try again",
    "ESPACE CLIENT": "CUSTOMER AREA",
    "Abonnement": "Subscription",
    "Gérez votre formule et assurez la continuité de votre commerce.": "Manage your plan and keep your business running smoothly.",
    "VOTRE SITUATION": "YOUR STATUS",
    "Une formule pour chaque ambition": "A plan for every ambition",
    "Choisissez le niveau d’accompagnement adapté à votre commerce.": "Choose the plan that best suits your business.",
    "Durée de l’abonnement": "Subscription duration",
    "Mensuel — sans engagement": "Monthly — no commitment",
    "3 mois — économisez 5 %": "3 months — save 5%",
    "12 mois — économisez 10 %": "12 months — save 10%",
    "Les remises sont appliquées automatiquement au montant total.": "Discounts are automatically applied to the total amount.",
    "ESSENTIEL": "ESSENTIAL",
    "Les outils indispensables pour structurer votre commerce.": "The essential tools to organize your business.",
    "Gestion des produits et du stock": "Product and inventory management",
    "Enregistrement des ventes": "Sales recording",
    "Suivi des dépenses et bénéfices": "Expense and profit tracking",
    "Ouverture et clôture de caisse": "Cash register opening and closing",
    "Espace propriétaire et gestionnaire uniquement": "Owner and manager access only",
    "Rapports journaliers et hebdomadaires": "Daily and weekly reports",
    "Facturation mensuelle": "Monthly billing",
    "Choisir Starter": "Choose Starter",
    "LE PLUS CHOISI": "MOST POPULAR",
    "Pour coordonner votre équipe et mieux suivre votre activité.": "Coordinate your team and monitor your business more effectively.",
    "Tout ce qui est inclus dans Starter": "Everything included in Starter",
    "Gestion des employés et des rôles": "Employee and role management",
    "Rapports mensuels": "Monthly reports",
    "(activation en cours)": "(being rolled out)",
    "Accès aux espaces caissier et consultation": "Cashier and viewer access",
    "Paramètres de transmission des rapports": "Report delivery settings",
    "Suivi centralisé de l’activité": "Centralized business activity tracking",
    "Choisir Business": "Choose Business",
    "EXPÉRIENCE EXCLUSIVE": "EXCLUSIVE EXPERIENCE",
    "Le niveau supérieur pour accompagner votre croissance.": "The next level to support your growth.",
    "Rapports trimestriels, semestriels et annuels": "Quarterly, semiannual and annual reports",
    "Indicateurs de performance avancés": "Advanced performance indicators",
    "(V2 — en préparation)": "(V2 — in development)",
    "Analyses approfondies de l’activité": "In-depth business analytics",
    "Prévisions et recommandations par IA": "AI-powered forecasts and recommendations",
    "Alertes intelligentes": "Smart alerts",
    "Choisir Premium": "Choose Premium",
    "Les fonctions marquées V2 sont en préparation et ne sont pas encore disponibles. Les droits d’accès par formule seront activés progressivement.": "Features marked V2 are in development and are not yet available. Plan-based access will be enabled progressively.",
    "Paiement sécurisé": "Secure payment",
    "Réglez votre abonnement avec Wave ou Orange Money.": "Pay for your subscription with Wave or Orange Money.",
    "Passage à un forfait supérieur possible jusqu’au": "You can upgrade your plan until",
    "avec calcul au prorata.": "with prorated pricing.",
    "Abonnement arrivé à échéance. Choisis un forfait pour réactiver ton commerce.": "Your subscription has expired. Choose a plan to reactivate your business.",
    "Promotion gratuite active : forfait": "Free promotional plan active:",
    "jusqu'au": "until",
    "Ensuite : 7 jours gratuits": "Then: 7 free days",
    "actif jusqu'au": "active until",
    "Seul le propriétaire peut gérer l'abonnement.": "Only the owner can manage the subscription.",
    "Session ou commerce introuvable. Reconnecte-toi.": "Session or business not found. Please log in again.",
    "Préparation du paiement…": "Preparing payment…",
    "Impossible de préparer le paiement.": "Unable to prepare payment.",
    "Ta session a expiré. Reconnecte-toi.": "Your session has expired. Please log in again.",
    "Simulation terminée. Ce test ne confirme aucun encaissement réel.": "Simulation complete. This test does not confirm a real payment.",
    "Opération terminée. Mode de paiement non vérifié. Consulte ton abonnement.": "Operation complete. Payment mode unverified. Check your subscription.",
    "Vérification en cours…": "Verification in progress…",
    "Vérification sécurisée auprès d'UnitechPay…": "Secure verification with UnitechPay…",
    "Référence de paiement introuvable.": "Payment reference not found.",
    "Mensuel": "Monthly",
    "Trimestriel": "Quarterly",
    "Annuel": "Yearly",
    "Paramètres du commerce": "Business settings",
    "Type de commerce": "Business type",
    "Téléphone": "Phone",
    "Adresse": "Address",
    "Ville": "City",
    "Pays": "Country",
    "Devise": "Currency",
    "Enregistrer les informations": "Save information",
    "Seul le propriétaire peut consulter et modifier ces informations.": "Only the owner can view and edit this information.",
    "Chargement des informations…": "Loading information…",
    "Les informations du commerce ont été enregistrées.": "Business information saved.",
    "Impossible de charger les informations du commerce.": "Unable to load business information.",
    "Impossible d'enregistrer les informations.": "Unable to save information.",
    "Créer les espaces de travail de vos collaborateurs.": "Create workspaces for your team members.",
    "Numéro WhatsApp du responsable": "Manager's WhatsApp number",
    "Adresse e-mail du responsable": "Manager's email address",
    "Seul le propriétaire peut gérer ces paramètres.": "Only the owner can manage these settings.",
    "Français · Wolof · English": "French · Wolof · English",
    "Le propriétaire reçoit automatiquement le rapport. Vous pouvez ajouter d'autres destinataires.": "The owner automatically receives the report. You can add other recipients.",
    "Ajouter le destinataire": "Add recipient",
    "Nom ou fonction (facultatif)": "Name or role (optional)",
    "Accès retours : Starter — propriétaire et gestionnaire. Business et Premium — propriétaire, gestionnaire et caissier. La caisse du jour doit être ouverte pour enregistrer un retour.": "Returns access: Starter — owner and manager. Business and Premium — owner, manager and cashier. Today's cash register must be open to record a return.",
    "Accès aux retours": "Returns access",
    "Propriétaire et gestionnaire": "Owner and manager",
    "Propriétaire, gestionnaire et caissier": "Owner, manager and cashier",
    "La caisse du jour doit être ouverte pour enregistrer un retour.": "Today's cash register must be open to record a return.",
  },

  wo: {
    "Bonjour": "Asalaam aleekum",
    "Votre commerce, mieux organisé.": "Sa jaay bi, doxal ko bu baax.",
    "ESPACE COMMERÇANT": "BARABU JAAYKAT",
    "Voici la situation de votre commerce.": "Nii la sa jaay bi deme.",
    "Langue": "Làkk",
    "Votre abonnement": "Sa abonmaa",
    "Chargement de votre abonnement…": "Mi ngi yeb abonmaa…",
    "Chiffre d'affaires": "Li nga jaay",
    "Dépenses": "Fay yi",
    "Résultat estimé": "Njariñ wi ñu xayma",
    "Articles en stock": "Mboot yu nekk ci stock",
    "Aujourd'hui": "Tey",
    "Unités disponibles": "Lim bi nekk",
    "Ventes - coûts - dépenses": "Jaay - njëg - fay",
    "Accueil": "Kër",
    "Ventes": "Jaay yi",
    "Produits": "Mboot yi",
    "Vue d'ensemble": "Xoolal bu yàgg",
    "Actualiser": "Yeesal",
    "Alertes de stock": "Yëgle ci stock",
    "Dernières opérations": "Jëf yi mujj",
    "Aucune alerte de stock.": "Amul yëgle ci stock.",
    "Aucune opération récente.": "Amul jëf ju bees.",
    "Aucune opération enregistrée.": "Amul jëf buñ denc.",
    "Vos données seront progressivement synchronisées avec votre espace sécurisé.": "Sa done yi dinañu and ak sa espace bu wóor.",
    "Nouvelle vente": "Jaay bu bees",
    "Produit": "Mboot",
    "Quantité": "Limu",
    "Paiement": "Fay",
    "Espèces": "Xaalis",
    "Autre": "Beneen",
    "Enregistrer la vente": "Denc jaay bi",
    "Historique des ventes": "Jaay yi weesu",
    "Aucune vente enregistrée.": "Amul jaay buñ denc.",
    "Produits et stocks": "Mboot yi ak stock",
    "Nom du produit": "Turum mboot",
    "Prix de vente (FCFA)": "Njëgu jaay (FCFA)",
    "Coût unitaire (FCFA)": "Njëgu benn (FCFA)",
    "Stock initial": "Stock bu njëkk",
    "Ajouter le produit": "Yokk mboot",
    "Inventaire": "Li nekk ci stock",
    "Aucun produit enregistré.": "Amul mboot buñ denc.",
    "Enregistrer une dépense": "Denc fay",
    "Motif": "Lu tax",
    "Montant (FCFA)": "Limu xaalis (FCFA)",
    "Enregistrer la dépense": "Denc fay bi",
    "Historique des dépenses": "Fay yi weesu",
    "Aucune dépense enregistrée.": "Amul fay buñ denc.",
    "Déconnexion": "Génn",
    "Modifier": "Soppi",
    "Supprimer": "Màbb",
    "Coût d'achat :": "Njëgu jënd:",
    "Stock :": "Stock:",
    "Stock faible :": "Stock bi néew na:",
    "Stock faible : ": "Stock bi néew na:",
    "Description": "Leeral",
    "Description :": "Leeral:",
    "Description : ": "Leeral:",
    "Coût d'achat": "Njëgu jënd",
    "Coût d'achat : ": "Njëgu jënd:",
    "restant(s)": "des",
    "unité(s)": "benn",
    "unité(s)": "benn(y)",
    "Vente :": "Jaay:",
    "Vente :": "Jaay:",
    "restant(s)": "des",
    "Créer votre compte": "Sos sa compte",
    "Démarrez avec 7 jours d'essai gratuit.": "Tambali ak 7 fan yu jarul fay.",
    "Votre nom": "Sa tur",
    "Nom du commerce": "Turum jaay bi",
    "Adresse e-mail": "Email",
    "Mot de passe": "Baatu jàll",
    "Créer mon compte": "Sos sama compte",
    "Se connecter": "Dugg",
    "Vous avez déjà un compte ?": "Am nga compte ba léegi?",
    "Pas encore de compte ?": "Amuloo compte?",
    "Votre nom complet": "Sa tur yépp",
    "8 caractères minimum": "Lu néew 8 màndarga",
    "Ex. Boutique Camara": "Misaal: Boutique Camara",
    "Ex. Baguette": "Misaal: Mburu",
    "Ex. Électricité": "Misaal: Électricité",
    "Choisir un produit": "Tànn mboot",
    "Aucune vente.": "Amul jaay.",
    "Aucun produit.": "Amul mboot.",
    "Aucune dépense.": "Amul fay.",

    "Connexion": "Dugg",
    "Mot de passe oublié ?": "Forgot sa baatu jàll?",
    "Vous n'avez pas de compte ?": "Amuloo compte?",
    "Créer un compte": "Sos compte",
    "Nom complet": "Tur yépp",
    "Mot de passe oublié": "Forgot sa baatu jàll",
    "Entrez votre adresse e-mail pour recevoir un lien de réinitialisation.": "Bindal sa email ngir jot link bu beesal baatu jàll.",
    "Envoyer le lien": "Yónnee link bi",
    "Retour à la connexion": "Dellusi ci dugg",
    "Nouveau mot de passe": "Baatu jàll bu bees",
    "Confirmer le mot de passe": "Wóoral baatu jàll bi",
    "Enregistrer le nouveau mot de passe": "Denc baatu jàll bu bees bi",
    "Choisir votre espace": "Tànnal sa barab",
    "Sélectionnez votre profil pour continuer.": "Tànnal sa profil ngir kontine.",
    "👑 Espace propriétaire": "👑 Barabu boroom bi",
    "Retour": "Dellusi",
    "Authentification": "Wóorlu sa bopp",
    "Entrez votre code PIN pour accéder à votre espace.": "Dugalal sa kod PIN ngir dugg ci sa barab.",
    "Code PIN": "Kod PIN",
    "Confirmer le nouveau PIN": "Wóoral PIN bu bees bi",
    "Valider et accéder": "Wóoral te dugg",
    "Retour au choix du profil": "Dellusi ci tànn profil",
    "Votre commerce": "Sa jaay",
    "Changer de profil": "Soppi profil",
    "Déconnexion du compte": "Génn ci compte bi",
    "Dépenses": "Fay yi",
    "Caisse": "Kaas bi",
    "Rapports": "Rapoor yi",
    "Paramètres": "Tëralin yi",
    "Tableau de bord": "Xoolal xaalis jaay bi",
    "Vue générale de votre commerce": "Xoolal ni sa jaay di dox",
    "Bénéfice net": "Njariñ bu sell",
    "Produits en stock": "Mboot yi nekk ci stock",
    "Activité récente": "Jëf yu mujj",
    "Récupération des anciennes données": "Yeggale done yi weesu",
    "Vérification des données locales en cours…": "Mi ngi seet done yi nekk fii…",
    "Les données sans commerce associé restent masquées pour éviter tout mélange entre commerces.": "Done yi amul jaay buñ leen boole dañu leen nëbb ngir bañ jaxasoo jaay yi.",
    "Télécharger une sauvegarde": "Yebbi ab sauvegarde",
    "Rattacher au commerce actuel": "Boole ak jaay bii",
    "Enregistrer et suivre les ventes": "Denc te topp jaay yi",
    "Rechercher un produit": "Seet ab mboot",
    "Mode de paiement": "Xeetu fay",
    "Wave": "Wave",
    "Orange Money": "Orange Money",
    "Autres moyens": "Yeneen yoonu fay",
    "Produits et stock": "Mboot yi ak stock",
    "Gérer les articles de votre commerce": "Saytu mboot yi ci sa jaay",
    "Ajouter un produit": "Yokk ab mboot",
    "Prix d'achat (FCFA)": "Njëgu jënd (FCFA)",
    "Quantité en stock": "Limu mboot yi nekk ci stock",
    "Enregistrer le produit": "Denc mboot mi",
    "Liste des produits": "Limub mboot yi",
    "Suivre les charges de votre commerce": "Topp fay yi ci sa jaay",
    "Nouvelle dépense": "Fay bu bees",
    "Gestion de la caisse": "Saytu kaas bi",
    "Ouverture, suivi et clôture journalière": "Ubbi, topp ak tëj kaas bi bis bu nekk",
    "Ouvrir la caisse": "Ubbi kaas bi",
    "Montant initial (FCFA)": "Xaalis bi nga tàmbali ak (FCFA)",
    "Clôturer la caisse": "Tëj kaas bi",
    "Vérifiez le montant réellement présent dans la caisse avant la clôture.": "Seetal xaalis bi nekk ci kaas bi bala ngay ko tëj.",
    "Montant théorique": "Xaalis bi waroon nekk",
    "Écart": "Wuute",
    "Montant compté (FCFA)": "Xaalis bi nga waññ (FCFA)",
    "Rapports journaliers": "Rapoor yu bés bi",
    "Historique des clôtures et résultats de votre commerce": "Li weesu ci tëj kaas bi ak njariñu sa jaay",
    "Configurez votre commerce et les outils de gestion.": "Tëralal sa jaay ak jumtukaay yi ngay saytu.",
    "Commerce": "Jaay",
    "Informations générales": "Xibaar yu yaatu",
    "Équipe et accès": "Mbooloo mi ak dugg",
    "Profils et rôles": "Profil yi ak liggéey yi",
    "Transmission journalière": "Yónnee rapoor bu bés",
    "Rapports hebdomadaires": "Rapoor yu ayu-bés",
    "Destinataires et envoi": "Ki war a jot ak yónnee",
    "Sécurité": "Kaaraange",
    "Codes PIN et accès": "Kod PIN yi ak dugg",
    "Préférences": "Li nga tànn",
    "Langue et affichage": "Làkk ak ni ñu koy wone",
    "Informations du commerce": "Xibaar ci sa jaay",
    "Les informations générales du commerce seront regroupées ici.": "Xibaar yu yaatu ci sa jaay dinañu nekk fii.",
    "Gestion des coordonnées et informations du commerce — à configurer.": "Saytu adresse ak xibaaru jaay bi — dañu koy tëral.",
    "Créez les espaces de travail de vos collaborateurs.": "Sosal barab yi sa liggéeykat yi di jëfandikoo.",
    "Rôle": "Liggéey",
    "Manager": "Manager",
    "Caissier": "Ki saytu kaas bi",
    "Consultation (lecture seule)": "Xool rekk (du soppi dara)",
    "Code PIN (4 chiffres)": "Kod PIN (4 lim)",
    "Créer le profil": "Sos profil bi",
    "Profils enregistrés": "Profil yi ñu denc",
    "Chargement des profils…": "Mi ngi yeb profil yi…",
    "Paramètres des rapports journaliers": "Tëralin rapoor yu bés bi",
    "Choisissez comment transmettre les rapports après la clôture.": "Tànnal ni ñuy yónnee rapoor yi boo tëjee kaas bi.",
    "Canal de transmission": "Yoonu yónnee",
    "E-mail": "Email",
    "WhatsApp": "WhatsApp",
    "Numéro WhatsApp du responsable": "Nimero WhatsApp bu ki jiite",
    "Adresse e-mail du responsable": "Email bu ki jiite",
    "Activer la transmission automatique": "Suqali yónnee bu automatik",
    "Enregistrer les paramètres": "Denc tëralin yi",
    "Le rapport récapitule la semaine du lundi au dimanche et est généré après la clôture du dimanche.": "Rapoor bi dafay boole li am ci ayu-bés bi, altine ba dibéer, te ñu koy def gannaaw tëju kaas bi ci dibéer.",
    "Sécurité et codes PIN": "Kaaraange ak kod PIN",
    "Les accès sont contrôlés par rôle. La gestion avancée des codes PIN sera centralisée dans cette rubrique.": "Dugg bi dañu koy saytu ci kaw liggéey. Saytu kod PIN yi dinañu nekk fii.",
    "Les contrôles de sécurité existants restent actifs.": "Saytu kaaraange yi nekk tey dañuy kontine.",
    "Langue et préférences": "Làkk ak li nga tànn",
    "La langue actuelle se modifie depuis le sélecteur en haut de l'application.": "Mën nga soppi làkk bi ci tànnekat bi nekk ci kaw application bi.",
    "Français · Wolof · English": "Français · Wolof · English",

    "Destinataires du rapport hebdomadaire": "Ñi war a jot rapooru ayu-bés bi",
    "Le propriétaire reçoit automatiquement le rapport. Vous pouvez ajouter d'autres destinataires.": "Boroom jaay bi dafay jot rapoor bi ci anam automatik. Mën nga yokk yeneen ñi koy jot.",
    "Adresse e-mail": "Email",
    "Nom ou fonction (facultatif)": "Tur walla liggéey (du war)",
    "Ajouter le destinataire": "Yokk ki war a jot",
    "Seul le propriétaire peut gérer les destinataires.": "Boroom jaay bi rekk moo man a saytu ñi war a jot.",
    "Destinataire hebdomadaire ajouté.": "Ki war a jot rapooru ayu-bés bi yokku na.",
    "Destinataire retiré.": "Ki war a jot dees na ko dindi.",
    "Aucun rapport de clôture enregistré.": "Amul rapooru tëj kaas buñ denc.",
    "Rapport introuvable.": "Gisuñu rapoor bi.",
    "Nouvelle tentative d'envoi du rapport...": "Mi ngi jéemaat yónnee rapoor bi...",
    "Demande de renvoi effectuée.": "Ñaanu yónnee bi dellu am na.",
    "Échec du renvoi : ": "Yónnee bi antuwul: ",
    "Entreprise introuvable.": "Gisuñu jaay bi.",
    "Gateway sécurisé indisponible.": "Jumtukaayu kaaraange bi jotewul.",
    "Une caisse est déjà ouverte aujourd'hui.": "Kaas bi ubbees na tey.",
    "La date de fin doit être un dimanche.": "Bés bi mujj war na doon dibéer.",
    "Clôture enregistrée. Génération du rapport hebdomadaire...": "Tëju kaas bi denc nañu ko. Mi ngi sos rapooru ayu-bés bi...",
    "Clôture enregistrée. Rapport hebdomadaire généré et envoyé.": "Tëju kaas bi denc nañu ko. Sos nañu rapooru ayu-bés bi te yónnee nañu ko.",
    "Clôture enregistrée. Rapport hebdomadaire archivé. Vérifiez le statut de l'email.": "Tëju kaas bi denc nañu ko. Denc nañu rapooru ayu-bés bi. Seetal email bi.",
    "Clôture enregistrée. Le rapport hebdomadaire pourra être généré ultérieurement : ": "Tëju kaas bi denc nañu ko. Mën nañu sos rapooru ayu-bés bi ci kanam: ",
    "Ajout impossible : ": "Yokk bi antuwul: ",
    "Suppression impossible : ": "Dindi bi antuwul: ",
    "Impossible de charger les rapports hebdomadaires : ": "Mëneesul yeb rapooru ayu-bés yi: ",
    "La génération du rapport hebdomadaire a échoué.": "Sos rapooru ayu-bés bi antuwul.",
    "Adresse email invalide.": "Email bi baaxul.",
    "Destinataire introuvable.": "Gisuñu ki war a jot.",
    "Une génération hebdomadaire est déjà en cours.": "Sos rapooru ayu-bés bi mi ngi dox ba léegi.",
    "Montant initial (FCFA)": "Xaalis bi nga tàmbali ak (FCFA)",
    "Montant compté invalide.": "Xaalis bi nga waññ baaxul.",
    "Le montant initial est invalide.": "Xaalis bi nga tàmbali ak baaxul.",
    "Aucune caisse ouverte aujourd'hui.": "Amul kaas bu ubbeeku tey.",
    "Caisse ouverte avec succès.": "Kaas bi ubbeeku na.",
    "Caisse clôturée. Rapport journalier enregistré.": "Tëju kaas bi am na. Denc nañu rapooru bés bi.",
    "Rapport ou entreprise introuvable.": "Gisuñu rapoor bi walla jaay bi.",
    "L'envoi de l'email n'a pas été confirmé.": "Yónnee email bi ñu wóorul ko.",
    "Impossible de charger les rapports : ": "Mëneesul yeb rapoor yi: ",
    "Rapport envoyé.": "Yónnee nañu rapoor bi.",
    "En attente de clôture": "Mi ngi xaar tëju kaas bi",
    "Caisse ouverte. Fond initial : ": "Kaas bi ubbeeku na. Xaalis bi ñu tàmbali ak: ",
    "Caisse clôturée pour aujourd'hui.": "Kaas bi tëju na tey.",
    "Enregistrer les modifications": "Denc soppi yi",
    "Aucun autre profil enregistré.": "Amul beneen profil buñ denc.",
    "Remplis tous les champs.": "Fillal bépp barab.",
    "Le mot de passe doit contenir au moins 8 caractères.": "Baatu jàll bi war na am lu néew 8 màndarga.",
    "Création de ton compte...": "Mi ngi sos sa compte...",
    "Compte créé ! Vérifie ta boîte mail et confirme ton adresse. Ensuite, connecte-toi pour terminer la création de ton entreprise.": "Compte bi sos nañu ko! Seetal sa email te wóoral sa adresse. Gannaaw loolu, dugg ngir jeexal sos sa jaay.",
    "Entre ton email et ton mot de passe.": "Dugalal sa email ak sa baatu jàll.",
    "Connexion en cours...": "Mi ngi dugg...",
    "Entre le nom de ton entreprise pour continuer.": "Dugalal turu sa jaay ngir kontine.",
    "Seul le propriétaire peut créer des profils.": "Boroom jaay bi rekk moo man a sos profil.",
    "Le code PIN doit contenir exactement 4 chiffres.": "Kod PIN bi war na am 4 lim rekk.",
    "Profil créé avec succès.": "Profil bi sos nañu ko baax.",
    "Création du profil impossible.": "Mëneesul sos profil bi.",
    "Impossible de charger les paramètres.": "Mëneesul yeb tëralin yi.",
    "Enregistrement en cours...": "Mi ngi denc...",
    "Paramètres enregistrés avec succès.": "Denc nañu tëralin yi baax.",
    "Enregistrement impossible.": "Mëneesul denc.",
    "Vérifie le nom, les prix et le stock.": "Seetal tur bi, njëg yi ak stock bi.",
    "Produit enregistré sur le téléphone. Synchronisation en attente.": "Denc nañu mboot mi ci telefon. Mi ngi xaar synchronisation.",
    "Produit enregistré et synchronisé.": "Denc nañu mboot mi te synchronisé nañu ko.",
    "Produit conservé sur le téléphone. Synchronisation en attente.": "Mboot mi des na ci telefon. Mi ngi xaar synchronisation.",
    "Produit retiré de l'inventaire.": "Dindi nañu mboot mi ci inventaire bi.",
    "Choisis un produit et une quantité entière valide.": "Tànnal ab mboot ak lim bu mat.",
    "Le service sécurisé n'est pas disponible.": "Jumtukaayu kaaraange bi joxewul.",
    "Ce profil n'est pas autorisé à enregistrer une vente.": "Profil bii amul sañ-sañu denc jaay.",
    "Mode de paiement invalide.": "Yoonu fay bi baaxul.",
    "Produit introuvable.": "Gisuñu mboot mi.",
    "Stock insuffisant pour cette vente.": "Stock bi doyul ngir jaay bii.",
    "Vente enregistrée sur cet appareil. Synchronisation en attente.": "Denc nañu jaay bi ci appareil bii. Mi ngi xaar synchronisation.",
    "Vente enregistrée hors connexion. Elle sera synchronisée automatiquement au retour d’Internet.": "Denc nañu jaay bi te internet amul. Dinañu ko synchroniser bu internet dellusee.",
    "Dépense enregistrée sur cet appareil. Synchronisation en attente.": "Denc nañu fay bi ci appareil bii. Mi ngi xaar synchronisation.",
    "Dépense enregistrée hors connexion. Elle sera synchronisée automatiquement au retour d’Internet.": "Denc nañu fay bi te internet amul. Dinañu ko synchroniser bu internet dellusee.",
    "Vérifie les informations de la dépense.": "Seetal xibaar yi ci fay bi.",
    "Seul le propriétaire ou le responsable peut enregistrer une dépense.": "Boroom jaay bi walla ki jiite rekk moo man a denc fay.",
    "Entre ton adresse email.": "Dugalal sa email.",
    "Mot de passe modifié avec succès. Tu peux maintenant te connecter.": "Soppi nañu baatu jàll bi. Léegi mën nga dugg.",
    "Sélectionne d'abord un profil.": "Tànnal njëkk ab profil.",
    "Aucun PIN propriétaire n'existe encore. Confirme le PIN choisi pour le créer.": "Amul PIN bu boroom jaay bi ba léegi. Wóoral PIN bi nga tànn ngir sos ko.",
    "Authentification impossible.": "Mëneesul wóorlu sa bopp.",
    "Impossible de charger les profils.": "Mëneesul yeb profil yi.",
    "Erreur de chargement.": "Njuumte ci yeb.",
    "Erreur de démarrage.": "Njuumte ci tambali.",
    "Aucune caisse ouverte aujourd'hui.": "Amul kaas bu ubbeeku tey.",
    "Caisse ouverte avec succès.": "Kaas bi ubbeeku na baax.",
    "Caisse clôturée. Rapport journalier enregistré.": "Tëj nañu kaas bi. Denc nañu rapooru bés bi.",
    "Destinataires du rapport hebdomadaire": "Ñi war a jot rapooru ayu-bés bi",
    "Ajouter le destinataire": "Yokk ki war a jot",
    "Nom ou fonction (facultatif)": "Tur walla liggéey (du war)",
    "Clôture enregistrée. Génération du rapport hebdomadaire...": "Denc nañu tëju kaas bi. Mi ngi sos rapooru ayu-bés bi...",
    "Destinataire hebdomadaire ajouté.": "Yokk nañu ki war a jot rapooru ayu-bés bi.",
    "Destinataire retiré.": "Dindi nañu ki war a jot.",
    "Aucun rapport de clôture enregistré.": "Amul rapooru tëju kaas buñ denc.",

    "Aucune caisse ouverte aujourd'hui.": "Amul kaas buñ ubbi tey.",
    "Caisse ouverte. Fond initial :": "Kaas bi ubbeeku na. Xaalis bu njëkk:",
    "Caisse clôturée pour aujourd'hui.": "Tëj nañu kaas bi tey.",
    "En attente de clôture": "Mi ngi xaar tëju kaas bi",
    "Aucun paiement enregistré.": "Amul fay buñ denc.",
    "Aucune clôture détaillée disponible.": "Amul tëju kaas buñ wone ci detalle.",
    "Résumé financier de la semaine": "Xoolal xaalis bu ayu-bés bi",
    "Nombre de ventes": "Limub jaay yi",
    "Coût des marchandises": "Njëgu mboot yi",
    "Bénéfice brut": "Njariñ bu njëkk",
    "Jours clôturés": "Bési tëju kaas",
    "Répartition des paiements reçus": "Ni ñu fayee xaalis bi",
    "Répartition des dépenses": "Ni xaalis bi génne",
    "Produits les plus vendus": "Mboot yi gën a jaay",
    "Clôtures de caisse": "Tëju kaas yi",
    "État du rapport": "Nekkinu rapoor bi",
    "Complétude": "Nekkin bu mat",
    "Transmission email": "Yónnee email",
    "Complet": "Mat na",
    "Incomplet": "Matul",
    "Envoyé": "Yónnee nañu ko",
    "Échec": "Antuwul",
    "En attente": "Mi ngi xaar",
    "Généré le": "Sosaat nañu ko",
    "Seul le propriétaire peut gérer les destinataires.": "Boroom jaay bi rekk moo man a saytu ñi war a jot.",
    "Le propriétaire reçoit automatiquement le rapport. Vous pouvez ajouter d'autres destinataires.": "Boroom jaay bi dina jot rapoor bi ci saa si. Mën nga yokk yeneen ñi koy jot.",
    "Aucun destinataire supplémentaire.": "Amul ku ci des ku war a jot.",
    "Destinataires du rapport hebdomadaire": "Ñi war a jot rapooru ayu-bés bi",
    "Adresse e-mail": "Email",
    "Retirer": "Dindi",
    "Rapport hebdomadaire": "Rapooru ayu-bés",
    "Du": "Li dale ci",
    "au": "ba",
    "Semaine complète": "Ayu-bés bi mat na",
    "Rapport incomplet": "Rapoor bi matul",
    "Email envoyé": "Yónnee nañu email bi",
    "Email en attente": "Email bi mi ngi xaar",
    "Aucun rapport hebdomadaire archivé pour le moment.": "Amul rapooru ayu-bés buñ denc ba léegi.",
    "Synthèse du lundi au dimanche, après clôture de la caisse du dimanche.": "Xoolal li am ci ayu-bés bi, altine ba dibéer, gannaaw tëju kaas bi ci dibéer.",
    "Détails de la clôture": "Xibaar yu bari ci tëju kaas bi",
    "Date commerciale": "Bésu jaay bi",
    "Ouverture": "Ubbi",
    "Fermeture": "Tëj",
    "Fond de caisse initial": "Xaalis bu njëkk ci kaas bi",
    "Total des ventes": "Limu xaalis jaay",
    "Répartition des paiements": "Ni ñu fayee",
    "Total des dépenses": "Limu xaalis bi génn",
    "Mode de paiement des dépenses": "Yoonu fay yi",
    "Résultat financier": "Njariñu xaalis",
    "Contrôle de caisse": "Seet kaas bi",
    "Espèces attendues": "Xaalis buñ yaakaar ne ci kaas bi",
    "Espèces comptées": "Xaalis bi ñu waññ",
    "Écart de caisse": "Wuute ci kaas bi",
    "Transmission du rapport": "Yónnee rapoor bi",
    "Statut email": "Nekkinu email",
    "Non envoyé": "Yónneegu ko",
    "Échec de l'envoi": "Yónnee bi antuwul",
    "Envoi en cours": "Mi ngi yónnee",
    "Envoyé le": "Yónnee nañu ko ci",
    "Renvoyer le rapport par email": "Yónneewaat rapoor bi ci email",
    "Partager sur WhatsApp": "Séddale ci WhatsApp",
    "Email non envoyé": "Yónneegu email bi",
    "Échec email — renvoi possible": "Email bi antuwul — mën nañu ko yónneewaat",
    "Email en cours d'envoi": "Email bi mi ngi yónnee",
    "Clôture du": "Tëju kaas bi ci",
    "Masquer les détails": "Nëbb xibaar yi",
    "Voir le rapport": "Xool rapoor bi",
    "Renvoyer email": "Yónneewaat email",
    "Rapport introuvable.": "Gisuñu rapoor bi.",
    "Demande de renvoi effectuée.": "Laaj bi ngir yónneewaat am na.",
    "Échec du renvoi :": "Yónneewaat bi antuwul:",
    "Stock disponible :": "Stock bi nekk:",
    "Rupture": "Jeex na",
    "Stock bas": "Stock bu néew",
    "Dépense :": "Fay:",
    "Vérifie le nom, les prix et le stock.": "Seetal tur bi, njëg yi ak stock bi.",
    "Produit enregistré sur le téléphone. Synchronisation en attente.": "Denc nañu mboot mi ci telefon. Mi ngi xaar synchronisation.",
    "Produit enregistré et synchronisé.": "Denc nañu mboot mi te synchronisé na.",
    "Produit conservé sur le téléphone. Synchronisation en attente.": "Mboot mi des na ci telefon. Mi ngi xaar synchronisation.",
    "Produit retiré de l'inventaire.": "Dindi nañu mboot mi ci limu stock.",
    "Vente enregistrée sur cet appareil. Synchronisation en attente.": "Denc nañu jaay bi ci appareil bi. Mi ngi xaar synchronisation.",
    "Vente enregistrée et synchronisée avec succès.": "Denc nañu jaay bi te synchronisé na.",
    "Vente enregistrée hors connexion. Elle sera synchronisée automatiquement au retour d’Internet.": "Denc nañu jaay bi te amul connexion. Dina synchronisé bu internet dellusee.",
    "Vérifie les informations de la dépense.": "Seetal xibaar yi ci fay bi.",
    "Dépense enregistrée sur cet appareil. Synchronisation en attente.": "Denc nañu fay bi ci appareil bi. Mi ngi xaar synchronisation.",
    "Dépense enregistrée et synchronisée.": "Denc nañu fay bi te synchronisé na.",
    "Dépense enregistrée hors connexion. Elle sera synchronisée automatiquement au retour d’Internet.": "Denc nañu fay bi te amul connexion. Dina synchronisé bu internet dellusee.",
    "Rapport journalier": "Rapooru bés bi",
    "Rapport hebdomadaire": "Rapooru ayu-bés bi",
    "Rapports périodiques": "Rapoor yu wér",
    "Exporter PDF": "Yebbi PDF",
    "Synthèse financière": "Xoolal xaalisu jaay bi",
    "Chiffre d'affaires brut": "Limu jaay bu njëkk",
    "Retours et remboursements": "Delloo ak xaalis bi ñu delloo",
    "Nombre de retours": "Limub delloo yi",
    "Chiffre d'affaires net": "Limu jaay bu set",
    "Remboursements espèces": "Xaalis buñ delloo ci xaalis loxo",
    "Nombre de ventes": "Limub jaay yi",
    "Coût des marchandises": "Njëgu mboot yi",
    "Bénéfice brut": "Njariñ bu njëkk",
    "Bénéfice net": "Njariñ bu mujj",
    "Valeur du stock au coût": "Njëgu stock bi",
    "Dépenses par moyen de paiement": "Fay yi ci yoonu fay",
    "Paiements reçus": "Fay yi ñu jot",
    "Produits les plus vendus": "Mboot yi gën a jaay",
    "Clôtures de caisse": "Tëju kaas yi",
    "Date": "Bés",
    "Montant": "Limu xaalis",
    "Quantité": "Limu",
    "Chiffre d’affaires": "Limu jaay",
    "Espèces attendues": "Xaalis bi ñu yaakaar",
    "Espèces comptées": "Xaalis bi ñu waññ",
    "Écart": "Wuute",
    "Stock restant": "Stock bi des",
    "Généré le": "Sos nañu ko ci",
    "Votre commerce": "Sa jaay",
    "Aucun rapport disponible.": "Amul rapoor bu am",
    "Gestion des produits": "Saytu mboot yi",
    "Corriger le stock": "Jubbanti stock bi",
    "Nouvelle quantité": "Limu bu bees",
    "Raison de la correction": "Lu tax ñu jubbanti",
    "Enregistrer la correction": "Denc jubbanti bi",
    "Correction enregistrée.": "Jubbanti bi denc nañu ko",
    "Historique des retours": "Jaayu delloo yi",
    "Raison du retour": "Lu tax ñu delloo",
    "Remboursement": "Delloo xaalis",
    "Remettre en stock": "Dellu ci stock",
    "Abonnement actif": "Abonmaa bi dox na",
    "Propriétaire": "Boroom jaay bi",
    "Gestionnaire": "Ki saytu jaay bi",
    "Synchronisation terminée.": "Synchronisation jeex na",
    "Hors connexion": "Amul internet",
    "En attente de synchronisation": "Mi ngi xaar synchronisation",
    "Erreur de synchronisation": "Njuumte ci synchronisation",
    "Réessayer": "Jéemaat",
    "Connexion rétablie. Synchronisation...": "Connexion dellusi na. Mi ngi synchronisé...",
    "Synchronisation terminée.": "Synchronisation jeex na.",
    "Unités disponibles": "Lim bi nekk",
    "Récupération des anciennes données": "Yeggale done yi weesu",
    "Rattacher au commerce actuel": "Boole ak jaay bii",
    "Enregistrement local + synchronisation différée": "Denc fii + synchronisation bu mujj",
    "Coût d'achat :": "Njëgu jënd:",
    "unité(s)": "benn(y)",
    "ESPACE CLIENT": "BARABU JËNDKAT",
    "Abonnement": "Abonmaa",
    "Gérez votre formule et assurez la continuité de votre commerce.": "Saytu sa abonmaa ngir sa jaay bi man a dox bu baax.",
    "VOTRE SITUATION": "SA TAXAWAAY",
    "Une formule pour chaque ambition": "Abonmaa bu nekk ak sa mébet",
    "Choisissez le niveau d’accompagnement adapté à votre commerce.": "Tànnal abonmaa bi méngoo ak sa jaay.",
    "Durée de l’abonnement": "Diiru abonmaa bi",
    "Mensuel — sans engagement": "Weer wu nekk — amul jëfandikoo bu yàgg",
    "3 mois — économisez 5 %": "3 weer — nga wàññi 5%",
    "12 mois — économisez 10 %": "12 weer — nga wàññi 10%",
    "Les remises sont appliquées automatiquement au montant total.": "Wàññi bi dinañu ko jël ci limu xaalis bi ci saa si.",
    "ESSENTIEL": "LI WARAL",
    "Les outils indispensables pour structurer votre commerce.": "Jumtukaay yi sa jaay soxla ngir doxal ko bu baax.",
    "Gestion des produits et du stock": "Saytu mboot yi ak stock bi",
    "Enregistrement des ventes": "Denc jaay yi",
    "Suivi des dépenses et bénéfices": "Saytu fay yi ak njariñ wi",
    "Ouverture et clôture de caisse": "Ubbi ak tëj kaas bi",
    "Espace propriétaire et gestionnaire uniquement": "Barabu boroom jaay bi ak ki koy saytu rekk",
    "Rapports journaliers et hebdomadaires": "Rapooru bés bi ak ayu-bés bi",
    "Facturation mensuelle": "Fay ci weer wu nekk",
    "Choisir Starter": "Tànn Starter",
    "LE PLUS CHOISI": "BI ÑU GËNA TÀNN",
    "Pour coordonner votre équipe et mieux suivre votre activité.": "Ngir saytu sa ekip ak xam ni sa jaay di dox.",
    "Tout ce qui est inclus dans Starter": "Lépp li nekk ci Starter",
    "Gestion des employés et des rôles": "Saytu liggéeykat yi ak seen rôol",
    "Rapports mensuels": "Rapooru weer wi",
    "(activation en cours)": "(mi ngi ci yoonu doxal)",
    "Accès aux espaces caissier et consultation": "Dugg ci barabu caissier ak ki xool rekk",
    "Paramètres de transmission des rapports": "Tëralinu yónnee rapoor yi",
    "Suivi centralisé de l’activité": "Saytu liggéey yépp ci benn barab",
    "Choisir Business": "Tànn Business",
    "EXPÉRIENCE EXCLUSIVE": "JËFANDIKOO BU RÉY",
    "Le niveau supérieur pour accompagner votre croissance.": "Niveau bu kaw ngir dimbali sa yokkute.",
    "Rapports trimestriels, semestriels et annuels": "Rapooru 3 weer, 6 weer ak at mi",
    "Indicateurs de performance avancés": "Màndargay doxalin yu gën a xóot",
    "(V2 — en préparation)": "(V2 — ñu ngi ko waajal)",
    "Analyses approfondies de l’activité": "Xoolin bu xóot ci liggéey bi",
    "Prévisions et recommandations par IA": "Xayma ak ndigal yu IA",
    "Alertes intelligentes": "Yëgle yu xelu",
    "Choisir Premium": "Tànn Premium",
    "Les fonctions marquées V2 sont en préparation et ne sont pas encore disponibles. Les droits d’accès par formule seront activés progressivement.": "Jumtukaay yi ñu màndargaal V2 ñu ngi leen di waajal te jotagul. Sañ-sañ yi ci abonmaa yi dinañu leen doxal ndànk-ndànk.",
    "Paiement sécurisé": "Fay bu wóor",
    "Réglez votre abonnement avec Wave ou Orange Money.": "Fay sa abonmaa ak Wave walla Orange Money.",
    "Paramètres du commerce": "Tëralinu sa jaay",
    "Type de commerce": "Xeetu jaay bi",
    "Téléphone": "Telefon",
    "Adresse": "Adres",
    "Ville": "Dëkk",
    "Pays": "Réew",
    "Devise": "Xaalis buñ jëfandikoo",
    "Enregistrer les informations": "Denc xibaar yi",
    "Seul le propriétaire peut consulter et modifier ces informations.": "Boroom jaay bi rekk moo man a xool ak soppi xibaar yii.",
    "Chargement des informations…": "Mi ngi yeb xibaar yi…",
    "Les informations du commerce ont été enregistrées.": "Denc nañu xibaaru jaay bi.",
    "Impossible de charger les informations du commerce.": "Mëneesul yeb xibaaru jaay bi.",
    "Impossible d'enregistrer les informations.": "Mëneesul denc xibaar yi.",
    "Créer les espaces de travail de vos collaborateurs.": "Sos barab yi sa liggéeykat yi di jëfandikoo.",
    "Seul le propriétaire peut gérer ces paramètres.": "Boroom jaay bi rekk moo man a saytu tëralin yii.",
    "Accès retours : Starter — propriétaire et gestionnaire. Business et Premium — propriétaire, gestionnaire et caissier. La caisse du jour doit être ouverte pour enregistrer un retour.": "Yoonu delloo: Starter — boroom jaay bi ak ki koy saytu rekk. Business ak Premium — boroom jaay bi, ki koy saytu ak caissier. War nañu ubbi kaas bi tey ngir denc delloo.",
    "Abonnement Starter actif jusqu'au": "Abonmaa Starter mi ngi dox ba ci",
    "Abonnement Business actif jusqu'au": "Abonmaa Business mi ngi dox ba ci",
    "Abonnement Premium actif jusqu'au": "Abonmaa Premium mi ngi dox ba ci",
    "Abonnement arrivé à échéance. Choisis un forfait pour réactiver ton commerce.": "Sa abonmaa jeex na. Tànnal abonmaa ngir delloo sa jaay ci dox.",
    "Promotion gratuite active : forfait ": "Abonmaa bu amul fay mi ngi dox: ",
    " actif jusqu'au ": " mi ngi dox ba ci ",
    " Ensuite : 7 jours gratuits ": " Ginnaaw loolu: 7 fan yu amul fay ",
    "Passage à un forfait supérieur possible jusqu’au ": "Mën nga dem ci abonmaa bu gën a kaw ba ",
    " avec calcul au prorata.": " ak xayma xaalis bi ci diiru abonmaa bi des.",
    "Choisir Starter →": "Tànn Starter →",
    "Choisir Business →": "Tànn Business →",
    "Choisir Premium →": "Tànn Premium →",
    "Continuer": "Kontine",
    "Préparation du paiement…": "Mi ngi waajal fay bi…",
    "Paiement annulé. Aucun abonnement n'a été modifié.": "Fay bi taxaw na. Abonmaa bi soppeekuwul.",
    "Vérification sécurisée auprès d'UnitechPay…": "Mi ngi seet bu wóor ci UnitechPay…",
    "Simulation terminée. Ce test ne confirme aucun encaissement réel.": "Nattu bi jeex na. Lii du firnde ne jot nañu xaalis.",
    "Opération terminée. Mode de paiement non vérifié. Consulte ton abonnement.": "Jeex na. Wóoragul ni ñu faye. Xoolal sa abonmaa.",
  }
};

// Additional Starter settings and subscription translations.
Object.assign(translations.en, {
  "Abonnements": "Subscriptions",
  "Codes PIN et accès": "PIN codes and access",
  "Rubriques des paramètres": "Settings sections",
  "Créez les profils, modifiez les informations, les rôles et les autorisations de vos collaborateurs.": "Create profiles and edit staff information, roles and permissions.",
  "Nom du collaborateur": "Staff member name",
  "Sécurité du compte et des accès": "Account and access security",
  "Codes PIN des collaborateurs": "Staff PIN codes",
  "Définissez ou réinitialisez le code personnel à 4 chiffres de chaque collaborateur.": "Set or reset each staff member’s personal 4-digit PIN.",
  "Chargement des collaborateurs…": "Loading staff…",
  "Chargement des appareils…": "Loading devices…",
  "Consulte les appareils ayant ouvert une session sur ce commerce. Tu peux révoquer à distance un appareil pour invalider ses sessions actives.": "View devices signed in to this business. You can remotely revoke a device to invalidate its active sessions.",
  "Accès révoqué": "Access revoked",
  "Déconnecter cet appareil": "Sign out this device",
  "Révoquer": "Revoke",
  "Révocation impossible.": "Unable to revoke access.",
  "Impossible de charger les appareils.": "Unable to load devices.",
  "Impossible de charger les collaborateurs.": "Unable to load staff.",
  "Seul le propriétaire peut gérer les PIN des collaborateurs.": "Only the owner can manage staff PINs.",
  "Seul le propriétaire peut gérer l'abonnement.": "Only the owner can manage the subscription.",
  "Aucun abonnement trouvé.": "No subscription found.",
  "Vous êtes dans les 72 heures suivant l’achat : le passage à un forfait supérieur est calculé au prorata de la période restante.": "You are within 72 hours of purchase: upgrades are prorated for the remaining period.",
  "Vérification en cours…": "Verifying…",
  "Vérifier mon paiement": "Verify my payment",
  "Référence de paiement introuvable.": "Payment reference not found.",
  "Non renseigné": "Not available",
  "Aucune donnée disponible": "No data available",
  "Contrôle de caisse": "Cash register reconciliation",
  "Indicateur": "Indicator",
  "Valeur": "Value",
  "Fond de caisse initial": "Opening cash balance",
  "Passer à Starter au prorata →": "Upgrade to Starter (prorated) →",
  "Renouveler Starter →": "Renew Starter →",
  "Passer à Business au prorata →": "Upgrade to Business (prorated) →",
  "Renouveler Business →": "Renew Business →",
  "Passer à Premium au prorata →": "Upgrade to Premium (prorated) →",
  "Renouveler Premium →": "Renew Premium →"
});
Object.assign(translations.wo, {
  "Abonnements": "Abonmaa yi",
  "Codes PIN et accès": "Kode PIN ak sañ-sañu dugg",
  "Rubriques des paramètres": "Xaaji tëralin yi",
  "Créez les profils, modifiez les informations, les rôles et les autorisations de vos collaborateurs.": "Sosal profil yi, soppi xibaar, sas ak sañ-sañu liggéeykat yi.",
  "Nom du collaborateur": "Turu liggéeykat bi",
  "Sécurité du compte et des accès": "Kaarange kont bi ak yoonu dugg",
  "Codes PIN des collaborateurs": "Kode PIN yu liggéeykat yi",
  "Définissez ou réinitialisez le code personnel à 4 chiffres de chaque collaborateur.": "Teral walla yeesal kode PIN bu 4 sifar bu liggéeykat bu nekk.",
  "Chargement des collaborateurs…": "Mi ngi yeb liggéeykat yi…",
  "Chargement des appareils…": "Mi ngi yeb aparey yi…",
  "Consulte les appareils ayant ouvert une session sur ce commerce. Tu peux révoquer à distance un appareil pour invalider ses sessions actives.": "Xool aparey yi dugg ci sa jaay. Mën nga leen tere dugg fu nga nekk.",
  "Accès révoqué": "Tere nañu dugg",
  "Déconnecter cet appareil": "Génne aparey bii",
  "Révoquer": "Tere dugg",
  "Révocation impossible.": "Mëneesul tere dugg.",
  "Impossible de charger les appareils.": "Mëneesul yeb aparey yi.",
  "Impossible de charger les collaborateurs.": "Mëneesul yeb liggéeykat yi.",
  "Seul le propriétaire peut gérer les PIN des collaborateurs.": "Boroom jaay bi rekk moo man a saytu PIN yu liggéeykat yi.",
  "Seul le propriétaire peut gérer l'abonnement.": "Boroom jaay bi rekk moo man a saytu abonmaa bi.",
  "Aucun abonnement trouvé.": "Gisuñu abonmaa.",
  "Vous êtes dans les 72 heures suivant l’achat : le passage à un forfait supérieur est calculé au prorata de la période restante.": "Jënd bi amul 72 waxtu: bu nga dem ci abonmaa bu gën a kaw, diir bi des lañuy xayma.",
  "Vérification en cours…": "Mi ngi seet…",
  "Vérifier mon paiement": "Seetal sama fay",
  "Référence de paiement introuvable.": "Gisuñu màndargay fay bi.",
  "Non renseigné": "Amul xibaar",
  "Aucune donnée disponible": "Amul xibaar",
  "Contrôle de caisse": "Seetu kaas bi",
  "Indicateur": "Màndarga",
  "Valeur": "Limu",
  "Fond de caisse initial": "Xaalisu kaas bi ci ndoorte",
  "Passer à Starter au prorata →": "Dem ci Starter ak xaymab diir bi des →",
  "Renouveler Starter →": "Yeesal Starter →",
  "Passer à Business au prorata →": "Dem ci Business ak xaymab diir bi des →",
  "Renouveler Business →": "Yeesal Business →",
  "Passer à Premium au prorata →": "Dem ci Premium ak xaymab diir bi des →",
  "Renouveler Premium →": "Yeesal Premium →"
});

/* I18N: shared exact labels; preserve existing reviewed translations. */
const samaI18nPhase1 = [
  [
    "Commerce introuvable : opération hors connexion non enregistrée.",
    "Shop not found: offline operation not saved.",
    "Gisuñu sa jaay bi: liggéey bi ci hors connexion aaruwul."
  ],
  [
    "Une opération est déjà en cours. Patientez.",
    "An operation is already in progress. Please wait.",
    "Liggéey bi mi ngi dox. Xaaral."
  ],
  [
    "Profil ou forfait non autorisé.",
    "Profile or plan not authorized.",
    "Sa profil walla abonmaa amul ndigal."
  ],
  [
    "Session expirée. Rouvrez votre profil.",
    "Session expired. Reopen your profile.",
    "Diiru dugg bi jeex na. Ubbil sa profil."
  ],
  [
    "Profil modifié. Veuillez réessayer.",
    "Profile changed. Please try again.",
    "Profil bi soppeeku na. Jéemaatal."
  ],
  [
    "Caisse locale différente.",
    "Different local cash register.",
    "Kaas bi ci aparey bi wuute na."
  ],
  [
    "Chargement…",
    "Loading…",
    "Mi ngi yeb…"
  ],
  [
    "Ex. Boutique Médina",
    "E.g. Medina shop",
    "Misaal: Butig Médina"
  ],
  [
    "Sélectionne un espace.",
    "Select a workspace.",
    "Tànnal sa barab liggéey."
  ],
  [
    "Accès indisponible pour cet espace.",
    "Access unavailable for this workspace.",
    "Mënuloo dugg ci barab bii."
  ],
  [
    "Espace modifié.",
    "Workspace changed.",
    "Barab liggéey bi soppeeku na."
  ],
  [
    "Données non disponibles hors connexion. Connecte-toi pour les télécharger.",
    "Data unavailable offline. Connect to download it.",
    "Xibaar yi amul ci hors connexion. Dugg ci Internet ngir yeb leen."
  ],
  [
    "Commerce modifié. Actualise la caisse.",
    "Shop changed. Refresh the cash register.",
    "Jaay bi soppeeku na. Yeesal kaas bi."
  ],
  [
    "Période de caisse invalide.",
    "Invalid cash register period.",
    "Diiru kaas bi baaxul."
  ],
  [
    "Le service sécurisé est indisponible.",
    "The secure service is unavailable.",
    "Service bi ñu aar jàppandiwul."
  ],
  [
    "Une caisse existe déjà pour cette journée.",
    "A cash register already exists for this day.",
    "Kaas am na ba noppi ci bés bii."
  ],
  [
    "Saisissez le montant compté.",
    "Enter the counted amount.",
    "Bindal xaalis bi nga lim."
  ],
  [
    "Le montant compté est invalide.",
    "The counted amount is invalid.",
    "Limu xaalis bi baaxul."
  ],
  [
    "La caisse demandée est introuvable.",
    "The requested cash register was not found.",
    "Gisuñu kaas bi nga laaj."
  ],
  [
    "Cette caisse est déjà clôturée.",
    "This cash register is already closed.",
    "Tëj nañu kaas bii ba noppi."
  ],
  [
    "Vérifier les alertes",
    "Check alerts",
    "Seetal yégle yi"
  ],
  [
    "Aucun signal sur les données analysées.",
    "No alerts in the analyzed data.",
    "Amul yégle ci xibaar yi ñu seet."
  ],
  [
    "Langue de dictée",
    "Dictation language",
    "Làkku wax bi"
  ],
  [
    "Annuler la dictée",
    "Cancel dictation",
    "Bayyi wax bi"
  ],
  [
    "Écoute en cours…",
    "Listening…",
    "Mi ngi déglu…"
  ],
  [
    "Dictée indisponible sur cet appareil.",
    "Dictation unavailable on this device.",
    "Wax ngir bind jàppandiwul ci aparey bii."
  ],
  [
    "Aucune donnée sur la période.",
    "No data for this period.",
    "Amul xibaar ci diir bii."
  ],
  [
    "Ce rôle est déjà attribué.",
    "This role is already assigned.",
    "Jox nañu sas bii ba noppi."
  ],
  [
    "Ex. Écart de caisse",
    "E.g. Cash discrepancy",
    "Misaal: Wuute ci kaas bi"
  ],
  [
    "Votre message…",
    "Your message…",
    "Sa bataaxal…"
  ],
  [
    "Modifiez la priorité ou le statut.",
    "Change the priority or status.",
    "Soppil li jiitu walla tolluwaay bi."
  ],
  [
    "Ex. Boutique, supérette, alimentation",
    "E.g. Shop, minimarket, grocery",
    "Misaal: Butig, supeereet, jaayukaayu lekk"
  ],
  [
    "Rue, quartier, repère…",
    "Street, neighborhood, landmark…",
    "Mbed, gox, màndarga…"
  ],
  [
    "Numéro NINEA (facultatif)",
    "NINEA number (optional)",
    "Nimero NINEA (warul)"
  ],
  [
    "Numéro RCCM (facultatif)",
    "RCCM number (optional)",
    "Nimero RCCM (warul)"
  ],
  [
    "Merci pour votre achat et à bientôt !",
    "Thank you for your purchase. See you soon!",
    "Jërëjëf ci sa jënd. Ba beneen yoon !"
  ],
  [
    "Dettes fournisseurs",
    "Supplier debts",
    "Bor yu joxekat yi"
  ],
  [
    "Reste à payer",
    "Outstanding balance",
    "Li des a fay"
  ],
  [
    "Ticket de vente",
    "Sales receipt",
    "Kayitu njaay"
  ],
  [
    "Montant reçu du client",
    "Amount received from customer",
    "Xaalis bi jëndkat bi joxe"
  ],
  [
    "Monnaie à rendre",
    "Change to give",
    "Weccit wi war a dellu"
  ],
  [
    "Synchronisation en attente",
    "Sync pending",
    "Synchronisation bi xaar na"
  ],
  [
    "Autorisez les fenêtres surgissantes pour imprimer.",
    "Allow pop-up windows to print.",
    "Mayal palanteer yiy ubbeeku ngir móol."
  ],
  [
    "Bon d’approvisionnement",
    "Purchase order",
    "Kayitu jënd"
  ],
  [
    "Accès rapide",
    "Quick access",
    "Dugg bu gaaw"
  ],
  [
    "Fournisseur",
    "Supplier",
    "Joxekat"
  ],
  [
    "Approvisionnements et dettes fournisseurs",
    "Purchases and supplier debts",
    "Jënd ak bor yu joxekat yi"
  ]
];
for (const [source,en,wo] of samaI18nPhase1) {
  if (!Object.prototype.hasOwnProperty.call(translations.en,source)) translations.en[source]=en;
  if (!Object.prototype.hasOwnProperty.call(translations.wo,source)) translations.wo[source]=wo;
}

/* Phase 2: additional exact interface messages. */
const samaI18nPhase2 = [
  [
    "Internet rétabli. Rouvre ton espace avec le PIN pour synchroniser les opérations en attente.",
    "Internet restored. Reopen your workspace with your PIN to sync pending operations.",
    "Internet dellusi na. Ubbil sa barab ak PIN ngir synchroniser liggéey yi des."
  ],
  [
    "Connecte-toi pour gérer les boutiques.",
    "Sign in to manage shops.",
    "Dugg ngir saytu butig yi."
  ],
  [
    "Abonnement géré par la boutique principale. Pour changer de boutique, revenez aux profils.",
    "Subscription managed by the main shop. Return to profiles to switch shops.",
    "Butig bu mag bi moo saytu abonmaa bi. Dellul ci profil yi ngir soppi butig."
  ],
  [
    "Boutique rattachée. Revenez aux profils pour changer de boutique.",
    "Shop linked. Return to profiles to switch shops.",
    "Lënkale nañu butig bi. Dellul ci profil yi ngir soppi butig."
  ],
  [
    "Hors connexion · Choisis un espace déjà ouvert avec son PIN sur cet appareil.",
    "Offline · Select a workspace previously opened with its PIN on this device.",
    "Hors connexion · Tànnal barab bi nga ubbi woon ak PIN ci aparey bii."
  ],
  [
    "Abonnement expiré ou non vérifié. Les nouvelles opérations sont bloquées.",
    "Subscription expired or unverified. New operations are blocked.",
    "Abonmaa bi jeex na walla seetuwul. Liggéey yu bees tëj nañu."
  ],
  [
    "Rouvre ton profil propriétaire pour continuer.",
    "Reopen your owner profile to continue.",
    "Ubbil sa profil boroom jaay ngir kontine."
  ],
  [
    "Préparation du paiement sécurisé…",
    "Preparing secure payment…",
    "Mi ngi waajal fay bi bu wóor…"
  ],
  [
    "Seul le propriétaire peut modifier ces informations.",
    "Only the owner can edit this information.",
    "Boroom jaay bi rekk moo man a soppi xibaar yii."
  ],
  [
    "Révocation de l’appareil…",
    "Revoking device access…",
    "Mi ngi tere aparey bi dugg…"
  ],
  [
    "Appareil révoqué. Ses sessions actives ont été invalidées.",
    "Device access revoked. Active sessions invalidated.",
    "Tere nañu aparey bi dugg. Session yi doxoon jeex nañu."
  ],
  [
    "Accès réservé au propriétaire.",
    "Owner access only.",
    "Boroom jaay bi rekk moo man a dugg."
  ],
  [
    "Le nouveau mot de passe doit contenir au moins 8 caractères.",
    "The new password must contain at least 8 characters.",
    "Baatu jàll bu bees bi war na am lu néew 8 araf."
  ],
  [
    "Mot de passe du compte modifié avec succès.",
    "Account password changed successfully.",
    "Soppi nañu baatu jàll bi."
  ],
  [
    "Choisis un PIN différent de l'ancien.",
    "Choose a PIN different from the old one.",
    "Tànnal PIN bu wuute ak bu njëkk bi."
  ],
  [
    "PIN propriétaire modifié avec succès.",
    "Owner PIN changed successfully.",
    "Soppi nañu PIN boroom jaay bi."
  ],
  [
    "Seul le propriétaire peut modifier ces PIN.",
    "Only the owner can change these PINs.",
    "Boroom jaay bi rekk moo man a soppi PIN yii."
  ],
  [
    "PIN du collaborateur modifié avec succès. Le nouveau code est enregistré.",
    "Staff PIN changed successfully. The new code is saved.",
    "Soppi nañu PIN liggéeykat bi. Aar nañu kod bu bees bi."
  ],
  [
    "Chargement de l’activité…",
    "Loading activity…",
    "Mi ngi yeb liggéey yi…"
  ],
  [
    "Connectez-vous à Internet pour consulter l’activité de l’équipe.",
    "Connect to the Internet to view team activity.",
    "Dugg ci Internet ngir xool liggéeyu ekib bi."
  ],
  [
    "Seul le propriétaire peut gérer les profils.",
    "Only the owner can manage profiles.",
    "Boroom jaay bi rekk moo man a saytu profil yi."
  ],
  [
    "Seul le propriétaire peut modifier les profils.",
    "Only the owner can edit profiles.",
    "Boroom jaay bi rekk moo man a soppi profil yi."
  ],
  [
    "Vérifie le nom et le rôle du collaborateur.",
    "Check the staff member's name and role.",
    "Seetal tur ak sasu liggéeykat bi."
  ],
  [
    "Aucun envoi enregistré.",
    "No deliveries recorded.",
    "Aaruñu benn yónnee."
  ],
  [
    "Envoi non confirmé. Actualisez l’historique.",
    "Delivery unconfirmed. Refresh history.",
    "Dëggaluñu yónnee bi. Yeesal jaar-jaar bi."
  ],
  [
    "Connexion Internet nécessaire.",
    "Internet connection required.",
    "Soxla na Internet."
  ],
  [
    "Indiquez le numéro avec son indicatif, par exemple +221.",
    "Enter the number with its country code, e.g. +221.",
    "Bindal nimero bi ak kodu réew mi, misaal +221."
  ],
  [
    "Vérification indisponible.",
    "Verification unavailable.",
    "Seet bi jàppandiwul."
  ],
  [
    "Vérifiez le numéro avant d’activer WhatsApp.",
    "Verify the number before enabling WhatsApp.",
    "Seetal nimero bi bala ngay tàmbali WhatsApp."
  ],
  [
    "Module de sécurité indisponible.",
    "Security module unavailable.",
    "Module kaarange bi jàppandiwul."
  ],
  [
    "La session propriétaire n'a pas pu être ouverte.",
    "Could not open owner session.",
    "Mënuñu ubbi session boroom jaay bi."
  ],
  [
    "Seul le propriétaire peut sauvegarder les anciennes données.",
    "Only the owner can back up old data.",
    "Boroom jaay bi rekk moo man a aar xibaar yu yàgg yi."
  ],
  [
    "Seul le propriétaire peut récupérer ces données.",
    "Only the owner can recover this data.",
    "Boroom jaay bi rekk moo man a delloo xibaar yii."
  ],
  [
    "Télécharge d'abord une sauvegarde de sécurité.",
    "Download a backup first.",
    "Jëkkal yeb koppi kaarange."
  ],
  [
    "Le commerce actif a changé. Relance la récupération.",
    "Active shop changed. Restart recovery.",
    "Jaay biy dox soppeeku na. Tàmbaliwaat delloo xibaar yi."
  ],
  [
    "Aucun profil actif",
    "No active profile",
    "Amul profil buy dox"
  ],
  [
    "Stock, prix ou quantité invalide.",
    "Invalid stock, price or quantity.",
    "Stock, njëg walla lim baaxul."
  ],
  [
    "Vente en conflit : vérification manuelle nécessaire.",
    "Sale conflict: manual review required.",
    "Njaay bi am na jafe-jafe: war nañu ko seet."
  ],
  [
    "Ticket indisponible. Vérifiez l’historique des ventes.",
    "Receipt unavailable. Check sales history.",
    "Kayitu njaay bi jàppandiwul. Seetal jaar-jaaru njaay yi."
  ],
  [
    "Connectez-vous à Internet pour consulter les analyses avancées.",
    "Connect to the Internet to view advanced analytics.",
    "Dugg ci Internet ngir xool njàngat yu xóot yi."
  ],
  [
    "Chargement des analyses…",
    "Loading analytics…",
    "Mi ngi yeb njàngat yi…"
  ],
  [
    "Calcul des résultats…",
    "Calculating results…",
    "Mi ngi xayma njuréef yi…"
  ],
  [
    "Chargement des rapports…",
    "Loading reports…",
    "Mi ngi yeb raapoor yi…"
  ],
  [
    "Autorisez les fenêtres surgissantes pour exporter le PDF.",
    "Allow pop-ups to export the PDF.",
    "Mayal palanteer yiy ubbeeku ngir génne PDF bi."
  ],
  [
    "Synthèse des ventes et de la caisse",
    "Sales and cash register summary",
    "Tënk njaay yi ak kaas bi"
  ],
  [
    "Chargement du stock…",
    "Loading stock…",
    "Mi ngi yeb stock bi…"
  ],
  [
    "Limite de 100 produits par validation dépassée.",
    "Limit of 100 products per confirmation exceeded.",
    "Jéggi nga digalu 100 mbir ci benn dëggal."
  ],
  [
    "Vérifiez les quantités et le motif du comptage.",
    "Check quantities and the reason for counting.",
    "Seetal lim yi ak sabab lim bi."
  ],
  [
    "Vérification…",
    "Checking…",
    "Mi ngi seet…"
  ],
  [
    "Transfert enregistré. Mise à jour du stock…",
    "Transfer saved. Updating stock…",
    "Aar nañu transfert bi. Ñu ngi yeesal stock bi…"
  ],
  [
    "Transfert enregistré. Synchronisez le stock avant toute vente.",
    "Transfer saved. Sync stock before selling.",
    "Aar nañu transfert bi. Synchroniser stock bi bala ngay jaay."
  ],
  [
    "Chargement...",
    "Loading...",
    "Mi ngi yeb..."
  ],
  [
    "Règlement enregistré avec succès.",
    "Payment recorded successfully.",
    "Aar nañu fay bi."
  ],
  [
    "Réessayer avec la même référence",
    "Retry with the same reference",
    "Jéemaat ak màndarga bi"
  ],
  [
    "Vérifiez le fournisseur, la facture et le paiement.",
    "Check the supplier, invoice and payment.",
    "Seetal joxekat bi, faktuur bi ak fay bi."
  ],
  [
    "Vérifiez les produits, quantités et prix.",
    "Check products, quantities and prices.",
    "Seetal mbir yi, lim yi ak njëg yi."
  ],
  [
    "Regroupez les quantités du même produit sur une seule ligne.",
    "Combine quantities of the same product on one line.",
    "Bennal lim yu benn mbir ci benn rëdd."
  ],
  [
    "Ex. Produit défectueux, erreur de vente…",
    "E.g. Damaged product, sale error…",
    "Misaal: mbir bu yàqu, njuumte ci njaay…"
  ],
  [
    "Enregistrement sécurisé du retour…",
    "Securely recording return…",
    "Mi ngi aar delloo mbir bi…"
  ],
  [
    "Le serveur n'a pas confirmé le produit.",
    "The server did not confirm the product.",
    "Serveur bi dëggalul mbir bi."
  ],
  [
    "Le consultant ne peut pas clôturer la caisse.",
    "The viewer cannot close the cash register.",
    "Ku xool rekk mënul tëj kaas bi."
  ],
  [
    "Caisse clôturée localement. Rapport définitif et envoi après synchronisation.",
    "Cash register closed locally. Final report and delivery after sync.",
    "Tëj nañu kaas bi ci aparey bi. Raapoor ak yónnee ginnaaw synchronisation."
  ],
  [
    "Commerce non identifié.",
    "Shop not identified.",
    "Xamewuñu jaay bi."
  ],
  [
    "Autorisation expirée. Reconnecte-toi à Internet.",
    "Authorization expired. Reconnect to the Internet.",
    "Ndigal bi jeex na. Dellul ci Internet."
  ],
  [
    "Session employé indisponible.",
    "Staff session unavailable.",
    "Session liggéeykat bi jàppandiwul."
  ],
  [
    "Cette opération nécessite Internet.",
    "This operation requires Internet.",
    "Liggéey bii soxla na Internet."
  ],
  [
    "Session modifiée. Actualisez les données.",
    "Session changed. Refresh data.",
    "Session bi soppeeku na. Yeesal xibaar yi."
  ],
  [
    "Produit non sélectionné.",
    "No product selected.",
    "Tànnoo benn mbir."
  ],
  [
    "Quantité invalide.",
    "Invalid quantity.",
    "Lim bi baaxul."
  ],
  [
    "Libellé de dépense invalide.",
    "Invalid expense description.",
    "Tur depaas bi baaxul."
  ],
  [
    "Montant de dépense invalide.",
    "Invalid expense amount.",
    "Limu depaas bi baaxul."
  ],
  [
    "Connexion Internet requise pour clôturer la caisse.",
    "Internet connection required to close the cash register.",
    "Soxla na Internet ngir tëj kaas bi."
  ],
  [
    "Synchronisation en cours. Réessaie après sa fin.",
    "Sync in progress. Retry when it finishes.",
    "Synchronisation mi ngi dox. Jéemaat bu jeexee."
  ],
  [
    "Clôture bloquée : des opérations restent à synchroniser ou à régulariser.",
    "Closing blocked: operations still need syncing or correction.",
    "Tëj kaas bi taxaw na: am na liggéey yu war a synchroniser walla jubanti."
  ],
  [
    "Clôture bloquée : vérifiez les opérations en conflit.",
    "Closing blocked: review conflicting operations.",
    "Tëj kaas bi taxaw na: seetal liggéey yi am jafe-jafe."
  ],
  [
    "Clôture enregistrée. Rouvrez le profil pour consulter le rapport.",
    "Closing saved. Reopen your profile to view the report.",
    "Aar nañu tëj kaas bi. Ubbil sa profil ngir xool raapoor bi."
  ],
  [
    "Stocks et dépenses · 28 derniers jours",
    "Stock and expenses · Last 28 days",
    "Stock ak depaas · 28 fan yi weesu"
  ],
  [
    "Analyse indisponible. Actualisez les performances puis réessayez.",
    "Analytics unavailable. Refresh performance and retry.",
    "Njàngat bi jàppandiwul. Yeesal performance yi te jéemaat."
  ],
  [
    "Dictée indisponible ici. Utilisez le clavier ou son micro.",
    "Dictation unavailable here. Use the keyboard or its microphone.",
    "Wax ngir bind jàppandiwul fii. Jëfandikool clavier bi walla micro bi."
  ],
  [
    "Aucun texte reconnu. Réessayez ou utilisez le clavier.",
    "No text recognized. Retry or use the keyboard.",
    "Xamewuñu benn mbind. Jéemaatal walla jëfandikoo clavier bi."
  ],
  [
    "Analyse Premium · période choisie",
    "Premium analytics · Selected period",
    "Njàngat Premium · Diir bi nga tànn"
  ],
  [
    "Prévisions IA · dès aujourd’hui",
    "AI forecasts · Starting today",
    "Xayma IA · Dale ko tey"
  ],
  [
    "Lecture des clôtures synchronisées…",
    "Reading synced cash closings…",
    "Mi ngi jàng tëj kaas yi synchroniser…"
  ],
  [
    "Détail par jour",
    "Daily breakdown",
    "Benn bés bu nekk"
  ],
  [
    "Prévisions indisponibles. Actualisez les rapports.",
    "Forecasts unavailable. Refresh reports.",
    "Xayma yi jàppandiwuñu. Yeesal raapoor yi."
  ],
  [
    "Connexion requise pour consulter les chiffres synchronisés.",
    "Connection required to view synced figures.",
    "Soxla na Internet ngir xool lim yi synchroniser."
  ],
  [
    "Que s’est-il passé ? À quel moment ?",
    "What happened? When?",
    "Lan moo xew? Kañ la xew?"
  ],
  [
    "Complétez les champs sans espaces inutiles.",
    "Complete fields without unnecessary spaces.",
    "Bindal li ñu laaj, bul yokk barab yu amul solo."
  ],
  [
    "Consulte ta boîte mail et tes courriers indésirables.",
    "Check your inbox and spam folder.",
    "Xoolal sa email ak bataaxal yi ñu tëye."
  ],
  [
    "Envoi impossible. Vérifie ta connexion et réessaie dans une minute.",
    "Unable to send. Check your connection and retry in a minute.",
    "Mënuñu yónnee. Seetal Internet bi te jéemaat ci benn simili."
  ]
];
for (const [source,en,wo] of samaI18nPhase2) {
  if (!Object.prototype.hasOwnProperty.call(translations.en,source)) translations.en[source]=en;
  if (!Object.prototype.hasOwnProperty.call(translations.wo,source)) translations.wo[source]=wo;
}

/* Phase 3: exact server and confirmation messages; transport errors stay unchanged. */
const samaI18nPhase3 = [
  [
    "Méthode non autorisée.",
    "Method not allowed.",
    "Yoon wii amul ndigal."
  ],
  [
    "Configuration serveur incomplète.",
    "Server configuration incomplete.",
    "Réglage serveur bi matul."
  ],
  [
    "Session requise.",
    "Session required.",
    "Soxla na session."
  ],
  [
    "Session expirée ou révoquée. Reconnectez-vous.",
    "Session expired or revoked. Sign in again.",
    "Session bi jeex na walla tere nañu ko. Duggaat."
  ],
  [
    "Accès propriétaire révoqué.",
    "Owner access revoked.",
    "Tere nañu boroom jaay bi dugg."
  ],
  [
    "Profil désactivé ou modifié. Reconnectez-vous.",
    "Profile disabled or changed. Sign in again.",
    "Profil bi taxaw na walla soppeeku na. Duggaat."
  ],
  [
    "Action non autorisée ou non disponible.",
    "Action not allowed or unavailable.",
    "Liggéey bii amul ndigal walla jàppandiwul."
  ],
  [
    "Vérification du forfait indisponible. Réessaie dans un instant.",
    "Plan verification unavailable. Try again shortly.",
    "Seetu abonmaa bi jàppandiwul. Jéemaatal ci kanam."
  ],
  [
    "Inventaire avancé réservé à Business ou Premium.",
    "Advanced inventory is for Business or Premium.",
    "Inventaire bu xóot bi Business walla Premium rekk moo ko am."
  ],
  [
    "Tableau de bord avancé réservé à Business ou Premium.",
    "Advanced dashboard is for Business or Premium.",
    "Dashboard bu xóot bi Business walla Premium rekk moo ko am."
  ],
  [
    "Activité de l’équipe réservée au propriétaire Business ou Premium.",
    "Team activity is for Business or Premium owners.",
    "Boroom jaay bu am Business walla Premium rekk moo man a xool liggéeyu ekib bi."
  ],
  [
    "Point de vente réservé à Business ou Premium.",
    "Point of sale is for Business or Premium.",
    "Business walla Premium rekk moo am point de vente."
  ],
  [
    "Seul le propriétaire peut accéder à ces paramètres.",
    "Only the owner can access these settings.",
    "Boroom jaay bi rekk moo man a dugg ci réglage yii."
  ],
  [
    "Droits insuffisants pour ce profil caissier.",
    "Insufficient permissions for this cashier profile.",
    "Profil caissier bii amul ndigal bu doy."
  ],
  [
    "Rôle inconnu ou non autorisé.",
    "Unknown or unauthorized role.",
    "Sas bii xamewuñu ko walla amul ndigal."
  ],
  [
    "Droits insuffisants pour cette opération.",
    "Insufficient permissions for this operation.",
    "Amuloo ndigal bu doy ngir liggéey bii."
  ],
  [
    "Droits insuffisants.",
    "Insufficient permissions.",
    "Ndigal bi doyul."
  ],
  [
    "Date invalide.",
    "Invalid date.",
    "Bés bi baaxul."
  ],
  [
    "Panier invalide.",
    "Invalid basket.",
    "Panier bi baaxul."
  ],
  [
    "Montant invalide.",
    "Invalid amount.",
    "Limu xaalis bi baaxul."
  ],
  [
    "Approvisionnement invalide.",
    "Invalid purchase.",
    "Jënd bi baaxul."
  ],
  [
    "Période invalide.",
    "Invalid period.",
    "Diir bi baaxul."
  ],
  [
    "Inventaire invalide.",
    "Invalid inventory.",
    "Inventaire bi baaxul."
  ],
  [
    "Quantité ou version invalide.",
    "Invalid quantity or version.",
    "Lim walla version bi baaxul."
  ],
  [
    "Informations du retour invalides.",
    "Invalid return details.",
    "Xibaaru delloo mbir bi baaxul."
  ],
  [
    "Profil non autorisé.",
    "Profile not authorized.",
    "Profil bi amul ndigal."
  ],
  [
    "Données de caisse invalides.",
    "Invalid cash register data.",
    "Xibaaru kaas bi baaxul."
  ],
  [
    "Montant initial invalide.",
    "Invalid opening amount.",
    "Xaalisu ndoorte li baaxul."
  ],
  [
    "Données de clôture invalides.",
    "Invalid closing data.",
    "Xibaaru tëj kaas bi baaxul."
  ],
  [
    "Données de vente hors connexion invalides.",
    "Invalid offline sale data.",
    "Xibaaru njaay bu amul Internet baaxul."
  ],
  [
    "Prix de vente invalide.",
    "Invalid sale price.",
    "Njëgu jaay bi baaxul."
  ],
  [
    "Données de dépense hors connexion invalides.",
    "Invalid offline expense data.",
    "Xibaaru depaas bu amul Internet baaxul."
  ],
  [
    "Données de vente invalides.",
    "Invalid sale data.",
    "Xibaaru njaay bi baaxul."
  ],
  [
    "Données de dépense invalides.",
    "Invalid expense data.",
    "Xibaaru depaas bi baaxul."
  ],
  [
    "Envoi WhatsApp en attente d’activation.",
    "WhatsApp delivery pending activation.",
    "Yónnee WhatsApp bi xaar na ñu tàmbali ko."
  ],
  [
    "Vérifiez le destinataire.",
    "Check the recipient.",
    "Seetal ki war a jot."
  ],
  [
    "Relance impossible. Vérifiez les réglages et le statut.",
    "Unable to retry. Check settings and status.",
    "Mëneesul jéemaat. Seetal réglage yi ak tolluwaay bi."
  ],
  [
    "Numéro international invalide.",
    "Invalid international number.",
    "Nimero international bi baaxul."
  ],
  [
    "Saisissez les six chiffres.",
    "Enter the six digits.",
    "Bindal juróom-benni lim yi."
  ],
  [
    "Patientez une minute entre les demandes. Quatre codes maximum par heure.",
    "Wait one minute between requests. Maximum four codes per hour.",
    "Xaaral benn simili diggante laaj yi. Ñeenti kod rekk ci benn waxtu."
  ],
  [
    "Service WhatsApp indisponible.",
    "WhatsApp service unavailable.",
    "Service WhatsApp bi jàppandiwul."
  ],
  [
    "Meta n’a pas accepté le code.",
    "Meta did not accept the code.",
    "Meta nanguwul kod bi."
  ],
  [
    "Code incorrect ou expiré.",
    "Incorrect or expired code.",
    "Kod bi baaxul walla jeex na."
  ],
  [
    "Action inconnue.",
    "Unknown action.",
    "Xamewuñu liggéey bii."
  ],
  [
    "Canal invalide.",
    "Invalid channel.",
    "Yoonu yónnee bi baaxul."
  ],
  [
    "Adresse e-mail invalide.",
    "Invalid email address.",
    "Adrees email bi baaxul."
  ],
  [
    "Vérifiez le numéro WhatsApp avant activation.",
    "Verify the WhatsApp number before activation.",
    "Seetal nimero WhatsApp bi bala ngay tàmbali ko."
  ],
  [
    "WhatsApp en attente d’activation. Conservez l’e-mail.",
    "WhatsApp pending activation. Keep email enabled.",
    "WhatsApp xaar na ñu tàmbali ko. Dencal email bi."
  ],
  [
    "Informations produit invalides.",
    "Invalid product details.",
    "Xibaaru mbir bi baaxul."
  ],
  [
    "Version produit invalide.",
    "Invalid product version.",
    "Version mbir bi baaxul."
  ],
  [
    "Identifiant produit invalide.",
    "Invalid product ID.",
    "Màndargay mbir bi baaxul."
  ],
  [
    "Produit introuvable dans ce commerce.",
    "Product not found in this shop.",
    "Gisuñu mbir bi ci jaay bii."
  ],
  [
    "Identifiant du destinataire invalide.",
    "Invalid recipient ID.",
    "Màndargay ki war a jot baaxul."
  ],
  [
    "Destinataire introuvable.",
    "Recipient not found.",
    "Gisuñu ki war a jot."
  ],
  [
    "Nom ou téléphone invalide.",
    "Invalid name or phone number.",
    "Tur walla nimero telefon bi baaxul."
  ],
  [
    "Identifiant, nom ou téléphone invalide.",
    "Invalid ID, name or phone number.",
    "Màndarga, tur walla nimero telefon bi baaxul."
  ],
  [
    "Enregistrement introuvable dans ce commerce.",
    "Record not found in this shop.",
    "Gisuñu kayit bi ci jaay bii."
  ],
  [
    "Identifiant invalide.",
    "Invalid ID.",
    "Màndarga bi baaxul."
  ],
  [
    "Seul le propriétaire ou le gestionnaire peut corriger le stock.",
    "Only the owner or manager can correct stock.",
    "Boroom jaay bi walla gestionnaire bi rekk moo man a jubanti stock bi."
  ],
  [
    "Produit, quantité ou motif invalide.",
    "Invalid product, quantity or reason.",
    "Mbir, lim walla sabab bi baaxul."
  ],
  [
    "Nom de catégorie invalide.",
    "Invalid category name.",
    "Turu catégorie bi baaxul."
  ],
  [
    "Identifiant de catégorie invalide.",
    "Invalid category ID.",
    "Màndargay catégorie bi baaxul."
  ],
  [
    "Catégorie introuvable.",
    "Category not found.",
    "Gisuñu catégorie bi."
  ],
  [
    "Période requise pour consulter les totaux de caisse.",
    "A period is required to view cash totals.",
    "Soxla na diir ngir xool limu kaas bi."
  ],
  [
    "Position de lecture invalide.",
    "Invalid reading position.",
    "Barabu njàng mi baaxul."
  ],
  [
    "Lecture incomplète. Actualisez les données.",
    "Incomplete read. Refresh data.",
    "Njàng mi matul. Yeesal xibaar yi."
  ],
  [
    "Erreur serveur lors de la lecture des données.",
    "Server error while reading data.",
    "Njuumte serveur bi am na bi muy jàng xibaar yi."
  ],
  [
    "Vente enregistrée localement. Actualisation différée.",
    "Sale saved locally. Refresh deferred.",
    "Aar nañu njaay bi ci aparey bi. Yeesal bi xaar na."
  ],
  [
    "Achat enregistré sur cet appareil. Ne ressaisis pas le bon.",
    "Purchase saved on this device. Do not enter the order again.",
    "Aar nañu jënd bi ci aparey bii. Bul bindaat kayit bi."
  ],
  [
    "Retour enregistré sur cet appareil. Ne rembourse pas une deuxième fois.",
    "Return saved on this device. Do not refund twice.",
    "Aar nañu delloo mbir bi ci aparey bii. Bul fayaat."
  ],
  [
    "Erreur inconnue.",
    "Unknown error.",
    "Njuumte bu ñu xamul."
  ],
  [
    "Erreur de communication.",
    "Communication error.",
    "Njuumte ci jokkoo bi."
  ],
  [
    "Le serveur de paiement ne répond pas. Réessaie.",
    "Payment server is not responding. Try again.",
    "Serveur fay bi tontuwul. Jéemaatal."
  ],
  [
    "Erreur lors de la création du paiement.",
    "Error creating payment.",
    "Njuumte am na ci waajal fay bi."
  ],
  [
    "Erreur pendant la vérification du paiement.",
    "Error verifying payment.",
    "Njuumte am na ci seetu fay bi."
  ],
  [
    "Authentification refusée.",
    "Authentication denied.",
    "Nanguwuñu dugg bi."
  ],
  [
    "Authentification impossible.",
    "Unable to authenticate.",
    "Mëneesul dugg."
  ],
  [
    "Invalid login credentials",
    "Invalid login credentials",
    "Xibaaru dugg yi baaxul."
  ],
  [
    "Email not confirmed",
    "Email not confirmed",
    "Dëggaluñu email bi."
  ],
  [
    "Failed to fetch",
    "Unable to connect. Check your Internet connection.",
    "Mëneesul jokkoo. Seetal Internet bi."
  ],
  [
    "Network request failed",
    "Network request failed. Check your Internet connection.",
    "Jokkoo bi antuwul. Seetal Internet bi."
  ]
];
for (const [source,en,wo] of samaI18nPhase3) {
  if (!Object.prototype.hasOwnProperty.call(translations.en,source)) translations.en[source]=en;
  if (!Object.prototype.hasOwnProperty.call(translations.wo,source)) translations.wo[source]=wo;
}
const samaFrenchServiceMessages = {"Invalid login credentials":"Identifiants de connexion invalides.","Email not confirmed":"Adresse e-mail non confirmée.","Failed to fetch":"Connexion impossible. Vérifiez Internet.","Network request failed":"Connexion réseau impossible. Vérifiez Internet."};
function samaMessageLabel(source,code) {
  const dict=translations[code] || translations.fr;
  const prefix = ["Impossible d'enregistrer la vente localement : ","Impossible d'enregistrer la dépense localement : ","Opération impossible : "] .find(p=>source.startsWith(p));
  if(prefix){const labels={en:["Unable to save sale locally: ","Unable to save expense locally: ","Operation failed: "],wo:["Mëneesul aar njaay bi ci aparey bi: ","Mëneesul aar depaas bi ci aparey bi: ","Mëneesul def liggéey bi: "]};const idx=["Impossible d'enregistrer la vente localement : ","Impossible d'enregistrer la dépense localement : ","Opération impossible : "].indexOf(prefix);const detail=source.slice(prefix.length);return (labels[code]?.[idx]||prefix)+(dict[detail]||(code==='fr'?samaFrenchServiceMessages[detail]:null)||detail);}
  return dict[source]||(code==='fr'?samaFrenchServiceMessages[source]:null)||source;
}

/* Phase 4: report and inventory PDF labels. */
const samaI18nPhase4 = [
  [
    "Rapport mensuel",
    "Monthly report",
    "Rapooru weer bi"
  ],
  [
    "Rapport trimestriel",
    "Quarterly report",
    "Rapooru ñetti weer"
  ],
  [
    "Rapport semestriel",
    "Half-yearly report",
    "Rapooru juróom-benni weer"
  ],
  [
    "Rapport annuel",
    "Annual report",
    "Rapooru at mi"
  ],
  [
    "Rapport périodique",
    "Periodic report",
    "Rapooru diir bi"
  ],
  [
    "Achats réglés en espèces",
    "Purchases paid in cash",
    "Jënd yi ñu fay ak xaalis"
  ],
  [
    "Moyen de paiement",
    "Payment method",
    "Yoonu fay"
  ],
  [
    "Rapport d’inventaire",
    "Inventory report",
    "Rapooru inventaire"
  ],
  [
    "Stock théorique",
    "Expected stock",
    "Stock bi war a am"
  ],
  [
    "Quantité comptée",
    "Counted quantity",
    "Lim bi ñu lim"
  ],
  [
    "Écart financier net",
    "Net financial discrepancy",
    "Wuute ci xaalis"
  ],
  [
    "Motif obligatoire",
    "Reason required",
    "Sabab bi war na am"
  ],
  [
    "Inventaire physique",
    "Physical inventory",
    "Lim stock bi"
  ],
  [
    "Valorisation au prix d’achat.",
    "Valued at purchase cost.",
    "Xayma nañu ko ci njëgu jënd."
  ],
  [
    "Du",
    "From",
    "Li dale ci"
  ],
  [
    "au",
    "to",
    "ba"
  ],
  [
    "État",
    "Status",
    "Tolluwaay"
  ],
  [
    "Produits comptés",
    "Products counted",
    "Mbir yi ñu lim"
  ],
  [
    "Produits conformes",
    "Matching products",
    "Mbir yi dëppoo"
  ],
  [
    "Produits manquants",
    "Missing products",
    "Mbir yi wàññiku"
  ],
  [
    "Produits excédentaires",
    "Surplus products",
    "Mbir yi ëpp"
  ],
  [
    "Valeur des pertes",
    "Value of losses",
    "Njëgu perte yi"
  ],
  [
    "Valeur des excédents",
    "Value of surpluses",
    "Njëgu li ëpp"
  ],
  [
    "Export réservé au propriétaire et au gestionnaire.",
    "Export available to the owner and manager only.",
    "Boroom jaay bi ak gestionnaire bi rekk ñoo man a génne rapoor."
  ],
  [
    "Rapport introuvable.",
    "Report not found.",
    "Gisuñu rapoor bi."
  ],
  [
    "Rapport provisoire : export disponible après synchronisation.",
    "Provisional report: export available after synchronization.",
    "Rapoor bu provisional: mën nga ko génne ginnaaw synchronisation."
  ],
  [
    "Valeur du stock au coût",
    "Stock value at cost",
    "Njëgu stock bi ci njëgu jënd"
  ],
  [
    "Répartition des paiements",
    "Payment breakdown",
    "Séddale fay yi"
  ],
  [
    "Rapports périodiques",
    "Periodic reports",
    "Rapooru diir yi"
  ],
  [
    "Archives générées automatiquement selon votre abonnement.",
    "Archives generated automatically according to your plan.",
    "Rapoor yi ñu aar ci sa abonmaa."
  ],
  [
    "Type de rapport",
    "Report type",
    "Xeetu rapoor"
  ],
  [
    "Toutes les périodes",
    "All periods",
    "Diir yépp"
  ],
  [
    "Aucun rapport pour ces filtres.",
    "No reports match these filters.",
    "Amul rapoor ci li nga tànn."
  ],
  [
    "Généré automatiquement le",
    "Automatically generated on",
    "Sos nañu ko ci"
  ],
  [
    "Dernière mise à jour",
    "Last updated",
    "Yeesal bu mujj"
  ],
  [
    "Produits en stock bas / rupture",
    "Low-stock / out-of-stock products",
    "Mbir yi néew walla jeex"
  ],
  [
    "Stock observé à la génération du rapport",
    "Stock recorded when the report was generated",
    "Stock bi amoon bi ñu sosee rapoor bi"
  ],
  [
    "Aucun rapport périodique disponible pour votre forfait pour le moment.",
    "No periodic reports available for your plan yet.",
    "Amagul rapooru diir ci sa abonmaa."
  ],
  [
    "Aucun rapport d’inventaire disponible.",
    "No inventory reports available.",
    "Amul rapooru inventaire."
  ],
  [
    "Transmission automatique par email non configurée.",
    "Automatic email delivery not configured.",
    "Yónnee email automatique régléwul."
  ]
];
for (const [source,en,wo] of samaI18nPhase4) {
  if (!Object.prototype.hasOwnProperty.call(translations.en,source)) translations.en[source]=en;
  if (!Object.prototype.hasOwnProperty.call(translations.wo,source)) translations.wo[source]=wo;
}

/* Phase 5: receipt labels. */
const samaI18nPhase5 = [
  [
    "Référence de vente",
    "Sale reference",
    "Màndargay njaay"
  ],
  [
    "Prix unitaire",
    "Unit price",
    "Njëgu benn"
  ],
  [
    "Total à payer",
    "Total due",
    "Limu xaalis bi war a fay"
  ],
  [
    "Montant ou paiement invalide.",
    "Invalid amount or payment method.",
    "Limu xaalis walla yoonu fay bi baaxul."
  ],
  [
    "Stock ou prix modifié : actualisez la vente.",
    "Stock or price changed: refresh the sale.",
    "Stock walla njëg bi soppeeku na: yeesal njaay bi."
  ],
  [
    "Vente enregistrée sur cet appareil. Synchronisation en attente.",
    "Sale saved on this device. Sync pending.",
    "Aar nañu njaay bi ci aparey bii. Synchronisation bi xaar na."
  ],
  [
    "Vente enregistrée et synchronisée avec succès.",
    "Sale recorded and synced successfully.",
    "Aar nañu njaay bi te synchroniser na."
  ],
  [
    "Enregistrement impossible.",
    "Unable to save.",
    "Mëneesul aar."
  ],
  [
    "Vider le panier ?",
    "Clear the basket?",
    "Dindi lépp ci paniye bi?"
  ],
  [
    "Document provisoire — vente en attente de synchronisation",
    "Provisional document — sale pending synchronization",
    "Kayit bu provisional — njaay bi xaar na synchronisation"
  ],
  [
    "Merci pour votre achat !",
    "Thank you for your purchase!",
    "Jërëjëf ci sa jënd !"
  ],
  [
    "Date de vente",
    "Sale date",
    "Bésu njaay bi"
  ],
  [
    "Imprimer le ticket",
    "Print receipt",
    "Móol kayitu njaay bi"
  ],
  [
    "Nombre d’articles",
    "Number of items",
    "Limu mbir yi"
  ],
  [
    "Autres moyens",
    "Other payment methods",
    "Yeneeni yoonu fay"
  ],
  [
    "Aucun produit disponible correspondant.",
    "No matching products available.",
    "Amul mbir bu dëppoo."
  ],
  [
    "Panier vide.",
    "Empty basket.",
    "Paniye bi du dara."
  ],
  [
    "Nouvelle vente",
    "New sale",
    "Njaay bu bees"
  ],
  [
    "Retirer",
    "Remove",
    "Dindi"
  ],
  [
    "Sélection des produits",
    "Select products",
    "Tànn mbir yi"
  ]
];
for (const [source,en,wo] of samaI18nPhase5) {
  if (!Object.prototype.hasOwnProperty.call(translations.en,source)) translations.en[source]=en;
  if (!Object.prototype.hasOwnProperty.call(translations.wo,source)) translations.wo[source]=wo;
}

/* Phase 6: plan and settings labels, without changing entitlements. */
const samaI18nPhase6 = [
  [
    "Les tarifs ci-dessous sont consultables même lorsque le changement de durée est temporairement indisponible.",
    "The prices below remain visible even when changing the billing period is temporarily unavailable.",
    "Njëg yi ci suuf mën nga leen xool doonte soppi diiru abonmaa bi jàppandiwul."
  ],
  [
    "/ mois",
    "/ month",
    "/ weer"
  ],
  [
    "Grille tarifaire",
    "Pricing table",
    "Tablo njëg yi"
  ],
  [
    "Tarifs et économies",
    "Prices and savings",
    "Njëg yi ak wàññi yi"
  ],
  [
    "1 mois",
    "1 month",
    "1 weer"
  ],
  [
    "3 mois",
    "3 months",
    "3 weer"
  ],
  [
    "12 mois",
    "12 months",
    "12 weer"
  ],
  [
    "Sans remise",
    "No discount",
    "Amul wàññi"
  ],
  [
    "économisés",
    "saved",
    "yu ñu wàññi"
  ],
  [
    "Panier multiproduit et ticket de vente",
    "Multi-item basket and sales receipt",
    "Paniye bu am ay mbir ak resi jaay"
  ],
  [
    "Inventaires et suivi du stock",
    "Inventory counts and stock tracking",
    "Lim stock ak saytu stock"
  ],
  [
    "Rapports mensuels et trimestriels",
    "Monthly and quarterly reports",
    "Rapooru weer ak ñetti weer"
  ],
  [
    "Tout ce qui est inclus dans Business",
    "Everything included in Business",
    "Lépp li nekk ci Business"
  ],
  [
    "Rapports semestriels et annuels",
    "Half-yearly and annual reports",
    "Rapooru juróom-benni weer ak at"
  ],
  [
    "Gestion de plusieurs boutiques",
    "Multi-shop management",
    "Saytu ay butig"
  ],
  [
    "Indicateurs de performance avancés et objectifs mensuels",
    "Advanced performance indicators and monthly targets",
    "Màndargay performance yu xóot ak jubluwaayi weer"
  ],
  [
    "Analyses approfondies et assistant local",
    "In-depth analytics and local assistant",
    "Njàngat yu xóot ak ndimbal ci aparey bi"
  ],
  [
    "(V2 · pilote)",
    "(V2 · pilot)",
    "(V2 · test)"
  ],
  [
    "Prévisions de ventes et conseils de réapprovisionnement",
    "Sales forecasts and restocking advice",
    "Xaymay njaay ak ndigalu jëndaat"
  ],
  [
    "Alertes de stock et dépenses atypiques",
    "Stock alerts and unusual expenses",
    "Yëgle stock ak depaas yu wuute"
  ],
  [
    "V2 · Analyses et alertes dans Performances pour le propriétaire Premium. Prévisions selon les clôtures disponibles.",
    "V2 · Analytics and alerts in Performance for Premium owners. Forecasts depend on available closing reports.",
    "V2 · Njàngat ak yëgle ci Performances ngir boroom Premium. Xayma yi aju nañu ci rapooru tëj kaas yi am."
  ],
  [
    "VOTRE ESPACE COMMERCIAL",
    "YOUR BUSINESS WORKSPACE",
    "SA BARABU JAAY"
  ],
  [
    "Bienvenue dans votre espace de gestion.",
    "Welcome to your management workspace.",
    "Dalal jàmm ci sa barabu saytu."
  ],
  [
    "Identité du commerce",
    "Business identity",
    "Xibaaru jaay bi"
  ],
  [
    "Ces informations identifient votre établissement dans SAMA BUSINESS et pourront être reprises sur les reçus.",
    "This information identifies your shop in SAMA BUSINESS and may appear on receipts.",
    "Xibaar yii ñoo di xamle sa jaay ci SAMA BUSINESS te mën nañu feeñ ci resi yi."
  ],
  [
    "Mes boutiques",
    "My shops",
    "Samay butig"
  ],
  [
    "Les champs NINEA et RCCM sont facultatifs.",
    "NINEA and RCCM fields are optional.",
    "NINEA ak RCCM waruñu."
  ],
  [
    "Paramètres régionaux",
    "Regional settings",
    "Réglage réew mi"
  ],
  [
    "Sénégal · Franc CFA (XOF) · Fuseau horaire Africa/Dakar",
    "Senegal · CFA franc (XOF) · Africa/Dakar time zone",
    "Senegaal · Franc CFA (XOF) · Waxtu Africa/Dakar"
  ],
  [
    "PREMIUM · SIÈGE",
    "PREMIUM · HEAD OFFICE",
    "PREMIUM · BUTIG BU MAG"
  ],
  [
    "Équipe multi-boutiques",
    "Multi-shop team",
    "Ekibu butig yi"
  ],
  [
    "Collaborateurs",
    "Staff",
    "Liggéeykat yi"
  ],
  [
    "Boutiques",
    "Shops",
    "Butig yi"
  ],
  [
    "Rechercher un collaborateur",
    "Search staff",
    "Seet liggéeykat"
  ],
  [
    "Rechercher un nom",
    "Search a name",
    "Seet tur"
  ],
  [
    "Filtrer par boutique",
    "Filter by shop",
    "Tànn butig"
  ],
  [
    "Toutes les boutiques",
    "All shops",
    "Butig yépp"
  ],
  [
    "Période",
    "Period",
    "Diir"
  ],
  [
    "Aujourd’hui",
    "Today",
    "Tey"
  ],
  [
    "7 jours",
    "7 days",
    "7 fan"
  ],
  [
    "30 jours",
    "30 days",
    "30 fan"
  ],
  [
    "7 derniers jours",
    "Last 7 days",
    "7 fan yi weesu"
  ],
  [
    "30 derniers jours",
    "Last 30 days",
    "30 fan yi weesu"
  ],
  [
    "Ventes attribuées aux collaborateurs, hors propriétaire. Le CA net déduit les retours de la période. Les fiches affichent les 10 dernières opérations par accès.",
    "Sales attributed to staff, excluding the owner. Net revenue deducts returns for the period. Each profile shows its last 10 operations.",
    "Njaay yi ñu boole ak liggéeykat yi, boroom jaay bi bokkul. CA net wàññi na delloo yi ci diir bi. Profil bu nekk won na 10 liggéey yu mujj."
  ],
  [
    "＋ Ajouter un collaborateur",
    "＋ Add staff member",
    "＋ Yokk liggéeykat"
  ],
  [
    "Nom du collaborateur",
    "Staff member name",
    "Turu liggéeykat bi"
  ],
  [
    "Code PIN personnel (4 chiffres)",
    "Personal PIN (4 digits)",
    "PIN bopp (4 lim)"
  ],
  [
    "Chaque collaborateur utilise son propre code, y compris le caissier et le profil consultation.",
    "Each staff member uses their own code, including cashiers and viewers.",
    "Liggéeykat bu nekk am na kodam, caissier ak ku xool rekk itam."
  ],
  [
    "Activité de l’équipe",
    "Team activity",
    "Liggéeyu ekib bi"
  ],
  [
    "Suivi des opérations confirmées par le serveur.",
    "Track operations confirmed by the server.",
    "Saytu liggéey yi serveur bi dëggal."
  ],
  [
    "Les opérations hors connexion non synchronisées ne sont pas comptabilisées. Les opérations sans profil attribué sont regroupées séparément.",
    "Unsynced offline operations are not counted. Operations without an assigned profile are grouped separately.",
    "Liggéey yi synchroniserul duñu leen lim. Yi amul profil ñu boole leen ci benn wet."
  ],
  [
    "Envoi des rapports",
    "Report delivery",
    "Yónnee rapoor yi"
  ],
  [
    "Choisissez où recevoir votre bilan après la clôture de caisse.",
    "Choose where to receive your summary after closing the cash register.",
    "Tànnal fu nga bëgg jot sa rapoor ginnaaw tëj kaas."
  ],
  [
    "E-mail et WhatsApp",
    "Email and WhatsApp",
    "Email ak WhatsApp"
  ],
  [
    "Vérifier mon numéro",
    "Verify my number",
    "Seetal sama nimero"
  ],
  [
    "Code WhatsApp · valable 10 minutes",
    "WhatsApp code · valid for 10 minutes",
    "Kod WhatsApp · diir 10 simili"
  ],
  [
    "6 chiffres",
    "6 digits",
    "6 lim"
  ],
  [
    "Valider le code",
    "Confirm code",
    "Dëggal kod bi"
  ],
  [
    "Historique des envois",
    "Delivery history",
    "Jaar-jaaru yónnee yi"
  ],
  [
    "E-mails journaliers et rapports WhatsApp. Un message accepté par Meta peut encore être en attente de livraison.",
    "Daily emails and WhatsApp reports. A message accepted by Meta may still be awaiting delivery.",
    "Email yu bés ak rapoor WhatsApp. Bataaxal bu Meta nangu mën na xaar ba tey ngir jot."
  ],
  [
    "Actualiser l’historique",
    "Refresh history",
    "Yeesal jaar-jaar bi"
  ],
  [
    "Le rapport récapitule la semaine du lundi au dimanche et est généré après la clôture du dimanche.",
    "The report covers Monday through Sunday and is generated after Sunday closing.",
    "Rapoor bi tënk na ayu-bés bi altine ba dibéer, ñu sos ko ginnaaw tëj kaas dibéer."
  ],
  [
    "Sécurité du compte et des accès",
    "Account and access security",
    "Kaarange kont bi ak dugg yi"
  ],
  [
    "Protégez le compte propriétaire et l'accès à votre espace. Ces réglages sont réservés au propriétaire.",
    "Protect the owner account and workspace access. These settings are for the owner only.",
    "Aaral kontu boroom jaay bi ak dugg ci sa barab. Boroom jaay bi rekk moo man a soppi réglage yii."
  ],
  [
    "Mot de passe du compte",
    "Account password",
    "Baatu jàllu kont bi"
  ],
  [
    "Modifiez le mot de passe utilisé avec votre adresse e-mail pour vous connecter à SAMA BUSINESS.",
    "Change the password used with your email to sign in to SAMA BUSINESS.",
    "Soppil baatu jàll bi ngay jëfandikoo ak email ngir dugg ci SAMA BUSINESS."
  ],
  [
    "Modifier le mot de passe",
    "Change password",
    "Soppi baatu jàll"
  ],
  [
    "Code PIN propriétaire",
    "Owner PIN",
    "PIN boroom jaay bi"
  ],
  [
    "Le PIN protège l'ouverture de votre espace propriétaire après la connexion au compte.",
    "The PIN protects access to the owner workspace after signing in.",
    "PIN bi day aar dugg ci barabu boroom jaay bi ginnaaw connexion."
  ],
  [
    "Modifier le PIN propriétaire",
    "Change owner PIN",
    "Soppi PIN boroom jaay bi"
  ],
  [
    "Codes PIN des collaborateurs",
    "Staff PIN codes",
    "PIN yu liggéeykat yi"
  ],
  [
    "Définissez ou réinitialisez le code personnel à 4 chiffres de chaque collaborateur.",
    "Set or reset each staff member's personal four-digit code.",
    "Defal walla yeesal kodu 4 lim yu liggéeykat bu nekk."
  ],
  [
    "Chargement des collaborateurs…",
    "Loading staff…",
    "Mi ngi yeb liggéeykat yi…"
  ],
  [
    "Appareils connectés",
    "Connected devices",
    "Aparey yi dugg"
  ],
  [
    "Consulte les appareils ayant ouvert une session sur ce commerce. Tu peux révoquer à distance un appareil pour invalider ses sessions actives.",
    "View devices signed in to this shop. You can remotely revoke a device to invalidate its active sessions.",
    "Xool aparey yi dugg ci sa jaay. Mën nga leen tere dugg fu nga nekk."
  ],
  [
    "Chargement des appareils…",
    "Loading devices…",
    "Mi ngi yeb aparey yi…"
  ],
  [
    "Langue et préférences",
    "Language and preferences",
    "Làkk ak tànneef yi"
  ],
  [
    "La langue actuelle se modifie depuis le sélecteur en haut de l'application.",
    "Change the language using the selector at the top of the app.",
    "Soppil làkk bi ci tànneekaay bi nekk ci kaw application bi."
  ],
  [
    "Aide",
    "Help",
    "Ndimbal"
  ],
  [
    "Conditions d’utilisation",
    "Terms of use",
    "Sàrtu jëfandikoo"
  ],
  [
    "Confidentialité",
    "Privacy",
    "Sutura"
  ],
  [
    "Les remises sont appliquées automatiquement au montant total.",
    "Discounts are automatically applied to the total.",
    "Wàññi yi dañuy wàññiku ci limu lépp."
  ],
  [
    "Tu peux renouveler Premium dès maintenant.",
    "You can renew Premium now.",
    "Mën nga yeesal Premium léegi."
  ],
  [
    "Premium est le forfait le plus complet. Renouvellement disponible 7 jours avant l’échéance.",
    "Premium is the most complete plan. Renewal opens 7 days before expiry.",
    "Premium mooy abonmaa bi gën a mat. Yeesal mën na am 7 fan bala muy jeex."
  ],
  [
    "Paiement depuis la boutique principale uniquement.",
    "Payment from the main shop only.",
    "Fay ci butig bu mag bi rekk."
  ],
  [
    "Session ou commerce introuvable. Reconnecte-toi.",
    "Session or shop not found. Sign in again.",
    "Gisuñu session walla jaay bi. Duggaat."
  ],
  [
    "Passer à Business →",
    "Upgrade to Business →",
    "Dem ci Business →"
  ],
  [
    "Passer à Premium →",
    "Upgrade to Premium →",
    "Dem ci Premium →"
  ],
  [
    "Passez à une formule supérieure au tarif normal. Les jours restants ne sont pas déduits.",
    "You can upgrade now at the standard price. No credit for the remaining days.",
    "Mën nga dem ci abonmaa bu gën a kaw ci njëgam. Bés yi des duñu leen wàññi."
  ],
  [
    "Passez à une formule supérieure au tarif normal. Les jours restants ne sont pas déduits. Vous pouvez aussi renouveler votre forfait actuel.",
    "You can upgrade now at the standard price. No credit for the remaining days. Renewal is also available.",
    "Mën nga dem ci abonmaa bu gën a kaw ci njëgam. Bés yi des duñu leen wàññi. Mën nga yeesal itam."
  ]
];
for (const [source,en,wo] of samaI18nPhase6) {
  if (!Object.prototype.hasOwnProperty.call(translations.en,source)) translations.en[source]=en;
  if (!Object.prototype.hasOwnProperty.call(translations.wo,source)) translations.wo[source]=wo;
}

/* Phase 7: assistant labels. */
const samaI18nPhase7 = [
  [
    "Assistant local Premium",
    "Premium local assistant",
    "Ndimbalu Premium ci aparey bi"
  ],
  [
    "Boutique active · données synchronisées · questions en français, anglais et wolof · lecture seule · connexion requise",
    "Active shop · synced data · French, English and Wolof questions · read-only · connection required",
    "Butig biy dox · xibaar yi synchroniser · laaj ci français, anglais ak wolof · xool rekk · soxla Internet"
  ],
  [
    "Demander",
    "Ask",
    "Laaj"
  ],
  [
    "Quels produits commander demain ?",
    "Which products should I order tomorrow?",
    "Yan mbir laa war a jënd suba?"
  ],
  [
    "Question sur la boutique",
    "Question about the shop",
    "Laaj ci butig bi"
  ],
  [
    "Effacer la discussion",
    "Clear conversation",
    "Far waxtaan wi"
  ],
  [
    "Mes priorités",
    "My priorities",
    "Li ma war a jiital"
  ],
  [
    "Ventes du jour",
    "Today's sales",
    "Njaay yi tey"
  ],
  [
    "Bénéfice",
    "Profit",
    "Njariñ"
  ],
  [
    "Prévisions",
    "Forecasts",
    "Xayma yi"
  ],
  [
    "Dicter une question",
    "Dictate a question",
    "Wax sa laaj"
  ],
  [
    "Wolof · selon appareil",
    "Wolof · device dependent",
    "Wolof · aju ci aparey bi"
  ],
  [
    "Relisez puis appuyez sur Demander.",
    "Review the text, then press Ask.",
    "Jàngaatal te bës Laaj."
  ],
  [
    "Le navigateur peut transmettre l’audio à son service de dictée. Relisez le texte avant de valider.",
    "Your browser may send audio to its dictation service. Review the text before submitting.",
    "Navigateur bi mën na yónnee wax bi ci service dictée. Jàngaatal bala ngay dëggal."
  ],
  [
    "Analyse en cours…",
    "Analyzing…",
    "Mi ngi seet…"
  ],
  [
    "La date a changé. Relancez la question.",
    "The date changed. Ask again.",
    "Bés bi soppeeku na. Laajaatal."
  ],
  [
    "Lecture impossible. Vérifiez la connexion et actualisez vos performances.",
    "Unable to read data. Check your connection and refresh performance.",
    "Mëneesul jàng xibaar yi. Seetal Internet te yeesal performance yi."
  ],
  [
    "Dictée indisponible. Vérifiez la langue et l’accès au micro ou écrivez votre question.",
    "Dictation unavailable. Check language and microphone access, or type your question.",
    "Dictée jàppandiwul. Seetal làkk ak micro bi walla bind sa laaj."
  ],
  [
    "Essayez « Mes priorités », « Ventes du jour », « Bénéfice cette semaine », « Dépenses atypiques », « Prévisions » ou « Lan laa war a jënd ? ».",
    "Try My priorities, Today's sales, Profit this week, Unusual expenses, Forecasts or What should I order?",
    "Jéemal laaj ci li nga war a jiital, njaay yi tey, njariñu ayu-bés, depaas yu wuute walla li nga war a jënd."
  ]
];
for (const [source,en,wo] of samaI18nPhase7) {
  if (!Object.prototype.hasOwnProperty.call(translations.en,source)) translations.en[source]=en;
  if (!Object.prototype.hasOwnProperty.call(translations.wo,source)) translations.wo[source]=wo;
}

const samaI18nShop = [["Changer de boutique","Switch shop","Soppi butig"],["Changement de boutique…","Switching shop…","Mi ngi soppi butig…"],["Connexion requise pour changer de boutique.","Connection required to switch shops.","Soxla nga Internet ngir soppi butig."],["Terminez l’opération en cours.","Finish the current operation.","Jeexal liggéey bi nga tàmbali."],["Enregistrez ou videz les opérations en cours avant de changer de boutique.","Save or clear current operations before switching shops.","Aaral walla dindil liggéey yi nga tàmbali bala ngay soppi butig."],["Boutique sélectionnée.","Shop selected.","Tànn nañu butig bi."],["Changement de boutique impossible.","Unable to switch shops.","Mëneesul soppi butig."]];
for(const [fr,en,wo] of samaI18nShop){translations.en[fr]=en;translations.wo[fr]=wo;}
for(const [fr,en,wo] of [
["Toutes mes boutiques","All my shops","Sama butig yépp"],
["Références en stock","Stocked product types","Xeeti mbir yi ci stok"],
["Quantités en stock","Stock quantities","Limu mbir yi ci stok"],
["Caisses ouvertes","Open cash registers","Kes yu ubbeeku"],
["Siège","Head office","Butig bu mag"],
["Espèces comptées à la clôture","Cash counted at closing","Xaalis bi ñu waññ ci tëj kese"],
["Changement de boutique disponible avec Internet.","Shop switching available online.","Mën nga soppi butig ak Internet."]
]){translations.en[fr]=en;translations.wo[fr]=wo;}
for(const [fr,en,wo] of [
["Caisses fermées","Closed registers","Kes yu tëju"],
["Caisses non ouvertes","Unopened registers","Kes yu ubbeegul"],
["Non ouverte","Not opened","Ubbeegul"],
["Stocks actuels et caisses du jour, indépendamment de la période sélectionnée.","Current stock and today's registers, regardless of the selected period.","Stok bi leegi ak kesi tey, te ajuwul ci diir bi nga tànn."]
]){translations.en[fr]=en;translations.wo[fr]=wo;}
// V118.1 – Libellés des forfaits, de la caisse et des sauvegardes.
Object.assign(translations.en,{
  "L’essentiel pour gérer sa boutique.": "Essentials for running a shop.",
  "Vente rapide, retours et reçus imprimables": "Quick sales, returns and printable receipts",
  "Partage des reçus par WhatsApp": "Share receipts via WhatsApp",
  "Produits, stock et alertes": "Products, stock and alerts",
  "Caisse, dépenses et bénéfices": "Register, expenses and profits",
  "Crédits clients et remboursements partiels": "Customer credit and partial repayments",
  "Propriétaire et gestionnaire": "Owner and manager",
  "Hors connexion après une première connexion": "Work offline after signing in once",
  "Français, wolof et anglais": "French, Wolof and English",
  "Pour les commerces en croissance.": "For growing businesses.",
  "Tout Starter, plus": "Everything in Starter, plus",
  "Profil caissier et panier multiproduit": "Cashier profile and multi-item cart",
  "Fournisseurs, achats groupés et dettes": "Suppliers, bulk purchases and debts",
  "Devis et factures": "Quotes and invoices",
  "Codes-barres et impression Bluetooth compatible (pilote)": "Barcodes and compatible Bluetooth printing (pilot)",
  "Échéances et relances manuelles des clients": "Due dates and manual customer reminders",
  "Inventaires et mouvements de stock": "Inventory counts and stock movements",
  "Statistiques détaillées": "Detailed statistics",
  "Le pilotage complet de son entreprise.": "Manage your entire business.",
  "Tout Business, plus": "Everything in Business, plus",
  "Gestion et changement de boutique": "Manage and switch shops",
  "Équipes et transferts de stock entre boutiques": "Teams and stock transfers between shops",
  "Ventes, bénéfices et dépenses consolidés": "Combined sales, profits and expenses",
  "Suivi des stocks et caisses du groupe": "Track stock and registers across shops",
  "Objectifs de vente et indicateurs avancés": "Sales targets and advanced metrics",
  "Prévisions locales et alertes intelligentes (pilote)": "On-device forecasts and smart alerts (pilot)",
  "Suivant": "Next",
  "Entrée ou sortie de caisse": "Cash in or out",
  "Mouvement": "Transaction type",
  "Choisir": "Choose",
  "＋ Entrée d’espèces": "＋ Cash in",
  "− Sortie d’espèces": "− Cash out",
  "Choisir ou écrire un motif": "Choose or enter a reason",
  "Enregistrer le mouvement": "Save transaction",
  "Historique des sauvegardes": "Backup history",
  "Sauvegarder maintenant": "Back up now",
  "Copie de cette boutique": "Copy of this shop",
  "Vérifier et ouvrir": "Verify and open",
  "Télécharger la copie JSON": "Download JSON copy",
  "Restaurer une fiche produit": "Restore a product record",
  "Produit actif": "Active product",
  "Restaurer cette fiche": "Restore this record",
  "Autoriser l’accès sans PIN": "Allow access without a PIN",
  "Le PIN personnel permet aussi de préparer l’accès hors connexion.": "Your personal PIN also lets you set up offline access.",
  "Centre juridique": "Legal centre",
  "Apport du propriétaire": "Owner contribution",
  "Retour de monnaie": "Change returned",
  "Retrait à la banque": "Bank withdrawal",
  "Dépôt bancaire": "Bank deposit",
  "Retrait du propriétaire": "Owner withdrawal",
  "Remise au responsable": "Handed to manager"
});
Object.assign(translations.wo,{
  "L’essentiel pour gérer sa boutique.": "Li am solo ngir saytu sa bitig.",
  "Vente rapide, retours et reçus imprimables": "Jaay bu gaaw, delloo ndërlig ak resi yu ñu mën a móol",
  "Partage des reçus par WhatsApp": "Séddoo resi yi ci WhatsApp",
  "Produits, stock et alertes": "Mbir yi, stok bi ak yégle yi",
  "Caisse, dépenses et bénéfices": "Kese, génne ak njariñ",
  "Crédits clients et remboursements partiels": "Bor yu kiliyaan yi ak fey ndànk-ndànk",
  "Propriétaire et gestionnaire": "Boroom bitig bi ak kiy saytu",
  "Hors connexion après une première connexion": "Liggéey te amul internet gannaaw bi nga duggee benn yoon",
  "Français, wolof et anglais": "Farañse, wolof ak àngale",
  "Pour les commerces en croissance.": "Ngir bitig yiy yokku.",
  "Tout Starter, plus": "Lépp lu nekk ci Starter, ak",
  "Profil caissier et panier multiproduit": "Profilu caissier ak paniye bu mën a ëmb ay mbir",
  "Fournisseurs, achats groupés et dettes": "Fournisërë yi, jënd lu bari benn yoon ak bor yi",
  "Devis et factures": "Dewi ak faktuur yi",
  "Codes-barres et impression Bluetooth compatible (pilote)": "Koodi baar ak móol ci Bluetooth (nattu)",
  "Échéances et relances manuelles des clients": "Bési fey ak fàttali kiliyaan yi sa bopp",
  "Inventaires et mouvements de stock": "Waññ stok bi ak li ci dugg ak li ci génn",
  "Statistiques détaillées": "Lim yi ci benn-benn",
  "Le pilotage complet de son entreprise.": "Saytu sa liggéey bépp.",
  "Tout Business, plus": "Lépp lu nekk ci Business, ak",
  "Gestion et changement de boutique": "Saytu bitig yi te soppi bitig",
  "Équipes et transferts de stock entre boutiques": "Ekip yi ak yóbbu stok ci beneen bitig",
  "Ventes, bénéfices et dépenses consolidés": "Njaay, njariñ ak génne yu bitig yépp",
  "Suivi des stocks et caisses du groupe": "Topp stok ak kese yu bitig yépp",
  "Objectifs de vente et indicateurs avancés": "Jubluwaayu njaay ak lim yu gën a xóot",
  "Prévisions locales et alertes intelligentes (pilote)": "Xayma ci sa aparey ak yégle yu xarañ (nattu)",
  "Suivant": "Bi ci topp",
  "Entrée ou sortie de caisse": "Dugal walla génne xaalis ci kese bi",
  "Mouvement": "Xeetu dugal walla génne",
  "Choisir": "Tànn",
  "＋ Entrée d’espèces": "＋ Dugal xaalis",
  "− Sortie d’espèces": "− Génne xaalis",
  "Choisir ou écrire un motif": "Tànn walla bind li ko waral",
  "Enregistrer le mouvement": "Denc dugal walla génne bi",
  "Historique des sauvegardes": "Jaar-jaaru denc yi",
  "Sauvegarder maintenant": "Denc léegi",
  "Copie de cette boutique": "Koppi bu bitig bii",
  "Vérifier et ouvrir": "Seet te ubbi",
  "Télécharger la copie JSON": "Yebbi koppi JSON bi",
  "Restaurer une fiche produit": "Delloosi fiche bu mbir",
  "Produit actif": "Mbir mi ñuy jaay",
  "Restaurer cette fiche": "Delloosi fiche bii",
  "Autoriser l’accès sans PIN": "May ku dugg te jëfandikuwul PIN",
  "Le PIN personnel permet aussi de préparer l’accès hors connexion.": "Sa PIN mën na la itam dimbali nga waajal dugg te amul internet.",
  "Centre juridique": "Pàccu yoon",
  "Apport du propriétaire": "Li boroom bitig bi dugal",
  "Retour de monnaie": "Weccit wi ñu delloo",
  "Retrait à la banque": "Xaalis bu ñu génne ci bank bi",
  "Dépôt bancaire": "Xaalis bu ñu dugal ci bank bi",
  "Retrait du propriétaire": "Li boroom bitig bi génne",
  "Remise au responsable": "Li ñu jox kiy saytu"
});
for(const [fr,en,wo] of [
 ["Connexion par SMS","Sign in with SMS","Dugg ci SMS"],
 ["Inscription par SMS","Sign up with SMS","Bindu ci SMS"],
 ["Téléphone (+221)","Phone (+221)","Nimero (+221)"],
 ["Code à usage unique","One-time code","Kood buy dox benn yoon"],
 ["Changer de numéro ou renvoyer","Change number or resend","Soppi nimero bi walla yónneewaat"],
 ["Retour à l’e-mail","Back to email","Dellu ci imeel"],
 ["Le code sert uniquement à vérifier votre numéro. Les rapports sont à activer séparément.","The code only verifies your number. Enable reports separately.","Kood bi ngir seet sa nimero rekk la. Tànnal rapoor yi ci paramètres yi."]
]){translations.en[fr]=en;translations.wo[fr]=wo}
function translateSubscriptionStatus(source, code) {
  if (code !== "en" && code !== "wo") return source;
  const en = code === "en";
  return source
    .replace(/^Ton essai gratuit de (\d+) jours est en cours\. Il se termine le (.+)\.$/, (_, days, date) => en ? "Your "+days+"-day free trial is active until " + date + "." : "Sa "+days+" fan yu amul fay yi ñu ngi dox ba " + date + ".")
    .replace(/^Promotion gratuite active : forfait (Starter|Business|Premium) jusqu'au ([^.]+)\./, (_, plan, date) => en ? "Free promotion: " + plan + " until " + date + "." : "Abonmaa bu amul fay: " + plan + " ba " + date + ".")
    .replace(/^Abonnement (Starter|Business|Premium) actif jusqu'au ([^.]+)\./, (_, plan, date) => en ? plan + " subscription active until " + date + "." : "Abonmaa " + plan + " mi ngi dox ba " + date + ".")
    .replace(/ Passage à un forfait supérieur possible jusqu’au (.+?) avec calcul au prorata\./, (_, date) => en ? " Prorated upgrade available until " + date + "." : " Mën nga dem ci abonmaa bu gën a kaw ba " + date + " ak xaymab diir bi des.")
    .replace(/ Ensuite : 7 jours gratuits (Starter|Business|Premium) à partir du ([^.]+)\./, (_, plan, date) => en ? " Then: 7 free days of " + plan + " starting " + date + "." : " Ginnaaw loolu: 7 fan yu amul fay ci " + plan + " dale ko " + date + ".");
}

Object.assign(translations.en, {"Tarifs et économies":"Prices and savings","1 mois":"1 month","3 mois":"3 months","12 mois":"12 months","Sans remise":"No discount","économisés":"saved","Grille tarifaire":"Pricing table","Les tarifs ci-dessous sont consultables même lorsque le changement de durée est temporairement indisponible.":"Prices below remain visible even when changing the billing period is temporarily unavailable."});
Object.assign(translations.wo, {"Tarifs et économies":"Njëg yi ak wàññi yi","1 mois":"1 weer","3 mois":"3 weer","12 mois":"12 weer","Sans remise":"Amul wàññi","économisés":"ñu wàññi","Grille tarifaire":"Limug njëg yi","Les tarifs ci-dessous sont consultables même lorsque le changement de durée est temporairement indisponible.":"Mën nga xool njëg yii doonte mënuloo soppi diiru abonmaa bi léegi."});
Object.assign(translations.en, {"ESSAI GRATUIT STARTER":"STARTER FREE TRIAL","Temps restant":"Time remaining","Fin de l’essai (heure de Dakar)":"Trial ends (Dakar time)","Choisir mon abonnement":"Choose my subscription","Essai terminé":"Trial ended","Choisissez un abonnement pour reprendre les nouvelles opérations.":"Choose a subscription to resume new transactions.","Dernier rappel : votre essai se termine dans moins de 24 heures.":"Final reminder: your trial ends in less than 24 hours.","Votre essai se termine dans les 3 prochains jours.":"Your trial ends within the next 3 days.","Profitez de votre essai gratuit Starter.":"Enjoy your free Starter trial.","Progression de l’essai":"Trial progress"});
Object.assign(translations.wo, {"ESSAI GRATUIT STARTER":"STARTER LU AMUL FAY","Temps restant":"Diir bi des","Fin de l’essai (heure de Dakar)":"Jeexitalu nattu bi (waxtu Ndakaaru)","Choisir mon abonnement":"Tànnal sama abonmaa","Essai terminé":"Nattu bi jeex na","Choisissez un abonnement pour reprendre les nouvelles opérations.":"Tànnal abonmaa ngir tambaliwaat say liggéey.","Dernier rappel : votre essai se termine dans moins de 24 heures.":"Fàttaliku bu mujj : nattu bi dina jeex ci lu matul 24 waxtu.","Votre essai se termine dans les 3 prochains jours.":"Sa nattu bi dina jeex ci 3 fan yii di ñëw.","Profitez de votre essai gratuit Starter.":"Jëfandikool Starter bi amul fay.","Progression de l’essai":"Doxalinu nattu bi"});
Object.assign(translations.en,{"VOTRE ESPACE COMMERCIAL":"YOUR BUSINESS SPACE","Bienvenue dans votre espace de gestion.":"Welcome to your business workspace.","Bonjour, bienvenue dans votre espace.":"Good morning, welcome to your workspace.","Bon après-midi, bienvenue dans votre espace.":"Good afternoon, welcome to your workspace.","Bonsoir, bienvenue dans votre espace.":"Good evening, welcome to your workspace.","Évolution des ventes":"Sales trend","7 derniers jours · ventes brutes enregistrées":"Last 7 days · recorded gross sales","Total des ventes":"Total sales","Les ventes hors connexion en attente sont incluses. Les retours sont exclus de ce graphique.":"Pending offline sales are included. Returns are excluded from this chart.","Évolution des ventes sur sept jours":"Sales trend over seven days"});
Object.assign(translations.wo,{"VOTRE ESPACE COMMERCIAL":"SA BÉRÉBU JAAY","Bienvenue dans votre espace de gestion.":"Dalal ak jàmm ci sa bérébu saytu.","Bonjour, bienvenue dans votre espace.":"Nanga def, dalal ak jàmm.","Bon après-midi, bienvenue dans votre espace.":"Naka bëccëg bi, dalal ak jàmm.","Bonsoir, bienvenue dans votre espace.":"Naka ngoon si, dalal ak jàmm.","Évolution des ventes":"Doxalinu jaay yi","7 derniers jours · ventes brutes enregistrées":"7 fan yi weesu · jaay yi ñu denc","Total des ventes":"Mboolem jaay yi","Les ventes hors connexion en attente sont incluses. Les retours sont exclus de ce graphique.":"Jaay yi amul internet te ñuy xaar bokk nañu ci. Delloo yi bokkuñu ci nataal bii.","Évolution des ventes sur sept jours":"Doxalinu jaay yi ci 7 fan"});
Object.assign(translations.en,{"Rapport provisoire hors connexion":"Provisional offline report","Rapport provisoire — synchronisation en attente":"Provisional report — sync pending","Les montants seront vérifiés par le serveur après synchronisation.":"Amounts will be checked by the server after synchronization.","Bénéfices, export PDF et transmission disponibles après synchronisation.":"Profit, PDF export and delivery available after synchronization.","Rapport provisoire : export disponible après synchronisation.":"Provisional report: export available after synchronization.","Rapport provisoire : transmission disponible après synchronisation.":"Provisional report: delivery available after synchronization."});
Object.assign(translations.wo,{"Rapport provisoire hors connexion":"Rapoor bu njëkk te amul internet","Rapport provisoire — synchronisation en attente":"Rapoor bu njëkk — mi ngi xaar jokkoo","Les montants seront vérifiés par le serveur après synchronisation.":"Serveur bi dina seet xaalis yi ginnaaw jokkoo bi.","Bénéfices, export PDF et transmission disponibles après synchronisation.":"Njariñ, PDF ak yónnee dinañu am ginnaaw jokkoo bi.","Rapport provisoire : export disponible après synchronisation.":"Rapoor bu njëkk : PDF dina am ginnaaw jokkoo bi.","Rapport provisoire : transmission disponible après synchronisation.":"Rapoor bu njëkk : yónnee dina am ginnaaw jokkoo bi."});
Object.assign(translations.en,{"Conflit de prix : vérification manuelle nécessaire.":"Price conflict: manual review required.","Conflit de stock : actualisez le produit avant modification.":"Stock conflict: refresh the product before editing.","Stock ou prix modifié : actualisez la vente.":"Stock or price changed: refresh the sale.","Vente en conflit : vérification manuelle nécessaire.":"Sale conflict: manual review required.","Actualisez les produits avec Internet avant de modifier ce produit.":"Refresh products online before editing this product.","Hors connexion — travail local":"Offline — local work","Erreur de synchronisation":"Synchronization error","Synchronisation en cours":"Synchronizing","En ligne — synchronisation en attente":"Online — synchronization pending","En ligne":"Online","Non renseigné":"Not provided","Rapport journalier":"Daily report","Rapport hebdomadaire":"Weekly report","Rapport mensuel":"Monthly report","Rapport trimestriel":"Quarterly report","Rapport semestriel":"Half-year report","Rapport annuel":"Annual report","Rapport périodique":"Periodic report","Synthèse financière":"Financial summary","Chiffre d'affaires brut":"Gross revenue","Chiffre d'affaires net":"Net revenue","Retours et remboursements":"Returns and refunds","Nombre de retours":"Number of returns","Remboursements espèces":"Cash refunds","Nombre de ventes":"Number of sales","Coût des marchandises":"Cost of goods","Bénéfice brut":"Gross profit","Bénéfice net":"Net profit","Jours clôturés":"Closed days","Valeur du stock au coût":"Inventory value at cost","Contrôle de caisse":"Cash reconciliation","Fond de caisse initial":"Opening cash","Espèces attendues":"Expected cash","Espèces comptées":"Counted cash","Écart de caisse":"Cash discrepancy","Indicateur":"Metric","Valeur":"Value","Paiements reçus":"Payments received","Moyen de paiement":"Payment method","Dépenses par moyen de paiement":"Expenses by payment method","Produits les plus vendus":"Top-selling products","Clôtures de caisse":"Cash register closures","Alertes de stock":"Stock alerts","Stock restant":"Remaining stock","État":"Status","Rupture":"Out of stock","Stock bas":"Low stock","Aucune donnée disponible":"No data available","Généré le":"Generated on","Du":"From","au":"to","Écart":"Difference","Quantité":"Quantity","Montant":"Amount","Produit":"Product","Date":"Date","Ouverture":"Opening","Fermeture":"Closing","Dépenses":"Expenses","Chiffre d'affaires":"Revenue","Votre commerce":"Your business","Votre commerce, mieux organisé.":"Your business, better organized."});
Object.assign(translations.wo,{"Conflit de prix : vérification manuelle nécessaire.":"Njëg bi soppi na : seetal ko.","Conflit de stock : actualisez le produit avant modification.":"Stock bi soppi na : yeesal produit bi bala ngay soppi.","Stock ou prix modifié : actualisez la vente.":"Stock walla njëg bi soppi na : yeesal jaay bi.","Vente en conflit : vérification manuelle nécessaire.":"Jaay bi am na jafe-jafe : seetal ko.","Actualisez les produits avec Internet avant de modifier ce produit.":"Yeesal produits yi ak internet bala ngay soppi bii.","Hors connexion — travail local":"Amul internet — liggéey ci aparey bi","Erreur de synchronisation":"Njuumte ci jokkoo bi","Synchronisation en cours":"Jokkoo bi mi ngi dox","En ligne — synchronisation en attente":"Am na internet — jokkoo bi mi ngi xaar","En ligne":"Am na internet","Non renseigné":"Ñu bindu ko","Rapport journalier":"Rapooru bés bi","Rapport hebdomadaire":"Rapooru ayu-bés bi","Rapport mensuel":"Rapooru weer wi","Rapport trimestriel":"Rapooru 3 weer","Rapport semestriel":"Rapooru 6 weer","Rapport annuel":"Rapooru at mi","Rapport périodique":"Rapooru diir bi","Synthèse financière":"Tënku xaalis bi","Chiffre d'affaires brut":"Limu jaay yi bala wàññi","Chiffre d'affaires net":"Limu jaay yi ginnaaw wàññi","Retours et remboursements":"Delloo ak delloo xaalis","Nombre de retours":"Limu delloo yi","Remboursements espèces":"Xaalis bu ñu delloo","Nombre de ventes":"Limu jaay yi","Coût des marchandises":"Njëgu mbir yi ñu jënd","Bénéfice brut":"Njariñ bala wàññi","Bénéfice net":"Njariñ bu des","Jours clôturés":"Fan yi ñu tëj","Valeur du stock au coût":"Njëgu stock bi ci jënd","Contrôle de caisse":"Saytug kes bi","Fond de caisse initial":"Xaalis bu njëkk ci kes bi","Espèces attendues":"Xaalis bi ñuy séentu","Espèces comptées":"Xaalis bi ñu waññ","Écart de caisse":"Wuute ci kes bi","Indicateur":"Màndarga","Valeur":"Limu","Paiements reçus":"Fay yi ñu jot","Moyen de paiement":"Yoonu fay","Dépenses par moyen de paiement":"Dépenses ci yoonu fay","Produits les plus vendus":"Mbir yi gën a jaay","Clôtures de caisse":"Tëj kes yi","Alertes de stock":"Yëgle stock","Stock restant":"Stock bi des","État":"Tolluwaay","Rupture":"Jeex na","Stock bas":"Stock bi néew na","Aucune donnée disponible":"Amul done","Généré le":"Ñu def ko","Du":"Dale ko","au":"ba","Écart":"Wuute","Quantité":"Limu","Montant":"Xaalis","Produit":"Mbir","Date":"Bés","Ouverture":"Ubbi","Fermeture":"Tëj","Dépenses":"Dépenses","Chiffre d'affaires":"Limu jaay","Votre commerce":"Sa jaay","Votre commerce, mieux organisé.":"Sa jaay, gën a tëral."});
Object.assign(translations.en, {
  "Date de clôture": "Closing date",
  "État du rapport": "Report status",
  "Tous les états": "All statuses",
  "Provisoire": "Provisional",
  "En attente": "Pending",
  "En cours d’envoi": "Sending",
  "Envoyé": "Sent",
  "Échec": "Failed",
  "Effacer les filtres": "Clear filters",
  "Aucun rapport pour ces filtres.": "No reports match these filters.",
  "Identité du commerce": "Business details",
  "Ces informations identifient votre établissement dans SAMA BUSINESS et pourront être reprises sur les reçus.": "These details identify your business and may appear on receipts.",
  "Activité": "Business activity",
  "E-mail professionnel": "Business email",
  "Message en bas des reçus": "Receipt footer",
  "Les champs NINEA et RCCM sont facultatifs.": "NINEA and RCCM are optional.",
  "Paramètres régionaux": "Regional settings",
  "Sénégal · Franc CFA (XOF) · Fuseau horaire Africa/Dakar": "Senegal · CFA franc (XOF) · Africa/Dakar time zone",
  "Période": "Period",
  "Code PIN personnel (4 chiffres)": "Personal PIN (4 digits)",
  "Chaque collaborateur utilise son propre code, y compris le caissier et le profil consultation.": "Each team member uses their own code, including cashiers and viewers.",
  "Protégez le compte propriétaire et l'accès à votre espace. Ces réglages sont réservés au propriétaire.": "Protect the owner account and access to your workspace. Only the owner can change these settings.",
  "Mot de passe du compte": "Account password",
  "Modifiez le mot de passe utilisé avec votre adresse e-mail pour vous connecter à SAMA BUSINESS.": "Change the password you use with your email to sign in to SAMA BUSINESS.",
  "Mot de passe actuel": "Current password",
  "Confirmer le nouveau mot de passe": "Confirm new password",
  "Modifier le mot de passe": "Change password",
  "Code PIN propriétaire": "Owner PIN",
  "Le PIN protège l'ouverture de votre espace propriétaire après la connexion au compte.": "The PIN protects the owner workspace after sign-in.",
  "PIN actuel (4 chiffres)": "Current PIN (4 digits)",
  "Modifier le PIN propriétaire": "Change owner PIN",
  "Appareils connectés": "Connected devices",
  "NOS FORMULES": "OUR PLANS",
  "Tout ce qui est inclus dans Business": "Everything in Business",
  "Synchronisation en attente du gestionnaire": "Waiting for a manager to sync",
  "Ouvrez la caisse du jour avant de vendre.": "Open today’s register before selling.",
  "Achats réglés en espèces": "Cash purchases",
  "Rapport du jour": "Today’s report",
  "Consulter les archives": "View archives",
  "Historique des clôtures": "Closing history",
  "Semaine complète": "Complete week",
  "Rapport incomplet": "Incomplete report",
  "Aucun rapport hebdomadaire archivé pour le moment.": "No weekly reports saved yet.",
  "Synthèse du lundi au dimanche, après clôture de la caisse du dimanche.": "Monday to Sunday summary after Sunday’s closing."
});
Object.assign(translations.wo, {
  "Date de clôture": "Bésu tëj",
  "État du rapport": "Tolluwaayu rapoor bi",
  "Tous les états": "Tolluwaay yépp",
  "Provisoire": "Bu njëkk",
  "En attente": "Mi ngi xaar",
  "En cours d’envoi": "Ñu ngi koy yónnee",
  "Envoyé": "Yónnee nañu ko",
  "Échec": "Antuwul",
  "Effacer les filtres": "Dindi tànneef yi",
  "Aucun rapport pour ces filtres.": "Amul rapoor bu méngoo ak tànneef yii.",
  "Identité du commerce": "Xibaaru jaay bi",
  "Ces informations identifient votre établissement dans SAMA BUSINESS et pourront être reprises sur les reçus.": "Xibaar yii dañuy ràññale sa jaay ci SAMA BUSINESS te man nañu feeñ ci resi yi.",
  "Activité": "Liggéey",
  "E-mail professionnel": "Imeelu liggéey",
  "Message en bas des reçus": "Bataaxal ci suufu resi yi",
  "Les champs NINEA et RCCM sont facultatifs.": "Waruloo bind NINEA ak RCCM.",
  "Paramètres régionaux": "Tànneefi réew mi",
  "Sénégal · Franc CFA (XOF) · Fuseau horaire Africa/Dakar": "Senegaal · Faraŋ CFA (XOF) · Waxtu Africa/Dakar",
  "Période": "Diir",
  "Code PIN personnel (4 chiffres)": "Sa PIN (4 lim)",
  "Chaque collaborateur utilise son propre code, y compris le caissier et le profil consultation.": "Ku nekk ci ekip bi dafay jëfandikoo koodam, ba ci kiy yor kes bi ak kiy seet rekk.",
  "Protégez le compte propriétaire et l'accès à votre espace. Ces réglages sont réservés au propriétaire.": "Aaral koontu boroom bi ak dugg ci sa espace. Boroom bi rekk moo man a soppi tànneef yii.",
  "Mot de passe du compte": "Baatu jàllu koont bi",
  "Modifiez le mot de passe utilisé avec votre adresse e-mail pour vous connecter à SAMA BUSINESS.": "Soppil baatu jàll bi ngay jëfandikoo ak sa imeel ngir dugg ci SAMA BUSINESS.",
  "Mot de passe actuel": "Baatu jàll bi ngay jëfandikoo",
  "Confirmer le nouveau mot de passe": "Dëggal baatu jàll bu bees bi",
  "Modifier le mot de passe": "Soppi baatu jàll bi",
  "Code PIN propriétaire": "PIN bu boroom bi",
  "Le PIN protège l'ouverture de votre espace propriétaire après la connexion au compte.": "PIN bi dafay aar dugg ci espace bu boroom bi ginnaaw dugg ci koont bi.",
  "PIN actuel (4 chiffres)": "PIN bi ngay jëfandikoo (4 lim)",
  "Modifier le PIN propriétaire": "Soppi PIN bu boroom bi",
  "Appareils connectés": "Aparey yi jokkoo",
  "NOS FORMULES": "SUNUY ABONMAA",
  "Tout ce qui est inclus dans Business": "Lépp lu nekk ci Business",
  "Synchronisation en attente du gestionnaire": "Jokkoo bi mi ngi xaar kiy saytu",
  "Ouvrez la caisse du jour avant de vendre.": "Ubbil kesu bés bi bala ngay jaay.",
  "Achats réglés en espèces": "Jënd yi ñu fey ci loxo",
  "Rapport du jour": "Rapooru bés bi",
  "Consulter les archives": "Xool rapoor yi ñu denc",
  "Historique des clôtures": "Jaar-jaaru tëj yi",
  "Semaine complète": "Ayu-bés bu mat",
  "Rapport incomplet": "Rapoor bu matul",
  "Aucun rapport hebdomadaire archivé pour le moment.": "Dencaguñu benn rapooru ayu-bés.",
  "Synthèse du lundi au dimanche, après clôture de la caisse du dimanche.": "Tënk bi dale ko altine ba dibéer, ginnaaw tëju kes bi ci dibéer."
});
Object.assign(translations.en,{
  "Type de rapport": "Report type",
  "Toutes les périodes": "All periods",
  "Panier multiproduit et ticket de vente": "Multi-item cart and receipt",
  "Approvisionnements et dettes fournisseurs": "Purchases and supplier debts",
  "Inventaires et suivi du stock": "Inventory counts and stock tracking",
  "Montant exact si vide": "Leave blank for exact payment",
  "Le montant reçu est insuffisant ou invalide.": "The amount received is insufficient or invalid.",
  "Monnaie à rendre": "Change due",
  "Stock, prix ou quantité invalide.": "Invalid stock, price or quantity.",
  "Ticket indisponible. Vérifiez l’historique des ventes.": "Receipt unavailable. Check the sales history.",
  "Achat enregistré. Actualisez le stock sans ressaisir le bon.": "Purchase saved. Refresh stock without entering the purchase again.",
  "Confirmation en attente. Vérifiez l’historique avant de réessayer le même bon.": "Confirmation pending. Check the purchase history before retrying the same order.",
  "Regroupez les quantités du même produit sur une seule ligne.": "Combine quantities for the same product on one line.",
  "Vérifiez le fournisseur, la facture et le paiement.": "Check the supplier, invoice and payment.",
  "Montant reçu du client": "Amount received",
  "Ticket de vente": "Sales receipt",
  "Point de vente": "Point of sale",
  "Panier vide.": "Empty cart.",
  "Nouvelle vente": "New sale",
  "Sélection des produits": "Select products",
  "Encaisser la vente": "Take payment",
  "Imprimer le ticket": "Print receipt"
});
Object.assign(translations.wo,{
  "Type de rapport": "Xeetu rapoor",
  "Toutes les périodes": "Diir yépp",
  "Panier multiproduit et ticket de vente": "Paniye bu am ay mbir ak resi",
  "Approvisionnements et dettes fournisseurs": "Jënd yi ak boru ñi lay jaay",
  "Inventaires et suivi du stock": "Waññ ak topp stock bi",
  "Montant exact si vide": "Bàyyi ko su mat sëkk",
  "Le montant reçu est insuffisant ou invalide.": "Xaalis bi nga jot matul walla jubul.",
  "Monnaie à rendre": "Weccit wi",
  "Stock, prix ou quantité invalide.": "Stock bi, njëg bi walla lim bi jubul.",
  "Ticket indisponible. Vérifiez l’historique des ventes.": "Resi bi jàppandil. Seetal jaar-jaaru jaay yi.",
  "Achat enregistré. Actualisez le stock sans ressaisir le bon.": "Jënd bi denc na. Yeesalal stock bi te bul bindaat jënd bi.",
  "Confirmation en attente. Vérifiez l’historique avant de réessayer le même bon.": "Ñu ngi xaar ndëggal. Seetal jaar-jaaru jënd yi bala ngay jéemaat.",
  "Regroupez les quantités du même produit sur une seule ligne.": "Booleel limu benn mbir ci benn rëdd.",
  "Vérifiez le fournisseur, la facture et le paiement.": "Seetal ki lay jaay, faktir bi ak pey gi.",
  "Montant reçu du client": "Xaalis bi nga jot",
  "Ticket de vente": "Resi jaay",
  "Point de vente": "Bérabu jaay",
  "Panier vide.": "Paniye bi amul dara.",
  "Nouvelle vente": "Jaay bu bees",
  "Sélection des produits": "Tànn mbir yi",
  "Encaisser la vente": "Jël pey gi",
  "Imprimer le ticket": "Móol resi bi"
});
Object.assign(translations.en,{"Archivé sans envoi":"Archived without delivery","Imprimer ou enregistrer en PDF":"Print or save as PDF","Ventes nettes par moyen de paiement":"Net sales by payment method","Crédits encaissés":"Cash collected on credit accounts","Achats réglés en espèces":"Purchases paid in cash","À crédit":"On credit"});
Object.assign(translations.wo,{"Archivé sans envoi":"Denc na, yónneeguñu ko","Imprimer ou enregistrer en PDF":"Móol walla denc ci PDF","Ventes nettes par moyen de paiement":"Njaay yi des ci fasoŋu fey yi","Crédits encaissés":"Bor yi ñu fey","Achats réglés en espèces":"Jënd yi ñu fey ak xaalis","À crédit":"Ci bor"});
window.samaTranslateLabel=(label,code)=>translations[code||$("language")?.value||"fr"]?.[label]||label;
Object.assign(translations.en,{"Activité de l’équipe":"Team activity","Suivi des opérations confirmées par le serveur.":"Track transactions confirmed by the server.","Aujourd’hui":"Today","7 derniers jours":"Last 7 days","30 derniers jours":"Last 30 days","Les opérations hors connexion non synchronisées ne sont pas comptabilisées. Les opérations sans profil attribué sont regroupées séparément.":"Unsynchronized offline transactions are excluded. Transactions without an assigned profile are grouped separately.","Chargement de l’activité…":"Loading activity…","Connectez-vous à Internet pour consulter l’activité de l’équipe.":"Connect to the internet to view team activity.","Ventes confirmées":"Confirmed sales","Sans profil attribué / propriétaire":"Unassigned / owner","Ouvertures de caisse":"Cash register openings","Clôtures de caisse":"Cash register closures","Dernière activité":"Last activity","Activité de l’équipe indisponible.":"Team activity unavailable.","Activité de l’équipe réservée au propriétaire Business ou Premium.":"Team activity is restricted to Business or Premium owners."});
Object.assign(translations.wo,{"Activité de l’équipe":"Liggéeyu ekip bi","Suivi des opérations confirmées par le serveur.":"Saytu liggéey yi serveur bi dëggal.","Aujourd’hui":"Tey","7 derniers jours":"7 fan yi weesu","30 derniers jours":"30 fan yi weesu","Les opérations hors connexion non synchronisées ne sont pas comptabilisées. Les opérations sans profil attribué sont regroupées séparément.":"Liggéey yi ñu jokkoowul bokkuñu ci. Yi amul profil ñu boole leen.","Chargement de l’activité…":"Mi ngi yeb liggéey yi…","Connectez-vous à Internet pour consulter l’activité de l’équipe.":"Jokkoo ak internet ngir xool liggéeyu ekip bi.","Ventes confirmées":"Jaay yi ñu dëggal","Sans profil attribué / propriétaire":"Amul profil / boroom","Ouvertures de caisse":"Ubbi kes yi","Clôtures de caisse":"Tëj kes yi","Dernière activité":"Liggéey bu mujj","Activité de l’équipe indisponible.":"Liggéeyu ekip bi amul léegi.","Activité de l’équipe réservée au propriétaire Business ou Premium.":"Boroom Business walla Premium rekk moo man a xool liggéeyu ekip bi."});
Object.assign(translations.en,{"Analyse des performances":"Performance analytics","Indicateurs confirmés par le serveur":"Server-confirmed metrics","Ce mois-ci":"This month","Période analysée":"Analysis period","Comparaison avec la période précédente de même durée":"Compared with the preceding period of equal length","Évolution du chiffre d'affaires net":"Net revenue trend","Classement par chiffre d'affaires brut":"Ranked by gross revenue","Ventes brutes, hors remboursements":"Gross sales before refunds","Les opérations en attente de synchronisation ne sont pas incluses. Les montants d'aujourd'hui peuvent encore évoluer.":"Pending transactions are excluded. Today's amounts may still change.","Connectez-vous à Internet pour consulter les analyses avancées.":"Connect to the internet to view advanced analytics.","Chargement des analyses…":"Loading analytics…","Analyses indisponibles.":"Analytics unavailable.","Panier moyen brut":"Gross average basket","Marge nette":"Net margin","unités vendues":"units sold","Tableau de bord avancé réservé à Business ou Premium.":"Advanced dashboard requires Business or Premium."});
Object.assign(translations.wo,{"Analyse des performances":"Saytug doxalinu jaay yi","Indicateurs confirmés par le serveur":"Màndarga yi serveur bi dëggal","Ce mois-ci":"Weer wii","Période analysée":"Diir bi ñu seet","Comparaison avec la période précédente de même durée":"Méngale ak diir bi ko jiitu te tollook moom","Évolution du chiffre d'affaires net":"Doxalinu xaalisu jaay yi ginnaaw wàññi","Classement par chiffre d'affaires brut":"Tëral ci xaalisu jaay yi bala wàññi","Ventes brutes, hors remboursements":"Jaay yi bala delloo xaalis","Les opérations en attente de synchronisation ne sont pas incluses. Les montants d'aujourd'hui peuvent encore évoluer.":"Liggéey yi ñu jokkoowul bokkuñu ci. Xaalisu tey mën na soppeeku.","Connectez-vous à Internet pour consulter les analyses avancées.":"Jokkoo ak internet ngir xool saytu bu xóot.","Chargement des analyses…":"Mi ngi yeb saytu yi…","Analyses indisponibles.":"Saytu yi amuñu léegi.","Panier moyen brut":"Xaalisu jaay bu digg doomu","Marge nette":"Tolluwaayu njariñ bu des","unités vendues":"mbir yi ñu jaay","Tableau de bord avancé réservé à Business ou Premium.":"Business walla Premium rekk moo am tabloo bu xóot."});
Object.assign(translations.en,{"Rapports mensuels et trimestriels":"Monthly and quarterly reports","Rapports semestriels et annuels":"Half-year and annual reports","Dernière mise à jour":"Last updated","Généré automatiquement le":"Automatically generated on","Stock observé à la génération du rapport":"Stock observed when the report was generated","Transmission automatique par email non configurée.":"Automatic email delivery is not configured."});
Object.assign(translations.wo,{"Rapports mensuels et trimestriels":"Rapooru weer ak 3 weer","Rapports semestriels et annuels":"Rapooru 6 weer ak at","Dernière mise à jour":"Yeesal bu mujj","Généré automatiquement le":"Ñu def ko ci","Stock observé à la génération du rapport":"Stock bi ñu gis bi ñuy def rapoor bi","Transmission automatique par email non configurée.":"Yónnee email otomatik parewul."});
Object.assign(translations.en,{"Gestion avancée du stock":"Advanced inventory management","Inventaire physique et mouvements confirmés":"Physical stock count and confirmed movements","Inventaire physique":"Physical stock count","Renseignez uniquement les produits comptés. Les champs vides ne modifient pas le stock.":"Enter counted products only. Blank fields do not change stock.","Rechercher un produit":"Search products","Valider le comptage":"Submit stock count","100 produits maximum par validation. Une modification simultanée annule toute la correction.":"Maximum 100 products per submission. A concurrent modification cancels the entire adjustment.","Historique des mouvements":"Stock movement history","100 derniers mouvements confirmés":"Latest 100 confirmed movements","Stock théorique":"Recorded stock","Quantité comptée":"Counted quantity","Aucun produit trouvé.":"No product found.","Connexion Internet nécessaire pour réaliser un inventaire.":"Internet connection required for inventory counting.","Chargement du stock…":"Loading stock…","Inventaire indisponible.":"Inventory unavailable.","Références actives":"Active product lines","Valeur de vente potentielle":"Potential sales value","Stock initial":"Opening stock","Correction":"Adjustment","Entrée de stock":"Stock receipt","Produit archivé":"Archived product","Aucun mouvement enregistré.":"No movements recorded.","Affichage limité aux 500 premières références : les totaux sont partiels.":"Limited to the first 500 products: totals are partial.","Vérifiez les quantités et le motif du comptage.":"Check quantities and count reason.","Synchronisez les opérations en attente avant de valider l’inventaire.":"Synchronize pending transactions before submitting inventory.","Inventaire enregistré avec succès.":"Inventory saved successfully.","Inventaire avancé réservé à Business ou Premium.":"Advanced inventory requires Business or Premium.","Conflit de stock : recommencez le comptage après actualisation.":"Stock conflict: refresh and count again."});
Object.assign(translations.wo,{"Gestion avancée du stock":"Saytug stock bu xóot","Inventaire physique et mouvements confirmés":"Limu stock ak yëngu-yëngu yi ñu dëggal","Inventaire physique":"Limu stock","Renseignez uniquement les produits comptés. Les champs vides ne modifient pas le stock.":"Bindal mbir yi nga lim rekk. Barab yu weere duñu soppi stock.","Rechercher un produit":"Wut mbir","Valider le comptage":"Dëggal lim bi","100 produits maximum par validation. Une modification simultanée annule toute la correction.":"100 mbir la gën a bari ci benn dëggal. Su stock soppee ci beneen aparey, dëggal bi du am.","Historique des mouvements":"Jaar-jaaru stock","100 derniers mouvements confirmés":"100 yëngu-yëngu yu mujj yi ñu dëggal","Stock théorique":"Stock bi ñu denc","Quantité comptée":"Limu yi nga waññ","Aucun produit trouvé.":"Gisuñu mbir.","Connexion Internet nécessaire pour réaliser un inventaire.":"Soxla nga internet ngir lim stock.","Chargement du stock…":"Mi ngi yeb stock…","Inventaire indisponible.":"Limu stock amul léegi.","Références actives":"Mbir yi dox","Valeur de vente potentielle":"Njëgu jaay yi man a am","Stock initial":"Stock bu njëkk","Correction":"Jubbanti","Entrée de stock":"Stock bu duggu","Produit archivé":"Mbir mi ñu dindi","Aucun mouvement enregistré.":"Dencuñu benn yëngu-yëngu.","Affichage limité aux 500 premières références : les totaux sont partiels.":"500 mbir yu njëkk rekk lañu wone : lim yi matuñu.","Vérifiez les quantités et le motif du comptage.":"Seetal lim yi ak sabab bi.","Synchronisez les opérations en attente avant de valider l’inventaire.":"Jokkoosal liggéey yi xaar bala ngay dëggal lim bi.","Inventaire enregistré avec succès.":"Denc nañu limu stock bi.","Inventaire avancé réservé à Business ou Premium.":"Business walla Premium rekk moo am saytu stock bu xóot.","Conflit de stock : recommencez le comptage après actualisation.":"Stock bi soppi na : yeesal ko te limaat."});
Object.assign(translations.en,{"Renseignez les quantités réellement comptées pour actualiser votre stock.":"Enter actual counted quantities to update your stock.","Rapports d’inventaire":"Inventory reports","Rapport d’inventaire":"Inventory report","Archives des comptages validés":"Confirmed stock count archive","Charger les rapports précédents":"Load earlier reports","Produits comptés":"Counted products","Produits conformes":"Matching products","Produits manquants":"Products with shortages","Produits excédentaires":"Products with excess","Valeur des pertes":"Shortage value","Valeur des excédents":"Excess value","Écart financier net":"Net financial difference","Valorisation au prix d’achat.":"Valued at purchase cost.","Aucun rapport d’inventaire disponible.":"No inventory report available.","Connectez-vous à Internet pour consulter les rapports d’inventaire.":"Connect to the internet to view inventory reports.","Chargement des rapports…":"Loading reports…","Rapports indisponibles.":"Reports unavailable.","Inventaire enregistré. Rapport disponible dans Rapports.":"Stock count saved. Report available under Reports.","Limite de 100 produits par validation dépassée.":"The limit of 100 products per submission has been exceeded."});
Object.assign(translations.wo,{"Renseignez les quantités réellement comptées pour actualiser votre stock.":"Bindal lim yi nga waññ ngir yeesal stock bi.","Rapports d’inventaire":"Rapooru limu stock","Rapport d’inventaire":"Rapooru limu stock","Archives des comptages validés":"Dencukaayu lim yi ñu dëggal","Charger les rapports précédents":"Yeb rapoor yi jiitu","Produits comptés":"Mbir yi ñu lim","Produits conformes":"Mbir yi méngoo","Produits manquants":"Mbir yi wàññiku","Produits excédentaires":"Mbir yi ëpp","Valeur des pertes":"Njëgu ñàkk yi","Valeur des excédents":"Njëgu li ëpp","Écart financier net":"Wuute xaalis bu des","Valorisation au prix d’achat.":"Xayma ci njëgu jënd.","Aucun rapport d’inventaire disponible.":"Amul rapooru limu stock.","Connectez-vous à Internet pour consulter les rapports d’inventaire.":"Jokkoo ak internet ngir xool rapooru limu stock.","Chargement des rapports…":"Mi ngi yeb rapoor yi…","Rapports indisponibles.":"Rapoor yi amuñu léegi.","Inventaire enregistré. Rapport disponible dans Rapports.":"Denc nañu lim bi. Rapoor bi nekk na ci Rapoor yi.","Limite de 100 produits par validation dépassée.":"Ëpp na 100 mbir ci benn dëggal."});
Object.assign(translations.en,{"Analysez et gérez vos données":"Analyze and manage your data","Rapport du jour":"Today's report","Synthèse des ventes et de la caisse":"Sales and cash register summary","Accès rapide":"Quick access","Journalier":"Daily","Hebdomadaire":"Weekly","Périodique":"Periodic","Archives des rapports":"Report archive","Historique des clôtures":"Cash closing history","Synthèse du lundi au dimanche":"Monday to Sunday summary","Archives selon votre abonnement":"Archives according to your plan","Comptages et stocks validés":"Confirmed inventory counts","Aucun rapport du jour disponible.":"No report for today yet.","Consulter les archives":"Browse archives"});
Object.assign(translations.wo,{"Analysez et gérez vos données":"Saytu te doxal say done","Rapport du jour":"Rapooru tey","Synthèse des ventes et de la caisse":"Tënk jaay yi ak kes bi","Accès rapide":"Dugg ci gaaw","Journalier":"Bés bu nekk","Hebdomadaire":"Ayubés","Périodique":"Diir","Archives des rapports":"Dencukaayu rapoor yi","Historique des clôtures":"Jaar-jaaru tëj kes yi","Synthèse du lundi au dimanche":"Tënk altine ba dibéer","Archives selon votre abonnement":"Dencukaay ci sa abóone","Comptages et stocks validés":"Limu stock yi ñu dëggal","Aucun rapport du jour disponible.":"Amul rapooru tey.","Consulter les archives":"Xool dencukaay yi"});
Object.assign(translations.en,{"Dettes fournisseurs":"Supplier debts","Reste à payer":"Outstanding balance","Montant initial":"Original amount","Déjà payé":"Already paid","Montant du règlement (FCFA)":"Payment amount (FCFA)","Enregistrer le règlement":"Record payment","Dette soldée":"Paid in full","Aucune dette fournisseur enregistrée.":"No supplier debts recorded.","Règlement enregistré avec succès.":"Payment recorded successfully.","Réapprovisionnement":"Restocking","Réapprovisionner":"Restock","Bon d’approvisionnement":"Purchase receipt","Fournisseur":"Supplier","Référence de facture (facultatif)":"Invoice reference (optional)","Ajouter une marchandise":"Add an item","Prix d’achat unitaire":"Unit purchase cost","Achat à crédit fournisseur":"Supplier credit purchase","Valider l’approvisionnement":"Confirm purchase","Historique des approvisionnements":"Purchase history","Catalogue des produits":"Product catalogue","Produits & stocks":"Products & stock","Approvisionnement enregistré avec succès.":"Purchase recorded successfully.","Aucun approvisionnement enregistré.":"No purchases recorded.","À crédit":"On credit","Vérifiez les produits, quantités et prix.":"Check products, quantities and prices."});
Object.assign(translations.wo,{"Dettes fournisseurs":"Bor yu jëndkat yi","Reste à payer":"Li des a fey","Montant initial":"Xaalis bu njëkk","Déjà payé":"Li ñu fey","Montant du règlement (FCFA)":"Xaalisu fey (FCFA)","Enregistrer le règlement":"Denc fey bi","Dette soldée":"Bor bi jeex na","Aucune dette fournisseur enregistrée.":"Amul bor bu ñu denc.","Règlement enregistré avec succès.":"Denc nañu fey bi.","Réapprovisionnement":"Yeesal stock","Réapprovisionner":"Yeesal stock","Bon d’approvisionnement":"Kayitu jënd","Fournisseur":"Ki lay jaay","Référence de facture (facultatif)":"Nimero faktir (soo bëggee)","Ajouter une marchandise":"Yokk mbir","Prix d’achat unitaire":"Njëgu jënd benn","Achat à crédit fournisseur":"Jënd ci bor","Valider l’approvisionnement":"Dëggal jënd bi","Historique des approvisionnements":"Jaar-jaaru jënd","Catalogue des produits":"Limub mbir yi","Produits & stocks":"Mbir yi ak stock","Approvisionnement enregistré avec succès.":"Denc nañu jënd bi.","Aucun approvisionnement enregistré.":"Dencuñu jënd.","À crédit":"Ci bor","Vérifiez les produits, quantités et prix.":"Seetal mbir yi, lim yi ak njëg yi."});
Object.assign(translations.en,{"Point de vente":"Point of sale","Rapide, simple et sécurisé":"Fast, simple and secure","Sélection des produits":"Select products","Panier":"Cart","Panier vide.":"Cart is empty.","Total à payer":"Total due","Montant reçu du client":"Amount received","Monnaie à rendre":"Change due","Encaisser la vente":"Checkout","Imprimer le ticket":"Print receipt","Ticket de vente":"Sales receipt","Montant ou paiement invalide.":"Invalid amount or payment.","Stock insuffisant ou quantité invalide.":"Insufficient stock or invalid quantity."});
Object.assign(translations.wo,{"Point de vente":"Bérébu jaay","Rapide, simple et sécurisé":"Gaaw, yomb te wóor","Sélection des produits":"Tànn mbir yi","Panier":"Panier","Panier vide.":"Panier bi du dara.","Total à payer":"Limu fey","Montant reçu du client":"Xaalis bi ñu jot","Monnaie à rendre":"Weccit","Encaisser la vente":"Feyal jaay bi","Imprimer le ticket":"Móol tiké bi","Ticket de vente":"Tiké jaay","Montant ou paiement invalide.":"Xaalis walla fey bi baaxul.","Stock insuffisant ou quantité invalide.":"Stock bi doyul walla lim bi baaxul."});
Object.assign(translations.en,{
  "Première connexion ? Choisis un PIN à 4 chiffres. Sinon, saisis ton PIN habituel.":"First sign-in? Choose a four-digit PIN. Otherwise, enter your usual PIN.",
  "Aucun PIN propriétaire n'existe encore. Confirme le PIN choisi pour le créer.":"Enter your new owner PIN again to confirm.",
  "Choisis un PIN à 4 chiffres et confirme-le. Garde-le secret.":"Choose a four-digit PIN and confirm it. Keep it private.",
  "Confirmer le nouveau PIN":"Confirm your new PIN"
});
Object.assign(translations.wo,{
  "Première connexion ? Choisis un PIN à 4 chiffres. Sinon, saisis ton PIN habituel.":"Sa dugg bu jëkk la ? Tànnal PIN bu am 4 sifar. Su dul loolu, dugalal sa PIN.",
  "Aucun PIN propriétaire n'existe encore. Confirme le PIN choisi pour le créer.":"Dugalaatal sa PIN bu bees bi ngir dëggal ko.",
  "Choisis un PIN à 4 chiffres et confirme-le. Garde-le secret.":"Tànnal PIN bu am 4 sifar te dëggal ko. Bul ko wax kenn.",
  "Confirmer le nouveau PIN":"Dëggal PIN bu bees bi"
});
// Public UI labels only. Keep customer and shop names outside the translation pass.
for(const [source,[en,wo]] of Object.entries({
  "Sauvegarde":["Backup","Denc"],
  "Changer de téléphone":["Change phones","Soppi telefon"],
  "Sauvegarde et récupération":["Backup and recovery","Denc ak jëlaat"],
  "Synchroniser et récupérer":["Sync and recover","Jokkoo te jëlaat"],
  "Voir les opérations en attente":["Review pending operations","Seet liggéey yi xaar"],
  "Sur chaque ancien appareil, synchronisez chaque boutique avant de supprimer quoi que ce soit.":["On every old device, sync each shop before deleting anything.","Ci bépp jumtukaay bu yàgg, jokkooleel bépp bitig bala ngay far dara."],
  "Sur le nouveau téléphone, connectez-vous avec le même compte, ouvrez la boutique et lancez la récupération. Seules les données déjà synchronisées sont récupérables.":["On the new phone, sign in with the same account, open your shop and start recovery. Only previously synced data can be recovered.","Ci telefon bu bees bi, duggal ak sa koont, ubbi bitig bi te jëlaat say xibaar. Xibaar yi jokkoo woon rekk nga mën a jëlaat."],
  "Produits actifs, ventes, dépenses et crédits clients. Les articles locaux sont conservés. Vérifiez aussi votre caisse et vos rapports.":["Active products, sales, expenses and customer credit. Local items are kept. Also check your register and reports.","Yëf yi, jaay yi, génne yi ak boru kiliyaan yi. Yëf yi ci telefon bi dañuy des. Seetal it sa kees ak say rapoor."],
  "Actualiser la liste":["Refresh devices","Yeesal lim bi"],
  "Le blocage concerne cette boutique et ce navigateur. Hors connexion, le PIN peut rester utilisable jusqu’au prochain contrôle en ligne ou à son expiration.":["Blocking applies to this shop and browser. Offline PIN access may last until the next online check or expiry.","Tëj gi mooy ci bitig bii ak navigateer bii. Su internet amul, PIN bi mën na dox ba kera ñuy seetaat ci internet walla ba diir bi jeex."],
  "Journal des opérations":["Activity log","Jaar-jaaru liggéey yi"],
  "Bilan par profil":["Summary by profile","Tënk ci profil bu nekk"],
  "Forfaits": ["Plans","Abonmaa yi"],
  "PREMIUM · STOCK": ["PREMIUM · STOCK","PREMIUM · STOK"],
  "▶ Démo guidée":["▶ Guided demo","▶ Jàngal ak misaal"],
  "Guide de démarrage": [
    "Getting started",
    "Njàng mu njëkk"
  ],
  "Choisissez votre espace": [
    "Choose your workspace",
    "Tànnal sa pàcc"
  ],
  "Pour utiliser un espace hors connexion, ouvrez-le une première fois avec Internet et votre PIN sur cet appareil.": [
    "To work offline, first open this workspace online with your PIN on this device.",
    "Ngir liggéey te amul internet, ubbiil sa pàcc benn yoon ci jumtukaay bii ak internet ak sa PIN."
  ],
  "Espace propriétaire": [
    "Owner workspace",
    "Pàccu boroom bitig bi"
  ],
  "Gestion complète du commerce et des paramètres": [
    "Manage the shop and its settings",
    "Saytu bitig bi ak ay tëralinam"
  ],
  "Boutique active": [
    "Current shop",
    "Bitig bi ngay liggéeye"
  ],
  "Ventes en attente de synchronisation": [
    "Sales waiting to sync",
    "Jaay yi xaar jokkoo"
  ],
  "↻ Réessayer en ligne": [
    "↻ Retry online",
    "↻ Jéemaat ak internet"
  ],
  "↻ Vérifier": [
    "↻ Check",
    "↻ Seet"
  ],
  "Profil": [
    "Profile",
    "Profil bi"
  ],
  "Profil actif": [
    "Active profile",
    "Profil bi ngay jëfandikoo"
  ],
  "Le passage à une formule supérieure reste possible après 72 heures, au tarif normal.": [
    "After 72 hours you can still upgrade at the regular price.",
    "Gannaaw 72 waxtu, mën nga yéeg ci forfait bu gën a kawe ci njëg wi ñu miin."
  ],
  "Premiers pas": [
    "First steps",
    "Jéego yu njëkk"
  ],
  "Plus tard": [
    "Later",
    "Ci kanam"
  ],
  "Reprendre": [
    "Resume",
    "Kontineel"
  ],
  "Fin de l’essai (heure de Dakar) :": [
    "Trial ends (Dakar time) ·",
    "Jeexitalu nattu bi (waxtu Ndakaaru) ·"
  ],
  "Performances": [
    "Performance",
    "Doxinu liggéey bi"
  ],
  "7 j": [
    "7 days",
    "7 fan"
  ],
  "30 j": [
    "30 days",
    "30 fan"
  ],
  "Ce mois": [
    "This month",
    "Weer wii"
  ],
  "Chiffre d’affaires net": [
    "Net sales",
    "Jaay yi ci des gannaaw delloo yi"
  ],
  "Panier moyen": [
    "Average sale",
    "Digg-dóomu jaay yi"
  ],
  "Marge brute": [
    "Gross profit",
    "Njariñ lu njëkk"
  ],
  "Marge / CA": [
    "Profit / sales",
    "Njariñ / jaay"
  ],
  "Taux de marge": [
    "Markup",
    "Tolluwaayu njariñ ci njëgu jënd"
  ],
  "Fixer un objectif": [
    "Set a goal",
    "Tëral ab jubluwaay"
  ],
  "Objectif mensuel en FCFA": [
    "Monthly goal in FCFA",
    "Jubluwaayu weer wi ci FCFA"
  ],
  "Enregistrer": [
    "Save",
    "Aar"
  ],
  "Comment lire ces chiffres ?": [
    "How to read these figures",
    "Naka lañuy jànge lim yii?"
  ],
  "Le panier moyen divise les ventes nettes de retours par le nombre de tickets. La marge brute déduit le coût des articles vendus, avant dépenses. Le taux de marge rapporte cette marge au coût, tandis que Marge / CA la rapporte au chiffre d’affaires net. Un coût laissé à zéro peut surestimer la marge.": [
    "Average sale is net sales after returns divided by the number of receipts. Gross profit subtracts the cost of goods sold before expenses. Markup compares gross profit to cost, while profit / sales compares it to net sales. A zero cost can overstate profit.",
    "Ngir xam digg-dóomu jaay yi, seddeeleel jaay yi ci des gannaaw delloo yi ci limu tiké yi. Njariñ lu njëkk mooy li des gannaaw wàññi njëgu jëndu yëf yi ñu jaay, bala ñuy wàññi yeneen génne yi. Ñu ngi méngale njariñ li ak njëgu jënd walla ak jaay yi ci des. Bu njëgu jënd bi dee 0, njariñ li mën na feeñ lu ëpp li mu doon."
  ],
  "La croissance compare deux périodes consécutives de même durée. La journée en cours est incluse. L’objectif reste celui du mois, quel que soit le filtre.": [
    "Growth compares two consecutive periods of equal length, including today. The goal always covers the whole month.",
    "Ñu ngi méngale ñaari diir yu toppante te yem, tey bokk na ci. Jubluwaay bi mooy bu weer wi yépp."
  ],
  "La rotation estimée divise les unités nettes vendues par le stock moyen entre le début et la fin de période. Elle dépend des mouvements enregistrés. Un tiret indique des données insuffisantes.": [
    "Estimated turnover divides net units sold by average opening and closing stock. It depends on recorded movements. A dash means there is too little data.",
    "Ñu ngi séddale limu yëf yi ñu jaay gannaaw delloo yi ci digg-dóomu stok bi ci ndoorte ak jeexital. Day aju ci dugg ak génn yi ñu bind. Rëdd wu gàtt dafay tekki ne xibaar yi doyul."
  ],
  "Les retours sont déduits à la date du remboursement et imputés au vendeur d’origine. Seules les données synchronisées sont incluses.": [
    "Returns are deducted on the refund date and assigned to the original seller. Only synced data is included.",
    "Ñu ngi wàññi delloo yi bés bi ñu delloo xaalis bi, ci turu ki jaayoon. Xibaar yi jokkoo rekk lañu jël."
  ],
  "PREMIUM · PROPRIÉTAIRE": [
    "PREMIUM · OWNER",
    "PREMIUM · BOROOM BITIG"
  ],
  "Vue consolidée des données synchronisées": [
    "Synced data across shops",
    "Xibaar yu jokkoo ci bitig yépp"
  ],
  "Récupération des anciennes données": [
    "Recover previous data",
    "Jëlaat xibaar yu yàgg yi"
  ],
  "Vérification des données locales en cours…": [
    "Checking data on this device…",
    "Ñu ngi seet xibaar yi ci jumtukaay bii…"
  ],
  "Les données sans commerce associé restent masquées pour éviter tout mélange entre commerces.": [
    "Data without a shop stays hidden to keep shops separate.",
    "Xibaar yu amul bitig dinañu leen nëbb ngir bañ a jaxase bitig yi."
  ],
  "Rattacher au commerce actuel": [
    "Link to current shop",
    "Boole ak bitig bii"
  ],
  "Enregistrer et suivre les ventes": [
    "Record and track sales",
    "Bind te topp jaay yi"
  ],
  "Historique": [
    "History",
    "Jaar-jaar"
  ],
  "Montant total": [
    "Total amount",
    "Mboolem xaalis bi"
  ],
  "Fermer": [
    "Close",
    "Tëj"
  ],
  "Transferts entre boutiques": [
    "Stock transfers between shops",
    "Yóbbu yëf ci beneen bitig"
  ],
  "Ouvrir / actualiser": [
    "Open / refresh",
    "Ubbi / yeesal"
  ],
  "Description": [
    "Description",
    "Melo"
  ],
  "🔎 Filtres": [
    "🔎 Filters",
    "🔎 Tànneef yi"
  ],
  "Rechercher par date": [
    "Search by date",
    "Seet ci bés"
  ],
  "Commerce": [
    "Shop",
    "Bitig"
  ],
  "Canaux et historique": [
    "Delivery channels and history",
    "Yoonu yónnee ak jaar-jaar"
  ],
  "Activer l’envoi automatique": [
    "Enable automatic delivery",
    "Tàmbalil yónnee ci boppam"
  ],
  "Nouveau PIN (4 chiffres)": [
    "New PIN (4 digits)",
    "PIN bu bees (4 lim)"
  ],
  "Choisissez votre durée": [
    "Choose a duration",
    "Tànnal diir bi"
  ],
  "Annuler": [
    "Cancel",
    "Neenal"
  ],
  "Continuer vers le paiement": [
    "Continue to payment",
    "Jall ci fey gi"
  ],
  "Fermer ×": [
    "Close ×",
    "Tëj ×"
  ],
  "Supprimer de l’équipe ?": [
    "Remove from the team?",
    "Dindi ko ci ekip bi?"
  ],
  "perdra son accès en ligne. Les opérations passées seront conservées. Un appareil hors connexion peut garder un accès temporaire.": [
    "will lose online access. Past transactions will be kept. An offline device may retain temporary access.",
    "du mënati dugg ak internet. Liggéey yi mu defoon dinañu leen denc. Bu amul internet, mën na des di dugg ab diir bu gàtt."
  ],
  "PIN du propriétaire": [
    "Owner PIN",
    "PIN bu boroom bitig bi"
  ],
  "Confirmer la suppression": [
    "Confirm removal",
    "Feddali dindi gi"
  ],
  "SAMA BUSINESS — Votre commerce, mieux organisé.": [
    "SAMA BUSINESS — Your shop, better organised.",
    "SAMA BUSINESS — Sa bitig, gën a tëral."
  ],
  "Navigation principale": [
    "Main navigation",
    "Tànnal fi ngay dem"
  ],
  "Essai gratuit Starter": [
    "Starter free trial",
    "Nattu Starter ci neen"
  ],
  "Actualiser les performances": [
    "Refresh performance",
    "Yeesal njureef yi"
  ],
  "Période des performances": [
    "Performance period",
    "Diiru liggéey bi"
  ],
  "Objectif de ventes mensuel": [
    "Monthly sales goal",
    "Jubluwaayu jaay ci weer wi"
  ],
  "Ex. 500 000": [
    "E.g. 500 000",
    "Misaal 500 000"
  ],
  "Analyse et prévisions": [
    "Analysis and forecasts",
    "Saytu ak xalaatu ëllëg"
  ],
  "Ex. : inventaire physique, perte, casse...": [
    "E.g. stock count, loss, damage…",
    "Misaal, limu stok, lu réer, lu dam…"
  ],
  "Ex. 12/2026": [
    "E.g. 12/2026",
    "Misaal 12/2026"
  ],
  "Aide et informations": [
    "Help and information",
    "Ndimbal ak xibaar"
  ],
  "Dépenses": [
    "Expenses",
    "Génne yi"
  ],
  "Produits": [
    "Products",
    "Yëf yi"
  ],
  "Caisse": [
    "Cash desk",
    "Kees bi"
  ],
  "Accueil": [
    "Home",
    "Dalal"
  ],
  "En attente": [
    "Pending",
    "Ci xaar"
  ],
  "Livré": [
    "Delivered",
    "Jot na"
  ],
  "Lu": [
    "Read",
    "Jàng na"
  ],
  "Relancer": [
    "Retry",
    "Jéemaat"
  ],
  "Numéro vérifié": [
    "Verified number",
    "Nimero bi wóor na"
  ],
  "Numéro à vérifier": [
    "Verify number",
    "Seetal nimero bi"
  ],
  "Envoi WhatsApp en attente d’activation. L’e-mail reste disponible.": [
    "WhatsApp is awaiting activation. Email is available.",
    "WhatsApp mi ngi xaar. Mën nga yónnee ci imeel."
  ],
  "Un code sera envoyé sur WhatsApp.": [
    "A code will be sent via WhatsApp.",
    "Dinañu la yónnee kóod ci WhatsApp."
  ],
  "Seul un numéro déjà confirmé sur votre compte peut être vérifié. Les codes WhatsApp sont indisponibles.": [
    "Only a number already confirmed on your account can be verified. WhatsApp codes are unavailable.",
    "Nimero bi nga feddali ci sa koont rekk lañu mën a seet. Kóodu WhatsApp amul léegi."
  ]
})){
  translations.en[source]=en;
  translations.wo[source]=wo;
}
Object.assign(translations.en,{"Recevez votre bilan par e-mail après la clôture de caisse.":"Receive your report by email after closing the register.","Consultez les envois par e-mail.":"View email delivery history."});
Object.assign(translations.wo,{"Recevez votre bilan par e-mail après la clôture de caisse.":"Jotal sa rapoor ci imeel bu nga tëjee kese bi.","Consultez les envois par e-mail.":"Xoolal imeel yi ñu yónnee."});
const originalText = new WeakMap();
const samaOriginalAttributeValues = new WeakMap();

let languageObserver = null;
let applyingLanguage = false;
let samaLanguageScheduled = false;
let samaLanguageSelect = null;
const samaLanguageObserverOptions = {childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:["placeholder","aria-label","title","data-sama-count","data-sama-i18n"]};
function samaScheduleLanguage(){
  if(samaLanguageScheduled)return;
  samaLanguageScheduled=true;
  const run=()=>{samaLanguageScheduled=false;if(samaLanguageSelect)applyLanguage(samaLanguageSelect.value||"fr");};
  if(typeof requestAnimationFrame==="function")requestAnimationFrame(run);else setTimeout(run,0);
}

/* Translate only explicitly marked UI templates, never arbitrary user text. */
const samaDynamicLabels = {
  "sync-purchases": {fr:"Achats et retours à synchroniser ({n})",en:"Purchases and returns to sync ({n})",wo:"Jënd ak delloo mbir yu war a synchroniser ({n})"},
  "quantity": {fr:"{n} unité(s)",en:"{n} unit(s)",wo:"{n} benn(y)"},
  "stock-remaining": {fr:"— {n} restant(s)",en:"— {n} remaining",wo:"— {n} des"},
  "returned-total": {fr:"Total retourné : {n} unité(s)",en:"Total returned: {n} unit(s)",wo:"Li ñu delloo: {n} benn(y)"}
};
function samaDynamicLabel(key, n, lang) {
  const template=samaDynamicLabels[key];
  if (!template || !/^[0-9]+(?:[.,][0-9]+)?$/.test(String(n))) return null;
  return (template[lang] || template.fr).replace("{n}",String(n));
}

function applyLanguage(code) {
  code=["fr","en","wo"].includes(code)?code:"fr";
  const dict = translations[code];
  if (applyingLanguage) return;

  applyingLanguage = true;
  languageObserver?.disconnect();

  try {
    if(document.documentElement.lang!==code)document.documentElement.lang=code;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;

    while ((node = walker.nextNode())) {
      if (node.parentElement?.closest("[data-sama-user-text], [data-sama-i18n], script, style, textarea, [contenteditable=true]")) continue;
      const raw = node.nodeValue;
      const trimmed = raw.trim();
      if (!trimmed) continue;

      let record = originalText.get(node);

      // Détecter aussi les textes mis à jour dans un nœud déjà existant.
      if (!record || trimmed !== record.rendered) {
        record = { source: trimmed, rendered: trimmed };
        originalText.set(node, record);
      }

      const messageNode = node.parentElement?.closest('[role="alert"], [role="status"], [id$="Message"], [id$="Status"]');
      const messageTranslation = messageNode ? samaMessageLabel(record.source,code) : record.source;
      const translated = (messageTranslation !== record.source ? messageTranslation : dict[record.source]) || (node.parentElement?.closest("#subscriptionInfo") ? translateSubscriptionStatus(record.source, code) : node.parentElement?.closest("#samaConnectionStatus") ? record.source.replace(/^(Hors connexion — travail local|Erreur de synchronisation|Synchronisation en cours|En ligne — synchronisation en attente|En ligne)/,m=>dict[m]||m).replace(/bloquée\(s\)/g,code==="en"?"blocked":code==="wo"?"yu tëj":"bloquée(s)") : record.source);

      if (translated !== trimmed) {
        const leading = raw.match(/^\s*/)?.[0] || "";
        const trailing = raw.match(/\s*$/)?.[0] || "";
        node.nodeValue = leading + translated + trailing;
      }

      record.rendered = translated;
    }

    document.querySelectorAll("[data-sama-i18n][data-sama-count]").forEach(element=>{
      const value=samaDynamicLabel(element.dataset.samaI18n,element.dataset.samaCount,code);
      if(value!==null && element.textContent!==value) element.textContent=value;
    });
    document.querySelectorAll("[placeholder], [aria-label], [title], [alt], input[type=button], input[type=submit], input[type=reset]").forEach((element) => {
      if(element.closest("[data-sama-user-text], [contenteditable=true]"))return;
      ["placeholder", "aria-label", "title", "alt", "value"].forEach((attribute) => {
        if (attribute === "value" && !(element instanceof HTMLInputElement && ["button", "submit", "reset"].includes(element.type))) return;
        if (!element.hasAttribute(attribute)) return;

        let saved = samaOriginalAttributeValues.get(element);
        if (!saved) {
          saved = {};
          samaOriginalAttributeValues.set(element, saved);
        }

        const current = element.getAttribute(attribute);

        if (!saved[attribute] || current !== saved[attribute].rendered) {
          saved[attribute] = { source: current, rendered: current };
        }

        const translated = dict[saved[attribute].source] || saved[attribute].source;

        if (translated !== current) {
          element.setAttribute(attribute, translated);
        }

        saved[attribute].rendered = translated;
      });
    });

  } catch (error) {
    console.error("Erreur de traduction :", error);
  } finally {
    applyingLanguage = false;
    if(languageObserver && document.body)languageObserver.observe(document.body,samaLanguageObserverOptions);
  }
}

function setupLanguage() {
  const language = $("language");

  if (!language || samaLanguageSelect===language) return;
  samaLanguageSelect=language;

  let saved = "fr";

  try {
    saved = localStorage.getItem("sama_language") || "fr";
  } catch (error) {
    console.warn("Lecture de la langue impossible :", error);
  }

  const validLanguage = ["fr","en","wo"].includes(saved) ? saved : "fr";

  language.value = validLanguage;

  applyLanguage(validLanguage);

  language.addEventListener("change", () => {
    const selected = ["fr","en","wo"].includes(language.value) ? language.value : "fr";

    try {
      localStorage.setItem("sama_language", selected);
    } catch (error) {
      console.warn("Enregistrement de la langue impossible :", error);
    }

    applyLanguage(selected);
  });

  if (languageObserver) {
    languageObserver.disconnect();
  }

  languageObserver = new MutationObserver(() => {if(!applyingLanguage)samaScheduleLanguage();});
  languageObserver.observe(document.body,samaLanguageObserverOptions);
}

/* ============================================================
   CAISSE ET RAPPORTS
   ============================================================ */

let cashRefreshSequence=0;
function cashDayLabel(day){return day.split("-").reverse().join("/")}
function showPendingCash(register){
 const previous=register?.status==="open"&&register.business_date<getDakarDateKey();
 const banner=$("pendingCashReport");
 if(banner){
  banner.hidden=!previous;
  banner.textContent=previous?offlineCopy("Caisse du "+cashDayLabel(register.business_date)+" encore ouverte · Rapport après clôture. Voir la caisse →",
    "Register still open · Close it for the daily report →","Kees bi ubbeeku na · Tëjal ko ngir am ràppoor bi →"):"";
  banner.onclick=()=>document.querySelector('[data-view="cash"]')?.click();
 }
}
window.addEventListener("sama:profile-changed",()=>{cashRefreshSequence++;showPendingCash(null);const panel=$("cashMovePanel");if(panel){panel.hidden=true;panel.dataset.register="";$("cashMoveHistory").replaceChildren();$("cashMoveMessage").textContent="";$("cashMoveForm").reset()}});
async function refreshCashInterface() {
  const request=++cashRefreshSequence;
  const features = window.SamaFeatures;

  if (!features?.refreshRegister) return;

  const status = $("cashStatus");
  const openForm = $("openCashForm");
  const closeForm = $("closeCashForm");
  const expected = $("expectedCash");
  const difference = $("cashDifference");

  const profile=window.SamaStaffSession?.getActiveProfile?.(), business=currentBusinessId;
  try {
    const register = await features.refreshRegister();
    if(request!==cashRefreshSequence||profile!==window.SamaStaffSession?.getActiveProfile?.() || business!==currentBusinessId)return;

    const panel=$("cashMovePanel");
    if(panel){
      const key=register?.status==="open"&&["owner","manager"].includes(profile?.role)?register.id:"";
      if(panel.dataset.register!==key){
        panel.open=false;
        $("cashMoveForm").reset();
        $("cashMoveMessage").textContent="";
      }
      panel.dataset.register=key;
      panel.hidden=!key;
      $("cashMoveHistory").replaceChildren(...(key?register.cash_movements||[]:[]).map(m=>{
        const row=document.createElement("p");
        row.textContent=(m.direction==="in"?"+ ":"− ")+formatMoney(m.amount)+" · "+m.reason;
        return row;
      }));
    }
    const previous=register?.status==="open"&&register.business_date<getDakarDateKey();
    window.SamaPulse?.cash(register);
    showPendingCash(register);
    if(closeForm){
      const key=register?.status==="open"?register.id:"";
      if(closeForm.dataset.register!==key&&$("countedAmount"))$("countedAmount").value="";
      closeForm.dataset.register=key;
      const submit=closeForm.querySelector("button[type=submit]");
      if(submit)submit.textContent=offlineCopy("Clôturer la caisse","Close register","Tëjal kees bi")+(previous?" · "+cashDayLabel(register.business_date):"");
    }
    window.SamaPilot?.cash(business,profile,register?.status || "none");
    if (!register) {
      if (status) {
        status.textContent =
          "Aucune caisse ouverte aujourd'hui.";
      }

      if (openForm) openForm.hidden = !canOperateRegister(window.SamaStaffSession?.getActiveProfile?.()?.role);
      if (closeForm) closeForm.hidden = true;

      if (expected) expected.textContent = "—";
      if (difference) difference.textContent = "—";

      return;
    }

    if (register.status === "open") {
      if (status) {
        status.textContent =
          previous ? "🟢 "+offlineCopy("Caisse ouverte depuis le ","Register open since ","Kees bi ubbeeku na li dale ")+cashDayLabel(register.business_date)+
          (register.session_sales_count==null?"":" · "+register.session_sales_count+offlineCopy(" vente(s)"," sale(s)", " njaay"))+" · "+
          offlineCopy("Fond initial ","Opening cash ","Xaalis bu njëkk ")+features.money(register.opening_amount)
          : "Caisse ouverte. Fond initial : "+features.money(register.opening_amount);
      }

      if(status && register.cash_purchases>0)status.textContent+=offlineCopy(" · Achats et règlements fournisseurs en espèces − "," · Cash purchases and supplier payments − "," · Njënd ak peyu furnisër ci xaalis − ")+features.money(register.cash_purchases);
      if (openForm) openForm.hidden = true;
      if (closeForm) closeForm.hidden = !canOperateRegister(window.SamaStaffSession?.getActiveProfile?.()?.role);

      if (expected) {
        expected.textContent =
          register.expected_amount == null ? "—" : features.money(register.expected_amount);
      }

      if (difference) {
        difference.textContent = register.credit_collected?offlineCopy("Crédits encaissés en espèces · ","Credit repayments in cash · ","Bor yi ñu fey · ")+features.money(register.credit_collected):"En attente de clôture";
      }

    } else {
      if (status) {
        status.textContent =
          "Caisse clôturée pour aujourd'hui.";
      }

      if (openForm) openForm.hidden = true;
      if (closeForm) closeForm.hidden = true;

      if (expected) {
        expected.textContent =
          register.expected_amount == null ? "—" : features.money(register.expected_amount);
      }

      if (difference) {
        difference.textContent =
          features.money(register.difference);
      }
    }

  } catch (error) {
    if(request!==cashRefreshSequence||profile!==window.SamaStaffSession?.getActiveProfile?.() || business!==currentBusinessId)return;
    if($("cashMovePanel"))$("cashMovePanel").hidden=true;
    window.SamaPulse?.cash(null);
    window.SamaPilot?.cash(business,profile,"unknown");
    if(expected)expected.textContent="—";
    if(difference)difference.textContent="—";
    if(openForm)openForm.hidden=true;
    if(closeForm)closeForm.hidden=true;
    console.error(
      "Erreur d'actualisation de la caisse :",
      error
    );

    if (status) status.textContent = error.message;
  }
}

function cashClosingPrompt(register,counted,money){
  const gap=counted-register.expected_amount;
  if(gap===0&&register.business_date===getDakarDateKey())return "";
  return [
    offlineCopy("Caisse du ","Register for ","Kees bu ")+cashDayLabel(register.business_date),
    offlineCopy("Espèces attendues","Expected cash","Xaalis bi ñu séentu")+" · "+money(register.expected_amount),
    offlineCopy("Espèces comptées","Counted cash","Xaalis bi ñu lim")+" · "+money(counted),
    offlineCopy("Écart","Difference","Wuute gi")+" · "+(gap>0?"+":"")+money(gap),
    offlineCopy("Confirmer la clôture ?","Confirm closing?","Danga bëgg tëj kees bi ?")
  ].join("\n");
}

function setupCashAndReports() {
  const features = window.SamaFeatures;

  if (!features) {
    console.error(
      "Le module SamaFeatures n'est pas chargé."
    );
    return;
  }

  function updateCashReasons(){
    const reasons=$("cashMoveType").value==="in"?["Apport du propriétaire","Retour de monnaie","Retrait à la banque"]:["Dépôt bancaire","Retrait du propriétaire","Remise au responsable"];
    const dict=translations[$("language")?.value]||{};
    $("cashReasons")?.replaceChildren(...reasons.map(key=>new Option(dict[key]||key,dict[key]||key)));
  }
  $("language")?.addEventListener("change",updateCashReasons);
  $("cashMoveType")?.addEventListener("change",()=>{
    $("cashMoveReason").value="";
    updateCashReasons();
  });
  $("cashMoveForm")?.addEventListener("submit",guardRegisterAction(async()=>{
    const business=currentBusinessId,profile=window.SamaStaffSession.getActiveProfile();
    const same=()=>business===currentBusinessId&&profile===window.SamaStaffSession.getActiveProfile();
    if(!["owner","manager"].includes(profile.role)||!subscriptionAllowsNewWrites(currentSubscription))throw Error("Accès non autorisé.");
    const shown=$("cashMovePanel").dataset.register;
    const direction=$("cashMoveType").value,amount=Number($("cashMoveAmount").value),reason=$("cashMoveReason").value.trim();
    if(!reason||reason.length>200||!["in","out"].includes(direction)||!Number.isSafeInteger(amount)||amount<1)throw Error("Vérifiez le montant et le motif.");
    const r=await window.SamaFeatures.refreshRegister();
    if(!same()||!shown||r?.status!=="open"||shown!==r.id||!Number.isSafeInteger(r.expected_amount))throw Error("Actualisez la caisse.");
    const after=r.expected_amount+(direction==="in"?amount:-amount);
    if(after<0||!Number.isSafeInteger(after))throw Error("Vérifiez le montant et les espèces disponibles.");
    if(!confirm((direction==="in"?"Entrée":"Sortie")+" · "+formatMoney(amount)+"\n"+reason+"\nEspèces attendues après mouvement · "+formatMoney(after)))return;
    const id=uuid(),now=new Date().toISOString();
    const op={id,business_id:business,entity:"cash",business_date:r.business_date,operator_id:profile.id,operator_role:profile.role,
      action:"cash_move",payload:{id,register_id:r.id,direction,amount,reason,occurred_at:now},status:"pending",attempts:0,createdAt:now,updatedAt:now};
    await recoveryTransaction([],tx=>savePending(tx,op));
    if(!same())return;
    $("cashMoveForm").reset();
    setMessage("cashMoveMessage","Mouvement enregistré sur cet appareil. Synchronisation en attente.");
    if(window.samaOnline?.()??navigator.onLine)await syncPendingOperations();
    if(!same())return;
    const pending=await getLocalRecord("sync_queue",id);
    if(!same())return;
    await refreshCashInterface();
    if(same()&&$("cashMovePanel").dataset.register===shown)
      setMessage("cashMoveMessage",pending?.status==="blocked"?"Mouvement refusé. Vérifiez la synchronisation.":pending?"En attente de synchronisation.":"Mouvement synchronisé.",pending?.status==="blocked");
  },"cashMoveMessage"));

  /* OUVERTURE DE CAISSE */

  $("openCashForm")?.addEventListener("submit", guardRegisterAction(async (event) => {
    event.preventDefault();

    const role = window.SamaStaffSession?.getActiveProfile?.()?.role;
    if (!["owner", "manager", "cashier"].includes(role)) {
      const message = $("cashMessage");
      if (message) message.textContent = "Le consultant ne peut pas ouvrir la caisse.";
      return;
    }

    const button = event.submitter;
    const message = $("cashMessage");

    try {
      if (button) button.disabled = true;

      await features.openRegister(
        $("openingAmount")?.value
      );

      if ($("openingAmount")) {
        $("openingAmount").value = "";
      }

      if (message) {
        message.textContent =
          "Caisse ouverte avec succès.";
      }

      await refreshCashInterface();

    } catch (error) {
      if (message) {
        message.textContent =
          error.message || "Impossible d'ouvrir la caisse.";
      }

    } finally {
      if (button) button.disabled = false;
    }
  },"cashMessage"));

  /* FERMETURE DE CAISSE ET RAPPORT */

  $("closeCashForm")?.addEventListener("submit", guardRegisterAction(async (event) => {
    event.preventDefault();

    const role = window.SamaStaffSession?.getActiveProfile?.()?.role;
    if (!["owner", "manager", "cashier"].includes(role)) {
      const message = $("cashMessage");
      if (message) message.textContent = "Le consultant ne peut pas clôturer la caisse.";
      return;
    }

    const button = event.submitter;
    const message = $("cashMessage");

    try {
      if (button) button.disabled = true;

      const shown=$("closeCashForm").dataset.register;
      const closingBusiness=currentBusinessId, closer=window.SamaStaffSession.getActiveProfile();
      const register = await features.refreshRegister();
      if(closingBusiness!==currentBusinessId||closer!==window.SamaStaffSession.getActiveProfile())return;
      if(!shown||shown!==register?.id||shown!==$("closeCashForm").dataset.register){
        await refreshCashInterface();
        throw Error("La caisse a changé. Vérifiez la date avant de clôturer.");
      }
      if (!register || register.status !== "open") {
        throw new Error(
          "Aucune caisse ouverte à clôturer."
        );
      }

      const counted=$("countedAmount")?.value?.trim();
      if(!counted||!Number.isSafeInteger(Number(counted))||Number(counted)<0)
        throw Error(offlineCopy("Vérifiez les espèces comptées.","Check the cash count.","Seetal xaalis bi nga lim."));
      if(!Number.isSafeInteger(register.expected_amount))
        throw Error(offlineCopy("Actualisez la caisse avant de clôturer.","Refresh before closing.","Yeesalal kees bi bala ngay tëj."));
      const promptText=cashClosingPrompt(register,Number(counted),features.money);
      if(promptText&&!confirm(promptText))return;
      const reportResult=await features.closeRegister(register.id,Number(counted));
      if(closingBusiness!==currentBusinessId||closer!==window.SamaStaffSession.getActiveProfile())return;

      if ($("countedAmount")) {
        $("countedAmount").value = "";
      }

      const report = Array.isArray(reportResult)
        ? reportResult[0]
        : reportResult?.report ||
          reportResult?.data ||
          reportResult;

      if(report?.local_pending) {
        setMessage("cashMessage","Caisse clôturée localement. Rapport définitif et envoi après synchronisation.");
        await refreshCashInterface();
        await refreshConnectionStatus();
        return;
      }
      const reportId =
        report?.id ||
        report?.report_id ||
        report?.daily_report_id;

      if ($("expectedCash")) {
        $("expectedCash").textContent =
          features.money(
            report?.cash_expected ??
            report?.expected_amount ??
            0
          );
      }

      if ($("cashDifference")) {
        $("cashDifference").textContent =
          features.money(
            report?.cash_difference ??
            report?.difference ??
            0
          );
      }

      if (message) {
        message.textContent =
          "Caisse clôturée. Rapport journalier enregistré.";
      }

      try {
        await refreshCashInterface();
        if (features.loadReports && canCurrentProfileViewReports()) await features.loadReports();
      } catch(refreshError) {console.warn("Actualisation après clôture différée",refreshError);}
      if (closingBusiness!==currentBusinessId || closer!==window.SamaStaffSession.getActiveProfile()) return;

      if (!reportId) {
        if (message) {
          message.textContent =
            "Caisse clôturée et rapport enregistré, mais son identifiant est introuvable. Envoi automatique impossible.";
        }

        return;
      }

      /*
       * Envoi automatique du rapport.
       * La fonction Edge vérifie elle-même les droits
       * et les paramètres de transmission.
       */

      try {
        const { data, error } =
          await invokeReportOnce(supabaseClient,
            "send-cash-report",
            {
              headers: {
                "x-sama-session":
                  window.SamaStaffSession?.getSessionToken?.() || ""
              },
              body: {
                report_id: reportId
              }
            }
          );

        if (error) throw error;

        if(closingBusiness!==currentBusinessId||closer!==window.SamaStaffSession.getActiveProfile())return;
        const state=reportDeliveryState(data);
        if(state==="failed"||state==="unknown")throw Error(reportDeliveryMessage(state));
        if(message)message.textContent=offlineCopy("Caisse clôturée. Rapport enregistré. ","Register closed. Report saved. ","Tëj nañu kees bi. Denc nañu rapoor bi. ")+reportDeliveryMessage(state);
      } catch (emailError) {
        console.error(
          "Erreur d'envoi automatique du rapport :",
          emailError
        );

        let queued=false;
        if(!isPermanentSyncFailure(emailError)){
          try {queued=await postponeReport(deferredReport(closingBusiness,closer,"report_delivery",reportId),emailError,true);}
          catch(queueError){console.warn("Envoi différé indisponible",queueError);}
        }
        if(closingBusiness!==currentBusinessId||closer!==window.SamaStaffSession.getActiveProfile())return;
        if(message) message.textContent=queued ?
          "Caisse clôturée. Rapport enregistré, nouvel essai automatique en attente." :
          "Caisse clôturée. Rapport enregistré, envoi non confirmé. Vérifie les rapports.";

      } finally {
        if (closingBusiness===currentBusinessId && closer===window.SamaStaffSession.getActiveProfile() && features.loadReports && canCurrentProfileViewReports()) {
          try {
            await features.loadReports();
          } catch (refreshError) {
            console.error(
              "Actualisation des rapports impossible :",
              refreshError
            );
          }
        }
      }

    } catch (error) {
      console.error("Clôture de caisse :", error);

      if (message) {
        message.textContent =
          error.message ||
          "Une erreur est survenue lors de la clôture.";
      }

    } finally {
      if (button) button.disabled = false;
    }
  },"cashMessage"));
}

/* ============================================================
   MOT DE PASSE OUBLIÉ ET RÉINITIALISATION
   ============================================================ */

function showForgotPassword() {
  showAuth("forgotPasswordForm");
  $("forgotEmail").value = $("loginEmail").value.includes("@") ? $("loginEmail").value.trim() : "";
  $("forgotEmail").focus();
}

function showResetPassword() {
  showAuth("resetPasswordForm");
}

async function sendPasswordReset(event) {
  event.preventDefault();

  const email = $("forgotEmail")?.value.trim();
  const message = $("forgotPasswordMessage");
  const button = $("forgotPasswordSubmit").querySelector('button[type="submit"]');

  if (!email) {
    setMessage(
      "forgotPasswordMessage",
      "Entre ton adresse email.",
      true
    );
    return;
  }

  if (message) message.textContent = "";
  if (button) button.disabled = true;

  try {
    const { error } =
      await supabaseClient.auth.resetPasswordForEmail(email, {
        redirectTo:
          window.location.origin + window.location.pathname
      });

    if (error) throw error;

    if (message) {
      message.textContent =
        "Lien envoyé si cette adresse correspond à un compte. Vérifie tes e-mails et tes courriers indésirables.";
    }

  } catch (error) {
    if (message) {
      message.textContent =
        error.message || "Impossible d'envoyer le lien.";
    }

  } finally {
    if (button) button.disabled = false;
  }
}

async function saveNewPassword(event) {
  event.preventDefault();

  const password = $("newPassword")?.value || "";
  const confirmation =
    $("confirmNewPassword")?.value || "";

  const message = $("resetPasswordMessage");
  const button = $("resetPasswordSubmit").querySelector('button[type="submit"]');

  if (message) message.textContent = "";

  if (password.length < 8) {
    if (message) {
      message.textContent =
        "Le mot de passe doit contenir au moins 8 caractères.";
    }
    return;
  }

  if (password !== confirmation) {
    if (message) {
      message.textContent =
        "Les deux mots de passe ne correspondent pas.";
    }
    return;
  }

  if (button) button.disabled = true;

  try {
    const { error } = await supabaseClient.auth.updateUser({
      password
    });

    if (error) throw error;

    passwordRecoveryMode = false;
    $("resetPasswordSubmit").reset();
    const result = await supabaseClient.auth.signOut({scope:"local"});
    if (result.error) {
      message.textContent = "Mot de passe modifié. Déconnexion impossible, vérifie ta connexion.";
      return;
    }
    showAuth();
    setMessage(
      "loginMessage",
      "Mot de passe modifié avec succès. Tu peux maintenant te connecter."
    );

  } catch (error) {
    if (message) {
      message.textContent =
        error.message ||
        "Impossible de modifier le mot de passe.";
    }

  } finally {
    if (button) button.disabled = false;
  }
}


/* ============================================================
   FRAGMENT 31 — CHOIX DU PROFIL
   ============================================================ */

async function showProfileSelection(forceOnline=false) {
  void checkRemoteDevice();
  drawOutletPicker();
  const hint=$("pendingSellerHint");
  if(hint){
    hint.hidden=true;
    const shop=currentBusinessId;
    all("sync_queue").then(rows=>{
      if(!shop||shop!==currentBusinessId)return;
      const next=rows.filter(o=>o.business_id===shop && ["sale","return","purchase","credit","product","expense","cash"].includes(o.entity) && o.status!=="blocked")
        .sort((a,b)=>new Date(a.createdAt)-new Date(b.createdAt))[0];
      if(!next?.operator_id)return;
      hint.textContent=offlineCopy("Opérations en attente · Reconnectez le profil d’origine.","Pending operations · Reopen the original profile.","Duggalaat ci profil bi.");
      hint.hidden=false;
    }).catch(()=>{});
  }
  const sections = [
    "loginSection",
    "signupSection",
    "waAccountSection",
    "forgotPasswordForm",
    "resetPasswordForm",
    "profilePinSection"
  ];
  sections.forEach(id => $(id)?.classList.add("hidden"));
  $("profileSelectionSection")?.classList.remove("hidden");

  const authScreen = $("authScreen");
  if (authScreen) {
    authScreen.hidden = false;
    authScreen.style.removeProperty("display");
    authScreen.setAttribute("aria-hidden", "false");
    authScreen.classList.remove("hidden");
  }

  const appShell = $("appShell");
  if (appShell) {
    appShell.hidden = true;
    appShell.setAttribute("aria-hidden", "true");
    appShell.classList.add("hidden");
  }

  const list = $("staffProfilesList");
  if (list) list.innerHTML = "";
  const retry=$("retryProfileNetwork");
  if(retry){
    retry.hidden=true;
    retry.textContent=offlineCopy("↻ Réessayer en ligne","↻ Retry online","↻ Jéemaat ak internet");
    retry.onclick=async()=>{
      if(!navigator.onLine){setMessage("profileSelectionMessage",offlineCopy("Active le Wi-Fi ou les données mobiles.","Enable Wi-Fi or mobile data.","Taalal Wi-Fi walla internet."),true);return}
      retry.disabled=true;
      try{await showProfileSelection(true)}finally{retry.disabled=false}
    };
  }

  const ownerButton = $("ownerProfileButton");
  if (ownerButton) {
    ownerButton.onclick = () => {
      if (!currentUser?.id) {
        showAuth();
        setMessage(
          "loginMessage",
          "Ta session a expiré. Connecte-toi à nouveau pour continuer.",
          true
        );
        return;
      }
      openSelectedProfile({
        id: currentUser.id,
        full_name: "Propriétaire",
        role: "owner"
      });
    };
  }

  const renderProfiles = profiles => {
    if (!list) return;
    const starterPlan = isStarterSubscription();
    const activeProfiles = profiles.filter(profile =>
      profile.is_active !== false &&
      profile.business_id === currentBusinessId &&
      ["manager", "cashier", "viewer"].includes(profile.role) &&
      (!starterPlan || profile.role === "manager")
    );

    if (activeProfiles.length === 0) {
      list.textContent = "Aucun autre profil enregistré.";
      return;
    }

    activeProfiles.forEach(profile => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "profile-choice";
      button.dataset.profileId = profile.id;

      const labels = {
        manager: "Manager",
        cashier: "Caissier",
        viewer: "Consultation"
      };
      const descriptions = {
        manager: "Supervision et gestion des opérations",
        cashier: "Ventes et gestion de la caisse",
        viewer: "Consultation des informations et rapports"
      };
      const icons = { manager: "▦", cashier: "▤", viewer: "◉" };

      const icon = document.createElement("span");
      icon.className = "profile-choice-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = icons[profile.role] || "•";

      const copy = document.createElement("span");
      copy.className = "profile-choice-copy";
      const name = document.createElement("strong");
      name.textContent = profile.full_name || labels[profile.role];
      const description = document.createElement("small");
      description.textContent = labels[profile.role] + " · " + descriptions[profile.role];
      copy.append(name, description);

      const arrow = document.createElement("span");
      arrow.className = "profile-choice-arrow";
      arrow.setAttribute("aria-hidden", "true");
      arrow.textContent = "›";

      button.append(icon, copy, arrow);
      button.setAttribute("aria-label", labels[profile.role] + " : " + (profile.full_name || ""));
      button.onclick = () => openSelectedProfile(profile);
      list.appendChild(button);
    });
  };

  try {
    if (!samaOnline()&&forceOnline!==true) throw new Error("Hors connexion");
    if (!window.SamaStaff?.listStaff) {
      throw new Error("Module des profils indisponible.");
    }

    const response = await window.SamaStaff.listStaff();
    if(navigator.onLine)recordReachability(true);
    const profiles = Array.isArray(response)
      ? response
      : response?.staff || response?.data?.staff || [];

    await saveCachedStaffProfiles(profiles);
    renderProfiles(profiles);
    setMessage("profileSelectionMessage", "");
  } catch (error) {
    if(retry)retry.hidden=false;
    console.warn("Profils distants indisponibles, lecture du cache local :", error);
    const cachedProfiles = await getCachedStaffProfiles();
    renderProfiles(cachedProfiles);
    setMessage(
      "profileSelectionMessage",
      cachedProfiles.length
        ? "Choisis un espace déjà autorisé sur cet appareil."
        : "Aucun profil collaborateur mémorisé sur cet appareil. Connecte-toi à Internet pour actualiser la liste.",
      !cachedProfiles.length
    );
  }
}

/* Préparer l'écran d'authentification du profil */

// Temporary Starter policy; keep stored PINs for future reactivation.
async function openSelectedProfile(profile) {
  if(window.directOpening)return;
  window.samaSelectedProfile = profile;
  if(profile.role!=="owner" && profile.without_pin===true){
    if(!navigator.onLine)return setMessage("profileSelectionMessage","Internet requis pour ouvrir cet espace sans PIN.",true);
    window.directOpening=true;
    try {await authenticateSelectedProfile({preventDefault(){}},true)}
    finally {window.directOpening=false}
    if(!$("profileSelectionSection")?.classList.contains("hidden"))
      setMessage("profileSelectionMessage",$("profilePinMessage")?.textContent || "Actualise les profils.",true);
    return;
  }
  $("profileSelectionSection")?.classList.add("hidden");
  $("profilePinSection")?.classList.remove("hidden");

  const extendedBox=$("longOfflineBox");
  if(extendedBox){
    $("longOffline").onchange=()=>{
      if($("longOffline").checked&&navigator.storage?.persist)navigator.storage.persist().catch(()=>{});
    };
    $("longOffline").checked=false;
    const now=Date.now(),sub=currentSubscription;
    const promo=sub?.promo_plan&&Date.parse(sub.promo_started_at)<=now&&now<Date.parse(sub.promo_ends_at);
    extendedBox.hidden=profile.role!=="owner"||!navigator.onLine||sub?.status!=="active"||!!promo||
      !(Date.parse(sub?.current_period_end)>now+7*86400000);
    $("longOfflineTitle").textContent=offlineCopy("Hors ligne jusqu’à 30 jours","Offline for up to 30 days","Liggéey te amul internet ba 30 fan");
    $("longOfflineHelp").textContent=offlineCopy(
      "Appareil personnel uniquement. Limité à la fin de l’abonnement. Sans cette option, 7 jours maximum. Un blocage à distance nécessite une reconnexion.",
      "Personal device only. Access ends with the subscription. Default maximum is 7 days. Remote blocking requires reconnection.",
      "Ci sa telefon rekk, ba sa abonmaa jeex. Su ko tànnul, 7 fan. Fàww internet dellusi ngir tëj jumtukaay bi.");
  }
  const firstPin = profile.role==="owner" && !!currentBusinessId &&
    window.samaNewOwnerBusiness===currentBusinessId && currentUser?.id===profile.id;
  window.samaOwnerPinSetupPending=firstPin;
  const confirmPin=$("profilePinConfirm");
  confirmPin.value="";
  confirmPin.required=firstPin;
  confirmPin.classList.toggle("hidden",!firstPin);
  $("profilePinConfirmLabel").classList.toggle("hidden",!firstPin);
  const title = $("profilePinTitle");
  const description = $("profilePinDescription");
  const pinInput = $("profilePinInput");

  if (title) {
    title.textContent = profile.role === "owner"
      ? "Espace propriétaire"
      : profile.full_name;
  }

  if (description) {
    description.textContent = !navigator.onLine ? "Hors connexion · Saisis le PIN déjà validé sur cet appareil." : firstPin ? "Choisis un PIN à 4 chiffres et confirme-le. Garde-le secret." : profile.role==="owner"
      ? "Première connexion ? Choisis un PIN à 4 chiffres. Sinon, saisis ton PIN habituel."
      : "Entrez votre code PIN pour accéder à votre espace.";
  }

  if (pinInput) {
    pinInput.value = "";
    pinInput.required = true;
  }

  $("profilePinMessage")?.replaceChildren();

  $("profilePinInput")?.classList.remove("hidden");
  pinInput?.focus();
}


/* ============================================================
   FRAGMENT 32 — AUTHENTIFICATION DES PROFILS
   ============================================================ */

async function getProfileAuthErrorCode(error) {
  try {
    if (error?.context?.clone) {
      const response = await error.context.clone().json();
      return response?.error || "";
    }
  } catch (_) {}

  return error?.message || "";
}

// A failed background probe is not an authentication decision.
// A server refusal, including an invalid PIN, must never unlock a cached profile.
async function enterProfile(session,profile,pin){
  if(!navigator.onLine)return session.unlock(profile,pin);
  try{
    if(profile.role==="owner")await session.loginOwner(pin);
    else await session.loginStaff(profile.id,pin);
  }catch(error){
    if(error.status||!error.transportFailure||window.samaSelectedProfile!==profile)throw error;
    recordReachability(false);
    try{return await session.unlock(profile,pin)}
    catch(localError){
      if(localError.message?.startsWith("Ouvre une fois cet espace"))
        throw Error(offlineCopy("Serveur injoignable. Réessaie avec Internet pour activer cet espace sur cet appareil.","Server unreachable. Retry online to activate this profile.","Jokkoo bi amul. Jéemaatal ak internet."));
      throw localError;
    }
  }
}

async function authenticateSelectedProfile(event, direct=false) {
  event.preventDefault();

  const profile = window.samaSelectedProfile;

  if (!profile || (isStarterSubscription() && !["owner","manager"].includes(profile.role))) {
    setMessage("profilePinMessage", "Sélectionne d'abord un profil.", true);
    return;
  }

  const pin = $("profilePinInput")?.value || "";
  const confirmation = $("profilePinConfirm")?.value || "";
  const button = $("profilePinForm")?.querySelector('button[type="submit"]');

  if (button) button.disabled = true;

  try {
    const session = window.SamaStaffSession;
    const staff = window.SamaStaff;

    if (!session || !staff) {
      throw new Error("Module de sécurité indisponible.");
    }

    {
      if (direct && (profile.role==="owner" || profile.without_pin!==true || !navigator.onLine)) throw Error("Accès sans PIN indisponible.");
      if (!direct && !/^\d{4}$/.test(pin)) {
        throw new Error("Entre un PIN de 4 chiffres.");
      }

      if(profile!==window.samaSelectedProfile)throw Error("Sélectionne à nouveau ton profil.");
      if (!navigator.onLine) {
        await session.unlock(profile,pin);
      } else if (profile.role === "owner") {
        if (window.samaOwnerPinSetupPending) {
          if (!/^\d{4}$/.test(confirmation) || confirmation !== pin) {
            throw new Error("Les deux codes PIN ne correspondent pas.");
          }

          window.samaNewOwnerBusiness=null;
          await staff.setOwnerPin(pin);
          window.samaOwnerPinSetupPending = false;
          $("profilePinConfirm").value="";
          $("profilePinConfirm").required=false;
          $("profilePinConfirm").classList.add("hidden");
          $("profilePinConfirmLabel").classList.add("hidden");
          await session.loginOwner(pin);

        } else {
          try {
            await enterProfile(session,profile,pin);

          } catch (error) {
            const code = await getProfileAuthErrorCode(error);

            if (code !== "PIN_NOT_CONFIGURED") {
              throw error;
            }

            window.samaOwnerPinSetupPending = true;

            $("profilePinConfirm")?.classList.remove("hidden");
            $("profilePinConfirmLabel")?.classList.remove("hidden");
            $("profilePinConfirm").required=true;
            $("profilePinConfirm")?.focus();

            setMessage(
              "profilePinMessage",
              "Aucun PIN propriétaire n'existe encore. Confirme le PIN choisi pour le créer."
            );

            if (button) button.disabled = false;
            return;
          }
        }

      } else if(direct){
        await session.loginStaff(profile.id,null,true);
      } else {
        await enterProfile(session,profile,pin);
      }
    }

    const activeProfile = session.getActiveProfile();

    if (
      (isStarterSubscription() && !["owner","manager"].includes(profile.role)) || ((window.samaOnline?.()??navigator.onLine) && !session.getSessionToken()) ||
      !activeProfile || activeProfile.id!==profile.id ||
      activeProfile.role !== profile.role
    ) {
      throw new Error("La session du profil n'a pas pu être ouverte.");
    }

    window.samaOwnerPinSetupPending = false;
    $("profilePinInput").value="";
    $("profilePinConfirm").value="";
    void showOfflineReadiness(session);
    await startApplication();

  } catch (error) {
    console.error("Authentification du profil :", error);

    $("profilePinInput").value="";
    const offlineMessage = error.message || "Authentification impossible.";
    setMessage("profilePinMessage", offlineMessage, true);

  } finally {
    if (button) button.disabled = false;
  }
}

/* ============================================================
   INITIALISATION
   ============================================================ */

async function init() {
  try {
    /*
     * Initialiser Supabase ici plutôt qu'au chargement global
     * pour éviter une erreur bloquante si le CDN tarde à charger.
     */

    if (!window.supabase?.createClient) {
      throw new Error(
        "La bibliothèque Supabase n'a pas été chargée. Vérifie ta connexion internet."
      );
    }

    const linkParams = [location.search.slice(1),location.hash.slice(1)].map(p=>new URLSearchParams(p));
    const recoveryToken = linkParams.find(p=>p.get("type")==="recovery")?.get("access_token");
    const invalidLink = linkParams.some(p=>p.has("error") || p.has("error_code"));
    supabaseClient = window.supabase.createClient(
      SUPABASE_URL,
      SUPABASE_KEY
    );

    setupNavigation();
    setupQuickShop();
    setupLanguage();
    setupCashAndReports();
    setupReportSettings();
    setupSettingsNavigation();
    setupTeamSettings();
    setupSecuritySettings();
    $("businessSettingsForm")?.addEventListener("submit", saveBusinessSettings);

    $("activeProfileButton")?.addEventListener("click", toggleActiveProfilePanel);
    document.addEventListener("click", (event) => {
      const wrap = document.querySelector(".active-profile-wrap");
      if (wrap && !wrap.contains(event.target)) {
        $("activeProfilePanel")?.classList.add("hidden");
        $("activeProfileButton")?.setAttribute("aria-expanded", "false");
      }
    });
    window.addEventListener("sama:profile-changed", () => {
      $("syncRecovery")?.close();
      if(rdOwner&&!rdValid())rdClear();
      if(currentBusinessId&&window.SamaStaffSession?.getActiveProfile?.())restorePending(currentBusinessId,true).then(refreshConnectionStatus).catch(()=>{});
      renderActiveProfile();
      updateProfileAccessUI();
    });
    renderActiveProfile();

    $("signupForm")?.addEventListener("submit", signup);
    $("loginForm")?.addEventListener("submit", login);
    setupWaAccount();

    $("forgotPasswordButton")?.addEventListener(
      "click",
      showForgotPassword
    );

    $("forgotPasswordSubmit")?.addEventListener(
      "submit",
      sendPasswordReset
    );

    $("resetPasswordSubmit")?.addEventListener(
      "submit",
      saveNewPassword
    );

     
/* ============================================================
   FRAGMENT 33 — RACCORDEMENT DES ÉCRANS PROFILS
   ============================================================ */

$("profilePinForm")?.addEventListener(
  "submit",
  authenticateSelectedProfile
);

$("backToProfiles")?.addEventListener("click", () => {
  window.samaSelectedProfile = null;
  window.samaOwnerPinSetupPending = false;

  $("profilePinSection")?.classList.add("hidden");
  $("profileSelectionSection")?.classList.remove("hidden");

  $("profilePinInput")?.classList.remove("hidden");
  $("profilePinConfirm")?.classList.add("hidden");
  $("profilePinConfirmLabel")?.classList.add("hidden");

  if ($("profilePinInput")) $("profilePinInput").value = "";
  if ($("profilePinConfirm")) $("profilePinConfirm").value = "";
});

$("backToLoginFromProfiles")?.addEventListener("click", async () => {
  try {
    if (window.SamaStaffSession) {
      window.SamaStaffSession.logoutProfile();
    }

    if (supabaseClient) {
      // Déconnexion locale : fonctionne hors réseau et ne déconnecte pas les autres appareils.
      if(!(window.samaOnline?.()??navigator.onLine)){
        localStorage.removeItem("sb-"+new URL(SUPABASE_URL).hostname.split(".")[0]+"-auth-token");
        location.replace(location.pathname);
        return;
      }
      const { error } = await supabaseClient.auth.signOut({ scope: "local" });
      if (error) throw error;
    }

    currentUser = null;
    currentBusinessId = null;
    currentBusinessName = "";
    currentSubscription = null;
    isBusinessOwner = false;
    window.samaSelectedProfile = null;
    window.samaOwnerPinSetupPending = false;

    showAuth();
  } catch (error) {
    console.error("Déconnexion du compte :", error);
    setMessage(
      "profileSelectionMessage",
      error.message || "Impossible de déconnecter le compte.",
      true
    );
  }
});

    for (const id of ["backToLogin","authSwitchBack"]) {
      $(id)?.addEventListener("click", () => {
        showAuth();
        $("loginEmail")?.focus();
      });
    }

    $("authSwitch")?.addEventListener(
      "click",
      switchAuthMode
    );

    $("logoutButton")?.addEventListener("click", logout);

    setupProductSteps($("productForm"));
    $("productForm")?.addEventListener(
      "submit",
      addProduct
    );

    $("productsList")?.addEventListener("click", (event) => {
      const editId = event.target
        .closest("[data-edit-product]")
        ?.dataset.editProduct;

      const deleteId = event.target
        .closest("[data-delete-product]")
        ?.dataset.deleteProduct;

      if (editId) editProduct(editId);
      if (deleteId) deleteProduct(deleteId);
    });

    $("saleForm")?.addEventListener(
      "submit",
      guardRegisterAction(addSale,"saleMessage",true)
    );

    $("saleProductSearch")?.addEventListener(
      "input",
      async (event) => {
        if ($("saleProduct")) {
          $("saleProduct").value = "";
        }

        await renderSaleProductResults(event.target.value);
      }
    );

    $("saleProductResults")?.addEventListener(
      "click",
      async (event) => {
        const button = event.target.closest(
          "[data-sale-product-id]"
        );

        if (!button) return;

        const productId = button.dataset.saleProductId;
        const products = await all("products");

        const product = products.find(
          (item) => item.id === productId
        );

        if (!product || Number(product.stock) <= 0) return;

        if ($("saleProduct")) {
          $("saleProduct").value = product.id;
        }

        if ($("saleProductSearch")) {
          $("saleProductSearch").value = product.name;
        }

        $("saleProductResults").innerHTML = `
          <div class="record">
            <strong data-sama-user-text>${escapeHTML(product.name)}</strong>
            <span>${formatMoney(product.price)}</span>
            <small class="muted">
              Stock disponible : ${escapeHTML(product.stock)}
            </small>
          </div>
        `;
      }
    );

    $("expenseForm")?.addEventListener(
      "submit",
      guardRegisterAction(addExpense,"expenseMessage")
    );

    $("refresh")?.addEventListener(
      "click",
      render
    );

    $("legacyRecoveryBackup")?.addEventListener("click", async () => {
      try {
        await downloadLegacyLocalBackup();
      } catch (error) {
        if ($("legacyRecoveryMessage")) {
          $("legacyRecoveryMessage").textContent = error.message;
        }
      }
    });

    $("legacyRecoveryApply")?.addEventListener("click", async () => {
      const button = $("legacyRecoveryApply");
      if (button) button.disabled = true;
      try {
        await recoverLegacyLocalData();
      } catch (error) {
        if ($("legacyRecoveryMessage")) {
          $("legacyRecoveryMessage").textContent = error.message;
        }
      } finally {
        await refreshLegacyRecoveryPanel();
      }
    });

    /*
     * Écoute des événements d'authentification.
     */

    supabaseClient.auth.onAuthStateChange(
      (event, session) => {
        if(session?.user)globalThis.SamaAcquisition1245?.clear();
        if (event === "PASSWORD_RECOVERY") {
          passwordRecoveryMode = true;
          showResetPassword();
        }

        if (event === "SIGNED_OUT") {
          window.SamaStaffSession?.logoutProfile();
          passwordRecoveryMode = false;
          currentUser = null;
          currentBusinessId = null;
          currentBusinessName = "";
          currentSubscription = null;
          isBusinessOwner = false;

          showAuth();
        }
      }
    );

    await openDB();

    if(!invalidLink && !recoveryToken && !passwordRecoveryMode && (storedAccount()||!navigator.onLine) &&
       !linkParams.some(p=>p.has("code")||p.has("access_token")||p.has("token_hash"))){
      if(!await verifyConnection()){
        if(await restoreOfflineChooser())return;
        if(navigator.onLine)serviceUnavailable=false;
        if(!samaOnline()){
          showAuth();
          setMessage("loginMessage",offlineCopy("Première ouverture sur cet appareil. Connecte-toi à Internet puis ouvre ton profil avec le PIN.","Go online and enter your PIN once on this device.","Jokkal ci internet te dugg ak sa PIN."),true);
          return;
        }
      }
    }
    const { data, error } = await supabaseClient.auth.getSession();
    if (error) throw error;

    if (invalidLink || (recoveryToken && recoveryToken !== data.session?.access_token) || (passwordRecoveryMode && !data.session?.user)) {
      passwordRecoveryMode = false;
      history.replaceState(null,"",location.pathname);
      showAuth();
      setMessage("loginMessage","Lien invalide ou expiré. Demande un nouveau lien ou connecte-toi.",true);
      return;
    }
    if (passwordRecoveryMode || recoveryToken) {
      passwordRecoveryMode = true;
      showResetPassword();
      return;
    }

    const entry = new URL(location.href);
    if (entry.searchParams.get("inscription")==="1" && !entry.hash &&
        !["code","token_hash","type","access_token"].some(key=>entry.searchParams.has(key))) {
      switchAuthMode();
      entry.searchParams.delete("inscription");
      history.replaceState(null,"",entry.pathname+entry.search);
      return;
    }
    if (data.session?.user) {
      currentUser = data.session.user;

      try {
        await loadUserBusiness();

      } catch (error) {
        console.error("Chargement du compte :", error);

        showAuth();

        setMessage(
          "loginMessage",
          error.message || "Erreur de chargement.",
          true
        );
      }

 
    } else {
      showAuth();
    }

  } catch (error) {
    console.error("SAMA BUSINESS :", error);

    showAuth();

    setMessage(
      "loginMessage",
      error.message || "Erreur de démarrage.",
      true
    );
  }
}


/* ============================================================
   SAMA BUSINESS V1
   FRAGMENT 1 — GESTION DES PROFILS ET DES PIN
   Communication sécurisée avec Supabase Edge Function
   ============================================================ */

window.SamaStaff = (() => {

  const FUNCTION_NAME = "manage-business-staff";

  async function call(action, payload = {}) {
    if (!window.supabaseClient && typeof supabaseClient === "undefined") {
      throw new Error("Connexion Supabase indisponible.");
    }

    const client = window.supabaseClient || supabaseClient;
    const shop=currentBusinessId,actor=window.SamaStaffSession?.getActiveProfile?.();
    const same=()=>shop===currentBusinessId&&(action==="device_status"||actor===window.SamaStaffSession?.getActiveProfile?.());

    const { data: sessionData, error: sessionError } =
      await client.auth.getSession();

    if (sessionError || !sessionData.session) {
      throw new Error("Veuillez vous reconnecter.");
    }

    if (typeof currentBusinessId === "undefined" ||
        !currentBusinessId) {
      throw new Error("Commerce non identifié.");
    }

    if(!same())throw Error("Espace modifié.");
    const { data, error } = await client.functions.invoke(
      FUNCTION_NAME,
      {
        body: {
          action,
          business_id: currentBusinessId,
          ...payload,
          owner_session: window.SamaStaffSession?.getActiveProfile?.()?.role === "owner" ? window.SamaStaffSession.getSessionToken() : null
        }
      }
    );

    if(!same())throw Error("Espace modifié.");
    if (error) {
  let serverError = data?.error;

  if (!serverError && error.context?.json) {
    try {
      const responseBody = await error.context.json();
      serverError = responseBody?.error;
    } catch (ignored) {}
  }

  throw new Error(
    serverError || error.message || "Erreur de communication."
  );
}

    if (data?.error) {
      throw new Error(data.error);
    }

    if(["change_owner_pin","set_staff_pin","update_staff","remove_staff"].includes(action)){
      await window.SamaStaffSession.clearRemoved(action==="change_owner_pin"?currentUser.id:payload.staff_id);
    }
    return data;
  }

  return {

    async removeMember(staff_id,current_pin) {
      const business=currentBusinessId, owner=window.SamaStaffSession.getActiveProfile();
      const pending=await all("sync_queue");
      if(currentBusinessId!==business || owner!==window.SamaStaffSession.getActiveProfile() || owner?.role!=="owner")
        throw Error("Profil propriétaire requis.");
      if(pending.some(op=>op.business_id===business && ["sale","purchase","return","credit"].includes(op.entity) && op.operator_id===staff_id && (op.status!=="blocked" || op.entity!=="sale")))
        throw Error("Synchronisez les opérations en attente avec ce profil avant de le supprimer.");
      return call("remove_staff",{staff_id,current_pin});
    },
    // Enregistrer le PIN du propriétaire
    setOwnerPin(pin) {
      return call("set_owner_pin", { pin: String(pin) });
    },

    // Modifier le PIN propriétaire après vérification de l'ancien
    changeOwnerPin(currentPin, newPin) {
      return call("change_owner_pin", {
        current_pin: String(currentPin),
        new_pin: String(newPin)
      });
    },

    // Vérifier le PIN du propriétaire
    verifyOwnerPin(pin) {
      return call("verify_pin", {
        identity: "owner",
        pin: String(pin)
      });
    },

    // Créer un employé
    createStaff(fullName, role, pin = null, direct = false) {
      return call("create_staff", {
        full_name: fullName,
        role,
        ...(direct ? {without_pin:true} : {pin:String(pin)})
      });
    },

    // Charger les profils employés
    listStaff() {
      return call("list_staff");
    },

    // Vérifier le PIN d'un employé
    verifyStaffPin(staffId, pin) {
      return call("verify_pin", {
        identity: "staff",
        staff_id: staffId,
        pin: String(pin)
      });
    },

    // Modifier le PIN d'un employé
    changeStaffPin(staffId, pin) {
      return call("set_staff_pin", {
        staff_id: staffId,
        pin: String(pin)
      });
    },

    // Modifier un profil
    updateStaff(staffId, changes) {
      return call("update_staff", {
        staff_id: staffId,
        ...changes
      });
    },

    listDevices() {
      return call("list_devices");
    },

    deviceStatus(deviceId) { return call("device_status",{device_id:deviceId}); },

    changeDevice(deviceId,allow) {
      return call(allow?"restore_device":"revoke_device", { device_id: String(deviceId) });
    },

    getBusinessProfile() {
      return call("get_business_profile");
    },

    updateBusinessProfile(changes) {
      return call("update_business_profile", changes);
    }

  };

})();



/* ============================================================
   SAMA BUSINESS — GESTION DES SESSIONS PROFILS
   Fragment 4 — Remplace entièrement l'ancien Fragment 2
   ============================================================ */

// Only this server public key is trusted. Never trust a key supplied by local storage.
function storedAccount(){
  try {
    const session=JSON.parse(localStorage.getItem("sb-"+new URL(SUPABASE_URL).hostname.split(".")[0]+"-auth-token"));
    const jwt=JSON.parse(atob(session.access_token.split(".")[1].replace(/-/g,"+").replace(/_/g,"/")));
    if(jwt.session_id && jwt.sub===session.user.id)return {user:session.user,sid:jwt.session_id};
  }catch{}
  return null;
}
const SAMA_OFFLINE_PUBLIC_KEY = Object.freeze({kty:"EC",crv:"P-256",x:"JTiH9Gj3TlMENzSMYv2Fc0JnHOa06CxNH0X0tboDKOg",y:"cXbBJghiVfc4kvOV2Xw8ztkWhGfz2OOk6KDN5fYy96c",ext:true,key_ops:["verify"]});
function decodeOfflineBase64(value) {
  if(typeof value!=="string" || !/^[A-Za-z0-9_-]+$/.test(value) || value.length>4096) throw new Error("Invalid encoding");
  return Uint8Array.from(atob(value.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(value.length/4)*4,"=")),c=>c.charCodeAt(0));
}
async function verifyOfflineAuthorization(ticket, identity, now=Date.now(), publicKey=SAMA_OFFLINE_PUBLIC_KEY) {
  try {
    if(!ticket || typeof ticket.payload!=="string" || ticket.payload.length>4096) return null;
    const bytes=decodeOfflineBase64(ticket.payload), signature=decodeOfflineBase64(ticket.signature);
    if(signature.length!==64) return null;
    const key=await crypto.subtle.importKey("jwk",publicKey,{name:"ECDSA",namedCurve:"P-256"},false,["verify"]);
    if(!await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},key,signature,new TextEncoder().encode(ticket.payload))) return null;
    const claims=JSON.parse(new TextDecoder().decode(bytes));
    if(claims.version!==2 || !identity.sid || claims.sid!==identity.sid ||
      claims.role!==identity.role || claims.plan!==identity.plan ||
      !["starter","business","premium"].includes(claims.plan) ||
      !(claims.plan==="starter"?["owner","manager"]:["owner","manager","cashier","viewer"]).includes(claims.role) ||
      !identity.user_id || !identity.business_id || !identity.staff_id || !identity.device_id ||
      claims.user_id!==identity.user_id || claims.business_id!==identity.business_id ||
      claims.staff_id!==identity.staff_id || claims.device_id!==identity.device_id ||
      !Number.isSafeInteger(claims.issued) || !Number.isSafeInteger(claims.expires) ||
      claims.expires<=claims.issued || claims.expires-claims.issued>
        (claims.extended===true && claims.role==="owner" && claims.user_id===claims.staff_id ? 30 : 7)*86400000 ||
      now<claims.issued || now>=claims.expires) return null;
    return claims;
  } catch(_) { return null; }
}

window.SamaStaffSession = (function () {
  "use strict";

  let activeProfile = null;
  let sessionEpoch=0;
  async function sendRevocation(row){
    if(!samaOnline()||row.owner!==currentUser?.id)return;
    const {error}=await getClient().rpc("end_sama_profile",{p_business:row.business,p_digest:row.digest});
    if(!error)await deleteLocal("app_context",row.id);
  }
  async function retireSession(token,business,owner,expiry){
    if(!token||!business||!owner)return;
    const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token));
    const digest=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
    const row={id:"retire:"+owner+":"+digest,owner,business,digest,expiry};
    try{await put("app_context",row)}catch{}
    await sendRevocation(row);
  }
  async function flushRevocations(){
    if(!samaOnline()||!currentUser?.id||typeof db==="undefined"||!db)return;
    const prefix="retire:"+currentUser.id+":";
    const rows=await new Promise((resolve,reject)=>{
      const req=db.transaction("app_context","readonly").objectStore("app_context").getAll(IDBKeyRange.bound(prefix,prefix+"\uffff"));
      req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
    });
    for(const row of rows){
      if(Date.parse(row.expiry)<=Date.now())await deleteLocal("app_context",row.id);
      else await sendRevocation(row);
    }
  }
  const retryRevocations=()=>flushRevocations().catch(()=>{});
  window.addEventListener("online",retryRevocations);
  window.addEventListener("sama:profile-changed",retryRevocations);
  setInterval(retryRevocations,60000);

  let sessionToken = null;
  let sessionExpiresAt = null;
  let localAuthorizationExpires = 0;
  let localAuthorizationIssued = 0;
  let lastOfflineClock = 0;
  let storedGrant=false;
  let preparingProfile=null;
  let localIssue="";
  function activateGrant(claims,offset){
    // Never extend a signed deadline. A slow device uses the earlier local cutoff.
    localAuthorizationExpires=claims.expires-offset;
    localAuthorizationIssued=claims.issued-offset;
    lastOfflineClock=Date.now();
  }
  function grantError(code){
    const error=new Error(code);
    error.localCode=code;
    return error;
  }
  function issueText(code){
    if(code==="CLOCK")return offlineCopy("Vérifie la date et l’heure automatiques du téléphone, puis reconnecte-toi.","Check automatic date and time, then reconnect.","Seetal waxtu telefon bi te duggalaat.");
    if(code==="STORAGE")return offlineCopy("Le téléphone n’a pas enregistré l’accès par PIN. Vérifie l’espace disponible avant de fermer l’application.","PIN access was not saved. Check available storage before closing.","Seetal ndax am na barab ci telefon bi.");
    if(code==="SESSION")return offlineCopy("Session du compte introuvable. Reconnecte ton compte avec Internet.","Account session missing. Sign in online.","Duggalaat ak internet.");
    if(code==="TICKET")return offlineCopy("Le serveur n’a pas délivré l’accès hors connexion. Vérifie ton abonnement et reconnecte le profil.","No offline pass issued. Check your subscription and sign in online.","Seetal sa abonmaa te duggalaat.");
    return offlineCopy("Autorisation hors connexion non validée. Rouvre cet espace avec Internet.","Offline access could not be verified. Reopen online.","Duggalaat ak internet.");
  }


  function getDeviceInfo() {
    const storageKey = "sama_secure_device_id";
    let deviceId = "";
    try {
      deviceId = localStorage.getItem(storageKey) || "";
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(deviceId)) {
        deviceId = crypto.randomUUID();
        localStorage.setItem(storageKey, deviceId);
      }
    } catch (_) {
      deviceId = crypto.randomUUID();
    }
    const ua = navigator.userAgent || "";
    let deviceType = "unknown", deviceName = "Appareil";
    if (/iPad/i.test(ua)) { deviceType = "ipad"; deviceName = "iPad"; }
    else if (/iPhone|iPod/i.test(ua)) { deviceType = "iphone"; deviceName = "iPhone"; }
    else if (/Android/i.test(ua)) { deviceType = "android"; deviceName = "Android"; }
    else if (/Windows|Macintosh|Linux/i.test(ua)) { deviceType = "desktop"; deviceName = /Macintosh/i.test(ua) ? "Ordinateur Mac" : /Windows/i.test(ua) ? "Ordinateur Windows" : "Ordinateur"; }
    return { device_id: deviceId, device_name: deviceName, device_type: deviceType };
  }

  function getDeviceId() {
    return getDeviceInfo().device_id;
  }

  function getClient() {
  return typeof supabaseClient !== "undefined"
    ? supabaseClient
    : window.supabaseClient;
}

function getBusinessId() {
  return typeof currentBusinessId !== "undefined"
    ? currentBusinessId
    : window.currentBusinessId;
}

  
async function authenticate(payload) {
  const epoch=++sessionEpoch,selected=window.samaSelectedProfile,ownerId=currentUser?.id;
  const client = getClient();
  const businessId = getBusinessId();

  if (!client || !businessId) {
    throw new Error("Connexion au commerce indisponible.");
  }

  const { data, error } = await client.functions.invoke(
    "manage-business-staff",
    {
      body: {
        business_id: businessId,
        ...(payload.action==="verify_pin" ? getDeviceInfo() : {}),
        ...payload
      }
    }
  );

  if (error) {
    let serverMessage = "";

    try {
      if (error.context?.clone) {
        const response = await error.context.clone().json();
        serverMessage = response?.error || "";
        if(response?.code==="DEVICE_BLOCKED" && ownerId===currentUser?.id && businessId===getBusinessId()){
          serverMessage=offlineCopy("Appareil bloqué par le propriétaire.","Device blocked by the owner.","Boroom bitig bi tëj na jumtukaay bi.");
          await eraseDeviceGrants(db,ownerId,businessId,getDeviceId()).catch(()=>{});
        }
      }
    } catch (_) {}

    const authError = new Error(
      serverMessage || error.message || "Authentification refusée."
    );

    authError.code = serverMessage;
    authError.status = error.context?.status || error.status || 0;
    authError.transportFailure = error.name==="FunctionsFetchError" && !authError.status;
    if(authError.status && navigator.onLine)recordReachability(true);
    throw authError;
  }

  if (!data || !data.success || !data.session_token) {
    const authError = new Error(
      data?.error || "Connexion refusée."
    );

    authError.code = data?.error || "";
    throw authError;
  }

  const expected=payload.identity==="owner"?ownerId:payload.staff_id;
  const role=data.profile?.role;
  if(epoch!==sessionEpoch||businessId!==getBusinessId()||ownerId!==currentUser?.id||
     selected!==window.samaSelectedProfile||!expected||data.profile?.id!==expected||
     (payload.identity==="owner"?role!=="owner":!["manager","cashier","viewer"].includes(role))||
     (selected&&(selected.id!==expected||selected.role!==role))||
     typeof data.session_token!=="string"||!(Date.parse(data.expires_at)>Date.now())){
    retireSession(data.session_token,businessId,ownerId,data.expires_at).catch(()=>{});
    throw Error("Profil modifié ou session expirée. Sélectionnez à nouveau votre espace.");
  }
  if(payload.action==="verify_pin" && navigator.onLine)recordReachability(true);
  activeProfile = data.profile;
  sessionToken = data.session_token;
  sessionExpiresAt = data.expires_at;
  localAuthorizationExpires = 0;
  localAuthorizationIssued = 0;
  lastOfflineClock = 0;
  if(payload.action==="verify_pin"){
    const owner=activeProfile;
    storedGrant=false;localIssue="";preparingProfile=owner;
    try {if(!payload.without_pin)await enroll(owner,payload.pin,data)}
    catch(error){
      if(activeProfile===owner)localIssue=issueText(error.localCode||"STORAGE");
    }finally{if(preparingProfile===owner)preparingProfile=null}
    if(activeProfile!==owner)throw Error("Profil modifié.");
    const note=$("pin102Status");
    if(note)note.textContent=localIssue;
    checkLocalExpiry();
  }

  window.dispatchEvent(
    new CustomEvent("sama:profile-changed", {
      detail: { profile: activeProfile }
    })
  );

  return activeProfile;
}


  async function requestShopSession(next){
    const from=getBusinessId(),profile=getActiveProfile(),token=getSessionToken();
    if(!(window.samaOnline?.()??navigator.onLine)||profile?.role!=="owner"||!token)throw Error("Connexion requise pour changer de boutique.");
    const {data,error}=await getClient().functions.invoke("switch-owner-shop",{body:{source:from,target:next,owner_session:token,device_id:getDeviceId()}});
    if(error||!data?.success||data.business_id!==next||data.profile?.role!=="owner"||data.profile.id!==profile.id||typeof data.session_token!=="string"||Date.parse(data.expires_at)>Date.parse(getSessionExpiry())||Date.parse(data.expires_at)<=Date.now()||from!==getBusinessId()||profile!==getActiveProfile())throw Error("Changement de boutique impossible.");
    return data;
  }
  function acceptShopSession(data,next){
    if(getBusinessId()!==next||data.business_id!==next||data.profile?.id!==currentUser?.id||data.profile.role!=="owner"||!data.session_token||!(Date.parse(data.expires_at)>Date.now()))throw Error("Session invalide.");
    activeProfile=data.profile;sessionToken=data.session_token;sessionExpiresAt=data.expires_at;
    localAuthorizationExpires=0;localAuthorizationIssued=0;lastOfflineClock=0;
    window.dispatchEvent(new CustomEvent("sama:profile-changed",{detail:{profile:activeProfile}}));
  }
  async function loginOwner(pin) {
    return authenticate({
      long_offline:document.getElementById("longOfflineBox")?.hidden===false &&
        document.getElementById("longOffline")?.checked===true,
      action: "verify_pin",
      identity: "owner",
      pin: String(pin)
    });
  }

  function grantKey(id) {
    return ["pin102",currentUser?.id,getBusinessId(),getDeviceId(),id].join(":");
  }
  function identityFor(profile) {
    return {user_id:currentUser?.id,business_id:getBusinessId(),device_id:getDeviceId(),
      staff_id:profile.id,role:profile.role,plan:getEffectiveSubscriptionPlan(),sid:storedAccount()?.sid};
  }
  // A non-exportable key in IndexedDB binds encrypted grants to this browser.
  async function pinKey(pin,salt,deviceKey) {
    const material=await crypto.subtle.sign("HMAC",deviceKey,new TextEncoder().encode(pin));
    const base=await crypto.subtle.importKey("raw",material,"PBKDF2",false,["deriveKey"]);
    return crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations:600000,hash:"SHA-256"},
      base,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
  }
  async function enroll(profile,pin,data) {
    const id=grantKey(profile.id), identity=identityFor(profile);
    const ticket=data.offline_authorization;
    // Calibrate only on a fresh online PIN response, never on an offline retry.
    const received=Date.now();
    let issued;
    try{issued=JSON.parse(new TextDecoder().decode(decodeOfflineBase64(ticket.payload))).issued}catch{}
    const offset=Number.isSafeInteger(issued)?Math.max(0,issued-received):0;
    const claims=offset<=120000 && await verifyOfflineAuthorization(ticket,identity,received+offset);
    if(grantKey(profile.id)!==id || activeProfile!==profile)throw grantError("SESSION");
    if(!claims || !subscriptionAllowsNewWrites(currentSubscription,received+offset)){
      await deleteLocal("app_context",id);
      throw grantError(!identity.sid?"SESSION":!ticket?"TICKET":offset>120000?"CLOCK":"INVALID");
    }
    // A verified live profile can continue even if IndexedDB cannot persist a CryptoKey.
    activateGrant(claims,offset);
    await deleteLocal("app_context",id);
    await saveCachedAccountContext();
    const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
    const deviceKey=await crypto.subtle.generateKey({name:"HMAC",hash:"SHA-256"},false,["sign"]);
    const key=await pinKey(pin,salt,deviceKey);
    const payload=JSON.stringify({ticket,offset});
    const sealed=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:new TextEncoder().encode(id)},
      key,new TextEncoder().encode(payload));
    if(grantKey(profile.id)!==id || activeProfile!==profile)throw grantError("SESSION");
    await put("app_context",{id,salt,iv,sealed,deviceKey,last:Date.now(),fails:0,until:0});
    // Verify the actual persisted key, rather than assuming that a successful write is enough.
    const saved=await getLocalRecord("app_context",id);
    const test=await crypto.subtle.sign("HMAC",saved.deviceKey,salt);
    const original=await crypto.subtle.sign("HMAC",deviceKey,salt);
    if(!new Uint8Array(test).every((v,i)=>v===new Uint8Array(original)[i]))throw grantError("STORAGE");
    if(activeProfile===profile&&grantKey(profile.id)===id)storedGrant=true;
  }
  let unlocking=false;
  async function unlock(profile,pin) {
    if(unlocking)throw Error("Vérification en cours.");
    unlocking=true;
    const epoch=++sessionEpoch;
    try {
      const id=grantKey(profile.id);
      const work=async()=>{
        const row=await getLocalRecord("app_context",id),now=Date.now();
        const online="Ouvre une fois cet espace avec ton PIN et Internet sur cet appareil.";
        if(row?.last>now)throw Error(issueText("CLOCK"));
        if(!row || !currentUser?.id || !currentBusinessId)throw Error(localIssue||online);
        if(row.until>now)throw Error("Profil verrouillé. Réessaie à "+new Date(row.until).toLocaleTimeString()+".");
        const identity=identityFor(profile);
        if(profile.role==="owner" ? profile.id!==currentUser.id :
          !(await getCachedStaffProfiles()).some(p=>p.id===profile.id && p.role===profile.role))throw Error(online);
        let value;
        try {
          const key=await pinKey(pin,row.salt,row.deviceKey);
          const bytes=await crypto.subtle.decrypt({name:"AES-GCM",iv:row.iv,additionalData:new TextEncoder().encode(id)},key,row.sealed);
          value=JSON.parse(new TextDecoder().decode(bytes));
        } catch {
          const fails=row.fails+1,locked=fails>=5;
          await put("app_context",{...row,last:now,fails:locked?0:fails,until:locked?now+900000:0});
          throw Error(locked?"Profil verrouillé 15 minutes.":"Code PIN incorrect.");
        }
        const offset=value.offset??0;
        if(!Number.isSafeInteger(offset)||offset<0||offset>120000)throw Error(issueText("CLOCK"));
        const claims=await verifyOfflineAuthorization(value.ticket,identity,Date.now()+offset);
        if(!claims || !subscriptionAllowsNewWrites(currentSubscription) || id!==grantKey(profile.id) || samaOnline() || window.samaSelectedProfile!==profile)
          throw Error("Accès hors connexion expiré ou indisponible. Rouvre cet espace avec Internet.");
        await put("app_context",{...row,last:now,fails:0,until:0});
        if(epoch!==sessionEpoch || window.samaSelectedProfile!==profile || samaOnline() || id!==grantKey(profile.id) || storedAccount()?.sid!==identity.sid || Date.now()+offset>=claims.expires)throw Error(online);
        activeProfile={id:profile.id,role:claims.role,full_name:profile.full_name};
        // Legacy grants may contain an old online credential. Never reuse it.
        sessionToken=null;
        sessionExpiresAt=null;
        activateGrant(claims,offset);storedGrant=true;localIssue="";
        window.dispatchEvent(new CustomEvent("sama:profile-changed",{detail:{profile:activeProfile}}));
      };
      return await (navigator.locks?navigator.locks.request(id,work):work());
    } finally {unlocking=false}
  }
  function checkLocalExpiry(){
    if(activeProfile&&preparingProfile!==activeProfile&&samaOnline()&&sessionExpiresAt&&!(Date.parse(sessionExpiresAt)>Date.now())){
      logoutProfile();
      showProfileSelection().then(()=>setMessage("profileSelectionMessage",offlineCopy("Session expirée. Saisis ton PIN.","Session expired. Enter your PIN.","Duggalaat sa PIN."),true));
      return;
    }
    if(!activeProfile || preparingProfile===activeProfile || samaOnline() || getActiveProfile())return;
    const reason=localIssue||"Autorisation expirée. Reconnecte-toi à Internet.";
    logoutProfile();
    showProfileSelection().then(()=>setMessage("profileSelectionMessage",reason,true));
  }
  setInterval(checkLocalExpiry,5000);
  document.addEventListener("visibilitychange",checkLocalExpiry);
  window.addEventListener("offline",checkLocalExpiry);
  window.addEventListener("pageshow",checkLocalExpiry);

  async function loginStaff(staffId, pin, direct=false) {
    return authenticate({
      action: "verify_pin",
      identity: "staff",
      staff_id: staffId,
      ...(direct ? {without_pin:true} : {pin:String(pin)})
    });
  }

  async function loginViewer(staff, pin) {
    if (!staff || !staff.id || !/^\\d{4}$/.test(String(pin))) {
      throw new Error("Profil lecteur ou code PIN invalide.");
    }

    return loginStaff(staff.id, pin);
  }

  async function loginCashier(staffId, pin) {
    if (typeof staffId !== "string" || !staffId || !/^\\d{4}$/.test(String(pin))) {
      throw new Error("Profil caissier ou code PIN invalide.");
    }

    return authenticate({
      action: "verify_pin",
      identity: "staff",
      staff_id: staffId,
      pin: String(pin)
    });
  }

  function getActiveProfile() {
    if(!samaOnline() && activeProfile) {
      const now=Date.now();
      if(!subscriptionAllowsNewWrites(currentSubscription,now) || !localAuthorizationExpires || now>=localAuthorizationExpires || now<localAuthorizationIssued || now<lastOfflineClock) return null;
      lastOfflineClock=now;
    }
    return activeProfile;
  }

  function getSessionToken() {
    if (!sessionToken || !sessionExpiresAt) return null;

    const expiry = Date.parse(sessionExpiresAt);
    if (!Number.isFinite(expiry) || Date.now() >= expiry) {
      sessionToken=null;
      // The reconnect handler closes the entire screen before clearing the profile.
      return null;
    }

    return sessionToken;
  }

  function getSessionExpiry() {
    return sessionExpiresAt;
  }

  function logoutProfile() {
    sessionEpoch++;
    retireSession(sessionToken,getBusinessId(),currentUser?.id,sessionExpiresAt).catch(()=>{});
    activeProfile = null;
    storedGrant=false;preparingProfile=null;localIssue="";
    sessionToken = null;
    sessionExpiresAt = null;
    localAuthorizationExpires = 0;
    localAuthorizationIssued = 0;
    lastOfflineClock = 0;


    window.dispatchEvent(
      new CustomEvent("sama:profile-changed", {
        detail: { profile: null }
      })
    );
  }

  function hasRole(...roles) {
    const profile=getActiveProfile();
    return !!profile && roles.includes(profile.role);
  }

  return {
    loginOwner,
    requestShopSession,
    acceptShopSession,
    loginStaff,
    unlock,
    loginViewer,
    loginCashier,
    clearRemoved: id=>deleteLocal("app_context",grantKey(id)),
    getActiveProfile,
    getDeviceId,
    getSessionToken,
    getSessionExpiry,
    grantStored:()=>storedGrant,
    hasGrant:()=>localAuthorizationExpires>Date.now(),
    localDeadline:()=>new Date(localAuthorizationExpires).toLocaleString("fr-FR",{dateStyle:"short",timeStyle:"short"}),
    logoutProfile,
    hasRole
  };
})();


/* ============================================================
   SAMA BUSINESS — FRAGMENT 5
   CONNEXION À LA PASSERELLE SÉCURISÉE
   ============================================================ */

window.SamaGateway = (function () {
  "use strict";

  function getSessionToken() {
    if (
      !window.SamaStaffSession ||
      typeof window.SamaStaffSession.getSessionToken !== "function"
    ) {
      throw new Error("Session employé indisponible.");
    }

    const token = window.SamaStaffSession.getSessionToken();

    if (!token) {
      throw new Error("Veuillez vous reconnecter.");
    }

    return token;
  }

  function getConfig() {
    if (
      typeof SUPABASE_URL === "undefined" ||
      typeof SUPABASE_KEY === "undefined"
    ) {
      throw new Error("Configuration Supabase indisponible.");
    }

    return {
      url: SUPABASE_URL,
      key: SUPABASE_KEY
    };
  }

  async function call(action, filters = {}) {
    const config = getConfig();
    if(!(window.samaOnline?.()??navigator.onLine))throw new Error("Cette opération nécessite Internet.");
    const token = getSessionToken();

    const paged = ["get_products","get_sales","get_expenses","get_sale_returns"].includes(action);
    const business = currentBusinessId;
    const rows = [], ids = new Set();
    let total;
    do {
      if (business !== currentBusinessId || token !== getSessionToken()) {
        throw new Error("Session modifiée. Actualisez les données.");
      }
      // A stalled mobile request must release the sync lock. Only queued, idempotent writes retry.
      const controller=typeof AbortController==="function"?new AbortController():null;
      const timeout=controller?setTimeout(()=>controller.abort(),action.startsWith("backup_")?90000:30000):null;
      let response,result;
      try{
        response = await fetch(
        config.url + "/functions/v1/sama-data-gateway",
        {
          signal:controller?.signal,
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "apikey": config.key,
            "Authorization": "Bearer " + token
          },
          body: JSON.stringify({
            ...filters,
            action,
            ...(paged ? {page_offset:rows.length} : {})
          })
        }
      );

        result=await response.json();
      }catch(error){
        if(!response||controller?.signal.aborted){
          if(currentBusinessId===business && token===getSessionToken())recordReachability(false);
          throw Object.assign(Error("Connexion interrompue. Vérifiez la synchronisation avant de réessayer."),{retryable:true});
        }
        throw error;
      }finally{if(controller)clearTimeout(timeout)}
      if(navigator.onLine)recordReachability(true);

      if (!response.ok || !result.success) {
        const error = new Error(
          result.error || "Erreur de communication avec le serveur."
        );
        error.status = response.status;
        if(response.status===401 && business===currentBusinessId && token===window.SamaStaffSession.getSessionToken()){
          const profile=window.SamaStaffSession.getActiveProfile();
          if(profile){
            await window.SamaStaffSession.clearRemoved(profile.id).catch(()=>{});
            if(profile===window.SamaStaffSession.getActiveProfile() && token===window.SamaStaffSession.getSessionToken()){
              await logout();
              setMessage("profileSelectionMessage","Session expirée. Rouvre ton espace avec ton PIN. Les opérations en attente sont conservées.",true);
            }
          }
        }
        error.retryable =
          response.status === 408 ||
          response.status === 425 ||
          response.status === 429 ||
          response.status >= 500;
        throw error;
      }

      if (business !== currentBusinessId || token !== getSessionToken()) {
        throw new Error("Session modifiée. Actualisez les données.");
      }
      if (!paged) return result.data;
      const page = result.page;
      if (!Array.isArray(result.data) || page?.offset !== rows.length ||
          !Number.isSafeInteger(page.total) || page.total < 0 ||
          (total !== undefined && total !== page.total) ||
          (!result.data.length && rows.length < page.total) ||
          rows.length + result.data.length > page.total) {
        throw new Error("Lecture incomplète ou modifiée. Actualisez les données.");
      }
      total = page.total;
      for (const row of result.data) {
        if (!row || row.business_id !== business || (row.id && ids.has(row.id))) {
          throw new Error("Données incohérentes. Actualisez avant de continuer.");
        }
        if (row.id) ids.add(row.id);
        rows.push(row);
      }
    } while (rows.length < total);
    return rows;
  }

  const checkedReports=new Map();
  return {
    call: call,
    async claimReports(shop,manual=false){
      if(shop!==currentBusinessId||window.SamaStaffSession.getActiveProfile()?.role!=="owner")return;
      const now=Date.now(),last=checkedReports.get(shop);
      if(!manual&&last<=now&&now-last<180000)return;
      // Réserver le contrôle pendant la requête. Une panne ne doit pas imposer trois minutes d’attente.
      checkedReports.set(shop,now);
      try{
        const batch=await call("claim_reports");
        if(batch?.business_id!==shop||!Array.isArray(batch.reports))throw Error("Réponse de suivi des rapports incomplète.");
        return batch;
      }catch(error){
        if(checkedReports.get(shop)===now)checkedReports.delete(shop);
        throw error;
      }
    },

    getProducts: function () {
      return call("get_products");
    },

    getCategories: function () {
      return call("get_categories");
    },

    getSales: function (filters) {
      return call("get_sales", filters || {});
    },

    getExpenses: function (filters) {
      return call("get_expenses", filters || {});
    },

    getCashRegisters: function () {
      return call("get_cash_registers");
    },

    getDailyReports: async function () {
      const rows=await call("get_daily_reports");
      const normalize=window.SamaFeatures?.normalizeLegacyDaily;
      return normalize && Array.isArray(rows) ? rows.map(normalize) : rows;
    }
  };
})();


/* ============================================================
   SAMA BUSINESS — FRAGMENT 6
   VENTES ET DÉPENSES VIA LA PASSERELLE SÉCURISÉE
   ============================================================ */

(function () {
  "use strict";

  if (!window.SamaGateway) {
    console.error("SAMA Gateway indisponible.");
    return;
  }

  window.SamaGateway.createSale = async function (
    productId,
    quantity,
    paymentMethod,
    saleId,
    occurredAt
  ) {
    if (!productId) {
      throw new Error("Produit non sélectionné.");
    }

    const qty = Number(quantity);

    if (!Number.isFinite(qty) || qty <= 0) {
      throw new Error("Quantité invalide.");
    }

    const allowedPayments = [
      "cash",
      "wave",
      "orange_money",
      "other"
    ];

    if (!allowedPayments.includes(paymentMethod)) {
      throw new Error("Mode de paiement invalide.");
    }

    return window.SamaGateway.call("create_sale_idempotent", {
      sale_id: saleId || uuid(),
      product_id: productId,
      quantity: qty,
      payment_method: paymentMethod,
      occurred_at: occurredAt || new Date().toISOString()
    });
  };

  window.SamaGateway.createExpense = async function (
    name,
    amount,
    category,
    paymentMethod,
    expenseId,
    occurredAt
  ) {
    const expenseName = String(name || "").trim();
    const expenseAmount = Number(amount);

    if (!expenseName || expenseName.length > 120) {
      throw new Error("Libellé de dépense invalide.");
    }

    if (
      !Number.isSafeInteger(expenseAmount) ||
      expenseAmount <= 0
    ) {
      throw new Error("Montant de dépense invalide.");
    }

    const payment = paymentMethod || "cash";

    if (
      !["cash", "wave", "orange_money", "other"].includes(payment)
    ) {
      throw new Error("Mode de paiement invalide.");
    }

    return window.SamaGateway.call("create_expense_idempotent", {
      expense_id: expenseId || uuid(),
      name: expenseName,
      amount: expenseAmount,
      category: String(category || ""),
      payment_method: payment,
      occurred_at: occurredAt || new Date().toISOString()
    });
  };

})();


/* ============================================================
   SAMA BUSINESS — FRAGMENT 7
   OUVERTURE ET FERMETURE DE CAISSE SÉCURISÉES
   ============================================================ */

(function () {
  "use strict";

  if (!window.SamaGateway) {
    console.error("SAMA Gateway indisponible.");
    return;
  }

  window.SamaGateway.openRegister = async function (openingAmount) {
    const amount = Number(openingAmount);

    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new Error("Le montant initial est invalide.");
    }

    return window.SamaGateway.call("open_register", {
      opening_amount: amount
    });
  };

  window.SamaGateway.closeRegister = async function (
    registerId,
    countedAmount,
    registerDay=getDakarDateKey()
  ) {
    const amount = Number(countedAmount);

    if (!registerId) {
      throw new Error("Caisse introuvable.");
    }

    if (!Number.isSafeInteger(amount) || amount < 0) {
      throw new Error("Le montant compté est invalide.");
    }

    // Ne pas clôturer tant que des opérations locales restent à régulariser.
    if (!(window.samaOnline?.()??navigator.onLine)) throw new Error("Connexion Internet requise pour clôturer la caisse.");
    if (window.__samaSyncRunning) throw new Error("Synchronisation en cours. Réessaie après sa fin.");
    const business = currentBusinessId, profile = window.SamaStaffSession.getActiveProfile();
    await syncPendingOperations();
    const remaining = (await all("sync_queue")).filter(op =>
      blocksClosing(op,currentBusinessId,registerDay,false)
    );
    if (!canOperateRegister(profile?.role) || business !== currentBusinessId || profile !== window.SamaStaffSession.getActiveProfile() || remaining.length || window.__samaSyncRunning) {
      throw new Error("Clôture bloquée : des opérations restent à synchroniser ou à régulariser.");
    }
    return window.SamaGateway.call("close_register", {
      register_id: registerId,
      counted_amount: amount
    });
  };

})();


/* DÉMARRAGE APRÈS CHARGEMENT DU HTML */

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}






;(()=>{const el=document.getElementById("fetes1226");if(!el)return;function update(){el.hidden=!(Date.now()>=Date.UTC(2026,11,25)&&Date.now()<Date.UTC(2027,0,11))}update();window.addEventListener("pageshow",update);document.addEventListener("visibilitychange",update);setInterval(update,60000)})();
