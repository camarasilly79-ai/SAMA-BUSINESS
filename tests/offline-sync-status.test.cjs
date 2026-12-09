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
