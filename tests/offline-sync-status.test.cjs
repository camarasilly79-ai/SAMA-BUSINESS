const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync("app.js", "utf8");

function loadHelper(startMarker, endMarker, exportName, helperName) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.notEqual(start, -1, startMarker + " must exist");
  assert.notEqual(end, -1, endMarker + " must follow " + startMarker);
  const context = {};
  vm.runInNewContext(
    source.slice(start, end) +
      "\nglobalThis." + exportName + " = " + helperName + ";",
    context
  );
  return context[exportName];
}

const statusHelpersStart = source.indexOf("function getHttpStatus(error)");
// Only evaluate the status helpers. Browser initialization follows further down.
const statusHelpersEnd = source.indexOf("\n}", source.indexOf("function isPermanentSyncFailure(", statusHelpersStart));
assert.notEqual(statusHelpersStart, -1, "getHttpStatus must exist");
assert.ok(statusHelpersEnd > statusHelpersStart, "status helpers must be complete");
const statusContext = {};
vm.runInNewContext(
  source.slice(statusHelpersStart, statusHelpersEnd + 2) +
    "\nglobalThis.getHttpStatus = getHttpStatus; globalThis.isPermanentSyncFailure = isPermanentSyncFailure;",
  statusContext
);

test("extracts HTTP status from supported Supabase error shapes", () => {
  assert.equal(statusContext.getHttpStatus({ status: 403 }), 403);
  assert.equal(statusContext.getHttpStatus({ context: { status: 422 } }), 422);
  assert.equal(statusContext.getHttpStatus({ response: { status: 409 } }), 409);
  assert.equal(statusContext.getHttpStatus({ cause: { status: 401 } }), 401);
  assert.equal(statusContext.getHttpStatus({ cause: { context: { status: 429 } } }), 429);
  assert.equal(statusContext.getHttpStatus(new Error("network failure")), 0);
});

test("classifies permanent client rejections", () => {
  for (const status of [400, 403, 404, 409, 422]) {
    assert.equal(statusContext.isPermanentSyncFailure({ status }), true, String(status));
  }
});

test("keeps temporary/authentication/server responses retryable", () => {
  for (const status of [0, 401, 408, 425, 429, 500, 502, 503]) {
    assert.equal(statusContext.isPermanentSyncFailure({ status }), false, String(status));
  }
});

const shouldProtect = loadHelper(
  "function shouldProtectLocalRecordFromCloudMerge(operation)",
  "async function mergeLocalRecords(",
  "shouldProtectLocalRecordFromCloudMerge",
  "shouldProtectLocalRecordFromCloudMerge"
);

test("blocked operations no longer protect rejected local data from cloud merge", () => {
  assert.equal(shouldProtect({ status: "blocked" }), false);
  assert.equal(shouldProtect({ status: "pending" }), true);
  assert.equal(shouldProtect({}), true);
  assert.equal(shouldProtect(null), false);

  const mergeEnd = source.indexOf("async function queueSyncOperation");
  const mergeSource = source.slice(source.indexOf("async function mergeLocalRecords"), mergeEnd);
  assert.match(
    mergeSource,
    /if \(!shouldProtectLocalRecordFromCloudMerge\(operation\)\) return;/
  );
});

const belongsToBusiness = loadHelper(
  "function belongsToCurrentBusiness(record, businessId)",
  "function all(storeName)",
  "belongsToCurrentBusiness",
  "belongsToCurrentBusiness"
);

test("local records are visible only to their owning business", () => {
  assert.equal(belongsToBusiness({ business_id: "shop-A" }, "shop-A"), true);
  assert.equal(belongsToBusiness({ business_id: "shop-B" }, "shop-A"), false);
  assert.equal(belongsToBusiness({ business_id: null }, "shop-A"), false);
  assert.equal(belongsToBusiness({}, "shop-A"), false);
  assert.equal(belongsToBusiness({ business_id: "shop-A" }, null), false);
});

test("business data reads apply the strict ownership predicate", () => {
  const allStart = source.indexOf("function all(storeName)");
  const allEnd = source.indexOf("function put(storeName", allStart);
  const allSource = source.slice(allStart, allEnd);
  assert.match(
    allSource,
    /records\.filter\(\(record\) =>\s*belongsToCurrentBusiness\(record, currentBusinessId\)\s*\)/
  );
  assert.doesNotMatch(allSource, /!record\.business_id\s*\|\|/);
});

test("a sale reuses one generated ID for the local record and queued server payload", () => {
  const saleStart = source.indexOf("async function addSale(event)");
  const saleEnd = source.indexOf("async function addExpense(event)", saleStart);
  assert.notEqual(saleStart, -1);
  assert.notEqual(saleEnd, -1);
  const saleSource = source.slice(saleStart, saleEnd);
  assert.match(saleSource, /const saleId = uuid\(\);/);
  assert.match(saleSource, /id: saleId,/);
  assert.match(saleSource, /sale_id: saleId,/);
  assert.match(saleSource, /action: "create_sale_idempotent"/);
});

// Simulate request ordering and atomic commits without touching browser data.
function sandbox78(role="manager") {
  const data={products:{},sales:{},expenses:{},sync_queue:{},app_context:{}};
  const profile={role}, calls=[];
  const context={window:null,CustomEvent,dispatchEvent(){},navigator:{onLine:true},setInterval(){},clearInterval(){},IDBKeyRange:{bound:(lower,upper)=>({lower,upper})},addEventListener(){},
    document:{getElementById:()=>null,addEventListener(){},querySelectorAll:()=>[]},
    console:{warn(){},error(){},log(){}},queueMicrotask,Date,Intl};
  context.window=context;
  vm.createContext(context);
  vm.runInContext(source.split("/* DÉMARRAGE APRÈS CHARGEMENT DU HTML")[0],context);
  context.SamaStaffSession={getActiveProfile:()=>profile,getSessionToken:()=>"test"};
  context.realGateway=context.SamaGateway;
  context.SamaGateway={call:async action=>{calls.push(action);return []}};
  context.database={transaction(names){
    const copy=structuredClone(data);
    let pending=0, aborted=false;
    function schedule(result){
      const request={result};pending++;
      queueMicrotask(()=>{
        if(aborted)return;request.onsuccess?.();if(aborted)return;
        if(--pending===0){Object.assign(data,copy);tx.oncomplete?.()}
      });
      return request;
    }
    const tx={abort(){aborted=true;queueMicrotask(()=>tx.onabort?.())},objectStore(name){
      assert.ok(names.includes(name));
      const rows=copy[name];
      return {get:id=>schedule(rows[id]),getAll:range=>schedule(Object.values(rows).filter(row=>!range||(row.id>=range.lower&&row.id<=range.upper))),
        put:row=>{rows[row.id]=row;return schedule(row.id)},
        delete:id=>{delete rows[id];return schedule()}};
    }};
    return tx;
  }};
  context.all=async name=>Object.values(data[name]);
  context.put=async (name,row)=>{data[name][row.id]=row};
  context.getLocalRecord=async (name,id)=>data[name][id];
  context.deleteLocal=async (name,id)=>{delete data[name][id]};
  vm.runInContext('currentBusinessId="A";db=database;',context);
  return {data,profile,calls,context};
}

