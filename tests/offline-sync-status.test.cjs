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
const statusHelpersEnd = source.indexOf("async function refreshConnectionStatus()", statusHelpersStart);
assert.notEqual(statusHelpersStart, -1, "getHttpStatus must exist");
assert.notEqual(statusHelpersEnd, -1, "syncPendingOperations must follow status helpers");
const statusContext = {};
vm.runInNewContext(
  source.slice(statusHelpersStart, statusHelpersEnd) +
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

test("permanent sale rejection restores stock only before marking the sale rejected", () => {
  const rollbackStart = source.indexOf("async function recordPermanentSyncFailure");
  const rollbackEnd = source.indexOf("function getHttpStatus", rollbackStart);
  const rollbackSource = source.slice(rollbackStart, rollbackEnd);
  assert.match(rollbackSource, /sale\.sync_status !== "rejected" && sale\.sync_status !== "synced"/);
  assert.match(rollbackSource, /stock: Number\(product\.stock \|\| 0\) \+ Number\(operation\.payload\.quantity \|\| sale\.quantity \|\| 0\)/);
  assert.match(rollbackSource, /sync_status: "rejected"/);
});

test("sync queue skips operations owned by another business before calling the Gateway", () => {
  const syncStart = source.indexOf("async function syncPendingOperations()");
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
  const syncStart = source.indexOf("async function syncPendingOperations()");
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
test("offline Sunday closure queues a weekly report",()=>{assert.match(source,/entity:"weekly_report",action:"generate_weekly_report"/);assert.match(source,/getUTCDay\(\)===0/);});

// Exercise cryptography using a disposable test pair; production code pins the real public key.
test("offline signed grant rejects tampering, wrong identity, and expiry", async()=>{
 const {webcrypto}=require("node:crypto");const context={crypto:webcrypto,atob,TextEncoder,TextDecoder,Uint8Array};
 const begin=source.indexOf("const SAMA_OFFLINE_PUBLIC_KEY =");const end=source.indexOf("window.SamaStaffSession = (function",begin);
 vm.runInNewContext(source.slice(begin,end)+"\nglobalThis.verify = verifyOfflineAuthorization;",context);
 const keys=await webcrypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
 const publicKey=await webcrypto.subtle.exportKey("jwk",keys.publicKey);
 const now=Date.now();const identity={user_id:"u",business_id:"b",staff_id:"s",device_id:"d"};
 const claims={...identity,role:"manager",plan:"starter",version:1,issued:now,expires:now+7*86400000};
 const payload=Buffer.from(JSON.stringify(claims)).toString("base64url");
 const signature=Buffer.from(await webcrypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},keys.privateKey,new TextEncoder().encode(payload))).toString("base64url");
 const ticket={payload,signature};assert.ok(await context.verify(ticket,identity,now,publicKey));
 assert.equal(await context.verify(ticket,{...identity,device_id:"other"},now,publicKey),null);
 assert.equal(await context.verify(ticket,identity,claims.expires,publicKey),null);
 assert.equal(await context.verify({...ticket,payload:Buffer.from(JSON.stringify({...claims,expires:claims.expires+86400000})).toString("base64url")},identity,now,publicKey),null);
 assert.equal(await context.verify(ticket,identity,now),null);
});
