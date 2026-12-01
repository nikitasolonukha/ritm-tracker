import assert from "node:assert/strict";
import test from "node:test";

import {
  completeWorkoutSet,
  createRestTimerCommand,
  calculateExerciseVolume,
  commitDraftValue,
  getLocalDate,
  getHabitCommandIdentity,
  normalizeDecimalInput,
  parseWorkoutNotes,
  stableStringify,
  defaultHabits,
  type Workout,
} from "../src/lib/tracker.ts";
import { decideLostPutResponse } from "../src/lib/sync.ts";
import { prepareSyncPayload } from "../src/lib/sync.ts";
import { createInitialState, migrateState } from "../src/lib/storage.ts";

test("loading a modern snapshot does not reactivate a historical workout", () => {
  const state = { ...createInitialState("2026-09-12"), workouts: [{ id: "history", date: "2026-09-11", title: "Fixture", exercises: [] }] };
  assert.equal(migrateState(state).activeWorkoutId, undefined);
  assert.equal(stableStringify(migrateState(state)), stableStringify(state));
});

test("Moscow local date is independent from UTC date", () => {
  assert.equal(getLocalDate(new Date("2026-09-09T21:30:00.000Z"), "Europe/Moscow"), "2026-09-10");
});

test("decimal comma is normalized without turning an empty draft into zero", () => {
  assert.equal(normalizeDecimalInput("12,5"), 12.5);
  assert.equal(normalizeDecimalInput(""), null);
  assert.equal(normalizeDecimalInput("-1"), null);
});

test("draft commit distinguishes untouched, empty, valid, and invalid input", () => {
  assert.deepEqual(commitDraftValue(undefined, "weight"), { status: "untouched" });
  assert.deepEqual(commitDraftValue("", "weight"), { status: "empty", value: null });
  assert.deepEqual(commitDraftValue("12,5", "weight"), { status: "valid", value: 12.5 });
  assert.deepEqual(commitDraftValue("12x", "reps"), { status: "invalid" });
});

test("habit completion and cancellation use stable per-action identities", () => {
  assert.deepEqual(getHabitCommandIdentity("chia", "2026-09-10", "completed", 1), { id: "habit-completed-chia-2026-09-10-1", entityId: "habit:chia:2026-09-10" });
  assert.deepEqual(getHabitCommandIdentity("chia", "2026-09-10", "cancelled", 2), { id: "habit-cancelled-chia-2026-09-10-2", entityId: "habit:chia:2026-09-10" });
});

test("habit outbox commands are acknowledged only in the persisted sync payload", () => {
  const state = { outbox: [
    { id: "habit-1", type: "habit.completed", status: "pending" },
    { id: "workout-1", type: "workout.set.completed", status: "pending" },
  ] };
  assert.deepEqual(prepareSyncPayload(state).outbox, [
    { id: "habit-1", type: "habit.completed", status: "accepted" },
    { id: "workout-1", type: "workout.set.completed", status: "pending" },
  ]);
  assert.equal(state.outbox[0].status, "pending");
});

test("stable JSON ignores object key order but preserves array order", () => {
  assert.equal(stableStringify({ b: 2, a: { d: 4, c: 3 } }), stableStringify({ a: { c: 3, d: 4 }, b: 2 }));
  assert.notEqual(stableStringify({ values: [1, 2] }), stableStringify({ values: [2, 1] }));
});

test("stable JSON is valid when optional transport fields are undefined", () => {
  const encoded = stableStringify({ z: undefined, a: [undefined, Number.NaN, { b: undefined, a: 1 }] });
  assert.equal(encoded, '{"a":[null,null,{"a":1}]}');
  assert.doesNotThrow(() => JSON.parse(encoded));
});

test("lost sync response is accepted only when the server has the sent payload", () => {
  const payload = { version: 1, value: "local" };
  assert.deepEqual(decideLostPutResponse(payload, 10, { payload: { value: "local", version: 1 }, version: 11 }), { action: "accepted", revision: 11 });
  assert.deepEqual(decideLostPutResponse(payload, 10, { payload: null, version: 10 }), { action: "retry", revision: 10 });
  assert.deepEqual(decideLostPutResponse(payload, 10, { payload: { version: 1, value: "other" }, version: 11 }), { action: "conflict", revision: 11 });
});

test("45 kg per side for 8 reps is 720 kg", () => {
  assert.equal(calculateExerciseVolume([{ id: "s", weightKg: 45, reps: 8, completed: true, weightMode: "per-hand" }]), 720);
});

test("completeSet is idempotent, starts one rest timer, and queues a command", () => {
  const workout: Workout = {
    id: "session-1",
    date: "2026-09-10",
    title: "Зал",
    exercises: [{ id: "chest", name: "Жим", category: "working", restSec: 240, sets: [
      { id: "set-1", weightKg: 45, reps: 8, completed: false, weightMode: "per-hand" },
    ] }],
  };
  const first = completeWorkoutSet({ workout, commands: [], activeTimer: null }, "chest", "set-1", "cmd-1", "2026-09-10T10:00:00.000Z");
  const second = completeWorkoutSet(first, "chest", "set-1", "cmd-1", "2026-09-10T10:00:01.000Z");
  assert.equal(first.workout.exercises[0].sets[0].completed, true);
  assert.equal(first.activeTimer?.durationSec, 240);
  assert.equal(first.commands.length, 1);
  assert.deepEqual(second, first);
});