test("permanent sale rejection restores each item only once for single and cart sales", async()=>{
  for(const cart of [false,true]){
    const {context:c,data:d}=sandbox78();
    const lines=[{product_id:"p",quantity:2},{product_id:"q",quantity:3}];
    d.products.p={business_id:"A",id:"p",stock:5};
    d.products.q={business_id:"A",id:"q",stock:1};
    const op=d.sync_queue.a={id:"a",business_id:"A",entity:"sale",payload:{sale_id:"s",...(cart?{lines}:lines[0])}};
    d.sales.s={id:"s",business_id:"A",sync_status:"pending"};
    await c.recordPermanentSyncFailure(op,1,new Error("conflict"));
    await c.recordPermanentSyncFailure(op,2,new Error("conflict"));
    assert.equal(d.products.p.stock,7);assert.equal(d.products.q.stock,cart?4:1);
    assert.equal(d.sales.s.sync_status,"rejected");assert.equal(d.sync_queue.a.status,"blocked");
  }
});

test("viewer and cashier leave manager expense pending",async()=>{
  for(const role of ["viewer","cashier"]){
    const {context:c,data:d,calls}=sandbox78(role);
    d.sync_queue.e={id:"e",entity:"expense",action:"create_expense_idempotent",business_id:"A",payload:{expense_id:"e"},status:"pending"};
    await c.syncPendingOperations();
    assert.equal(calls.length,0);assert.equal(d.sync_queue.e.status,"pending");
  }
});

test("403 on queued sale preserves quantity and pending state",async()=>{
  const {context:c,data:d}=sandbox78();
  d.sync_queue.a={id:"a",entity:"sale",action:"create_cart_sale",business_id:"A",payload:{sale_id:"s"}};
  d.sales.s={id:"s",business_id:"A",sync_status:"pending"};
  c.SamaGateway.call=async()=>{throw Object.assign(new Error("permission"),{status:403})};
  await c.syncPendingOperations();
  assert.equal(d.sync_queue.a.attempts,1);assert.equal(d.sync_queue.a.status,"pending");
  assert.equal(d.sales.s.sync_status,"pending");
});

test("cloud refresh preserves pending cart, unrelated records and other shops",async()=>{
  const {context:c,data:d,profile}=sandbox78();
  d.products.p={business_id:"A",id:"p",stock:5};
  d.products.q={business_id:"B",id:"q",stock:3};
  d.sync_queue.a={business_id:"A",entity:"sale",payload:{lines:[{product_id:"p"}]}};
  const rows=["p","q","r"].map(id=>({business_id:"A",id,stock:8}));
  await c.mergeLocalRecords("products",rows,"A",profile);
  assert.equal(d.products.p.stock,5);assert.equal(d.products.q.stock,3);assert.equal(d.products.r.stock,8);
  await c.mergeLocalRecords("products",[{business_id:"A",id:"r",stock:2}],"A",{role:"manager"});
  assert.equal(d.products.r.stock,8);
});

test("cart return belongs to the right sale and line",async()=>{
  const {context:c,data:d}=sandbox78();
  c.SamaGateway.call=async name=>name==="get_sales"?[{business_id:"A",id:"s",sale_items:[{id:"a"},{id:"b"}],sale_returns:[{id:"r",quantity:1,refund_amount:800}]}]:[{id:"r",business_id:"A",sale_id:"s",sale_item_id:"b"}];
  await c.syncSalesFromCloud();
  assert.equal(d.sales.s.items[0].returnedQuantity,0);
  assert.equal(d.sales.s.items[1].returnedAmount,800);
});

test("late closure response stays with original shop",async()=>{
  const {context:c,data:d}=sandbox78();
  d.sync_queue.k={id:"k",business_id:"A",entity:"cash",action:"close_register_offline",payload:{register_id:"reg",occurred_at:"2026-12-13T19:00:00Z"}};
  c.SamaGateway.call=async()=>{vm.runInContext('currentBusinessId="B"',c);return [{id:"rep",register_id:"reg",business_id:"A",business_date:"2026-12-13"}]};
  await c.syncPendingOperations();
  assert.equal(d.sync_queue["report-send:rep"].business_id,"A");
  assert.equal(d.sync_queue["weekly-generate:A:2026-12-13"].business_id,"A");
});

test("sync queue skips operations owned by another business before calling the Gateway", () => {
  const syncStart = source.indexOf("async function drainPending(");
  const syncEnd = source.indexOf("SAMA BUSINESS — FRAGMENT 20", syncStart);
  const syncSource = source.slice(syncStart, syncEnd);
  const ownershipGuard = syncSource.indexOf("if (operation.business_id !== currentBusinessId) continue;");
  const gatewayCall = syncSource.indexOf("window.SamaGateway.call");
  assert.notEqual(ownershipGuard, -1);
  assert.notEqual(gatewayCall, -1);
  assert.ok(ownershipGuard < gatewayCall);
});

test("server sale retries are idempotent and reject changed payloads", () => {
  const sql = fs.readFileSync("supabase/sql/idempotent_financial_operations.sql", "utf8");
  const saleStart = sql.indexOf("create or replace function app_private.gateway_create_sale_idempotent");
  const expenseStart = sql.indexOf("create or replace function app_private.gateway_create_expense_idempotent", saleStart);
  assert.notEqual(saleStart, -1);
  assert.notEqual(expenseStart, -1);
  const saleSql = sql.slice(saleStart, expenseStart);
  assert.match(saleSql, /pg_advisory_xact_lock/);
  assert.match(saleSql, /v_existing\.payment_method is distinct from p_payment_method/);
  assert.match(saleSql, /v_item\.product_id is distinct from p_product_id/);
  assert.match(saleSql, /v_item\.quantity is distinct from p_quantity/);
  assert.match(saleSql, /return p_sale_id;/);
  assert.match(saleSql, /set stock_quantity = stock_quantity - p_quantity/);
});

const recoveryStart = source.indexOf("function summarizeLegacyLocalData(snapshot)");
const recoveryEnd = source.indexOf("async function refreshLegacyRecoveryPanel()", recoveryStart);
assert.notEqual(recoveryStart, -1, "legacy recovery summary must exist");
assert.notEqual(recoveryEnd, -1, "legacy recovery summary must end before panel refresh");
const recoveryContext = { currentBusinessId: "shop-A" };
vm.runInNewContext(
  source.slice(recoveryStart, recoveryEnd) +
    "\nglobalThis.summarizeLegacyLocalData = summarizeLegacyLocalData;",
  recoveryContext
);

test("legacy recovery counts only unassigned records and current-business queue links", () => {
  const summary = recoveryContext.summarizeLegacyLocalData({
    products: [
      { id: "orphan-product" },
      { id: "product-A", business_id: "shop-A" },
      { id: "product-B", business_id: "shop-B" }
    ],
    sales: [
      { id: "orphan-sale" },
      { id: "sale-B", business_id: "shop-B" }
    ],
    expenses: [{ id: "orphan-expense" }],
    sync_queue: [
      { entity: "product", payload: { product_id: "orphan-product" } },
      { entity: "sale", payload: { sale_id: "sale-B" } },
      { entity: "expense", payload: { expense_id: "missing-expense" } }
    ]
  });

  assert.equal(summary.products, 1);
  assert.equal(summary.sales, 1);
  assert.equal(summary.expenses, 1);
  assert.equal(summary.otherBusiness, 2);
  assert.equal(summary.queue, 3);
  assert.equal(summary.recoverableQueue, 1);
  assert.equal(summary.unmatchedQueue, 2);
});

