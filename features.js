
/* ============================================================
   SAMA BUSINESS V1
   MODULE CAISSE ET RAPPORTS PROFESSIONNELS
   - Ouverture et fermeture de caisse
   - Calcul des ventes et dépenses
   - Rapports journaliers détaillés
   - Historique des clôtures
   - Détails des rapports
   - Partage WhatsApp
   - Envoi et renvoi des rapports par email
   - Rapports hebdomadaires automatiques
   - Archive des rapports hebdomadaires
   - Destinataires hebdomadaires réservés au propriétaire
   ============================================================ */

window.SamaFeatures = window.SamaFeatures || {};

(function (app) {
  "use strict";

  const $ = (id) => document.getElementById(id);

  const PAYMENT_LABELS = {
    cash: "Espèces",
    wave: "Wave",
    orange_money: "Orange Money",
    credit: "À crédit",
    other: "Autres moyens"
  };

  const PAYMENT_METHODS = [
    "cash",
    "wave",
    "orange_money",
    "credit",
    "other"
  ];

  let currentRegister = null;
  let currentReports = [];
  let currentWeeklyReports = [];
  let currentPeriodicReports = [];
  let currentWeeklyRecipients = [];
  let reportDetailsOpen = null;
  let weeklyDetailsOpen = null;
  let reportBusy = false;
  let weeklyBusy = false;
  let isBusinessOwner = false;
  let weeklyRecipientEventsReady = false;
  let reportEpoch = 0;
  function reportContext() {
    const epoch = reportEpoch, business = getBusinessId();
    const profile = window.SamaStaffSession?.getActiveProfile?.();
    return () => epoch === reportEpoch && business === getBusinessId() &&
      !!profile && profile === window.SamaStaffSession?.getActiveProfile?.();
  }
  function periodicAllowed(type) {
    const plan = typeof getEffectiveSubscriptionPlan === "function" ? getEffectiveSubscriptionPlan() : "starter";
    return plan === "premium" || (plan === "business" && (!type || ["monthly","quarterly"].includes(type)));
  }
  function resetReportFilters() {
    for (const id of ["reportDateFilter","reportStatusFilter","reportSearch"]) if ($(id)) $(id).value="";
  }
  window.addEventListener("sama:profile-changed",()=>{
    reportEpoch++;
    currentRegister=null;
    currentReports=[]; currentWeeklyReports=[]; currentPeriodicReports=[]; currentWeeklyRecipients=[];
    reportDetailsOpen=null; weeklyDetailsOpen=null; isBusinessOwner=false;
    resetReportFilters();
    for(const id of ["reportsList","weeklyReportsList","periodicReportsList","weeklyRecipientsSettings","reportsLatestActions","reportsLatestDescription","reportsMessage"]) $(id)?.replaceChildren();
  });

  /* ============================================================
     OUTILS GÉNÉRAUX
     ============================================================ */

  function getClient() {
    if (typeof supabaseClient !== "undefined") {
      return supabaseClient;
    }

    throw new Error("Connexion Supabase indisponible.");
  }

  function businessDate(date = new Date()) {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Dakar",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(date);

    const values = {};
    parts.forEach((part) => {
      values[part.type] = part.value;
    });

    return `${values.year}-${values.month}-${values.day}`;
  }

  function money(value) {
    return new Intl.NumberFormat("fr-FR", {
      maximumFractionDigits: 0
    }).format(Number(value || 0)) + " FCFA";
  }

  function number(value) {
    const result = Number(value || 0);
    return Number.isFinite(result) ? result : 0;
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

  function formatDate(value) {
    if (!value) return "Non renseigné";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "Non renseigné";
    }

    return date.toLocaleString("fr-FR", {
      timeZone: "Africa/Dakar",
      dateStyle: "medium",
      timeStyle: "short"
    });
  }

  function getBusinessId() {
    if (typeof currentBusinessId !== "undefined") {
      return currentBusinessId;
    }

    return null;
  }

  function setMessage(message, error = false) {
    const target = $("reportsMessage");

    if (!target) return;

    target.textContent = message;
    target.style.color = error ? "#b42318" : "#1d765d";
  }

  function getErrorMessage(error) {
    return error?.message ||
      error?.details ||
      error?.hint ||
      "Une erreur inattendue est survenue.";
  }

  function paymentLabel(method) {
    return PAYMENT_LABELS[method] || "Autre";
  }

  function normalizePayments(values) {
    const result = {};

    PAYMENT_METHODS.forEach((method) => {
      result[method] = 0;
    });

    if (Array.isArray(values)) {
      values.forEach((item) => {
        if (item?.method && PAYMENT_METHODS.includes(item.method)) {
          result[item.method] += number(item.amount);
        }
      });

      return result;
    }

    if (values && typeof values === "object") {
      PAYMENT_METHODS.forEach((method) => {
        result[method] = number(values[method]);
      });
    }

    return result;
  }

  function totalPayments(values) {
    return Object.values(normalizePayments(values))
      .reduce((sum, value) => sum + number(value), 0);
  }

  function paymentRows(values) {
    const payments = normalizePayments(values);

    return PAYMENT_METHODS
      .filter((method) => payments[method] !== 0)
      .map((method) => `
        <div class="report-line">
          <span>${escapeHTML(paymentLabel(method))}</span>
          <strong>${money(payments[method])}</strong>
        </div>
      `)
      .join("") || `
        <p class="muted">Aucun paiement enregistré.</p>
      `;
  }

  function getPeriod(register) {
    const start=register.opened_at;
    const end=register.closed_at||new Date(Date.now()+1).toISOString();
    if(!Number.isFinite(Date.parse(start))||Date.parse(end)<=Date.parse(start))throw Error("Période de caisse invalide.");
    return {start,end};
  }

  function isSunday(dateString) {
    if (!dateString) return false;

    const date = new Date(`${dateString}T12:00:00Z`);

    return !Number.isNaN(date.getTime()) &&
      date.getUTCDay() === 0;
  }

  function getMondayFromSunday(sunday) {
    const date = new Date(`${sunday}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() - 6);
    return date.toISOString().slice(0, 10);
  }


/* ============================================================
   SAMA BUSINESS — FRAGMENT 10
   LECTURE SÉCURISÉE CAISSE ET RAPPORTS
   ============================================================ */

/* CAISSE DU JOUR */

async function readCachedBusinessData(action, filters, cacheState) {
  const businessId = getBusinessId();
  const profile = window.SamaStaffSession?.getActiveProfile?.();
  if (!businessId || !profile?.id) throw new Error("Sélectionne un espace.");
  const limited=["cashier","viewer"].includes(profile.role);
  if(!["owner","manager"].includes(profile.role) &&
    !(limited && ["get_cash_registers","get_daily_reports"].includes(action))) {
    throw new Error("Accès indisponible pour cet espace.");
  }
  const prefix="offline-read:" + businessId + ":" + profile.role + ":";
  const suffix=action + ":" + JSON.stringify(filters || {});
  const key=prefix+profile.id+":"+suffix;
  const same=()=>businessId===getBusinessId() && profile===window.SamaStaffSession?.getActiveProfile?.();
  if ((window.samaOnline?.()??navigator.onLine)) {
    const cash=action==="get_cash_registers";
    const before=cash?(await getLocalRecord("app_context","cash-write:"+businessId))?.version:null;
    if(!same())throw Error("Espace modifié.");
    const data = await window.SamaGateway.call(action, filters);
    if(!same())throw new Error("Espace modifié.");
    try {
      const snapshot={id:key,data,cached_at:new Date().toISOString()};
      if(cash){
       let stale=false;
       await recoveryTransaction([],(_,ctx)=>{
        const request=ctx.get("cash-write:"+businessId);
        request.onsuccess=()=>{
         stale=!same()||before!==request.result?.version;
         if(!stale)ctx.put(snapshot);
        };
       });
       if(stale)return null;
      }else await put("app_context",snapshot);
      if (cacheState) cacheState.saved = true;
    }
    catch (error) { console.warn("Cache local indisponible :", error); }
    return data;
  }
  let cached=await getLocalRecord("app_context",key);
  // Preserve V102 register snapshots for the first offline use after an update.
  if(!cached && action==="get_cash_registers" && profile.role!=="viewer")
    cached=await getLocalRecord("app_context",prefix+suffix);
  if(!same())throw new Error("Espace modifié.");
  if (!cached) throw new Error("Données non disponibles hors connexion. Connecte-toi pour les télécharger.");
  return cached.data;
}

function localCashKey(day=businessDate()) { return "cash-local:"+getBusinessId()+":"+day; }
function cashOperator() {
  const session=window.SamaStaffSession;
  const profile=session?.getActiveProfile?.();
  if(!canOperateRegister(profile?.role) || ((window.samaOnline?.()??navigator.onLine) && !session.getSessionToken()))
    throw new Error("Session indisponible. Reconnecte-toi pour rouvrir ton profil.");
  return profile;
}
async function saveCashOperation(register,action,payload,provisionalReport=null) {
  const operator=cashOperator();
  if(!register.business_id || register.business_id!==getBusinessId()) throw new Error("Commerce modifié. Actualise la caisse.");
  const id=uuid(), now=payload.occurred_at;
  await new Promise((resolve,reject)=>{
    const tx=db.transaction(["app_context","sync_queue"],"readwrite");
    tx.objectStore("app_context").put({id:localCashKey(register.business_date),register});
    if(provisionalReport) tx.objectStore("app_context").put({id:"daily-local:"+getBusinessId()+":"+register.id,business_id:getBusinessId(),report:provisionalReport});
    savePending(tx,{id,business_id:getBusinessId(),entity:"cash",business_date:register.business_date,operator_id:operator.id,operator_role:operator.role,action,payload,status:"pending",attempts:0,createdAt:now,updatedAt:now});
    tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
  });
}
function selectCashRegister(records,local,business,today){
 const days=new Map();
 for(const r of records.concat(local)){
  if(!r?.id||r.business_id!==business||!/^\d{4}-\d{2}-\d{2}$/.test(r.business_date)||r.business_date>today)continue;
  const prior=days.get(r.business_date);
  if(prior&&prior.id!==r.id)throw Error("Conflit de caisse. Vérifiez la synchronisation.");
  if(!prior||prior.status!=="closed")days.set(r.business_date,r);
 }
 return [...days.values()].filter(r=>r.status==="open")
   .sort((a,b)=>b.business_date.localeCompare(a.business_date))[0]||days.get(today)||null;
}
async function getTodayRegister(){
 const business=getBusinessId(),same=reportContext();
 if(!business)throw Error("Entreprise introuvable.");
 const prefix="cash-local:"+business+":";
 const local=await new Promise((resolve,reject)=>{
   const req=db.transaction("app_context","readonly").objectStore("app_context")
    .getAll(IDBKeyRange.bound(prefix,prefix+"\uffff"));
   req.onsuccess=()=>resolve(req.result.map(row=>row.register).filter(Boolean));
   req.onerror=()=>reject(req.error);
 });
 let records;
 try{records=await readCachedBusinessData("get_cash_registers")}
 catch(error){
   if((window.samaOnline?.()??navigator.onLine)||!local.some(r=>r.business_id===business&&r.status==="open"))throw error;
   records=[];
 }
 if(!same()||!Array.isArray(records))throw Error("Actualisez la caisse.");
 return selectCashRegister(records,local,business,businessDate());
}

/* CALCUL DES TOTAUX DE CAISSE */

async function creditCashTotal(register){
 const business=getBusinessId(),key="cash-credit:"+business+":"+register.id;
 const same=reportContext();
 const saved=await getLocalRecord("app_context",key);
 if(!same())throw Error("Espace modifié.");
 const entries=new Map();
 const invalid=()=>Error(offlineCopy("Remboursements incohérents. Vérifiez le carnet avant de clôturer.","Inconsistent repayments. Check the ledger before closing.","Seetal feyug bor yi bala ngay tëj kees bi."));
 function add(id,amount){
  const value=Number(amount);
  if(typeof id!=="string"||!id.trim()||!["number","string"].includes(typeof amount)||!Number.isSafeInteger(value)||value<=0||
    (entries.has(id)&&entries.get(id)!==value))throw invalid();
  entries.set(id,value);
 }
 let amounts=saved?.amounts,downloaded=false;
 if((window.samaOnline?.()??navigator.onLine)&&!register.local_new){
  const {data,error}=await supabaseClient.rpc("cash_credit_receipts",{p_business:business,p_register:register.id,p_token:window.SamaStaffSession.getSessionToken()});
  if(error||!same()||!data)throw invalid();
  amounts=data;downloaded=true;
 }else if(!register.local_new&&!amounts){
  throw Error(offlineCopy("Reconnectez-vous pour vérifier les crédits encaissés.","Reconnect to verify cash repayments.","Jokkal ci internet ngir seet bor yi ñu fey."));
 }
 if(amounts!=null&&(typeof amounts!=="object"||Array.isArray(amounts)))throw invalid();
 for(const [id,amount] of Object.entries(amounts||{}))add(id,amount);
 const ledger=await getLocalRecord("app_context","ledger-v118:"+business);
 if(!same()||(ledger?.business_id&&ledger.business_id!==business))throw invalid();
 for(const row of ledger?.rows||[])for(const payment of row.payments||[]){
  if(payment.register_id!==register.id)continue;
  if(row._conflict)throw invalid();
  add(payment.id,payment.amount);
 }
 const total=[...entries.values()].reduce((sum,n)=>sum+n,0);
 if(!Number.isSafeInteger(total))throw invalid();
 if(downloaded)await put("app_context",{id:key,amounts});
 return total;
}

async function getCashTotals(register) {
  if (!getBusinessId() || !register) {
    return {
      salesTotal: 0,
      expensesTotal: 0,
      cashSales: 0,
      cashExpenses: 0,
      expectedAmount: 0,
      paymentTotals: {},
      expensePaymentTotals: {}
    };
  }

  if (!window.SamaGateway) {
    throw new Error("Gateway sécurisé indisponible.");
  }

  const business=getBusinessId(),same=reportContext();
  function ensureSession(){
    if(!same()||(register.business_id&&register.business_id!==business))throw Error("Espace modifié.");
  }
  ensureSession();
  const period = getPeriod(register);

  const endDate = new Date(period.end);

  if (Number.isNaN(endDate.getTime())) {
    throw new Error("Période de caisse invalide.");
  }

  // Half-open ranges, including shifts longer than the gateway's 48-hour limit.
  const ranges=[];
  for(let from=period.start;Date.parse(from)<endDate.getTime();){
    const next=Date.parse(from)+86400000;
    const to=next>=endDate.getTime()?period.end:new Date(next).toISOString();
    ranges.push({from,to});
    from=to;
  }
  let sales, expenses, returns;
  const queue=(await all("sync_queue")).filter(op=>op.business_id===business);
  const pendingTrade=queue.some(op=>
    ["return","purchase","credit"].includes(op.entity) && op.payload?.register_id===register.id);
  const useLocal=!(window.samaOnline?.()??navigator.onLine) || register.local_pending || pendingTrade;
  ensureSession();
  if(useLocal) {
    const start = Date.parse(period.start);
    if (!Number.isFinite(start) || start >= endDate.getTime()) throw new Error("Période de caisse invalide.");
    const inPeriod = r => {
      const time = Date.parse(r.date || r.occurred_at);
      return r.business_id===business && !["rejected","blocked"].includes(r.sync_status) && time >= start && time < endDate.getTime();
    };
    sales=(await all("sales")).filter(r=>inPeriod(r)&&(!r.status||r.status==="completed")).map(r=>({total_amount:r.total,payment_method:r.payment,status:"completed"}));
    if(window.SamaStaffSession?.getActiveProfile?.()?.role==="cashier"){
      const snapshot=await getLocalRecord("app_context","cash-expenses:"+business+":"+register.id);
      if(!snapshot && !register.local_new) throw new Error("Totaux de caisse indisponibles. Actualise la caisse avec Internet.");
      expenses=snapshot?.totals || [];
    } else expenses=(await all("expenses")).filter(inPeriod).map(r=>({amount:r.amount,payment_method:r.payment}));
    const cached=await getLocalRecord("app_context","cash-returns:"+business+":"+register.business_date);
    returns=cached?.data||[];
    if(!cached && !register.local_new) throw new Error("Retours de vente non téléchargés : reconnecte-toi avant de clôturer.");
  } else {
    sales=[]; expenses=[]; returns=[];
    for(const filters of ranges){
      const [a,b,c]=await Promise.all(["get_sales","get_expenses","get_sale_returns"].map(action=>window.SamaGateway.call(action,{...filters,projection:"cash_totals"})));
      ensureSession();
      sales.push(...(a||[]));expenses.push(...(b||[]));returns.push(...(c||[]));
    }
    // A server acknowledgement can be lost. Count an expense ID only once.
    if(["manager","owner"].includes(window.SamaStaffSession?.getActiveProfile?.()?.role)){
      const known=new Set(expenses.map(row=>row.id));
      for(const op of queue){
        const item=op.payload;
        if(op.entity!=="expense"||op.status==="blocked"||!item?.expense_id||known.has(item.expense_id))continue;
        const time=Date.parse(item.occurred_at);
        if(!(time>=Date.parse(period.start)&&time<endDate.getTime()))continue;
        if(!Number.isSafeInteger(item.amount)||item.amount<=0)throw Error(offlineCopy("Vérifiez les dépenses en attente.","Check pending expenses.","Seetal génne yiy xaar."));
        expenses.push({id:item.expense_id,amount:item.amount,payment_method:item.payment_method});
        known.add(item.expense_id);
      }
    }
    const totals=PAYMENT_METHODS.map(payment_method=>({payment_method,amount:(expenses||[]).filter(e=>(PAYMENT_METHODS.includes(e.payment_method)?e.payment_method:"other")===payment_method).reduce((sum,e)=>sum+number(e.amount),0)}));
    await put("app_context",{id:"cash-expenses:"+business+":"+register.id,totals});
    ensureSession();
    await put("app_context",{id:"cash-returns:"+business+":"+register.business_date,data:returns||[]});
  }

  const paymentTotals = {};
  const expensePaymentTotals = {};

  PAYMENT_METHODS.forEach((method) => {
    paymentTotals[method] = 0;
    expensePaymentTotals[method] = 0;
  });

  let salesTotal = 0;
  let cashSalesGross = 0;
  let returnsTotal = 0;
  let cashRefunds = 0;
  let expensesTotal = 0;

  (sales || []).forEach((sale) => {
    if (sale.status && sale.status !== "completed") return;

    const amount = number(sale.total_amount);

    const method = PAYMENT_METHODS.includes(
      sale.payment_method
    )
      ? sale.payment_method
      : "other";

    salesTotal += amount;
    paymentTotals[method] += amount;
    if (method === "cash") cashSalesGross += amount;
  });

  (returns || []).forEach((item) => {
    const amount = number(item.refund_amount);
    const method = PAYMENT_METHODS.includes(item.refund_method) ? item.refund_method : "other";
    returnsTotal += amount;
    paymentTotals[method] -= amount;
    if (method === "cash") cashRefunds += amount;
  });

  (expenses || []).forEach((expense) => {
    const amount = number(expense.amount);

    const method = PAYMENT_METHODS.includes(
      expense.payment_method
    )
      ? expense.payment_method
      : "other";

    expensesTotal += amount;
    expensePaymentTotals[method] += amount;
  });

  const cashSales = cashSalesGross;
  const cashExpenses = number(expensePaymentTotals.cash);
  const openingAmount = number(register.opening_amount);

  ensureSession();
  let cashPurchases=0;
  const moveKey="moves:"+business+":"+register.id;
  const movements=new Map();
  function addMove(m){
    if(!m?.id||!["in","out"].includes(m.direction)||!Number.isSafeInteger(m.amount)||m.amount<1)throw Error("Mouvement de caisse incomplet.");
    movements.set(m.id,m);
  }
  for(const m of Object.values((await getLocalRecord("app_context",moveKey))?.items||{}))addMove(m);
  ensureSession();
  const purchaseKey="cash-purchases:"+business+":"+register.business_date;
  if(!useLocal){
    for(const filters of ranges){
      const result=await window.SamaGateway.call("get_cash_purchase_total",{...filters,register_id:register.id});
      ensureSession();
      if(result?.total==null||!Number.isSafeInteger(Number(result.total))||Number(result.total)<0)
        throw Error(offlineCopy("Total des achats indisponible.","Purchase total unavailable.","Njëgu njënd yi feeñul."));
      for(const m of result.movements||[])addMove(m);
      cashPurchases+=Number(result.total);
    }
    if(movements.size)await put("app_context",{id:moveKey,items:Object.fromEntries(movements)});
    await put("app_context",{id:purchaseKey,total:cashPurchases});
  }else{
    const cached=await getLocalRecord("app_context",purchaseKey);
    if(!register.local_new&&cached?.total==null)
      throw Error(offlineCopy("Reconnectez-vous pour vérifier les achats de caisse.","Reconnect to verify cash purchases.","Jokkal ci internet ngir seet njënd yi."));
    cashPurchases=number(cached?.total);
  }
  ensureSession();
  for(const op of queue)if(op.action==="cash_move"&&op.status!=="blocked"&&op.payload?.register_id===register.id)addMove(op.payload);
  const cashMovements=[...movements.values()].sort((a,b)=>Date.parse(a.occurred_at)-Date.parse(b.occurred_at));
  const movementDelta=cashMovements.reduce((sum,m)=>sum+(m.direction==="in"?m.amount:-m.amount),0);
  const creditCollected=await creditCashTotal(register);
  ensureSession();
  const expectedAmount =
    openingAmount + creditCollected + cashSales - cashExpenses - cashRefunds - cashPurchases + movementDelta;

  return {
    salesTotal,
    salesCount:(sales||[]).filter(s=>!s.status||s.status==="completed").length,
    returnsCount:(returns||[]).length,
    returnsTotal,
    netSalesTotal: salesTotal - returnsTotal,
    cashRefunds,
    expensesTotal,
    creditCollected,
    cashPurchases,cashMovements,
    cashSales,
    cashExpenses,
    expectedAmount,
    paymentTotals,
    expensePaymentTotals
  };
}


/* TOTAUX PAR MOYEN DE PAIEMENT */

async function getDailyPaymentTotals(register) {
  const totals = await getCashTotals(register);
  return totals.paymentTotals;
}


/* DONNÉES COMPLÈTES DE LA CAISSE */

async function getDailyCashRegister() {
  const register = await getTodayRegister();

  if (!register) return null;

  const totals = await getCashTotals(register);

  return {
    ...register,
    ...totals
  };
}


/* RAPPORTS JOURNALIERS */

async function getDailyReports() {
  if (!getBusinessId()) {
    throw new Error("Entreprise introuvable.");
  }

  if (!window.SamaGateway) {
    throw new Error("Gateway sécurisé indisponible.");
  }

  const businessId = getBusinessId();
  const role=window.SamaStaffSession?.getActiveProfile?.()?.role;
  if(!role) return [];
  const localRecords=["owner","manager"].includes(role)?(await all("app_context")).filter(r=>r.business_id===businessId&&r.id.startsWith("daily-local:"+businessId+":")&&r.report?.business_id===businessId):[];
  let reports=[];
  const cacheState = {saved:false};
  try { reports=await readCachedBusinessData("get_daily_reports",undefined,cacheState) || []; }
  catch(error){if(!localRecords.length)throw error;console.warn("Rapports serveur indisponibles",error);}
  if(!Array.isArray(reports)) reports=[];
  let registers = [];
  try {
    registers = await readCachedBusinessData("get_cash_registers");
  } catch (error) {
    console.warn("Horaires des caisses indisponibles :", error);
  }
  if (getBusinessId() !== businessId) return [];
  const byId = new Map((Array.isArray(registers) ? registers : [])
    .filter(register => register.business_id === businessId && register.id)
    .map(register => [register.id, register]));
  const confirmed=reports.filter(report => report.business_id === businessId).map(report => {
    const snapshot = report.snapshot || {};
    report=normalizeLegacyDaily(report);
    const register = byId.get(report.register_id);
    return {
      ...report,
      opened_at: report.opened_at || snapshot.opened_at || register?.opened_at || null,
      closed_at: report.closed_at || snapshot.closed_at || register?.closed_at || null,
      opening_amount: report.opening_amount ?? snapshot.opening_amount ?? register?.opening_amount ?? null
    };
  });
  const confirmedIds=new Set(confirmed.map(r=>r.register_id));
  // Only discard local summaries once the definitive report is available in the cache.
  if (cacheState.saved && role === "manager") {
    for (const record of localRecords) {
      if (confirmedIds.has(record.report.register_id)) {
        try { await deleteLocal("app_context",record.id); }
        catch (error) { console.warn("Résumé provisoire conservé",error); }
      }
    }
  }
  return [...confirmed,...localRecords.filter(r=>!confirmedIds.has(r.report.register_id)).map(r=>r.report)].sort((a,b)=>String(b.business_date).localeCompare(String(a.business_date)));
}


  /* ============================================================
     VÉRIFICATION DU PROPRIÉTAIRE
     ============================================================ */

  async function checkBusinessOwner() {
    const businessId = getBusinessId();

    isBusinessOwner = false;

    if (!businessId || !window.SamaStaffSession) {
      return false;
    }

    // Le rôle provient de la session métier vérifiée par le Gateway,
    // pas d'une nouvelle lecture PostgREST avec le JWT du propriétaire.
    isBusinessOwner = window.SamaStaffSession.hasRole("owner");

    return isBusinessOwner;
  }

  /* ============================================================
     RAPPORTS HEBDOMADAIRES
     ============================================================ */

  async function getPeriodicReports() {
    const valid = reportContext();
    if (!periodicAllowed() || !["owner","manager"].includes(window.SamaStaffSession?.getActiveProfile?.()?.role)) {
      currentPeriodicReports = [];
      $("periodicReportsList")?.replaceChildren();
      return [];
    }
    const rows = await readCachedBusinessData("get_periodic_reports") || [];
    if (!valid()) return [];
    currentPeriodicReports = rows.filter(row => periodicAllowed(row.report_type));
    return currentPeriodicReports;
  }


  function normalizeLegacyDaily(r){
    if(r.local_pending||r.snapshot?.net_sales_total!=null||r.net_sales_total!==0||
      !Number.isSafeInteger(r.sales_total)||r.sales_total<=0||r.returns_total!==0||
      !Number.isSafeInteger(r.cost_of_goods)||!Number.isSafeInteger(r.expenses_total)||
      r.gross_profit!==r.sales_total-r.cost_of_goods||r.net_profit!==r.gross_profit-r.expenses_total)return r;
    return {...r,net_sales_total:r.sales_total,net_recalculated:true};
  }
  function netNote(){
    return offlineCopy("Archive · ventes nettes recalculées à partir des ventes et retours","Archive · net sales recalculated from sales and returns","Dencukaay · waññaat nañu njaay yi gannaaw delloo yi");
  }
  function checkReportAmounts(t){
    const errors=[];
    const has=v=>v!=null&&v!==""&&Number.isFinite(Number(v));
    const check=(key,a,b,subtract=true)=>{
      if([t[key],t[a],t[b]].every(has)&&Number(t[key])!==Number(t[a])+(subtract?-1:1)*Number(t[b]))errors.push(key);
    };
    check("net_sales_total","sales_total","returns_total");
    check("gross_profit","net_sales_total","cost_of_goods");
    check("net_profit","gross_profit","expenses_total");
    check("cash_difference","cash_counted","cash_expected");
    return errors;
  }
  function reportCheckLine(t){
    if(t.net_recalculated&&!checkReportAmounts(t).length)return '<p>'+escapeHTML(netNote())+'</p>';
    return checkReportAmounts(t).length?'<p role="alert" class="report-error">'+escapeHTML(offlineCopy("Montants à vérifier avant utilisation","Check amounts before use","Seetal xaalis bi bala ngay jëfandikoo"))+'</p>':"";
  }
  function reportCashRows(t){
    return [["Crédits encaissés",t.credit_collected],["Achats réglés en espèces",t.cash_purchases],["Espèces attendues",t.cash_expected],["Espèces comptées",t.cash_counted]]
     .filter(([,v])=>v!=null).map(([label,v])=>'<div class="report-line"><span>'+label+'</span><strong>'+money(v)+'</strong></div>').join("");
  }
  function reportPaymentEntries(values){
    if(!Array.isArray(values))return Object.entries(values||{});
    const sums=new Map();
    for(const item of values){
      const key=item?.method||item?.payment_method;
      if(key&&item.amount!=null&&Number.isFinite(Number(item.amount)))sums.set(key,(sums.get(key)||0)+Number(item.amount));
    }
    return [...sums];
  }
  function dailySections(report){
    const snap=report.snapshot||report,groups=[];
    const suppliers=snap.supplier_rows;
    if(Array.isArray(suppliers)&&suppliers.length)
      groups.push(["Fournisseurs",suppliers.map(([label,v])=>[label,money(v)])]);
    const moves=snap.cash_movements;
    if(Array.isArray(moves)&&moves.length){
      const rows=moves.map(m=>[(m.direction==="in"?"Entrée":"Sortie")+" · "+m.reason,money(m.amount)]);
      for(const [dir,label] of [["in","Total des entrées"],["out","Total des sorties"]]){
        const total=moves.reduce((sum,m)=>sum+(m.direction===dir?Number(m.amount):0),0);
        if(total)rows.push([label,money(total)]);
      }
      groups.push(["Mouvements de caisse",rows]);
    }
    return groups;
  }
  function dailySectionsHtml(report){
    return dailySections(report).map(([title,rows])=>'<div class="report-section"><h4>'+escapeHTML(title)+'</h4>'+
      rows.map(([k,v])=>'<div class="report-line"><span>'+escapeHTML(k)+'</span><strong>'+escapeHTML(v)+'</strong></div>').join("")+'</div>').join("");
  }
  function exportReportPdf(report, kind) {
    const role = window.SamaStaffSession?.getActiveProfile?.()?.role;
    if (!["owner", "manager"].includes(role)) {
      setMessage("Export réservé au propriétaire et au gestionnaire.", true);
      return;
    }
    if (!report) { setMessage("Rapport introuvable.", true); return; }
    if (kind === "periodic" && !periodicAllowed(report.report_type)) return;
    if (report.business_id && report.business_id !== getBusinessId()) return;
    if(report.local_pending){setMessage("Rapport provisoire : export disponible après synchronisation.",true);return;}
    if(kind==="daily")report=normalizeLegacyDaily(report);
    const selectedLanguage=document.getElementById("language")?.value;
    const language=["fr","en","wo"].includes(selectedLanguage)?selectedLanguage:"fr";
    const tr=s=>window.samaTranslateLabel?.(s,language)||s;
    // Daily reports store totals in SQL columns; periodic reports use snapshot.totals.
    const available = v => v !== null && v !== undefined && v !== "" && typeof v !== "boolean" && Number.isFinite(Number(v));
    const pdfMoney = v => available(v) ? money(v) : tr("Non renseigné");
    const pdfDate = v => { if(!v) return tr("Non renseigné"); const d=new Date(v); return Number.isNaN(d.getTime())?tr("Non renseigné"):d.toLocaleString(language==="en"?"en-GB":"fr-FR",{timeZone:"Africa/Dakar",dateStyle:"medium",timeStyle:"short"}); };
    const pdfNumber = v => available(v) ? number(v) : tr("Non renseigné");
    const rawSnapshot = report.snapshot || {};
    const snapshot = rawSnapshot.snapshot || rawSnapshot;
    const totals = {
      sales_total: report.sales_total ?? report.total_sales ?? snapshot.sales_total,
      sales_count: report.sales_count ?? snapshot.sales_count,
      returns_total: report.returns_total ?? snapshot.returns_total,
      returns_count: report.returns_count ?? snapshot.returns_count,
      net_sales_total: report.net_sales_total ?? snapshot.net_sales_total,
      cash_refunds_total: report.cash_refunds_total ?? snapshot.cash_refunds_total,
      expenses_total: report.expenses_total ?? snapshot.expenses_total,
      cost_of_goods: report.cost_of_goods ?? snapshot.cost_of_goods,
      gross_profit: report.gross_profit ?? snapshot.gross_profit,
      net_profit: report.net_profit ?? snapshot.net_profit,
      closed_days: report.closed_days ?? snapshot.closed_days,
      ...Object.fromEntries(Object.entries(rawSnapshot.totals || snapshot.totals || {}).filter(([,value]) => value != null))
    };
    const stock = rawSnapshot.stock || snapshot.stock || {};
    const labels = { monthly:"mensuel", quarterly:"trimestriel", semiannual:"semestriel", annual:"annuel" };
    const title = kind === "periodic" ? "Rapport " + (labels[report.report_type] || "périodique") : kind === "daily" ? "Rapport journalier" : "Rapport hebdomadaire";
    const start = report.period_start || report.week_start || report.business_date || "";
    const end = report.period_end || report.week_end || report.business_date || "";
    const warning=reportCheckLine(kind==="daily"?{...snapshot,...report,...totals}:totals);
    const rows = [
      ...(kind!=="daily"?[
       ["Crédits encaissés",pdfMoney(totals.credit_collected)],
       ["Achats réglés en espèces",pdfMoney(totals.cash_purchases)],
       ["Espèces attendues",pdfMoney(totals.cash_expected)],
       ["Espèces comptées",pdfMoney(totals.cash_counted)]
      ]:[]),
      ["Chiffre d'affaires brut", pdfMoney(totals.sales_total)],
      ["Retours et remboursements", pdfMoney(totals.returns_total)],
      ["Nombre de retours", pdfNumber(totals.returns_count)],
      ["Chiffre d'affaires net", pdfMoney(totals.net_sales_total ?? (available(totals.sales_total) && available(totals.returns_total) ? Number(totals.sales_total)-Number(totals.returns_total) : null))],
      ["Remboursements espèces", pdfMoney(totals.cash_refunds_total)],
      ["Nombre de ventes", pdfNumber(totals.sales_count)],
      ["Dépenses", pdfMoney(totals.expenses_total)],
      ["Coût des marchandises", pdfMoney(totals.cost_of_goods)],
      ["Bénéfice brut", pdfMoney(totals.gross_profit)],
      ["Bénéfice net", pdfMoney(totals.net_profit)],
      ...(kind === "weekly" ? [["Écart de caisse",pdfMoney(totals.cash_difference)]] : []),
      ...(kind === "periodic" ? [["Écart de caisse",pdfMoney(snapshot.cash_closures?.cash_difference_total)],
        ...(totals.closed_days == null ? [["Jours clôturés",pdfNumber(snapshot.cash_closures?.closures_count)]] : [])] : []),
      ...(totals.closed_days != null ? [["Jours clôturés", pdfNumber(totals.closed_days)]] : []),
      ...(stock.stock_value_cost != null ? [["Valeur du stock au coût", pdfMoney(stock.stock_value_cost)]] : [])
    ];
    const dailyCash = kind === "daily" ? [
      ["Ouverture", pdfDate(report.opened_at || snapshot.opened_at)],
      ["Fermeture", pdfDate(report.closed_at || snapshot.closed_at)],
      ...(available(report.cash_purchases ?? snapshot.cash_purchases ?? totals.cash_purchases) ? [["Achats réglés en espèces", pdfMoney(report.cash_purchases ?? snapshot.cash_purchases ?? totals.cash_purchases)]] : []),
      ["Fond de caisse initial", pdfMoney(snapshot.opening_amount ?? report.opening_amount)],
      ["Crédits encaissés", pdfMoney(report.credit_collected ?? snapshot.credit_collected)],
      ["Espèces attendues", pdfMoney(report.cash_expected ?? snapshot.cash_expected)],
      ["Espèces comptées", pdfMoney(report.cash_counted ?? snapshot.cash_counted)],
      ["Écart de caisse", pdfMoney(report.cash_difference ?? snapshot.cash_difference)]
    ].map(([label,value]) => "<tr><td>" + escapeHTML(tr(label)) + "</td><td>" + escapeHTML(value) + "</td></tr>").join("") : "";
    const paymentSnapshot = snapshot.payments || {};
    const salesPaymentTotals = paymentSnapshot.sales || report.payment_totals || snapshot.payment_totals || paymentSnapshot || {};
    const expensePaymentTotals = snapshot.expense_payment_totals || snapshot.expense_payments || report.expense_payment_totals || paymentSnapshot.expenses || {};
    const payments = reportPaymentEntries(salesPaymentTotals).filter(([,v]) => v == null || typeof v === "number" || typeof v === "string").map(([k,v]) =>
      "<tr><td>" + escapeHTML(tr(paymentLabel(k))) + "</td><td>" + escapeHTML(pdfMoney(v)) + "</td></tr>").join("");
    const expenses = reportPaymentEntries(expensePaymentTotals).filter(([,v]) => v == null || typeof v === "number" || typeof v === "string").map(([k,v]) =>
      "<tr><td>" + escapeHTML(tr(paymentLabel(k))) + "</td><td>" + escapeHTML(pdfMoney(v)) + "</td></tr>").join("");
    const cashClosures = snapshot.cash_closures?.closures || snapshot.cash_closures || [];
    const closures = Array.isArray(cashClosures) ? cashClosures.map((item) =>
      "<tr><td>" + escapeHTML(item.date || item.business_date || "—") + "</td><td>" + pdfMoney(item.cash_expected ?? item.expected) +
      "</td><td>" + pdfMoney(item.cash_counted ?? item.counted) + "</td><td>" + pdfMoney(item.difference ?? item.cash_difference) + "</td></tr>").join("") : "";
    const top=report.top_products || snapshot.top_products || rawSnapshot.top_products;
    const products = (Array.isArray(top)?top:[]).map(p =>
      "<tr><td>" + escapeHTML(p.product_name || p.name || tr("Produit")) + "</td><td>" + pdfNumber(p.quantity ?? p.total_quantity) + "</td><td>" + pdfMoney(p.total ?? p.revenue ?? p.line_total) + "</td></tr>").join("");
    const alerts = (Array.isArray(stock.low_stock)?stock.low_stock:[]).map(p =>
      "<tr><td>" + escapeHTML(p.name) + "</td><td>" + pdfNumber(p.current) + "</td><td>" + escapeHTML(tr(p.out_of_stock ? "Rupture" : "Stock bas")) + "</td></tr>").join("");
    const table = (heading, body, headers) => "<h2>" + escapeHTML(tr(heading)) + "</h2><table><thead><tr>" +
      headers.map(h => "<th>" + escapeHTML(tr(h)) + "</th>").join("") + "</tr></thead><tbody>" + (body || '<tr><td colspan="' + headers.length + '">' + escapeHTML(tr("Aucune donnée disponible")) + '</td></tr>') + "</tbody></table>";
    const popup = window.open("", "_blank");
    if (!popup) { setMessage("Autorisez les fenêtres surgissantes pour exporter le PDF.", true); return; }
    const summary = rows.map(([a,b]) => "<tr><td>" + escapeHTML(tr(a)) + "</td><td>" + escapeHTML(b) + "</td></tr>").join("");
    const html = '<!doctype html><html lang="' + escapeHTML(language) + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + escapeHTML(tr(title)) +
      ' - SAMA BUSINESS</title><style>body{font-family:Arial,sans-serif;color:#183b32;margin:32px;font-size:12px}' +
      'header{border-bottom:3px solid #1d765d;padding-bottom:14px;margin-bottom:22px}h1{font-size:22px;margin:0 0 6px}' +
      'h2{font-size:14px;margin:24px 0 8px;color:#1d765d}p{color:#52645e}table{width:100%;border-collapse:collapse;margin:8px 0 18px}' +
      'th,td{overflow-wrap:anywhere;padding:8px;border-bottom:1px solid #dce5e1;text-align:left}th{background:#eef4f1}td:last-child,th:last-child{text-align:right}' +
      '.brand{font-weight:bold;letter-spacing:1px}.foot{margin-top:30px;border-top:1px solid #ddd;padding-top:10px;color:#68756f}' +
      'button{width:100%;background:#11503c;color:white;border:0;border-radius:10px;font-size:16px;padding:14px;margin-bottom:16px}.report-error{color:#9e2800;font-weight:bold}@page{size:A4;margin:15mm}@media print{button{display:none}body{margin:0}thead{display:table-header-group}tr{break-inside:avoid}h2{break-after:avoid}}</style></head><body><button type="button" onclick="window.print()">'+escapeHTML(tr("Imprimer ou enregistrer en PDF"))+'</button><header><div class="brand">SAMA BUSINESS</div><h1>' +
      escapeHTML(tr(title)) + '</h1><p>' + escapeHTML(snapshot.business_name || report.business_name || (typeof currentBusinessName !== "undefined" && currentBusinessName) || tr("Votre commerce")) + ' · ' + escapeHTML(tr('Du')) + ' ' +
      escapeHTML(start) + ' ' + escapeHTML(tr('au')) + ' ' + escapeHTML(end) + '</p></header>' + warning + (report.status==='incomplete'?'<p>'+escapeHTML(tr('Rapport incomplet'))+'</p>':'') + '<h2>' + escapeHTML(tr('Synthèse financière')) + '</h2><table><tbody>' +
      summary + '</tbody></table>' + (kind === "daily" ? dailySections(report).map(([title,rows])=>table(title,rows.map(([k,v])=>"<tr><td>"+escapeHTML(k)+"</td><td>"+escapeHTML(v)+"</td></tr>").join(""),["Détail","Montant"])).join("")+table("Contrôle de caisse", dailyCash, ["Indicateur","Valeur"]) : "") + table("Ventes nettes par moyen de paiement", payments, ["Moyen de paiement","Montant"]) +
      table("Dépenses par moyen de paiement", expenses, ["Moyen de paiement","Montant"]) +
      table("Produits les plus vendus", products, ["Produit","Quantité","Chiffre d'affaires"]) +
      (kind === "daily" ? "" : table("Clôtures de caisse", closures, ["Date","Espèces attendues","Espèces comptées","Écart"])) +
      (Array.isArray(stock.low_stock) ? table("Alertes de stock", alerts, ["Produit","Stock restant","État"]) : "") +
      '<div class="foot">' + escapeHTML(tr('Généré le')) + ' ' + escapeHTML(pdfDate(report.generated_at || report.created_at || report.updated_at)) +
      ' · SAMA BUSINESS — ' + escapeHTML(tr('Votre commerce, mieux organisé.')) + '</div><script>window.onload=function(){setTimeout(function(){window.print()},250)};</script></body></html>';
    popup.document.open(); popup.document.write(html); popup.document.close();
  }

  function renderPeriodicReports() {
    const target = $("periodicReportsList");
    if (!target) return;
    const labels = { monthly: "Rapport mensuel", quarterly: "Rapport trimestriel", semiannual: "Rapport semestriel", annual: "Rapport annuel" };
    const plan=typeof getEffectiveSubscriptionPlan==="function"?getEffectiveSubscriptionPlan():"starter";
    if(!["business","premium"].includes(plan)){target.replaceChildren();return;}
    const visibleReports=currentPeriodicReports.filter(r=>plan==="premium"||["monthly","quarterly"].includes(r.report_type));
    const previous = target.querySelector("#periodicType")?.value || "";
    target.innerHTML = `
      <section class="panel periodic-reports-section">
        <h2>Rapports périodiques</h2>
        <p class="muted">Archives générées automatiquement selon votre abonnement.</p>
        <label for="periodicType">Type de rapport</label>
        <select id="periodicType"><option value="">Toutes les périodes</option>${Object.entries(labels).filter(([type])=>periodicAllowed(type)).map(([type,label])=>'<option value="'+type+'">'+escapeHTML(label)+'</option>').join("")}</select>
        <p class="muted" id="periodicEmpty" hidden>Aucun rapport pour ces filtres.</p>
        ${visibleReports.length ? visibleReports.map((report) => {
          const t = report.snapshot?.totals || {};
          const stock = report.snapshot?.stock || {};
          return `
            <article class="record report-record periodic-report-record" data-period-type="${escapeHTML(report.report_type)}">
              <div class="report-record-header">
                <div><strong>${labels[report.report_type] || escapeHTML(report.report_type)}</strong>
                  <small class="muted">Du ${escapeHTML(report.period_start)} au ${escapeHTML(report.period_end)}</small>
                  <small class="muted"><span>Généré automatiquement le</span> ${escapeHTML(formatDate(report.generated_at))}</small>
                  <small class="muted"><span>Dernière mise à jour</span> : ${escapeHTML(formatDate(report.updated_at||report.generated_at))}</small>
                </div>
                <div class="report-record-total"><strong>${money(t.net_sales_total ?? (number(t.sales_total)-number(t.returns_total)))}</strong><small class="muted">Chiffre d'affaires net</small></div>
              </div>
              <div class="report-record-actions"><button type="button" class="button secondary" data-export-periodic="${escapeHTML(report.id)}">Exporter PDF</button></div>
              <details class="periodic-report-details"><summary>Voir le rapport</summary><div class="report-detail">
                ${reportCheckLine(t)}${reportCashRows(t)}
                <div class="periodic-report-kpis"><div><small>Bénéfice net</small><strong>${money(t.net_profit)}</strong></div><div><small>Marge nette</small><strong>${number(t.net_sales_total)>0?escapeHTML((number(t.net_profit)/number(t.net_sales_total)*100).toFixed(1))+" %":"—"}</strong></div></div>
                <div class="report-line"><span>Nombre de ventes</span><strong>${number(t.sales_count)}</strong></div>
                <div class="report-line"><span>Chiffre d'affaires brut</span><strong>${money(t.sales_total)}</strong></div>
                <div class="report-line"><span>Retours et remboursements</span><strong>${money(t.returns_total)} · ${number(t.returns_count)} retour(s)</strong></div>
                <div class="report-line"><span>Chiffre d'affaires net</span><strong>${money(t.net_sales_total ?? (number(t.sales_total) - number(t.returns_total)))}</strong></div>
                <div class="report-line"><span>Remboursements espèces</span><strong>${money(t.cash_refunds_total)}</strong></div>
                <div class="report-line"><span>Dépenses</span><strong>${money(t.expenses_total)}</strong></div>
                <div class="report-line"><span>Coût des marchandises</span><strong>${money(t.cost_of_goods)}</strong></div>
                <div class="report-line"><span>Bénéfice brut</span><strong>${money(t.gross_profit)}</strong></div>
                <div class="report-line"><span>Bénéfice net</span><strong>${money(t.net_profit)}</strong></div>
                <div class="report-line"><span>Valeur du stock (coût)</span><strong>${money(stock.stock_value_cost)}</strong></div>
                <div class="report-line"><span>Produits en stock bas / rupture</span><strong>${number((stock.low_stock || []).length)}</strong></div>
                <p class="muted"><span>Stock observé à la génération du rapport</span> : ${escapeHTML(formatDate(stock.observed_at||report.generated_at))}</p>
                <h4>Répartition des paiements</h4>${paymentRows(report.snapshot?.payments||{})}
                <h4>Dépenses par moyen de paiement</h4>${paymentRows(report.snapshot?.expense_payment_totals||report.snapshot?.expense_payments||{})}
                <h4>Produits les plus vendus</h4>${(report.snapshot?.top_products||[]).map(p=>`<div class="report-line"><span>${escapeHTML(p.name||"Produit")}</span><strong>${money(p.revenue)} · ${number(p.quantity)}</strong></div>`).join("")||"—"}
                <h4>Clôtures de caisse</h4><div class="report-line"><span>Jours clôturés</span><strong>${number(report.snapshot?.cash_closures?.closures_count)}</strong></div><div class="report-line"><span>Écart de caisse</span><strong>${money(report.snapshot?.cash_closures?.cash_difference_total)}</strong></div>
                <p class="muted">Transmission automatique par email non configurée.</p>
              </div></details>
            </article>`;
        }).join("") : '<p class="muted">Aucun rapport périodique disponible pour votre forfait pour le moment.</p>'}
      </section>`;
    const select=target.querySelector("#periodicType");
    if(select){
      const filter=()=>{
        const rows=target.querySelectorAll("[data-period-type]");
        let shown=0;
        for(const row of rows){
          row.hidden=Boolean(select.value && select.value!==row.dataset.periodType);
          row.classList.toggle("hidden",row.hidden);
          if(!row.hidden)shown++;
        }
        target.querySelector("#periodicEmpty").hidden=!rows.length||shown>0;
      };
      if(previous && periodicAllowed(previous))select.value=previous;
      select.addEventListener("change",filter);
      filter();
    }
  }

  async function getWeeklyReports() {
    const client = getClient();
    const businessId = getBusinessId();

    if (!businessId) {
      throw new Error("Entreprise introuvable.");
    }

    const valid = reportContext();
    if (!["owner","manager"].includes(window.SamaStaffSession?.getActiveProfile?.()?.role)) return [];
    const data = await readCachedBusinessData("get_weekly_reports");
    if (!valid()) return [];

    currentWeeklyReports = data || [];

    return currentWeeklyReports;
  }

  async function loadWeeklyRecipients() {
    const client = getClient();
    const businessId = getBusinessId();

    currentWeeklyRecipients = [];

    if (!businessId || !isBusinessOwner) {
      return [];
    }

    const valid = reportContext();
    if (!(window.samaOnline?.()??navigator.onLine)) return [];
    const data = await window.SamaGateway.call("get_weekly_recipients");
    if (!valid() || !window.SamaStaffSession.hasRole("owner")) return [];

    currentWeeklyRecipients = data || [];

    return currentWeeklyRecipients;
  }

  async function addWeeklyRecipient(email, label = "") {
    const client = getClient();
    const businessId = getBusinessId();

    if (!isBusinessOwner) {
      throw new Error("Seul le propriétaire peut gérer les destinataires.");
    }

    const normalizedEmail = String(email || "")
      .trim()
      .toLowerCase();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      throw new Error("Adresse email invalide.");
    }

    await window.SamaGateway.call("add_weekly_recipient", {
      recipient_email: normalizedEmail,
      label: String(label || "").trim()
    });

    await loadWeeklyRecipients();
    renderWeeklyRecipientsSettings();
    return true;
  }

  async function removeWeeklyRecipient(recipientId) {
    const client = getClient();
    const businessId = getBusinessId();

    if (!isBusinessOwner) {
      throw new Error("Seul le propriétaire peut gérer les destinataires.");
    }

    if (!recipientId) {
      throw new Error("Destinataire introuvable.");
    }

    await window.SamaGateway.call("remove_weekly_recipient", {
      recipient_id: recipientId
    });

    await loadWeeklyRecipients();
    renderWeeklyRecipientsSettings();
    return true;
  }

  async function generateWeeklyReport(weekEnd) {
    const client = getClient();
    const businessId = getBusinessId();

    if (!businessId) {
      throw new Error("Entreprise introuvable.");
    }

    if (!weekEnd || !isSunday(weekEnd)) {
      throw new Error("La date de fin doit être un dimanche.");
    }

    if (weeklyBusy) {
      throw new Error("Une génération hebdomadaire est déjà en cours.");
    }

    weeklyBusy = true;

    try {
      const { data, error } = await invokeReportOnce(client,
        "generate-weekly-report",
        {
          headers: {
            "x-sama-session":
              window.SamaStaffSession?.getSessionToken?.() || ""
          },
          body: {
            business_id: businessId,
            week_end: weekEnd
          }
        }
      );

      if (error) throw error;

      if (!data?.success) {
        throw new Error(
          data?.error || "La génération du rapport hebdomadaire a échoué."
        );
      }

      if (["owner","manager"].includes(window.SamaStaffSession?.getActiveProfile?.()?.role)) {
        try { await getWeeklyReports(); renderWeeklySection(); }
        catch (error) { console.warn("Actualisation des archives différée",error); }
      }

      return data;

    } finally {
      weeklyBusy = false;
    }
  }

  async function tryGenerateWeeklyAfterClosing(register) {
    if (!register || !isSunday(register.business_date)) {
      return null;
    }

    const stillHere=reportContext();
    const original=window.SamaStaffSession?.getActiveProfile?.();
    try {
      setMessage(
        "Clôture enregistrée. Génération du rapport hebdomadaire..."
      );

      const result = await generateWeeklyReport(register.business_date);

      if(!stillHere())return null;
      if(!["sent","already"].includes(reportDeliveryState(result,true)))throw Error("Envoi hebdomadaire non confirmé.");
      setMessage(offlineCopy("Rapport hebdomadaire enregistré. ","Weekly report saved. ","Denc nañu rapooru ayu-bés bi. ")+reportDeliveryMessage(reportDeliveryState(result,true)));
      return result;

    } catch (error) {
      console.error("Génération hebdomadaire :", error);
      const profile=original;
      if(!stillHere())return null;
      if(profile && register.business_id===getBusinessId() && !isPermanentSyncFailure(error)) {
        try {
          await postponeReport(deferredReport(register.business_id,profile,"weekly_report",register.business_date),error,true);
          setMessage("Clôture enregistrée. Rapport hebdomadaire en attente de synchronisation.");
          return null;
        } catch(queueError) {console.warn("Report de la génération impossible",queueError);}
      }

      setMessage(
        "Clôture enregistrée. Le rapport hebdomadaire pourra être généré ultérieurement : " +
        getErrorMessage(error),
        true
      );

      return null;
    }
  }

  function renderWeeklyDetails(report) {
    const snapshot = report.snapshot || {};
    const totals = snapshot.totals || {};
    const payments = snapshot.payments || {};
    const stock = snapshot.stock || {};

    const topProducts = Array.isArray(snapshot.top_products)
      ? snapshot.top_products
      : [];

    const closures = Array.isArray(snapshot.cash_closures)
      ? snapshot.cash_closures
      : [];

    const lowStock = Array.isArray(stock.low_stock)
      ? stock.low_stock
      : [];

    const productRows = topProducts.map((product, index) => `
      <div class="report-line">
        <span>${index + 1}. ${escapeHTML(product.name)}</span>
        <strong>${number(product.quantity)} vendu(s)</strong>
      </div>
    `).join("") || `
      <p class="muted">Aucun classement de produit disponible.</p>
    `;

    const stockRows = lowStock.map((product) => `
      <div class="report-line">
        <span>${escapeHTML(product.name)}</span>
        <strong>
          ${number(product.current)} restant(s)
          ${product.out_of_stock ? " — Rupture" : " — Stock bas"}
        </strong>
      </div>
    `).join("") || `
      <p class="muted">Aucune alerte de stock.</p>
    `;

    const closureRows = closures.map((closure) => `
      <div class="report-line">
        <span>${escapeHTML(closure.date)}</span>
        <strong>
          <span>Écart :</span> ${money(closure.difference)}
        </strong>
      </div>
    `).join("") || `
      <p class="muted">Aucune clôture détaillée disponible.</p>
    `;

    return `
      <div class="report-detail">

        <div class="report-section">
          <h4>Résumé financier de la semaine</h4>

          <div class="report-line">
            <span>Chiffre d'affaires brut</span>
            <strong>${money(totals.sales_total)}</strong>
          </div>
          <div class="report-line">
            <span>Retours et remboursements</span>
            <strong>${money(totals.returns_total)} · ${number(totals.returns_count)} retour(s)</strong>
          </div>
          <div class="report-line">
            <span>Chiffre d'affaires net</span>
            <strong>${money(totals.net_sales_total ?? (number(totals.sales_total) - number(totals.returns_total)))}</strong>
          </div>
          <div class="report-line">
            <span>Remboursements espèces</span>
            <strong>${money(totals.cash_refunds_total)}</strong>
          </div>

          <div class="report-line">
            <span>Nombre de ventes</span>
            <strong>${number(totals.sales_count)}</strong>
          </div>

          <div class="report-line">
            <span>Dépenses</span>
            <strong>${money(totals.expenses_total)}</strong>
          </div>

          <div class="report-line">
            <span>Coût des marchandises</span>
            <strong>${money(totals.cost_of_goods)}</strong>
          </div>

          <div class="report-line">
            <span>Bénéfice brut</span>
            <strong>${money(totals.gross_profit)}</strong>
          </div>

          <div class="report-line">
            <span>Bénéfice net</span>
            <strong>${money(totals.net_profit)}</strong>
          </div>

          <div class="report-line">
            <span>Jours clôturés</span>
            <strong>${number(totals.closed_days)} / 7</strong>
          </div>
        </div>

        <div class="report-section">
          ${reportCheckLine(totals)}${reportCashRows(totals)}
          <h4>Ventes nettes par moyen de paiement</h4>
          ${paymentRows(payments.sales)}
        </div>

        <div class="report-section">
          <h4>Répartition des dépenses</h4>
          ${paymentRows(payments.expenses)}
        </div>

        <div class="report-section">
          <h4>Produits les plus vendus</h4>
          ${productRows}
        </div>

        <div class="report-section">
          <h4>Alertes de stock</h4>
          ${stockRows}
        </div>

        <div class="report-section">
          <h4>Clôtures de caisse</h4>
          ${closureRows}
        </div>

        <div class="report-section">
          <h4>État du rapport</h4>

          <div class="report-line">
            <span>Complétude</span>
            <strong>
              ${report.status === "complete" ? "Complet" : "Incomplet"}
            </strong>
          </div>

          <div class="report-line">
            <span>Transmission email</span>
            <strong>
              ${report.email_status === "sent"
                ? "Envoyé"
                : report.email_status === "failed"
                  ? "Échec"
                  : snapshot.archive_only ? "Archivé sans envoi" : "En attente"}
            </strong>
          </div>

          ${report.email_error ? `
            <p class="report-error">
              ${escapeHTML(report.email_error)}
            </p>
          ` : ""}

          <small class="muted">
            <span>Généré le</span> ${escapeHTML(formatDate(report.generated_at))}
          </small>
        </div>

      </div>
    `;
  }

  function renderWeeklyRecipientsSettings() {
    const target = $("weeklyRecipientsSettings");
    if (!target) return;
    if (!isBusinessOwner) {
      target.innerHTML = '<p class="muted">Seul le propriétaire peut gérer les destinataires.</p>';
      return;
    }
    target.innerHTML = `
      <div class="weekly-recipient-panel">
        <h3>Destinataires du rapport hebdomadaire</h3>
        <p class="muted">Le propriétaire reçoit automatiquement le rapport. Vous pouvez ajouter d'autres destinataires.</p>
        <form id="weeklyRecipientForm" class="weekly-recipient-form">
          <label for="weeklyRecipientEmail">Adresse e-mail</label>
          <input type="email" id="weeklyRecipientEmail" placeholder="responsable@exemple.com" required>
          <label for="weeklyRecipientLabel">Nom ou fonction (facultatif)</label>
          <input type="text" id="weeklyRecipientLabel" placeholder="Ex. Responsable de boutique">
          <button type="submit" class="button">Ajouter le destinataire</button>
        </form>
        <div class="weekly-recipient-list">
          ${currentWeeklyRecipients.map((recipient) => `
            <div class="report-line">
              <span><strong>${escapeHTML(recipient.recipient_email)}</strong>
                ${recipient.label ? `<small class="muted">${escapeHTML(recipient.label)}</small>` : ""}
              </span>
              <button type="button" class="button secondary" data-remove-weekly-recipient="${escapeHTML(recipient.id)}">Retirer</button>
            </div>
          `).join("") || '<p class="muted">Aucun destinataire supplémentaire.</p>'}
        </div>
      </div>`;
    setupWeeklyRecipientEvents();
  }

  function renderWeeklySection() {
    const target = $("weeklyReportsList");
    if (!["owner","manager"].includes(window.SamaStaffSession?.getActiveProfile?.()?.role)) {if(target)target.replaceChildren();return;}
    if (!target) return;
    target.querySelector(".weekly-reports-section")?.remove();
    const reports = currentWeeklyReports || [];
    const reportsHTML = reports.length ? reports.map((report) => {
      const snapshot = report.snapshot || {};
      const totals = snapshot.totals || {};
      const open = weeklyDetailsOpen === report.id;
      const emailLabel = report.email_status === "sent" ? "Email envoyé" :
        report.email_status === "failed" ? "Échec de l'envoi" : snapshot.archive_only ? "Archivé sans envoi" : "Email en attente";
      return `
        <article class="record report-record weekly-report-record">
          <div class="report-record-header">
            <div><strong>Rapport hebdomadaire</strong>
              <small class="muted"><span>Du</span> ${escapeHTML(report.week_start)} <span>au</span> ${escapeHTML(report.week_end)}</small>
              <small class="muted">${report.status === "complete" ? "Semaine complète" : "Rapport incomplet"}</small>
            </div>
            <div class="report-record-total"><strong>${money(totals.net_sales_total ?? (number(totals.sales_total)-number(totals.returns_total)))}</strong><small class="muted">CA net · ${escapeHTML(emailLabel)}</small></div>
          </div>
          <div class="report-record-actions">
            <button type="button" class="button secondary" data-toggle-weekly-report="${escapeHTML(report.id)}">${open ? "Masquer les détails" : "Voir le rapport"}</button>
            ${report.email_status==="failed"&&window.SamaStaffSession?.getActiveProfile?.()?.role==="owner"?
              '<button type="button" class="button secondary" data-retry-weekly="'+escapeHTML(report.id)+'">'+escapeHTML(offlineCopy("Relancer l’e-mail","Retry email","Yónneewaat imeel bi"))+'</button>':""}
            <button type="button" class="button secondary" data-export-weekly="${escapeHTML(report.id)}">Exporter PDF</button>
          </div>
          ${open ? renderWeeklyDetails(report) : ""}
        </article>`;
    }).join("") : '<div class="record"><p class="muted">Aucun rapport hebdomadaire archivé pour le moment.</p></div>';
    target.insertAdjacentHTML("beforeend", `
      <section class="weekly-reports-section">
        <h3>Rapports hebdomadaires</h3>
        <p class="muted">Synthèse du lundi au dimanche, après clôture de la caisse du dimanche.</p>
        <div class="weekly-report-history">${reportsHTML}</div>
      </section>`);
  }

  async function loadWeeklyReports() {
  try {
    await checkBusinessOwner();

    const tasks = [
      getWeeklyReports()
    ];

    if (isBusinessOwner) {
      tasks.push(loadWeeklyRecipients());
    } else {
      currentWeeklyRecipients = [];
    }

    await Promise.all(tasks);

    renderWeeklySection();

    return currentWeeklyReports;

  } catch (error) {
    console.error(
      "Chargement des rapports hebdomadaires :",
      error
    );

    setMessage(
      "Impossible de charger les rapports hebdomadaires : " +
      getErrorMessage(error),
      true
    );

    throw error;
  }
}

  function setupWeeklyRecipientEvents() {
    const target = $("weeklyRecipientsSettings");

    if (!target || weeklyRecipientEventsReady) return;

    weeklyRecipientEventsReady = true;

    target.addEventListener("submit", async (event) => {
      if (event.target.id !== "weeklyRecipientForm") return;

      event.preventDefault();

      if (!isBusinessOwner) {
        setMessage(
          "Seul le propriétaire peut gérer les destinataires.",
          true
        );
        return;
      }

      const email = $("weeklyRecipientEmail")?.value;
      const label = $("weeklyRecipientLabel")?.value;
      const button = event.target.querySelector("button[type='submit']");

      if (button) button.disabled = true;

      try {
        await addWeeklyRecipient(email, label);

        setMessage("Destinataire hebdomadaire ajouté.");

      } catch (error) {
        setMessage(
          "Ajout impossible : " + getErrorMessage(error),
          true
        );

      } finally {
        if (button) button.disabled = false;
      }
    });

    target.addEventListener("click", async (event) => {
      const remove = event.target.closest(
        "[data-remove-weekly-recipient]"
      );

      const toggle = event.target.closest(
        "[data-toggle-weekly-report]"
      );

      if (toggle) {
        const id = toggle.dataset.toggleWeeklyReport;

        weeklyDetailsOpen = weeklyDetailsOpen === id
          ? null
          : id;

        renderWeeklySection();

        return;
      }

      if (remove) {
        if (!isBusinessOwner) {
          setMessage(
            "Seul le propriétaire peut retirer un destinataire.",
            true
          );
          return;
        }

        remove.disabled = true;

        try {
          await removeWeeklyRecipient(
            remove.dataset.removeWeeklyRecipient
          );

          setMessage("Destinataire retiré.");

        } catch (error) {
          setMessage(
            "Suppression impossible : " + getErrorMessage(error),
            true
          );

        } finally {
          remove.disabled = false;
        }
      }
    });
  }

 
/* ============================================================
   SAMA BUSINESS — FRAGMENT 9
   OUVERTURE, ACTUALISATION ET FERMETURE DE CAISSE
   ============================================================ */

/* OUVERTURE DE CAISSE */

async function openRegister(openingAmount) {
  if(!subscriptionAllowsNewWrites(currentSubscription)) throw new Error("Abonnement expiré ou non vérifié. Les nouvelles opérations sont bloquées.");
  const businessId = getBusinessId();
  const amount = Number(openingAmount);

  if (!businessId) {
    throw new Error("Entreprise introuvable.");
  }

  if (
    !Number.isSafeInteger(amount) ||
    amount < 0
  ) {
    throw new Error("Le montant initial est invalide.");
  }

  if (!window.SamaGateway) {
    throw new Error("Le service sécurisé est indisponible.");
  }

  const existing = await getTodayRegister();
  if(existing?.status==="open"&&existing.business_date!==businessDate())
    throw Error("Clôturez la caisse du "+existing.business_date.split("-").reverse().join("/")+" avant une nouvelle ouverture.");

  if (existing?.status === "open") {
    throw new Error("Une caisse est déjà ouverte aujourd'hui.");
  }

  if(!(window.samaOnline?.()??navigator.onLine)) {
    cashOperator();
    if(existing) throw new Error("Une caisse existe déjà pour cette journée.");
    const now=new Date().toISOString(), id=uuid();
    const register={id,business_id:businessId,business_date:businessDate(),status:"open",opening_amount:amount,opened_at:now,expected_amount:amount,local_pending:true,local_new:true};
    await saveCashOperation(register,"open_register_offline",{register_id:id,opening_amount:amount,occurred_at:now});
    return currentRegister=register;
  }
  const result = await window.SamaGateway.openRegister(amount);

  currentRegister = await getTodayRegister();

  if (!currentRegister && result) {
    currentRegister = Array.isArray(result)
      ? result[0]
      : result;
  }

  return currentRegister;
}


/* ACTUALISATION DE CAISSE */

async function refreshRegister() {
  const same=reportContext();
  const register = await getTodayRegister();
  if(!same())throw Error("Espace modifié.");

  currentRegister = register;

  if (!register) return null;

  if(register.status!=="open") return currentRegister;
  // Les achats en espèces ne sont pas lisibles avec le profil consultation.
  if(window.SamaStaffSession?.getActiveProfile?.()?.role==="viewer") {
    currentRegister={...register,expected_amount:null};
    return currentRegister;
  }
  const totals = await getCashTotals(register);
  if(!same())throw Error("Espace modifié.");

  if (register.status === "open") {
    currentRegister = {
      ...register,
      expected_amount: totals.expectedAmount,
      credit_collected:totals.creditCollected,
      cash_purchases:totals.cashPurchases,cash_movements:totals.cashMovements,
      session_sales_count: totals.salesCount,
      sales_cash_total: totals.cashSales,
      expenses_cash_total: totals.cashExpenses
    };
  }

  return currentRegister;
}


/* FERMETURE DE CAISSE */

async function closeRegister(registerId, countedAmount) {
  if (countedAmount == null || String(countedAmount).trim() === "") throw new Error("Saisissez le montant compté.");
  const amount = Number(countedAmount);

  if (!registerId) {
    throw new Error("Identifiant de caisse introuvable.");
  }

  if (
    !Number.isSafeInteger(amount) ||
    amount < 0
  ) {
    throw new Error("Le montant compté est invalide.");
  }

  if (!window.SamaGateway) {
    throw new Error("Le service sécurisé est indisponible.");
  }

  const stillCurrent=reportContext();
  const register = await getTodayRegister();
  if(!stillCurrent())throw Error("Espace modifié.");

  if (!register || register.id !== registerId) {
    throw new Error("La caisse demandée est introuvable.");
  }

  if (register.status !== "open") {
    throw new Error("Cette caisse est déjà clôturée.");
  }

  if(!(window.samaOnline?.()??navigator.onLine) || register.local_pending) {
    if ((await all("sync_queue")).some(op => blocksClosing(op,getBusinessId(),register.business_date,true)))
      throw new Error("Clôture bloquée : vérifiez les opérations en conflit.");
    if(!stillCurrent())throw Error("Espace modifié.");
    cashOperator();
    const now=new Date().toISOString(), totals=await getCashTotals({...register,closed_at:now});
    if(!stillCurrent())throw Error("Espace modifié.");
    const closed={...register,status:"closed",closed_at:now,closing_amount:amount,expected_amount:totals.expectedAmount,difference:amount-totals.expectedAmount,local_pending:true};
    const provisional={id:"local:"+registerId,register_id:registerId,business_id:getBusinessId(),business_date:register.business_date,opened_at:register.opened_at,closed_at:now,opening_amount:register.opening_amount,sales_total:totals.salesTotal,sales_count:totals.salesCount,returns_total:totals.returnsTotal,returns_count:totals.returnsCount,net_sales_total:totals.netSalesTotal,cash_refunds_total:totals.cashRefunds,expenses_total:totals.expensesTotal,cash_purchases:totals.cashPurchases,cash_movements:totals.cashMovements,credit_collected:totals.creditCollected,cash_expected:totals.expectedAmount,cash_counted:amount,cash_difference:closed.difference,payment_totals:totals.paymentTotals,expense_payment_totals:totals.expensePaymentTotals,local_pending:true,email_status:"pending"};
    await saveCashOperation(closed,"close_register_offline",{register_id:registerId,counted_amount:amount,occurred_at:now},provisional);
    if(stillCurrent())currentRegister=closed;
    return {local_pending:true,cash_expected:closed.expected_amount,cash_difference:closed.difference,cash_counted:amount};
  }

  const result = await window.SamaGateway.closeRegister(
    registerId,
    amount,
    register.business_date
  );

  let report = Array.isArray(result)
    ? result[0]
    : result;

  if (typeof report === "string") {
    report = { id: report };
  }

  if (!report || typeof report !== "object") {
    report = {};
  }

  let reportId =
    report.id ||
    report.report_id ||
    report.daily_report_id;

  if (!stillCurrent()) throw new Error("Clôture enregistrée. Rouvrez le profil pour consulter le rapport.");
  currentRegister = {...register,status:"closed",closing_amount:amount};

  /*
   * La clôture est enregistrée côté serveur.
   * On conserve le déclenchement du rapport hebdomadaire.
   */

  await tryGenerateWeeklyAfterClosing(register);

  try {
    if (stillCurrent()) await loadReports();
  } catch (refreshError) {
    console.error(
      "Actualisation des rapports :",
      refreshError
    );
  }

  return {
    ...report,
    id: reportId || report.id || null,
    report_id: reportId || null
  };
}


  /* ============================================================
     ENVOI D'UN RAPPORT JOURNALIER PAR EMAIL
     ============================================================ */

  async function sendReportEmail(reportId) {
    const client = getClient();
    const businessId = getBusinessId();

    if (!businessId || !reportId) {
      throw new Error("Rapport ou entreprise introuvable.");
    }

    // La passerelle protège la lecture des paramètres au propriétaire.
    // L'Edge Function vérifie elle-même la configuration côté serveur,
    // ce qui permet au profil ayant clôturé la caisse de déclencher l'envoi
    // sans exposer les paramètres de transmission au caissier/gestionnaire.

    const { data, error } = await invokeReportOnce(client,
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

    if (["unknown","failed"].includes(reportDeliveryState(data))) {
      throw new Error(
        data?.error || "L'envoi de l'email n'a pas été confirmé."
      );
    }

    return data;
  }

  /* ============================================================
     PARTAGE WHATSAPP
     ============================================================ */

  function buildReportText(report) {
    const snapshot = report.snapshot || {};

    const paymentTotals = normalizePayments(
      report.payment_totals || snapshot.payment_totals
    );

    const expensePayments = normalizePayments(
      report.expense_payment_totals ||
      snapshot.expense_payment_totals
    );

    const lines = [
      "*SAMA BUSINESS — RAPPORT JOURNALIER*",
      "",
      `Date : ${report.business_date || "Non renseignée"}`,
      `Ouverture : ${formatDate(report.opened_at || snapshot.opened_at)}`,
      `Fermeture : ${formatDate(report.closed_at || snapshot.closed_at)}`,
      "",
      "*VENTES*",
      `Nombre de ventes : ${number(report.sales_count ?? snapshot.sales_count)}`,
      `Total des ventes : ${money(report.sales_total ?? report.total_sales ?? snapshot.sales_total)}`,
      "",
      `Retours et remboursements · ${money(report.returns_total ?? snapshot.returns_total)}`,
      `Ventes nettes · ${money(report.net_sales_total ?? snapshot.net_sales_total ?? (number(report.sales_total)-number(report.returns_total)))}`,
      ...(report.net_recalculated?[netNote()]:[]),
      "*VENTES NETTES PAR MOYEN DE PAIEMENT*"
    ];

    PAYMENT_METHODS.forEach((method) => {
      lines.push(
        `${paymentLabel(method)} : ${money(paymentTotals[method])}`
      );
    });

    lines.push(
      "",
      "*DÉPENSES*",
      `Total des dépenses : ${money(report.expenses_total ?? snapshot.expenses_total)}`
    );

    PAYMENT_METHODS.forEach((method) => {
      lines.push(
        `Dépenses ${paymentLabel(method)} : ${money(expensePayments[method])}`
      );
    });

    lines.push(
      "",
      "*RÉSULTAT*",
      `Coût des marchandises : ${money(report.cost_of_goods ?? snapshot.cost_of_goods)}`,
      `Bénéfice brut : ${money(report.gross_profit ?? snapshot.gross_profit)}`,
      `Bénéfice net : ${money(report.net_profit ?? snapshot.net_profit)}`,
      "",
      "*CAISSE*",
      ...dailySections(report).flatMap(([title,rows])=>["*"+title+"*",...rows.map(([k,v])=>k+" · "+v),""]),
      `Fond initial : ${money(snapshot.opening_amount ?? report.opening_amount)}`,
      ...(snapshot.cash_purchases!=null?[`Achats réglés en espèces · ${money(snapshot.cash_purchases)}`]:[]),
      `Crédits encaissés · ${money(report.credit_collected ?? snapshot.credit_collected ?? 0)}`,
      `Espèces attendues : ${money(report.cash_expected ?? snapshot.cash_expected)}`,
      `Espèces comptées : ${money(report.cash_counted ?? snapshot.cash_counted)}`,
      `Différence : ${money(report.cash_difference ?? snapshot.cash_difference)}`,
      "",
      "Rapport généré par SAMA BUSINESS.",
      "Votre commerce, mieux organisé."
    );

    return lines.join("\n");
  }

  function shareWhatsApp(reportId) {
    const report = currentReports.find(
      (item) => item.id === reportId
    );

    if (!report) {
      setMessage("Rapport introuvable.", true);
      return;
    }

    if(report.local_pending){setMessage("Rapport provisoire : transmission disponible après synchronisation.",true);return;}
    const text = encodeURIComponent(buildReportText(report));

    window.open(
      `https://wa.me/?text=${text}`,
      "_blank",
      "noopener,noreferrer"
    );
  }

  /* ============================================================
     DÉTAIL D'UN RAPPORT JOURNALIER
     ============================================================ */

  function renderReportDetails(report) {
    if(report.local_pending){
      const rows=[["Date commerciale",report.business_date],["Ouverture",formatDate(report.opened_at)],["Fermeture",formatDate(report.closed_at)],["Fond de caisse initial",money(report.opening_amount)],["Nombre de ventes",number(report.sales_count)],["Total des ventes",money(report.sales_total)],["Retours et remboursements",money(report.returns_total)],["Chiffre d'affaires net",money(report.net_sales_total)],["Total des dépenses",money(report.expenses_total)],["Crédits encaissés",money(report.credit_collected)],["Achats réglés en espèces",money(report.cash_purchases)],["Espèces attendues",money(report.cash_expected)],["Espèces comptées",money(report.cash_counted)],["Écart de caisse",money(report.cash_difference)]];
      return '<div class="report-detail"><h3>Rapport provisoire hors connexion</h3><p class="muted">Les montants et le détail fournisseur seront vérifiés après synchronisation.</p>'+dailySectionsHtml(report)+'<div class="report-section">'+rows.map(([label,value])=>'<div class="report-line"><span>'+escapeHTML(label)+'</span><strong>'+escapeHTML(value)+'</strong></div>').join("")+'</div><div class="report-section"><h4>Répartition des paiements</h4>'+paymentRows(report.payment_totals||{})+'<h4>Mode de paiement des dépenses</h4>'+paymentRows(report.expense_payment_totals||{})+'</div><p class="muted">Bénéfices, export PDF et transmission disponibles après synchronisation.</p></div>';
    }
    const snapshot = report.snapshot || {};

    const payments = report.payment_totals ||
      snapshot.payment_totals || {};

    const expensePayments = report.expense_payment_totals ||
      snapshot.expense_payment_totals || {};

    const emailStatus = report.email_status || "pending";

    let emailLabel = "Non envoyé";

    if (emailStatus === "sent") {
      emailLabel = "Email envoyé";
    } else if (emailStatus === "failed") {
      emailLabel = "Échec de l'envoi";
    } else if (emailStatus === "sending") {
      emailLabel = "Envoi en cours";
    }

    const cashierReadOnly = ["cashier", "viewer"].includes(window.SamaStaffSession?.getActiveProfile?.()?.role);
    const retryButton = !cashierReadOnly && emailStatus === "failed"
      ? `
        <button
          type="button"
          class="button secondary"
          data-retry-report="${escapeHTML(report.id)}"
        >
          Renvoyer le rapport par email
        </button>
      `
      : "";

    return `
      <div class="report-detail">

        <h3>Détails de la clôture</h3>

        <div class="report-section">
          <h4>Informations générales</h4>

          <div class="report-line">
            <span>Date commerciale</span>
            <strong>${escapeHTML(report.business_date || "—")}</strong>
          </div>

          <div class="report-line">
            <span>Ouverture</span>
            <strong>${escapeHTML(formatDate(report.opened_at || snapshot.opened_at))}</strong>
          </div>

          <div class="report-line">
            <span>Fermeture</span>
            <strong>${escapeHTML(formatDate(report.closed_at || snapshot.closed_at))}</strong>
          </div>

          <div class="report-line">
            <span>Fond de caisse initial</span>
            <strong>${money(snapshot.opening_amount ?? report.opening_amount)}</strong>
          </div>
        </div>

        <div class="report-section">
          <h4>Ventes</h4>

          <div class="report-line">
            <span>Nombre de ventes</span>
            <strong>${number(report.sales_count ?? snapshot.sales_count)}</strong>
          </div>

          <div class="report-line">
            <span>Total des ventes</span>
            <strong>${money(report.sales_total ?? report.total_sales ?? snapshot.sales_total)}</strong>
          </div>
          <div class="report-line">
            <span>Retours et remboursements</span>
            <strong>${money(report.returns_total ?? snapshot.returns_total)} · ${number(report.returns_count ?? snapshot.returns_count)} retour(s)</strong>
          </div>
          <div class="report-line">
            <span>Chiffre d'affaires net</span>
            <strong>${money(report.net_sales_total ?? (number(report.sales_total ?? report.total_sales ?? snapshot.sales_total) - number(report.returns_total ?? snapshot.returns_total)))}</strong>
          </div>
          <div class="report-line">
            <span>Remboursements espèces</span>
            <strong>${money(report.cash_refunds_total ?? snapshot.cash_refunds_total)}</strong>
          </div>

          <h4>Répartition des paiements</h4>
          ${paymentRows(payments)}
        </div>

        <div class="report-section">
          <h4>Dépenses</h4>

          <div class="report-line">
            <span>Total des dépenses</span>
            <strong>${money(report.expenses_total ?? snapshot.expenses_total)}</strong>
          </div>

          <h4>Mode de paiement des dépenses</h4>
          ${paymentRows(expensePayments)}
        </div>

        <div class="report-section">
          <h4>Résultat financier</h4>

          <div class="report-line">
            <span>Coût des marchandises</span>
            <strong>${money(report.cost_of_goods ?? snapshot.cost_of_goods)}</strong>
          </div>

          <div class="report-line">
            <span>Bénéfice brut</span>
            <strong>${money(report.gross_profit ?? snapshot.gross_profit)}</strong>
          </div>

          <div class="report-line">
            <span>Bénéfice net</span>
            <strong>${money(report.net_profit ?? snapshot.net_profit)}</strong>
          </div>
        </div>

        <div class="report-section">
          ${dailySectionsHtml(report)}
          <h4>Contrôle de caisse</h4>
          ${reportCheckLine({...snapshot,...report})}
          ${reportCashRows({cash_purchases:snapshot.cash_purchases})}
          <div class="report-line"><span>Crédits encaissés</span><strong>${money(report.credit_collected ?? snapshot.credit_collected ?? 0)}</strong></div>

          <div class="report-line">
            <span>Espèces attendues</span>
            <strong>${money(report.cash_expected ?? snapshot.cash_expected)}</strong>
          </div>

          <div class="report-line">
            <span>Espèces comptées</span>
            <strong>${money(report.cash_counted ?? snapshot.cash_counted)}</strong>
          </div>

          <div class="report-line">
            <span>Écart de caisse</span>
            <strong>${money(report.cash_difference ?? snapshot.cash_difference)}</strong>
          </div>
        </div>

        <div class="report-section">
          <h4>Transmission du rapport</h4>

          <div class="report-line">
            <span>Statut email</span>
            <strong>${escapeHTML(emailLabel)}</strong>
          </div>

          ${report.email_sent_at || report.sent_at ? `
            <div class="report-line">
              <span>Envoyé le</span>
              <strong>${escapeHTML(formatDate(report.email_sent_at || report.sent_at))}</strong>
            </div>
          ` : ""}

          ${report.email_error ? `
            <p class="report-error">
              ${escapeHTML(report.email_error)}
            </p>
          ` : ""}

          ${retryButton}
        </div>

        ${cashierReadOnly ? "" : `
        <div class="report-actions">
          <button
            type="button"
            class="button secondary"
            data-share-report="${escapeHTML(report.id)}"
          >
            Partager sur WhatsApp
          </button>
        </div>`}

      </div>
    `;
  }

  /* ============================================================
     HISTORIQUE DES RAPPORTS JOURNALIERS
     ============================================================ */

  function renderLatestDailyReport(reports) {
    const actions=$("reportsLatestActions"),description=$("reportsLatestDescription");
    if(!actions||!description)return;
    const today=getDakarDateKey();
    const report=(reports||[]).find(r=>r.business_date===today||r.closed_at?.slice(0,10)===today);
    description.textContent=report?"Caisse du "+report.business_date.split("-").reverse().join("/"):"Aucun rapport du jour disponible.";
    if(!report){actions.innerHTML='<button type="button" class="button secondary" data-report-shortcut="daily">Consulter les archives</button>';return;}
    const id=escapeHTML(report.id),canExport=["owner","manager"].includes(window.SamaStaffSession?.getActiveProfile?.()?.role)&&!report.local_pending;
    actions.innerHTML='<button type="button" class="button primary" data-report-latest-open="'+id+'">Voir le rapport</button>'+(canExport?'<button type="button" class="button secondary" data-export-daily="'+id+'">Exporter PDF</button><button type="button" class="button secondary" data-share-report="'+id+'">WhatsApp</button>':'');
  }

  function renderReports(reports = currentReports) {
    const target = $("reportsList");

    if (!target) return;

    const visible = filteredReports(reports || []);
    renderLatestDailyReport(currentReports);

    const weeklySection = target.querySelector(
      ".weekly-reports-section"
    );

    if (weeklySection) {
      weeklySection.remove();
    }

    const cashierReadOnly = ["cashier", "viewer"].includes(window.SamaStaffSession?.getActiveProfile?.()?.role);

    if (!visible.length) {
      target.innerHTML = `
        <div class="record">
          <p class="muted">${currentReports.length ? "Aucun rapport pour ces filtres." : "Aucun rapport de clôture enregistré."}</p>
        </div>
      `;

      if (!cashierReadOnly) renderWeeklySection();
      return;
    }

    target.innerHTML = visible.map((report) => {
      const opened = formatDate(report.opened_at);
      const closed = formatDate(report.closed_at);

      const status = report.email_status || "pending";

      let statusLabel = "Email non envoyé";
      let statusClass = "muted";

      if (status === "sent") {
        statusLabel = "Email envoyé";
        statusClass = "success";
      } else if (status === "failed") {
        statusLabel = "Échec email — renvoi possible";
        statusClass = "danger";
      } else if (status === "sending") {
        statusLabel = "Email en cours d'envoi";
      }

      if(report.local_pending){statusLabel="Rapport provisoire — synchronisation en attente";statusClass="muted";}
      const detailsOpen = reportDetailsOpen === report.id;

      return `
        <article class="record report-record">

          <div class="report-record-header">
            <div>
              <strong>
                <span>Clôture du</span> ${escapeHTML(report.business_date || "Date inconnue")}
              </strong>

              <small class="muted">
                Ouverture : ${escapeHTML(opened)}
              </small>

              <small class="muted">
                Fermeture : ${escapeHTML(closed)}
              </small>
            </div>

            <div class="report-record-total">
              <strong>
                ${money(report.net_sales_total ?? (number(report.sales_total ?? report.total_sales)-number(report.returns_total)))}
              </strong>

              <small class="${statusClass}">
                ${escapeHTML(statusLabel)}
              </small>
            </div>
          </div>

          <div class="report-record-actions">

            <button
              type="button"
              class="button secondary"
              data-toggle-report="${escapeHTML(report.id)}"
            >
              ${detailsOpen ? "Masquer les détails" : "Voir le rapport"}
            </button>

${cashierReadOnly || report.local_pending ? "" : `
            <button type="button" class="button secondary" data-export-daily="${escapeHTML(report.id)}">Exporter PDF</button>
            <button
              type="button"
              class="button secondary"
              data-share-report="${escapeHTML(report.id)}"
            >
              WhatsApp
            </button>

            ${status === "failed" ? `
              <button
                type="button"
                class="button secondary"
                data-retry-report="${escapeHTML(report.id)}"
              >
                Renvoyer email
              </button>
            ` : ""}`}

          </div>

          ${detailsOpen ? renderReportDetails(report) : ""}

        </article>
      `;
    }).join("");

    const role = window.SamaStaffSession?.getActiveProfile?.()?.role;
    if (!["cashier", "viewer"].includes(role)) renderWeeklySection();
  }

 function clearCashAudit(){
   const el=$("cashAudit");
   if(el){el.hidden=true;el.open=false;el.querySelector("div").textContent=""}
 }
 window.addEventListener("sama:profile-changed",clearCashAudit);
 async function showCashAudit(valid){
   const el=$("cashAudit");
   if(!el||!valid()||!(window.samaOnline?.()??navigator.onLine))return;
   const {data,error}=await getClient().rpc("cash_review_summary",{p_business:getBusinessId(),p_token:window.SamaStaffSession.getSessionToken()});
   if(!valid()||error||!data?.length)return;
   el.querySelector("summary").textContent=offlineCopy("Caisse · vérifications nécessaires","Register · review needed","Kees · seetal lii");
   const list=el.querySelector("div");list.replaceChildren();
   for(const row of data){
     const line=document.createElement("p");
     line.textContent=row.day.split("-").reverse().join("/")+" · "+(row.kind==="sales"?row.n+offlineCopy(" vente(s) hors caisse"," sale(s) outside shifts"," njaay yu bokkul ci kees bi"):offlineCopy("Rapport à comparer à l’historique","Check report against history","Seetal ràppoor bi ak njaay yi"));
     list.append(line);
   }
   el.hidden=false;
 }
 async function loadReports() {
  clearCashAudit();
  // Le caissier consulte les rapports journaliers, sans gestion ni renvoi.
  const role = window.SamaStaffSession?.getActiveProfile?.()?.role;
  const cashierReadOnly = role === "cashier" || role === "viewer";

  try {
    const valid = reportContext();
    if (typeof isStarterSubscription === "function" && isStarterSubscription() && !["manager","owner"].includes(role)) return [];
    const reports = await getDailyReports();
    if (!valid()) return [];

    if (!cashierReadOnly) {
      await checkBusinessOwner();
      const tasks = [getWeeklyReports(), getPeriodicReports()];
      if(role==="owner")tasks.push(showCashAudit(valid));
      if (isBusinessOwner) tasks.push(loadWeeklyRecipients());
      const outcomes=await Promise.allSettled(tasks);
      for(const outcome of outcomes)if(outcome.status==="rejected")console.warn("Rapports complémentaires indisponibles",outcome.reason);
    } else {
      currentWeeklyReports = [];
      currentWeeklyRecipients = [];
      currentPeriodicReports = [];
      $("weeklyReportsList")?.replaceChildren();
      $("periodicReportsList")?.replaceChildren();
    }

    if (!valid()) return [];
    currentReports = reports || [];
    renderReports();
    if (!cashierReadOnly) renderPeriodicReports();

    return currentReports;

  } catch (error) {
    console.error("Chargement des rapports :", error);

    setMessage(
      "Impossible de charger les rapports : " +
      getErrorMessage(error),
      true
    );

    throw error;
  }
}
  /* ============================================================
     RENVOI MANUEL DES EMAILS EN ÉCHEC
     ============================================================ */

  async function retryReportEmail(reportId) {
    const role = window.SamaStaffSession?.getActiveProfile?.()?.role;
    if (!["owner", "manager"].includes(role)) return;
    if (reportBusy) return;

    const report = currentReports.find(
      (item) => item.id === reportId
    );

    if (!report) {
      setMessage("Rapport introuvable.", true);
      return;
    }

    const same=reportContext();
    reportBusy = true;

    setMessage("Nouvelle tentative d'envoi du rapport...");

    try {
      const response=await sendReportEmail(reportId);
      const state=reportDeliveryState(response);
      if(same())setMessage(reportDeliveryMessage(state),!["sent","already"].includes(state));

    } catch (error) {
      if(!same())return;

      setMessage(
        "Échec du renvoi : " + getErrorMessage(error),
        true
      );

    } finally {
      reportBusy = false;

      try {
        if(same())await loadReports();
      } catch (error) {
        console.error(error);
      }
    }
  }

  /* ============================================================
     ÉVÉNEMENTS DE L'HISTORIQUE JOURNALIER
     ============================================================ */

  function setupReportEvents() {
    const target = $("reportsList");

    if (!target || target.dataset.featuresReady === "true") {
      return;
    }

    target.dataset.featuresReady = "true";

    document.addEventListener("click", async (event) => {
      const latest = event.target.closest("[data-report-latest-open]");
      if(latest){resetReportFilters();reportDetailsOpen=latest.dataset.reportLatestOpen;renderReports();window.samaOpenReportArchive?.("daily");return;}
      const toggle = event.target.closest("[data-toggle-report]");
      const share = event.target.closest("[data-share-report]");
      const retry = event.target.closest("[data-retry-report]");
      const weeklyRetry=event.target.closest("[data-retry-weekly]");
      if(weeklyRetry){
        const row=currentWeeklyReports.find(x=>x.id===weeklyRetry.dataset.retryWeekly);
        const valid=reportContext();
        if(weeklyBusy||!row||row.business_id!==getBusinessId()||row.email_status!=="failed"||window.SamaStaffSession?.getActiveProfile?.()?.role!=="owner")return;
        if(!confirm(offlineCopy("Régénérer ce rapport et relancer l’e-mail aux destinataires hebdomadaires ?","Regenerate and resend to weekly recipients?","Sosaat rapoor bi te yónneewaat ko ci imeel ?")+" "+row.week_end))return;
        weeklyRetry.disabled=true;
        try{
          const state=reportDeliveryState(await generateWeeklyReport(row.week_end),true);
          if(valid())setMessage(reportDeliveryMessage(state),!["already","sent"].includes(state));
        }catch{if(valid())setMessage(reportDeliveryMessage("unknown"),true)}
        finally{weeklyRetry.disabled=false}
        return;
      }
      const exportWeekly = event.target.closest("[data-export-weekly]");
      const exportPeriodic = event.target.closest("[data-export-periodic]");
      const exportDaily = event.target.closest("[data-export-daily]");

      if (exportDaily) {
        exportReportPdf(currentReports.find(item => item.id === exportDaily.dataset.exportDaily), "daily");
        return;
      }
      if (exportWeekly) {
        exportReportPdf(currentWeeklyReports.find(item => item.id === exportWeekly.dataset.exportWeekly), "weekly");
        return;
      }
      if (exportPeriodic) {
        exportReportPdf(currentPeriodicReports.find(item => item.id === exportPeriodic.dataset.exportPeriodic), "periodic");
        return;
      }

      if (toggle) {
        const id = toggle.dataset.toggleReport;

        reportDetailsOpen = reportDetailsOpen === id
          ? null
          : id;

        renderReports();

        return;
      }

      if (share) {
        const role = window.SamaStaffSession?.getActiveProfile?.()?.role;
        if (!["owner", "manager"].includes(role)) return;
        shareWhatsApp(share.dataset.shareReport);
        return;
      }

      if (retry) {
        const button = retry;

        button.disabled = true;

        try {
          await retryReportEmail(button.dataset.retryReport);
        } finally {
          button.disabled = false;
        }
      }
    });
  }

  /* ============================================================
     FILTRES DES RAPPORTS
     ============================================================ */

  function setupReportFilters() {
    $("clearReportFilters")?.addEventListener("click",()=>{resetReportFilters();renderReports();});
    if ($("reportSearch")) {
      $("reportSearch").addEventListener("input", filterReports);
    }

    if ($("reportStatusFilter")) {
      $("reportStatusFilter").addEventListener("change", filterReports);
    }

    if ($("reportDateFilter")) {
      $("reportDateFilter").addEventListener("change", filterReports);
    }
  }

  function filterReports() { renderReports(); }
  function filteredReports(reports) {
    const search = ($("reportSearch")?.value || "")
      .trim()
      .toLowerCase();

    const status = $("reportStatusFilter")?.value || "";
    const date = $("reportDateFilter")?.value || "";

    return reports.filter((report) => {
      const reportDate = report.business_date || "";
      const reportStatus = report.local_pending ? "local" : report.email_status || "pending";

      const matchesSearch =
        !search || reportDate.toLowerCase().includes(search) || reportDate.split("-").reverse().join("/").includes(search);

      const matchesStatus =
        !status || reportStatus === status;

      const matchesDate =
        !date || reportDate === date;

      return matchesSearch && matchesStatus && matchesDate;
    });


  }

  /* ============================================================
     INITIALISATION
     ============================================================ */

  function init() {
    setupReportEvents();
    setupReportFilters();
    setupWeeklyRecipientEvents();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  /* ============================================================
     API PUBLIQUE UTILISÉE PAR app.js
     ============================================================ */

  app.money = money;
  app.businessDate = businessDate;

  app.getTodayRegister = getTodayRegister;
  app.getDailyReports = getDailyReports;
  app.normalizeLegacyDaily = normalizeLegacyDaily;

  app.getCashTotals = getCashTotals;
  app.getDailyPaymentTotals = getDailyPaymentTotals;
  app.getDailyCashRegister = getDailyCashRegister;

  app.openRegister = openRegister;
  app.closeRegister = closeRegister;
  app.refreshRegister = refreshRegister;

  app.renderReports = renderReports;
  app.loadReports = loadReports;

  app.sendReportEmail = sendReportEmail;
  app.retryReportEmail = retryReportEmail;

  app.shareWhatsApp = shareWhatsApp;

  app.getPeriodicReports = getPeriodicReports;
  app.renderPeriodicReports = renderPeriodicReports;
  app.getWeeklyReports = getWeeklyReports;
  app.loadWeeklyReports = loadWeeklyReports;
  app.loadWeeklyRecipientsSettings = async function () {
    await checkBusinessOwner();
    if (isBusinessOwner) await loadWeeklyRecipients();
    renderWeeklyRecipientsSettings();
  };
  app.generateWeeklyReport = generateWeeklyReport;
  app.addWeeklyRecipient = addWeeklyRecipient;
  app.removeWeeklyRecipient = removeWeeklyRecipient;

})(window.SamaFeatures);