test("inline imports keep the exercise name and decimal comma", () => {
  const workout = parseWorkoutNotes("28 августа 2026\nЖим в тренажере (45x8, 45x8, 45x8, 45x8)\nБицепс (12,5x8)");
  assert.equal(workout.exercises[0].name, "Жим в тренажере");
  assert.equal(workout.exercises[1].sets[0].weightKg, 12.5);
});

test("default schedule records the user's scheme without inventing clock times", () => {
  assert.equal(defaultHabits.find((habit) => habit.id === "wake")?.schedule, "настроить");
  assert.equal(defaultHabits.find((habit) => habit.id === "chia")?.schedule, "настроить");
  assert.equal(defaultHabits.find((habit) => habit.id === "zinc")?.privateTitle, "настроить");
});

test("compound shoulder pairs start one rest per pair", () => {
  const workout: Workout = {
    id: "shoulders",
    date: "2026-09-10",
    title: "Плечи",
    exercises: [{ id: "shoulders", name: "Плечи", restSec: 180, sets: [
      { id: "a1", weightKg: 5, reps: 8, completed: false, component: "compound-a", segmentId: "pair-1", weightMode: "total" },
      { id: "b1", weightKg: 5, reps: 8, completed: false, component: "compound-b", segmentId: "pair-1", weightMode: "total" },
      { id: "a2", weightKg: 5, reps: 8, completed: false, component: "compound-a", segmentId: "pair-2", weightMode: "total" },
      { id: "b2", weightKg: 5, reps: 8, completed: false, component: "compound-b", segmentId: "pair-2", weightMode: "total" },
    ] }],
  };
  const first = completeWorkoutSet({ workout, commands: [], activeTimer: null }, "shoulders", "a1", "a1-command", "2026-09-10T10:00:00.000Z");
  const second = completeWorkoutSet(first, "shoulders", "b1", "b1-command", "2026-09-10T10:00:01.000Z");
  assert.equal(first.activeTimer, null);
  assert.equal(second.activeTimer?.durationSec, 180);
  assert.equal(second.activeTimer?.sourceId, "shoulders:shoulders:b1");
});

test("rest reschedule accepts a step: −10 shortens, never before now, same command type", () => {
  const timer = { sourceId: "session-1:bench:set-1", startedAt: "2026-09-10T08:00:00.000Z", endsAt: "2026-09-10T08:01:30.000Z", durationSec: 90, version: 4, status: "running" as const };
  const shorter = createRestTimerCommand(timer, "reschedule", "2026-09-10T08:00:30.000Z", "rest", -10);
  assert.equal(shorter?.timer?.endsAt, "2026-09-10T08:01:20.000Z");
  assert.equal(shorter?.timer?.durationSec, 80);
  assert.equal(shorter?.command.type, "timer.rescheduled");
  assert.equal(shorter?.command.payload.dueAt, "2026-09-10T08:01:20.000Z");
  assert.equal(shorter?.command.id, "timer-reschedule-session-1:bench:set-1-5");
  const clamped = createRestTimerCommand(timer, "reschedule", "2026-09-10T08:01:25.000Z", "rest", -10);
  assert.equal(clamped?.timer?.endsAt, "2026-09-10T08:01:25.000Z", "never moves the end into the past");
  assert.equal(clamped?.timer?.durationSec, 85);
  assert.ok(Date.parse(clamped!.command.payload.expiresAt!) > Date.parse(clamped!.command.payload.dueAt!));
  const plus = createRestTimerCommand(timer, "reschedule", "2026-09-10T08:00:30.000Z", "rest", 10);
  assert.equal(plus?.timer?.endsAt, "2026-09-10T08:01:40.000Z");
  assert.equal(plus?.timer?.durationSec, 100);
});

test("impossible Russian dates are rejected", () => {
  assert.equal(parseWorkoutNotes("31 февраля 2026\nЖим\n45x8").id, "");
});

test("rest reschedule creates one newer command and cancel stops the timer", () => {
  const timer = { sourceId: "session-1:bench:set-1", startedAt: "2026-09-10T08:00:00.000Z", endsAt: "2026-09-10T08:04:00.000Z", durationSec: 240, version: 1, status: "running" as const };
  const extended = createRestTimerCommand(timer, "reschedule", "2026-09-10T08:01:00.000Z", "rest");
  assert.equal(extended?.timer?.version, 2);
  assert.equal(extended?.timer?.endsAt, "2026-09-10T08:04:30.000Z");
  assert.equal(extended?.command.type, "timer.rescheduled");
  assert.equal(extended?.command.payload.expiresAt, "2026-09-10T08:06:30.000Z");
  const cancelled = createRestTimerCommand(extended!.timer!, "cancel", "2026-09-10T08:02:00.000Z", "rest");
  assert.equal(cancelled?.timer, null);
  assert.equal(cancelled?.command.type, "timer.cancelled");
  assert.equal(cancelled?.command.version, 3);
});