test("legacy recovery requires an owner, a backup and explicit confirmation", () => {
  const recoveryStart = source.indexOf("async function recoverLegacyLocalData()");
  const recoveryEnd = source.indexOf("async function startApplication()", recoveryStart);
  const recoverySource = source.slice(recoveryStart, recoveryEnd);
  assert.match(recoverySource, /if \(!isActiveBusinessOwner\(\)\)/);
  assert.match(recoverySource, /legacyRecoveryBackupReadyForBusiness !== currentBusinessId/);
  assert.match(recoverySource, /window\.confirm\(/);
  assert.match(recoverySource, /const targetBusinessId = currentBusinessId/);
  assert.match(recoverySource, /record\.business_id === targetBusinessId/);
  assert.match(recoverySource, /business_id: targetBusinessId/);
});

test("legacy recovery never attaches an orphan queue item without a matching local record", () => {
  const matchStart = source.indexOf("function operationMatchesLocalBusinessRecord(operation, ids)");
  const matchEnd = source.indexOf("async function recoverLegacyLocalData()", matchStart);
  assert.notEqual(matchStart, -1);
  const matchSource = source.slice(matchStart, matchEnd);
  assert.match(matchSource, /ids\.product\.has\(payload\.product_id\)/);
  assert.match(matchSource, /ids\.sale\.has\(payload\.sale_id\)/);
  assert.match(matchSource, /ids\.expense\.has\(payload\.expense_id\)/);
  assert.match(matchSource, /return false;/);
});

test("legacy recovery requires the exact unchanged backup snapshot", () => {
  const backupStart = source.indexOf("async function downloadLegacyLocalBackup()");
  const recoveryStart = source.indexOf("async function recoverLegacyLocalData()", backupStart);
  const recoveryEnd = source.indexOf("async function startApplication()", recoveryStart);
  const backupSource = source.slice(backupStart, recoveryStart);
  const recoverySource = source.slice(recoveryStart, recoveryEnd);

  assert.match(backupSource, /legacyRecoveryBackupSnapshotSignature = JSON\.stringify\(scopedSnapshot\)/);
  assert.match(recoverySource, /buildLegacyRecoverySnapshot\(snapshot, targetBusinessId\)\) !== legacyRecoveryBackupSnapshotSignature/);
  assert.match(recoverySource, /Télécharge une nouvelle sauvegarde/);
  assert.match(recoverySource, /tx\.abort\(\)/);
});

test("legacy recovery transaction only assigns records without a business_id", () => {
  const recoveryStart = source.indexOf("async function recoverLegacyLocalData()");
  const recoveryEnd = source.indexOf("async function startApplication()", recoveryStart);
  const recoverySource = source.slice(recoveryStart, recoveryEnd);
  assert.match(recoverySource, /if \(!record\.business_id\)\s*\{\s*store\.put\(\{ \.\.\.record, business_id: targetBusinessId \}\)/);
  assert.match(recoverySource, /!operation\.business_id\s*&&\s*operationMatchesLocalBusinessRecord\(operation, ids\)/);
  assert.match(recoverySource, /record\.business_id === targetBusinessId/);
});

test("daily report email is authorized by the server-side session instead of exposing owner settings", () => {
  const sendSource = fs.readFileSync("features.js", "utf8");
  const sendStart = sendSource.indexOf("async function sendReportEmail(reportId)");
  const sendEnd = sendSource.indexOf("function buildReportText(report)", sendStart);
  const functionSource = sendSource.slice(sendStart, sendEnd);

  assert.doesNotMatch(functionSource, /get_report_settings/);
  assert.match(functionSource, /"send-cash-report"/);
  assert.match(functionSource, /"x-sama-session"/);
});

test("legacy backup excludes records and queue items belonging to other businesses", () => {
  const helperStart = source.indexOf("function buildLegacyRecoverySnapshot(snapshot, businessId)");
  const helperEnd = source.indexOf("function summarizeLegacyLocalData(snapshot)", helperStart);
  const matcherStart = source.indexOf("function operationMatchesLocalBusinessRecord(operation, ids)");
  const matcherEnd = source.indexOf("async function recoverLegacyLocalData()", matcherStart);
  assert.notEqual(helperStart, -1);
  assert.notEqual(helperEnd, -1);
  assert.notEqual(matcherStart, -1);
  assert.notEqual(matcherEnd, -1);

  const context = {};
  vm.runInNewContext(
    source.slice(helperStart, helperEnd) +
      source.slice(matcherStart, matcherEnd) +
      "\nglobalThis.buildLegacyRecoverySnapshot = buildLegacyRecoverySnapshot;",
    context
  );

  const backup = context.buildLegacyRecoverySnapshot({
    products: [
      { id: "orphan-product" },
      { id: "product-A", business_id: "shop-A" },
      { id: "product-B", business_id: "shop-B" }
    ],
    sales: [{ id: "sale-B", business_id: "shop-B" }],
    expenses: [{ id: "orphan-expense" }],
    sync_queue: [
      { id: "q-A", business_id: "shop-A" },
      { id: "q-orphan", entity: "expense", payload: { expense_id: "orphan-expense" } },
      { id: "q-other", entity: "product", payload: { product_id: "product-B" } },
      { id: "q-unmatched", entity: "sale", payload: { sale_id: "missing" } }
    ]
  }, "shop-A");

  assert.deepEqual(Array.from(backup.products, (r) => r.id), ["orphan-product", "product-A"]);
  assert.deepEqual(Array.from(backup.sales, (r) => r.id), []);
  assert.deepEqual(Array.from(backup.expenses, (r) => r.id), ["orphan-expense"]);
  assert.deepEqual(Array.from(backup.sync_queue, (r) => r.id), ["q-A", "q-orphan"]);
});

test("blocked and unassigned queue records do not stall later valid operations", () => {
  const syncStart = source.indexOf("async function drainPending(");
  const syncEnd = source.indexOf("SAMA BUSINESS — FRAGMENT 20", syncStart);
  const syncSource = source.slice(syncStart, syncEnd);

  const unassignedStart = syncSource.indexOf("if (!operation.business_id)");
  const unassignedEnd = syncSource.indexOf("if (operation.business_id !== currentBusinessId)", unassignedStart);
  const blockedStart = syncSource.indexOf('if (operation.status === "blocked")');
  const blockedEnd = syncSource.indexOf("if (operation.nextAttemptAt", blockedStart);

  assert.notEqual(unassignedStart, -1);
  assert.notEqual(blockedStart, -1);
  assert.match(syncSource.slice(unassignedStart, unassignedEnd), /continue;/);
  assert.doesNotMatch(syncSource.slice(unassignedStart, unassignedEnd), /break;/);
  assert.match(syncSource.slice(blockedStart, blockedEnd), /continue;/);
  assert.match(syncSource.slice(blockedStart, blockedEnd), /if\(operation\.entity==="cash"\) break;/);
});

const subscriptionAllowsNewWrites=loadHelper("function subscriptionAllowsNewWrites(","function requireCurrentSubscriptionWrite(","subscriptionAllowsNewWrites","subscriptionAllowsNewWrites");
test("expired and unknown plans cannot create local writes",()=>{const now=Date.parse("2026-12-12T12:00:00Z");assert.equal(subscriptionAllowsNewWrites(null,now),false);assert.equal(subscriptionAllowsNewWrites({status:"trial",trial_ends_at:"2026-12-12T12:00:00Z"},now),false);assert.equal(subscriptionAllowsNewWrites({status:"trial",trial_ends_at:"2026-12-13T00:00:00Z"},now),true);assert.equal(subscriptionAllowsNewWrites({status:"active",current_period_end:"2026-12-11T00:00:00Z"},now),false);assert.equal(subscriptionAllowsNewWrites({status:"active",promo_plan:"business",promo_started_at:"2026-12-12T00:00:00Z",promo_ends_at:"2026-12-19T00:00:00Z"},now),true);});
const deferredReport=loadHelper("function deferredReport(","async function postponeReport(","deferredReport","deferredReport");
test("offline Sunday closure queues a weekly report",()=>{
  const profile={id:"staff-A",role:"owner"};
  const report=deferredReport("shop-A",profile,"weekly_report","2026-12-13");
  assert.equal(report.entity,"weekly_report");
  assert.equal(report.action,"generate_weekly_report");
  assert.equal(report.id,"weekly-generate:shop-A:2026-12-13");
  assert.equal(report.business_id,"shop-A");
  assert.equal(report.operator_id,"staff-A");
  assert.equal(report.status,"pending");
  assert.equal(report.payload.business_id,"shop-A");
  assert.equal(report.payload.week_end,"2026-12-13");
  const closure=source.slice(source.indexOf("function cacheCashConfirmation("),source.indexOf("function acknowledgeOperation("));
  assert.match(closure,/if\(new Date\(day\+"T12:00:00Z"\)\.getUTCDay\(\)===0\)queue\.put\(deferredReport\(business,profile,"weekly_report",day\)\)/);
});
test("deferred daily report is distinct from weekly generation",()=>{
  const report=deferredReport("shop-A",{id:"staff-A",role:"cashier"},"report_delivery","report-A");
  assert.equal(report.entity,"report_delivery");
  assert.equal(report.action,"send_cash_report");
  assert.equal(report.payload.report_id,"report-A");
  assert.equal(report.id,"report-send:report-A");
  assert.equal(report.operator_role,"cashier");
});

// Exercise cryptography using a disposable test pair; production code pins the real public key.
test("offline signed grant rejects tampering, wrong identity, and expiry", async()=>{
 const {webcrypto}=require("node:crypto");const context={crypto:webcrypto,atob,TextEncoder,TextDecoder,Uint8Array};
 const begin=source.indexOf("const SAMA_OFFLINE_PUBLIC_KEY =");const end=source.indexOf("window.SamaStaffSession = (function",begin);
 vm.runInNewContext(source.slice(begin,end)+"\nglobalThis.verify = verifyOfflineAuthorization;",context);
 const keys=await webcrypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
 const publicKey=await webcrypto.subtle.exportKey("jwk",keys.publicKey);
 const now=Date.now();const identity={user_id:"u",business_id:"b",staff_id:"s",device_id:"d",sid:"session",role:"manager",plan:"starter"};
 const claims={...identity,version:2,issued:now,expires:now+7*86400000};
 const payload=Buffer.from(JSON.stringify(claims)).toString("base64url");
 const signature=Buffer.from(await webcrypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},keys.privateKey,new TextEncoder().encode(payload))).toString("base64url");
 const ticket={payload,signature};assert.ok(await context.verify(ticket,identity,now,publicKey));
 for(const field of Object.keys(identity)){
   assert.equal(await context.verify(ticket,{...identity,[field]:"other"},now,publicKey),null);
 }
 for(const changes of [{version:1},{expires:claims.expires+1},{role:"cashier"},{sid:""}]){
   const body=Buffer.from(JSON.stringify({...claims,...changes})).toString("base64url");
   const sig=Buffer.from(await webcrypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},keys.privateKey,new TextEncoder().encode(body))).toString("base64url");
   assert.equal(await context.verify({payload:body,signature:sig},{...identity,...changes},now,publicKey),null);
 }
 assert.equal(await context.verify(ticket,identity,claims.expires,publicKey),null);
 assert.equal(await context.verify({...ticket,payload:Buffer.from(JSON.stringify({...claims,expires:claims.expires+86400000})).toString("base64url")},identity,now,publicKey),null);
 assert.equal(await context.verify(ticket,identity,now),null);
});

