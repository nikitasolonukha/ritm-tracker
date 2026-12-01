import assert from "node:assert/strict";
import test from "node:test";
import { billingEnabled, can, entitlement, isFinalRedeemStatus, parsePromoCode, readEntitlementCache, readPendingPromo, workoutsLeftThisWeek } from "../src/lib/entitlements.ts";

const now = new Date("2026-12-01T10:00:00.000Z");
const later = "2026-12-08T10:00:00.000Z";
const earlier = "2026-11-30T10:00:00.000Z";

test("no subscription is Free; active trial and pro open every feature until the period ends", () => {
  assert.deepEqual(entitlement(null, now), { plan: "free" });
  assert.equal(can(entitlement(null, now), "xray"), false);
  const trial = entitlement({ plan: "trial", status: "active", current_period_end: later }, now);
  assert.deepEqual(trial, { plan: "trial", until: later, source: "trial" });
  assert.equal(can(trial, "streak_freeze"), true);
  assert.equal(entitlement({ plan: "trial", status: "active", current_period_end: later, promo_code: "KACH01", founder: true }, now).source, "promo");
  assert.equal(entitlement({ plan: "pro", status: "active", current_period_end: later }, now).source, "paid");
  assert.deepEqual(entitlement({ plan: "trial", status: "active", current_period_end: earlier }, now), { plan: "free" }, "expired trial falls back to Free");
  assert.deepEqual(entitlement({ plan: "pro", status: "expired", current_period_end: later }, now), { plan: "free" });
  assert.equal(entitlement({ plan: "pro", status: "canceled", current_period_end: later }, now).plan, "pro", "canceled keeps access until the end");
  assert.deepEqual(entitlement({ plan: "free", status: "active", founder: true }, now), { plan: "free", founder: true });
});

test("Free has 3 finished workouts a week, Pro has no limit", () => {
  assert.equal(workoutsLeftThisWeek({ plan: "free" }, 0), 3);
  assert.equal(workoutsLeftThisWeek({ plan: "free" }, 2), 1);
  assert.equal(workoutsLeftThisWeek({ plan: "free" }, 5), 0);
  assert.equal(workoutsLeftThisWeek({ plan: "pro", until: later }, 9), null);
});

test("cached entitlement is trusted for 7 days and its own end date", () => {
  const raw = JSON.stringify({ entitlement: { plan: "trial", until: later }, fetchedAt: "2026-11-28T10:00:00.000Z", billing: false });
  assert.equal(readEntitlementCache(raw, now)?.entitlement.plan, "trial");
  assert.equal(readEntitlementCache(raw, new Date("2026-12-09T10:00:00.000Z")), null, "older than 7 days");
  assert.equal(readEntitlementCache(JSON.stringify({ entitlement: { plan: "trial", until: earlier }, fetchedAt: "2026-11-29T10:00:00.000Z" }), now)?.entitlement.plan, "free", "period ended offline");
  assert.equal(readEntitlementCache("{broken", now), null);
  assert.equal(readEntitlementCache(JSON.stringify({ entitlement: { plan: "vip" }, fetchedAt: now.toISOString() }), now), null);
});

test("promo codes are normalised and validated like the database check", () => {
  assert.equal(parsePromoCode(" kach01 "), "KACH01");
  assert.equal(parsePromoCode("KA"), null);
  assert.equal(parsePromoCode("KACH-01"), null);
  assert.equal(parsePromoCode("A".repeat(17)), null);
  assert.deepEqual(readPendingPromo(JSON.stringify({ code: "kach02", ref: "kacharium", at: now.toISOString() })), { code: "KACH02", ref: "kacharium", at: now.toISOString() });
  assert.equal(readPendingPromo("nope"), null);
});

test("only final redeem answers drop the pending code; billing needs an explicit flag", () => {
  for (const status of ["applied", "duplicate", "expired", "exhausted", "invalid"]) assert.equal(isFinalRedeemStatus(status), true, status);
  assert.equal(isFinalRedeemStatus("rate_limited"), false);
  assert.equal(isFinalRedeemStatus(undefined), false);
  assert.equal(billingEnabled({}), false);
  assert.equal(billingEnabled({ RITM_BILLING: "0" }), false);
  assert.equal(billingEnabled({ RITM_BILLING: "true" }), false);
  assert.equal(billingEnabled({ RITM_BILLING: "1" }), true);
});

test("weekly count uses Moscow dates and only finished sessions", async () => {
  const { finishedThisWeek } = await import("../src/lib/entitlements.ts");
  const { getLocalDate } = await import("../src/lib/tracker.ts");
  const sessions = [
    { status: "completed", startedAt: "2026-11-30T08:00:00.000Z", finishedAt: "2026-11-30T09:00:00.000Z" },
    { status: "partial", startedAt: "2026-12-01T08:00:00.000Z", finishedAt: "2026-12-01T09:00:00.000Z" },
    { status: "cancelled", startedAt: "2026-12-01T10:00:00.000Z", finishedAt: "2026-12-01T10:05:00.000Z" },
    { status: "active", startedAt: "2026-12-01T11:00:00.000Z" },
    { status: "completed", startedAt: "2026-11-29T20:00:00.000Z", finishedAt: "2026-11-29T20:30:00.000Z" },
    { status: "completed", startedAt: "2026-11-29T21:00:00.000Z", finishedAt: "2026-11-29T21:30:00.000Z" },
  ];
  // 29.11 21:30 UTC — это уже 30.11 00:30 по Москве, то есть новая неделя.
  assert.equal(finishedThisWeek(sessions, "2026-12-01", (date) => getLocalDate(date)), 3);
});

test("Free limits apply only once billing is switched on", async () => {
  const { allowed } = await import("../src/lib/entitlements.ts");
  assert.equal(allowed({ plan: "free" }, false, "unlimited_workouts"), true);
  assert.equal(allowed({ plan: "free" }, true, "unlimited_workouts"), false);
  assert.equal(allowed({ plan: "trial", until: later }, true, "streak_freeze"), true);
});

test("with billing off everyone gets every feature, offline cache included", async () => {
  const { effectiveEntitlement, OPEN_ACCESS, allowed } = await import("../src/lib/entitlements.ts");
  const open = entitlement(null, now, false);
  assert.deepEqual(open, OPEN_ACCESS);
  for (const feature of ["unlimited_workouts", "brand_programs", "demos", "xray", "streak_freeze", "story_no_watermark"] as const) {
    assert.equal(can(open, feature), true, feature);
    assert.equal(allowed({ plan: "free" }, false, feature), true, feature);
  }
  assert.equal(workoutsLeftThisWeek(open, 12), null, "no weekly limit");
  assert.equal(entitlement({ plan: "trial", status: "expired", current_period_end: earlier }, now, false).plan, "pro");
  assert.equal(effectiveEntitlement({ plan: "free" }, false).plan, "pro");
  assert.equal(effectiveEntitlement({ plan: "free" }, true).plan, "free", "billing on keeps the subscription result");
  const cached = readEntitlementCache(JSON.stringify({ entitlement: OPEN_ACCESS, fetchedAt: "2026-11-30T10:00:00.000Z", billing: false }), now);
  assert.equal(cached?.entitlement.plan, "pro", "open access has no end date to expire");
});
