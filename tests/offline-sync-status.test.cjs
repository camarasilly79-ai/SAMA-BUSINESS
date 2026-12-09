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
const statusHelpersEnd = source.indexOf("async function syncPendingOperations()", statusHelpersStart);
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