test("unavailable return details do not interrupt sales sync or allow a second refund",async()=>{
  const {context:c,data:d}=sandbox78();
  c.SamaGateway.call=async name=>{
    if(name==="get_sale_returns")throw Error("offline");
    return [{business_id:"A",id:"s",sale_items:[{id:"a"}],sale_returns:[{id:"r",quantity:1,refund_amount:800}]}];
  };
  await c.syncSalesFromCloud();
  assert.equal(d.sales.s.returnsIncomplete,true);
  assert.equal(d.sales.s.returnedAmount,800);
  assert.match(source,/const canReturnLine = sale.payment!=="credit" && !sale.returnsIncomplete/);
});

test("offline start reads local data without asking the gateway for products, sales or expenses",async()=>{
  const {context:c,calls}=sandbox78();
  c.navigator.onLine=false;
  for(const load of [c.syncProductsFromCloud,c.syncSalesFromCloud,c.syncExpensesFromCloud])await load();
  assert.deepEqual(calls,[]);
});

test("expired profile on return to network goes to chooser once and preserves queue",async()=>{
  const {context:c,data:d}=sandbox78();
  d.sync_queue.s={id:"s",business_id:"A",entity:"sale"};
  let closed=0;
  c.SamaStaffSession.getSessionToken=()=>null;
  c.logout=async()=>{closed++};
  c.setMessage=()=>{};
  await Promise.all([c.resumeProfileSync(),c.resumeProfileSync()]);
  assert.equal(closed,1);
  assert.ok(d.sync_queue.s);
});

test("profile change interrupts reconnect before a second remote read",async()=>{
  const {context:c}=sandbox78();
  let reads=[];
  c.syncPendingOperations=async()=>{};
  c.syncProductsFromCloud=async()=>{reads.push("products");c.SamaStaffSession.getActiveProfile=()=>null};
  c.syncSalesFromCloud=async()=>reads.push("sales");
  await c.resumeProfileSync();
  assert.deepEqual(reads,["products"]);
});

test("offline reports are isolated by profile and unavailable when not cached",async()=>{
  const feature=fs.readFileSync("features.js","utf8");
  const {context:c,profile,calls}=sandbox78("cashier");
  c.getBusinessId=()=>"A";
  profile.id="one";
  vm.runInContext(feature.slice(feature.indexOf("async function readCachedBusinessData"),feature.indexOf("function localCashKey")),c);
  await c.readCachedBusinessData("get_daily_reports");
  c.navigator.onLine=false;
  await c.readCachedBusinessData("get_daily_reports");
  profile.id="two";
  await assert.rejects(c.readCachedBusinessData("get_daily_reports"),/hors connexion/);
  assert.deepEqual(calls,["get_daily_reports"]);
});

test("cold offline launch restores the last shop without an Auth request and keeps PIN locked",async()=>{
  const {context:c,data:d}=sandbox78();
  c.navigator.onLine=false;
  const session={user:{id:"owner"},access_token:"x."+Buffer.from(JSON.stringify({sub:"owner",session_id:"sid",exp:1})).toString("base64url")+".x"};
  Object.assign(c,{URL,atob,localStorage:{getItem:()=>JSON.stringify(session)}});
  d.app_context["account:owner"]={user_id:"owner",business_id:"B",business_name:"Test",subscription:{plan:"starter",status:"active",current_period_end:new Date(Date.now()+86400000).toISOString()}};
  vm.runInContext('currentUser=null;currentBusinessId=null;supabaseClient=null',c);
  c.SamaStaffSession.getActiveProfile=()=>null;
  let chooser=0;
  c.showProfileSelection=async()=>{chooser++};
  c.setMessage=()=>{};
  assert.equal(await c.restoreOfflineChooser(),true);
  assert.equal(vm.runInContext("currentBusinessId",c),"B");
  assert.equal(chooser,1);
  assert.equal(c.SamaStaffSession.getActiveProfile(),null);
  d.app_context["account:owner"].user_id="other";
  assert.equal(await c.restoreOfflineChooser(),false);
  c.localStorage.getItem=()=>null;
  assert.equal(await c.restoreOfflineChooser(),false);
  assert.equal(chooser,1);
});

