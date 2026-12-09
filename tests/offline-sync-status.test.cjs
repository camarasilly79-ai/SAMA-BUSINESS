const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync("app.js", "utf8");
const start = source.indexOf("function getHttpStatus(error)");
const end = source.indexOf("async function syncPendingOperations()", start);

assert.notEqual(start, -1, "getHttpStatus must exist");
assert.notEqual(end, -1, "syncPendingOperations must follow the helpers");

const helpers = source.slice(start, end);
const context = {};
vm.runInNewContext(
  helpers + "\nglobalThis.getHttpStatus = getHttpStatus; globalThis.isPermanentSyncFailure = isPermanentSyncFailure;",
  context
);

test("extracts HTTP status from supported Supabase error shapes", () => {
  assert.equal(context.getHttpStatus({ status: 403 }), 403);
  assert.equal(context.getHttpStatus({ context: { status: 422 } }), 422);
  assert.equal(context.getHttpStatus({ response: { status: 409 } }), 409);
  assert.equal(context.getHttpStatus({ cause: { status: 401 } }), 401);
  assert.equal(context.getHttpStatus({ cause: { context: { status: 429 } } }), 429);
  assert.equal(context.getHttpStatus(new Error("network failure")), 0);
});

test("classifies permanent client rejections", () => {
  for (const status of [400, 403, 404, 409, 422]) {
    assert.equal(context.isPermanentSyncFailure({ status }), true, String(status));
  }
});

test("keeps temporary/authentication/server responses retryable", () => {
  for (const status of [0, 401, 408, 425, 429, 500, 502, 503]) {
    assert.equal(context.isPermanentSyncFailure({ status }), false, String(status));
  }
});

const mergeHelperStart = source.indexOf("function shouldProtectLocalRecordFromCloudMerge(operation)");
const mergeHelperEnd = source.indexOf("async function mergeLocalRecords(", mergeHelperStart);
assert.notEqual(mergeHelperStart, -1, "merge protection helper must exist");
assert.notEqual(mergeHelperEnd, -1, "merge helper must precede mergeLocalRecords");

const mergeContext = {};
vm.runInNewContext(
  source.slice(mergeHelperStart, mergeHelperEnd) +
    "\\nglobalThis.shouldProtectLocalRecordFromCloudMerge = shouldProtectLocalRecordFromCloudMerge;",
  mergeContext
);

test("blocked operations no longer protect rejected local data from cloud merge", () => {
  assert.equal(mergeContext.shouldProtectLocalRecordFromCloudMerge({ status: "blocked" }), false);
  assert.equal(mergeContext.shouldProtectLocalRecordFromCloudMerge({ status: "pending" }), true);
  assert.equal(mergeContext.shouldProtectLocalRecordFromCloudMerge({}), true);
  assert.equal(mergeContext.shouldProtectLocalRecordFromCloudMerge(null), false);
  assert.match(
    source.slice(mergeHelperEnd, source.indexOf("/* SAMA BUSINESS — FRAGMENT 19", mergeHelperEnd)),
    /if \\(!shouldProtectLocalRecordFromCloudMerge\\(operation\\)\\) return;/
  );
});

const businessHelperStart = source.indexOf("function belongsToCurrentBusiness(record, businessId)");
const businessHelperEnd = source.indexOf("function all(storeName)", businessHelperStart);
assert.notEqual(businessHelperStart, -1, "business isolation helper must exist");
assert.notEqual(businessHelperEnd, -1, "business helper must precede all()");

const businessContext = {};
vm.runInNewContext(
  source.slice(businessHelperStart, businessHelperEnd) +
    "\\nglobalThis.belongsToCurrentBusiness = belongsToCurrentBusiness;",
  businessContext
);

test("local records are visible only to their owning business", () => {
  assert.equal(businessContext.belongsToCurrentBusiness({ business_id: "shop-A" }, "shop-A"), true);
  assert.equal(businessContext.belongsToCurrentBusiness({ business_id: "shop-B" }, "shop-A"), false);
  assert.equal(businessContext.belongsToCurrentBusiness({ business_id: null }, "shop-A"), false);
  assert.equal(businessContext.belongsToCurrentBusiness({}, "shop-A"), false);
  assert.equal(businessContext.belongsToCurrentBusiness({ business_id: "shop-A" }, null), false);
});

test("business data reads apply the strict ownership predicate", () => {
  const allStart = source.indexOf("function all(storeName)");
  const allEnd = source.indexOf("function put(storeName", allStart);
  const allSource = source.slice(allStart, allEnd);
  assert.match(allSource, /records\\.filter\\(\\(record\\) =>\\s*belongsToCurrentBusiness\\(record, currentBusinessId\\)\\s*\\)/);
  assert.doesNotMatch(allSource, /!record\\.business_id\\s*\\|\\|/);
});
