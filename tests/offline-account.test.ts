import assert from "node:assert/strict";
import test from "node:test";
import { isNetworkAuthError, resolveAccountId } from "../src/lib/offline-account.ts";

const user = (id: string) => async () => ({ user: { id } });
const none = async () => ({ user: null });
const offlineFetch = async () => { throw new TypeError("Failed to fetch"); };
const retryable = async () => ({ user: null, error: { name: "AuthRetryableFetchError", status: 0, message: "Failed to fetch" } });

test("online: the server-confirmed account opens", async () => {
  assert.deepEqual(await resolveAccountId({ online: true, getUser: user("u1"), getSession: none, lastAccount: () => "old" }), { id: "u1", verified: true });
});

test("offline with a persisted session: the local session opens, no login screen", async () => {
  assert.deepEqual(await resolveAccountId({ online: false, getUser: offlineFetch, getSession: user("u1"), lastAccount: () => undefined }), { id: "u1", verified: false });
});

test("offline when the expired token cannot be refreshed: the last account of this device opens", async () => {
  assert.deepEqual(await resolveAccountId({ online: false, getUser: offlineFetch, getSession: offlineFetch, lastAccount: () => "u1" }), { id: "u1", verified: false });
  assert.deepEqual(await resolveAccountId({ online: false, getUser: offlineFetch, getSession: none, lastAccount: () => "u1" }), { id: "u1", verified: false });
});

test("navigator says online but the network fails: treated as offline, not as a logout", async () => {
  assert.equal((await resolveAccountId({ online: true, getUser: retryable, getSession: none, lastAccount: () => "u1" })).id, "u1");
  assert.equal((await resolveAccountId({ online: true, getUser: offlineFetch, getSession: user("u2"), lastAccount: () => "u1" })).id, "u2");
  assert.equal((await resolveAccountId({ online: true, getUser: async () => ({ user: null, error: { status: 503 } }), getSession: none, lastAccount: () => "u1" })).id, "u1");
});

test("a real logout or no session at all still leads to the login screen", async () => {
  assert.deepEqual(await resolveAccountId({ online: true, getUser: async () => ({ user: null, error: { name: "AuthSessionMissingError", status: 400, message: "Auth session missing!" } }), getSession: user("u1"), lastAccount: () => "u1" }), { id: undefined, verified: true });
  assert.equal((await resolveAccountId({ online: false, getUser: offlineFetch, getSession: none, lastAccount: () => undefined })).id, undefined);
});

test("network auth errors are told apart from auth answers", () => {
  assert.equal(isNetworkAuthError({ name: "AuthRetryableFetchError", status: 0 }), true);
  assert.equal(isNetworkAuthError(new TypeError("Load failed")), true);
  assert.equal(isNetworkAuthError({ status: 502 }), true);
  assert.equal(isNetworkAuthError({ name: "AuthApiError", status: 401, message: "invalid JWT" }), false);
  assert.equal(isNetworkAuthError(undefined), false);
});

test("a hanging token refresh without network does not keep the app on «Загружаю»", async () => {
  const hang = () => new Promise<never>(() => undefined);
  const started = Date.now();
  assert.equal((await resolveAccountId({ online: false, getUser: hang, getSession: hang, lastAccount: () => "u1", sessionTimeoutMs: 50 })).id, "u1");
  assert.equal((await resolveAccountId({ online: true, getUser: hang, getSession: hang, lastAccount: () => "u1", sessionTimeoutMs: 50, userTimeoutMs: 50 })).id, "u1");
  assert.ok(Date.now() - started < 1000);
});