test("installed PWA opens from a cached shell without a network response",async()=>{
 const scope="https://example.test/",listeners={},cache=new Map();
 const shell=fs.readFileSync("index.html","utf8");
 const env={self:{registration:{scope},location:{origin:"https://example.test"},addEventListener:(e,f)=>listeners[e]=f,skipWaiting(){}},
  caches:{open:async()=>({put:async (url,response)=>cache.set(url,response),match:async k=>cache.get(k) }),match:async r=>cache.get(r.url||r.href||r)},
  URL,Request,Response,console,fetch:async r=>new Response(r.url===scope+"index.html"?shell:r.url)};
 vm.runInNewContext(fs.readFileSync("sw.js","utf8"),env);
 let promise;
 listeners.install({waitUntil:p=>promise=p});
 await promise;
 env.fetch=async()=>{throw Error("offline")};
 const read=async(url,mode)=>{listeners.fetch({request:{method:"GET",url,mode},respondWith:p=>promise=p});return (await promise).clone().text()};
 assert.equal(await read(scope+"?source=home","navigate"),shell);
 for(const [,file] of shell.matchAll(/<script[^>]+src="([^"]+)"/g)){
   const url=new URL(file,scope).href;
   assert.equal(await read(url,"cors"),url);
 }
});

test("a server session refusal requests a new PIN only for the affected profile",async()=>{
  for(const changed of [false,true]){
    const {context:c,profile,data}=sandbox78();
    profile.id="m";
    const cleared=[];
    let closed=0;
    c.SamaStaffSession.clearRemoved=async id=>{cleared.push(id)};
    c.logout=async()=>{closed++};
    c.setMessage=()=>{};
    data.sync_queue.sale={id:"sale",business_id:"A"};
    c.fetch=async()=>{
      if(changed)c.SamaStaffSession.getSessionToken=()=>"new-session";
      return {status:401,ok:false,json:async()=>({success:false})};
    };
    await assert.rejects(c.realGateway.call("get_products"),{status:401});
    assert.equal(closed,changed?0:1);
    assert.deepEqual(cleared,changed?[]:["m"]);
    assert.ok(data.sync_queue.sale);
  }
});

function tradeFixture(role="manager"){
 const f=sandbox78(role),{context:c,profile,data:d}=f;
 profile.id="worker";c.navigator.onLine=false;
 vm.runInContext('currentSubscription={status:"active",plan:"business",current_period_end:new Date(Date.now()+86400000).toISOString()}',c);
 const day=c.getDakarDateKey(),register={id:"reg",business_id:"A",status:"open",business_date:day,local_new:true,opening_amount:1000};
 c.SamaFeatures={getTodayRegister:async()=>register};
 d.products.p={id:"p",business_id:"A",stock:3,cost:100};
 d.sales.s={id:"s",business_id:"A",status:"completed",items:[{id:"line",productId:"p",quantity:1,unitPrice:200}]};
 const buy={id:"buy",supplier:"Test",invoice:"inv",payment:"cash",lines:[{product_id:"p",unit_cost:120,quantity:3}]};
 const refund={return_id:"refund",sale_id:"s",sale_item_id:"line",quantity:1,refund_method:"cash",restock:true,reason:"Retour test"};
 return {...f,day,register,buy,refund,save:(kind,payload)=>c.saveTrade(kind,payload,profile,"A")};
}

test("offline purchase, refund and cash snapshots are committed once",async()=>{
 const {context:c,save,data:d,buy,refund,day,register}=tradeFixture();
 await save("purchase",buy);
 await save("return",refund);
 assert.equal(d.products.p.stock,7);assert.equal(d.products.p.cost,110);
 assert.equal(d.sales.s.returnedAmount,200);
 assert.equal(d.app_context["cash-purchases:A:"+day].total,360);
 assert.equal(d.app_context["cash-returns:A:"+day].data.length,1);
 assert.equal(d.sync_queue.buy.payload.register_id,"reg");
 await assert.rejects(save("purchase",buy),/déjà/);
 await assert.rejects(save("return",{...refund,return_id:"other"}),/Quantité/);
 assert.equal(d.products.p.stock,7);
 const feature=fs.readFileSync("features.js","utf8");
 Object.assign(c,{number:Number,getBusinessId:()=>"A",PAYMENT_METHODS:["cash","wave","orange_money","other"],getPeriod:()=>({start:day+"T00:00:00Z",end:new Date().toISOString()})});
 const reportStart=feature.indexOf("function reportContext()");
 const reportEnd=feature.indexOf("\n  }",reportStart);
 assert.ok(reportStart>=0 && reportEnd>reportStart);
 vm.runInContext("const reportEpoch=0;"+feature.slice(reportStart,reportEnd+4),c);
 vm.runInContext(feature.slice(feature.indexOf("async function creditCashTotal"),feature.indexOf("async function getDailyCashRegister")),c);
 assert.equal((await c.getCashTotals(register)).expectedAmount,440);
});

test("a missing product rolls back the entire purchase",async()=>{
 const {save,buy,data:d}=tradeFixture();
 buy.lines.push({product_id:"missing",quantity:3,unit_cost:45});
 await assert.rejects(save("purchase",buy),/Produit/);
 assert.equal(d.products.p.stock,3);assert.equal(Object.keys(d.sync_queue).length,0);
 assert.equal(Object.keys(d.app_context).length,0);
});

test("cashier cannot purchase, viewer cannot refund, and closed registers refuse cash movements",async()=>{
 const a=tradeFixture("cashier"),b=tradeFixture("viewer"),m=tradeFixture();
 await assert.rejects(a.save("purchase",a.buy),/autorisé/);
 await assert.rejects(b.save("return",b.refund),/autorisé/);
 m.register.status="closed";
 await assert.rejects(m.save("return",m.refund),/caisse/);
 await assert.rejects(m.save("purchase",m.buy),/caisse/);
 await a.save("return",a.refund);
 assert.equal(a.data.products.p.stock,4);
});

test("lost acknowledgement resends the identical receipt before the next operation",async()=>{
 const {save,buy,refund,context:c,data:d,profile}=tradeFixture();
 await save("purchase",buy);await save("return",refund);
 c.navigator.onLine=true;
 const calls=[];
 c.SamaGateway.call=async(action,payload)=>{
  calls.push(JSON.stringify(payload));
  if(calls.length===1)throw Error("network interrupted");
  return {id:payload.id||payload.return_id};
 };
 await c.syncPendingOperations();
 assert.equal(calls.length,1);assert.equal(d.sync_queue.buy.status,"pending");
 d.sync_queue.buy.nextAttemptAt=null;profile.id="different";
 await c.syncPendingOperations();assert.equal(calls.length,1);
 profile.id="worker";await c.syncPendingOperations();
 assert.equal(calls.length,3);assert.equal(calls[0],calls[1]);
 assert.equal(Object.keys(d.sync_queue).length,0);
 assert.equal(d.products.p.stock,7);
});

test("purchase conflict preserves evidence and prevents closing ahead of reconciliation",async()=>{
 const {save,buy,context:c,data:d}=tradeFixture();
 await save("purchase",buy);
 d.sync_queue.close={id:"close",entity:"cash",business_id:"A",createdAt:new Date(Date.now()+1000).toISOString(),action:"close_register_offline",payload:{occurred_at:new Date().toISOString()}};
 c.navigator.onLine=true;const calls=[];
 c.SamaGateway.call=async action=>{calls.push(action);throw Object.assign(Error("conflict"),{status:409})};
 await c.syncPendingOperations();await c.syncPendingOperations();
 assert.deepEqual(calls,["submit_purchase"]);assert.equal(d.sync_queue.buy.status,"blocked");
 assert.ok(d.sync_queue.close);
});

test("an interrupted cart sale and cash closing keep their original identifiers and ordering",async()=>{
 const {context:c,data:d,profile}=tradeFixture();
 c.navigator.onLine=true;
 const timestamp=new Date().toISOString(), calls=[];
 d.sales.cart={id:"cart",business_id:"A",sync_status:"pending"};
 d.sync_queue.s={id:"s",business_id:"A",operator_id:profile.id,entity:"sale",action:"create_cart_sale",createdAt:timestamp,payload:{sale_id:"cart",occurred_at:timestamp,lines:[{product_id:"p",quantity:1}]}};
 d.sync_queue.c={id:"c",business_id:"A",operator_id:profile.id,entity:"cash",action:"close_register_offline",createdAt:new Date(Date.now()+1000).toISOString(),payload:{register_id:"reg",counted_amount:1000,occurred_at:timestamp}};
 c.SamaGateway.call=async(action,payload)=>{
   calls.push([action,payload.sale_id||payload.register_id,payload.occurred_at]);
   if([1,3].includes(calls.length))throw Error("timeout");
   return action==="create_cart_sale"?{sale_id:"cart"}:{id:"report",register_id:"reg",business_id:"A",business_date:timestamp.slice(0,10)};
 };
 await c.syncPendingOperations();assert.ok(d.sync_queue.s);assert.equal(calls.length,1);
 d.sync_queue.s.nextAttemptAt=null;await c.syncPendingOperations();
 assert.equal(d.sales.cart.sync_status,"synced");assert.ok(d.sync_queue.c);
 d.sync_queue.c.nextAttemptAt=null;await c.syncPendingOperations();
 assert.equal(calls.length,4);assert.deepEqual(calls[0],calls[1]);assert.deepEqual(calls[2],calls[3]);
 assert.equal(calls[0][1],"cart");assert.equal(calls[2][1],"reg");
 assert.ok(d.sync_queue["report-send:report"]);assert.equal(d.sync_queue.c,undefined);
});

function expenseFixture116(role="manager"){
 const {context:c,data,profile}=sandbox78(role);profile.id="agent";
 vm.runInContext('currentSubscription={plan:"business",status:"active",current_period_end:"2099-01-01"}',c);
 const fields={expenseName:{value:"Transport"},expenseAmount:{value:"500"},expensePayment:{value:"cash"},expenseForm:{reset(){}}};
 c.document.getElementById=id=>fields[id];
 const messages=[];
 c.setMessage=(_,message)=>messages.push(message);
 c.SamaFeatures={getTodayRegister:async()=>({business_id:"A",status:"open"})};
 c.render=async()=>{};c.refreshCashInterface=async()=>{};c.syncExpensesFromCloud=async()=>{};
 c.navigator.onLine=false;c.confirm=()=>false;
 return {c,data,messages,save:()=>c.addExpense({preventDefault(){}})};
}
test("V116.2 cash expenses request confirmation outside register and respect roles",async()=>{
 for(const role of ["cashier","viewer"]){
   const f=expenseFixture116(role);await f.save();assert.equal(Object.keys(f.data.expenses).length,0);
 }
 const f=expenseFixture116();f.c.SamaFeatures.getTodayRegister=async()=>null;
 await f.save();assert.equal(Object.keys(f.data.expenses).length,0);
 f.c.confirm=()=>true;await f.save();
 const [expense]=Object.values(f.data.expenses),[op]=Object.values(f.data.sync_queue);
 assert.equal(expense.id,op.payload.expense_id);assert.equal(expense.amount,500);
});
test("V116.2 refresh failure after commit does not invite duplicate entry",async()=>{
 const f=expenseFixture116();
 f.c.render=async()=>{throw Error("interrupted")};await f.save();
 assert.equal(Object.keys(f.data.expenses).length,1);
 assert.match(f.messages.at(-1),/déjà enregistrée/);
});
test("V116.2 distinguish rejected expense and pending sync; cancel after shop switch",async()=>{
 const f=expenseFixture116();f.c.navigator.onLine=true;
 f.c.syncPendingOperations=async()=>{Object.values(f.data.sync_queue)[0].status="blocked"};
 await f.save();assert.match(f.messages.at(-1),/refusée/);
 const other=expenseFixture116();
 other.c.SamaFeatures.getTodayRegister=async()=>{vm.runInContext('currentBusinessId="B"',other.c);return null};
 await other.save();assert.equal(Object.keys(other.data.expenses).length,0);
});

test("V116.4 report outcomes distinguish skipped, unconfirmed and already sent",()=>{
 const {context:c}=sandbox78();
 assert.equal(c.reportDeliveryState({skipped:true}),"skipped");
 assert.equal(c.reportDeliveryState({success:true}),"unknown");
 assert.equal(c.reportDeliveryState({success:true,email_id:"receipt"}),"sent");
 assert.equal(c.reportDeliveryState({success:true,already_sent:true}),"already");
 assert.equal(c.reportDeliveryState({success:true,email_status:"failed"},true),"failed");
 assert.equal(c.reportDeliveryState({success:true,already_exists:true},true),"already");
 assert.equal(c.reportDeliveryState({success:true,email_status:"sent"},true),"sent");
 assert.equal(c.reportDeliveryState({success:true,email_status:"pending"},true),"unknown");
});
test("V116.4 one request per report in flight, no stale response after shop switch",async()=>{
 const {context:c}=sandbox78("owner");
 let calls=0,complete;
 const client={functions:{invoke:()=>{calls++;return new Promise(resolve=>complete=resolve)}}};
 const invoke=()=>c.invokeReportOnce(client,"send-cash-report",{headers:{"x-sama-session":"test"},body:{report_id:"id"}});
 const first=invoke(),second=invoke();
 assert.equal(first,second);
 await Promise.resolve();assert.equal(calls,1);
 complete({data:{success:true,email_id:"provider"}});
 assert.equal((await first).data.email_id,"provider");
 const next=invoke();await Promise.resolve();assert.equal(calls,2);
 vm.runInContext('currentBusinessId="B"',c);
 complete({data:{success:true,already_sent:true}});
 await assert.rejects(next,/Session modifiée/);
 assert.throws(()=>c.invokeReportOnce(client,"generate-weekly-report",{headers:{"x-sama-session":"test"},body:{business_id:"A",week_end:"2026-12-13"}}));
});
test("V116.4 failed weekly email stays queued; skipped daily email is not retried",async()=>{
 const {context:c,data,profile}=sandbox78("owner");profile.id="o";
 const daily=c.deferredReport("A",profile,"report_delivery","r");
 const weekly=c.deferredReport("A",profile,"weekly_report","2026-12-13");
 data.sync_queue[daily.id]=daily;data.sync_queue[weekly.id]=weekly;
 const sent=[];
 c.fakeClient={functions:{invoke:async endpoint=>{
   sent.push(endpoint);return {data:endpoint==="send-cash-report"?{skipped:true}:{success:true,email_status:"failed"}};
 }}};
 vm.runInContext("supabaseClient=fakeClient",c);
 await c.syncPendingOperations();
 assert.equal(data.sync_queue[daily.id],undefined);
 assert.equal(data.sync_queue[weekly.id].attempts,1);
 await c.syncPendingOperations();assert.equal(sent.length,2);
 data.sync_queue[weekly.id].nextAttemptAt=null;
 c.fakeClient.functions.invoke=async()=>({data:{success:true,already_exists:true}});
 await c.syncPendingOperations();assert.equal(data.sync_queue[weekly.id],undefined);
});
test("V116.4 unverified WhatsApp and unavailable delivery never replace active email",async()=>{
 const {context:c,profile}=sandbox78("owner");
 const nodes={},get=id=>nodes[id]??={value:"",dataset:{},setAttribute(){},replaceChildren(){},classList:{toggle(){}}};
 c.document.getElementById=get;c.document.createElement=()=>({});
 c.profile=profile;c.setMessage=()=>{};
 vm.runInContext('rdBusiness="A";rdOwner=profile;rdData={enabled:true,channel:"email",reportsReady:true}',c);
 get("reportChannel").value="both";get("reportPhone").value="77 000 00 00";
 get("reportAutoEnabled").checked=true;get("reportEmail").value="owner@example.invalid";
 const saved=[];c.SamaGateway.call=async(action,body)=>{if(action==="save_report_settings")saved.push(body);return {}};
 const save=()=>c.saveReportSettings({preventDefault(){}});
 assert.equal(c.rdPhone(),"+221770000000");
 await save();assert.equal(saved.length,0);
 vm.runInContext('rdData.verified_phone=rdPhone();rdData.reportsReady=false',c);
 await save();assert.equal(saved.length,0);
 vm.runInContext('rdData.reportsReady=true',c);await save();
 assert.equal(saved.length,1);assert.equal(saved[0].channel,"both");
 get("reportChannel").value="email";c.updateReportChannelFields();
 assert.equal(get("reportPhone").disabled,true);
 assert.equal(get("reportEmail").required,true);
});

test("seven offline days deliver all confirmed reports in one sync and retry only the failed email",async()=>{
 const {context:c,data:d,profile}=tradeFixture();
 c.navigator.onLine=true;
 const calls=[],sent=[];
 for(let i=7;i>=1;i--){
   const day="2026-12-0"+i;
   for(const [hour,action] of [["08","open_register_offline"],["19","close_register_offline"]]){
     const id=day+hour,createdAt=day+"T"+hour+":00:00Z";
     d.sync_queue[id]={id,createdAt,entity:"cash",action,business_id:"A",business_date:day,operator_id:profile.id,
       payload:{register_id:"reg"+i,occurred_at:createdAt,opening_amount:0,counted_amount:0}};
   }
 }
 c.SamaGateway.call=async(action,p)=>{
   calls.push(action);
   return {business_id:"A",business_date:p.occurred_at.slice(0,10),register_id:p.register_id,
     id:action==="open_register_offline"?p.register_id:"report"+p.register_id};
 };
 c.fakeClient={functions:{invoke:async(endpoint,{body})=>{
   sent.push(body.report_id||body.week_end);
   if(sent.length===2)return {error:Error("timeout")};
   return {data:{success:true,email_status:"sent",email_id:"ok"}};
 }}};
 vm.runInContext("supabaseClient=fakeClient",c);
 await c.syncPendingOperations();
 assert.equal(calls.length,14);
 assert.deepEqual(sent,["reportreg1","reportreg2","reportreg3","reportreg4","reportreg5","reportreg6","2026-12-06","reportreg7"]);
 assert.equal(Object.keys(d.sync_queue).length,1);
 Object.values(d.sync_queue)[0].nextAttemptAt=null;
 await c.syncPendingOperations();await c.syncPendingOperations();
 assert.equal(sent.length,9);assert.equal(sent.at(-1),"reportreg2");
 assert.equal(Object.keys(d.sync_queue).length,0);
});

test("V117.2 extended offline access is opt-in, owner only and ends with entitlement",async()=>{
 const enc=new TextEncoder(),crypto=require("node:crypto").webcrypto;
 const keys=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
 const pub=await crypto.subtle.exportKey("jwk",keys.publicKey);
 const raw=fs.readFileSync("supabase/functions/manage-business-staff/index.ts","utf8");
 const edge=require("node:module").stripTypeScriptTypes(raw.slice(raw.indexOf("const b64url="),raw.indexOf("Deno.serve")));
 const ctx={enc,crypto,btoa,atob,TextDecoder,TextEncoder,Uint8Array,getOfflineSigningKey:async()=>keys};
 vm.runInNewContext(edge+source.slice(source.indexOf("const SAMA_OFFLINE_PUBLIC_KEY ="),source.indexOf("window.SamaStaffSession = (function")),ctx);
 const day=86400000,now=Date.now(),end=new Date(now+45*day).toISOString();
 const base={allowed:true,status:"active",plan:"premium",current_period_end:end};
 for(const [role,requested,max,extra] of [
   ["owner",true,30,{}],["owner",false,7,{}],["manager",true,7,{}],["cashier",true,7,{}],
   ["owner",true,7,{status:"trial",trial_ends_at:end}],["owner",true,7,{promo:true,promo_ends_at:end}],
   ["owner",true,12,{current_period_end:new Date(now+12*day).toISOString()}]
 ]){
   const staff=role==="owner"?"u":"s";
   const identity={user_id:"u",business_id:"b",staff_id:staff,device_id:"d",role,plan:"premium",sid:"sid"};
   const ticket=await ctx.issueOfflineAuthorization({}, {...base,...extra},"u","b",staff,"d",role,"sid",requested);
   const verified=await ctx.verifyOfflineAuthorization(ticket,identity,now+(max-1)*day,pub);
   assert.ok(verified);assert.ok(verified.expires-verified.issued<=max*day);
   assert.equal(await ctx.verifyOfflineAuthorization(ticket,identity,verified.expires,pub),null);
 }
 assert.equal(await ctx.issueOfflineAuthorization({},{...base,allowed:false},"u","b","u","d","owner","sid",true),null);
});

test("V117.2 30 days of sales, registers and reports recover after a lost acknowledgement",async()=>{
 const {context:c,data:d,profile}=tradeFixture("owner");
 c.navigator.onLine=true;
 const keys=new Set(),reports=[],calls=[];
 for(let i=30;i>=1;i--){
   const day="2026-11-"+String(i).padStart(2,"0");
   for(const [hour,action] of [["08","open_register_offline"],["12","create_sale_idempotent"],["19","close_register_offline"]]){
     const id=day+hour,createdAt=day+"T"+hour+":00:00Z",sale=hour==="12";
     if(sale)d.sales[id]={id,business_id:"A",sync_status:"pending"};
     d.sync_queue[id]={id,createdAt,entity:sale?"sale":"cash",action,business_id:"A",business_date:day,operator_id:profile.id,
       payload:{register_id:"r"+i,sale_id:sale?id:null,occurred_at:createdAt,opening_amount:0,counted_amount:100}};
   }
 }
 c.SamaGateway.call=async(action,p)=>{
   keys.add(p.occurred_at);calls.push(p.occurred_at);
   if(calls.length===44)throw Error("lost acknowledgement");
   if(p.sale_id)return {sale_id:p.sale_id};
   return {business_id:"A",business_date:p.occurred_at.slice(0,10),register_id:p.register_id,
     id:action==="open_register_offline"?p.register_id:"report"+p.register_id};
 };
 c.fakeClient={functions:{invoke:async(endpoint,{body})=>{
   reports.push(body.report_id||body.week_end);return {data:{success:true,email_status:"sent",email_id:"ok"}};
 }}};
 vm.runInContext("supabaseClient=fakeClient",c);
 await c.syncPendingOperations();assert.equal(calls.length,44);
 await c.syncPendingOperations(true);await c.syncPendingOperations();
 assert.equal(calls[43],calls[44]);assert.equal(calls.length,91);assert.equal(keys.size,90);
 assert.equal(new Set(reports).size,35);assert.equal(reports.length,35);
 assert.equal(Object.keys(d.sync_queue).length,0);
});
test("V117.2 a stalled gateway request releases the queue and keeps the sale reference",async()=>{
 const {context:c,data:d}=sandbox78("owner");
 Object.assign(c,{Event,AbortController,setTimeout:fn=>{queueMicrotask(fn);return 1},clearTimeout(){}});
 c.SamaGateway=c.realGateway;
 c.fetch=async(_,o)=>new Promise((_,reject)=>o.signal.addEventListener("abort",()=>reject(Error("timeout"))));
 d.sync_queue.s={id:"s",business_id:"A",entity:"sale",action:"create_sale_idempotent",payload:{sale_id:"s"}};
 await c.syncPendingOperations();
 assert.equal(c.__samaSyncRunning,false);assert.equal(d.sync_queue.s.payload.sale_id,"s");
 assert.equal(d.sync_queue.s.status,"pending");assert.equal(c.samaOnline(),false);
});

test("V117.3 recovers missing Sunday jobs and coalesces local, remote and duplicate references",async()=>{
 const {context:c,data:d,profile}=sandbox78("owner");profile.id="o";
 const op=c.deferredReport("A",profile,"report_delivery","first");
 d.sync_queue[op.id]=op;
 const batch={business_id:"A",reports:[
   {report_id:"first",business_date:"2026-12-12",weekly:false},
   {report_id:"second",business_date:"2026-12-13",weekly:false},
   {report_id:"second",business_date:"2026-12-13",weekly:false},
   {report_id:"second",business_date:"2026-12-13",weekly:true}
 ]};
 c.SamaGateway.claimReports=async()=>batch;
 const sent=[];
 c.fakeClient={functions:{invoke:async(name,{body})=>{
  sent.push(body.report_id||body.week_end);
  if(body.report_id==="second")throw Error("interrupted");
  return {data:{success:true,email_id:"ok",email_status:"sent"}};
 }}};
 vm.runInContext("supabaseClient=fakeClient",c);
 await c.syncPendingOperations();
 assert.deepEqual(sent,["first","second","2026-12-13"]);
 assert.equal(Object.keys(d.sync_queue).length,0);
 batch.business_id="B";await c.syncPendingOperations();assert.equal(sent.length,3);
 batch.business_id="A";profile.role="manager";await c.syncPendingOperations();assert.equal(sent.length,3);
});
test("V117.3 a successful manual retry retires a blocked job only after acknowledgement",async()=>{
 const {context:c,data:d,profile}=sandbox78("owner");
 const row=c.deferredReport("A",profile,"report_delivery","daily");
 row.status="blocked";d.sync_queue[row.id]=row;
 const send=data=>c.invokeReportOnce({functions:{invoke:async()=>({data})}},"send-cash-report",{headers:{"x-sama-session":"test"},body:{report_id:"daily"}});
 await send({success:true});assert.ok(d.sync_queue[row.id]);
 await send({success:true,already_sent:true});assert.equal(d.sync_queue[row.id],undefined);
 assert.equal(c.reportDeliveryState({success:true,already_exists:true,email_status:"pending"},true),"unknown");
});
test("V117.3 weekly retries reuse a stable snapshot and stop after acceptance",async()=>{
 const raw=fs.readFileSync("supabase/functions/generate-weekly-report/index.ts","utf8");
 const js=require("node:module").stripTypeScriptTypes(raw.replace(/^import .*$/gm,""));
 let handler,archived=null,price=1500;const requests=[];
 const shop="12345678-1234-4234-8234-123456789abc";
 const admin={auth:{getUser:()=>({data:{user:{id:"u"}}}),admin:{getUserById:()=>({data:{user:{email:"owner@example.invalid"}}})}},
  from(table){
   const single=()=>({data:({business_staff_sessions:{business_id:shop,role:"owner",owner_user_id:"u",expires_at:"2099-01-01"},business_members:{user_id:"u"},cash_registers:{status:"closed"},businesses:{name:"Fixture"},weekly_reports:archived})[table]});
   const q={select(){return q},eq(){return q},neq(){return q},gte(){return q},lte(){return q},lt(){return q},order(){return q},maybeSingle:single,single,
    update(patch){if(table==="weekly_reports")Object.assign(archived,patch);return q},
    upsert(draft){assert.equal(archived,null);archived={...draft,id:"w"};return q},
    then(done){done({data:({business_members:[{user_id:"u"}],daily_reports:[{sales_total:price,payment_totals:{cash:price}}]})[table]||[]})}};
   return q;
  }};
 vm.runInNewContext(js,{console,Date,Intl,TextEncoder,AbortSignal,crypto,Response,Request,
  Deno:{env:{get:()=>"fixture"},serve:f=>handler=f},createClient:()=>admin,
  fetch:async(_,opts)=>{requests.push(opts);return Response.json(requests.length===1?{message:"temporary"}:{id:"accepted"},{status:requests.length===1?503:200})}});
 const call=async()=>await (await handler(new Request("https://example.invalid",{method:"POST",headers:{authorization:"Bearer test","x-sama-session":"x".repeat(43)},body:JSON.stringify({business_id:shop,week_end:"2026-12-13"})}))).json();
 assert.equal((await call()).email_status,"failed");
 price=2800;
 assert.equal((await call()).email_status,"sent");
 assert.equal(requests[0].body,requests[1].body);
 assert.equal(requests[0].headers["Idempotency-Key"],requests[1].headers["Idempotency-Key"]);
 assert.equal((await call()).already_exists,true);assert.equal(requests.length,2);
});
test("Cashier uploads only own customer credit and repayment records",async()=>{
 for(const [role,id,expected] of [["cashier","C",1],["cashier","other",0],["viewer","C",0]]){
  const {context:c,data:d,profile}=sandbox78(role);
  profile.id="C";const sent=[];
  c.api={rpc:async(name,args)=>{sent.push({name,args});return {data:{updates:[],conflicts:[]}}}};
  vm.runInContext("supabaseClient=api",c);
  d.sync_queue.a={id:"a",operator_role:"cashier",operator_id:id,business_id:"A",entity:"credit",action:"sync_credit",status:"pending",payload:{records:[{id:"credit",payments:[{amount:200,register_id:"till"}]}]}};
  await c.syncPendingOperations();
  assert.equal(sent.length,expected);
  if(expected){assert.equal(sent[0].args.p_kind,"credits");assert.equal(sent[0].args.p_business,"A");assert.equal(d.sync_queue.a,undefined)}
  else assert.equal(d.sync_queue.a.status,"pending");
 }
});
