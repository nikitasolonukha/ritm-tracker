import assert from "node:assert/strict";
import test from "node:test";
import { createInitialState } from "../src/lib/storage.ts";
import { startWorkoutSession, type SessionTrackerState } from "../src/lib/workout-session.ts";
import { recordSet } from "../src/lib/workout-flow.ts";
import { applyNextSetFromTelegram, workoutHasOpenSets } from "../src/lib/telegram-next-set.ts";
import { buildMorningPlan, localClock, morningPlanDue, planMorningPlans, validTimeZone } from "../src/lib/morning-plan.ts";
import { isTrackerPayload } from "../src/lib/payload-validation.ts";
import { parseBackup } from "../src/lib/backup.ts";

const validateBackupState = (state: unknown) => { try { parseBackup(JSON.stringify(state)); return true; } catch { return false; } };
import { BOT_COMMANDS, botNextSetOutcome, botReply, botStopOutcome, jobReplyMarkup, parseBotCommand, parseTelegramNextSetCallback, parseTelegramStopCallback, telegramTestJobArgs, telegramUnlinkFields } from "../src/lib/telegram.ts";

type PlanSet = { id: string; weightKg: number | null; reps: number | null; completed: boolean; weightMode?: "total" | "per-hand" };
const at = new Date("2026-12-05T10:00:00.000Z");

function session(exercises: Array<{ id: string; name: string; sets: PlanSet[]; warmupSets?: number }>) {
  const base = createInitialState("2026-12-05") as SessionTrackerState;
  const template = { id: "tpl", title: "Верх", date: "2026-12-05", exercises: exercises.map((exercise) => ({ ...exercise, restSec: 120 as const })) };
  const started = startWorkoutSession({ ...base, workoutTemplates: [template] }, "tpl", at)!;
  return { state: started.state, sessionId: started.sessionId };
}
const plain = (id: string, name: string, count: number, reps: number | null = 10): { id: string; name: string; sets: PlanSet[] } =>
  ({ id, name, sets: Array.from({ length: count }, (_, index) => ({ id: `s${index + 1}`, weightKg: 40, reps, completed: false, weightMode: "total" as const })) });
const workoutOf = (state: SessionTrackerState) => state.workouts.find((workout) => workout.id === state.activeWorkoutId)!;
function afterFirstSet(exercises: Parameters<typeof session>[0]) {
  const { state, sessionId } = session(exercises);
  const first = workoutOf(state).exercises[0];
  const recorded = recordSet(state, sessionId, first.id, first.sets[0].id, first.sets[0].reps ?? 8, at);
  return { state: recorded, sessionId, timer: recorded.activeTimer! };
}

test("the app marks whether sets remain on the rest timer, and the worker shows «Следующий подход» only then", () => {
  const two = afterFirstSet([plain("row", "Тяга", 2)]);
  assert.equal(two.timer.nextSet, true);
  const one = afterFirstSet([plain("row", "Тяга", 1)]);
  assert.equal(one.timer.nextSet, false);
  const job = { id: "11111111-1111-4111-8111-111111111111", source_entity_id: two.timer.sourceId!, source_version: two.timer.version! };
  assert.equal(jobReplyMarkup(job, { appUrl: "", nextSet: false })!.inline_keyboard.flat().length, 2);
  assert.deepEqual(jobReplyMarkup(job, { appUrl: "", nextSet: true })!.inline_keyboard[1], [{ text: "Следующий подход", callback_data: `rest_next:${job.id}:${job.source_version}` }]);
  assert.deepEqual(jobReplyMarkup({ ...job, source_entity_id: "morning:2026-12-05" }, { appUrl: "https://ritm.test", nextSet: true }), { inline_keyboard: [[{ text: "Начать", url: "https://ritm.test/today" }]] });
  assert.equal(jobReplyMarkup({ ...job, source_entity_id: "morning:2026-12-05" }, { appUrl: "http://localhost", nextSet: true }), undefined);
  assert.equal(jobReplyMarkup({ ...job, source_entity_id: "weekly:2026-12-06" }, { appUrl: "https://ritm.test", nextSet: true }), undefined);
});

test("«Следующий подход» records the next set the same way as the app: planned reps, outbox command, new rest", () => {
  const { state, sessionId, timer } = afterFirstSet([plain("row", "Тяга", 3)]);
  const later = new Date(at.getTime() + 130_000);
  const result = applyNextSetFromTelegram(state, timer.sourceId!, timer.version!, later);
  assert.equal(result.status, "applied");
  if (result.status !== "applied") return;
  assert.equal(result.exerciseName, "Тяга");
  assert.equal(result.setNumber, 2);
  assert.deepEqual(result.reps, [10]);
  assert.equal(result.finished, false);
  const second = workoutOf(result.state).exercises[0].sets[1];
  assert.equal(second.completed, true);
  assert.equal(second.reps, 10);
  const outbox = result.state.outbox.find((item) => item.id === `out-${sessionId}-${second.id}`)!;
  assert.equal(outbox.type, "workout.set.completed");
  assert.equal(outbox.status, "pending");
  assert.equal(result.state.activeTimer!.sourceId, outbox.entityId);
  assert.equal(result.state.activeTimer!.version, timer.version! + 1);
  assert.equal(result.state.activeTimer!.nextSet, true);
  assert.equal((outbox.payload as { dueAt?: string }).dueAt, new Date(later.getTime() + 120_000).toISOString());
  assert.ok(isTrackerPayload(result.state), "the saved snapshot stays valid for sync");
  assert.ok(validateBackupState(result.state), "and for backups");
  // Повторное нажатие той же кнопки: таймер уже другой — честное «изменилась», второй подход не пишется.
  assert.deepEqual(applyNextSetFromTelegram(result.state, timer.sourceId!, timer.version!, later), { status: "stale" });
});

test("the last set finishes the workout plan; the next exercise is taken when the current one is done", () => {
  const last = afterFirstSet([plain("row", "Тяга", 2)]);
  const result = applyNextSetFromTelegram(last.state, last.timer.sourceId!, last.timer.version!, at);
  assert.equal(result.status, "applied");
  assert.equal(result.status === "applied" && result.finished, true);
  assert.equal(workoutHasOpenSets(workoutOf(result.status === "applied" ? result.state : last.state)), false);

  const moved = afterFirstSet([plain("row", "Тяга", 1), plain("press", "Жим", 2, 8)]);
  const next = applyNextSetFromTelegram(moved.state, moved.timer.sourceId!, moved.timer.version!, at);
  assert.equal(next.status, "applied");
  if (next.status !== "applied") return;
  assert.equal(next.exerciseName, "Жим");
  assert.equal(next.setNumber, 1);
  assert.deepEqual(next.reps, [8]);
  assert.equal(next.state.workoutSessions!.find((item) => item.status === "active")!.activeExerciseIndex, 1);
});

test("stale, finished or unclear states are not recorded from the chat", () => {
  const { state, timer } = afterFirstSet([plain("row", "Тяга", 3)]);
  assert.deepEqual(applyNextSetFromTelegram(state, timer.sourceId!, timer.version! + 1, at), { status: "stale" }, "older button");
  assert.deepEqual(applyNextSetFromTelegram(state, "other:set", timer.version!, at), { status: "stale" });
  assert.deepEqual(applyNextSetFromTelegram({ ...state, activeTimer: null }, timer.sourceId!, timer.version!, at), { status: "stale" });
  const finished = { ...state, workoutSessions: state.workoutSessions!.map((item) => ({ ...item, status: "completed" as const })) };
  assert.deepEqual(applyNextSetFromTelegram(finished, timer.sourceId!, timer.version!, at), { status: "stale" });
  const noReps = afterFirstSet([{ ...plain("row", "Тяга", 3), sets: plain("row", "Тяга", 3).sets.map((set, index) => index === 0 ? set : { ...set, reps: null }) }]);
  assert.deepEqual(applyNextSetFromTelegram(noReps.state, noReps.timer.sourceId!, noReps.timer.version!, at), { status: "needs-app", reason: "reps", exerciseName: "Тяга" });
  const noMode = afterFirstSet([plain("row", "Тяга", 1), { id: "press", name: "Жим", sets: [{ id: "p1", weightKg: 20, reps: 8, completed: false }] }]);
  assert.deepEqual(applyNextSetFromTelegram(noMode.state, noMode.timer.sourceId!, noMode.timer.version!, at), { status: "needs-app", reason: "weight-mode", exerciseName: "Жим" });
  const warm = afterFirstSet([plain("row", "Тяга", 1), { ...plain("press", "Жим", 2), warmupSets: 2 }]);
  assert.deepEqual(applyNextSetFromTelegram(warm.state, warm.timer.sourceId!, warm.timer.version!, at), { status: "needs-app", reason: "warmup", exerciseName: "Жим" });
});

test("next-set outcomes are honest and offer the app when the chat cannot do the step", () => {
  const applied = botNextSetOutcome({ status: "applied", exerciseName: "Тяга", setNumber: 2, reps: [10], finished: false });
  assert.match(applied.line, /^✅ Тяга, подход 2: 10 повт\. Записано/);
  assert.equal(applied.openApp, false);
  assert.equal(botNextSetOutcome({ status: "applied", exerciseName: "Тяга", setNumber: 3, reps: [10], finished: true }).openApp, true);
  for (const status of ["stale", "done", "busy"] as const) assert.equal(botNextSetOutcome({ status }).openApp, true);
  assert.match(botNextSetOutcome({ status: "stale" }).line, /изменилась/);
  assert.match(botNextSetOutcome({ status: "needs-app", reason: "warmup", exerciseName: "Жим" }).line, /разминка/);
});

test("callback data for «Следующий подход» and /stop is strict", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  assert.deepEqual(parseTelegramNextSetCallback(`rest_next:${id}:3`), { jobId: id, sourceVersion: 3 });
  for (const bad of [`rest_next:${id}:0`, `rest_next:not-a-uuid:3`, `rest_next:${id}:x`, `rest_add30:${id}:3`, null]) assert.equal(parseTelegramNextSetCallback(bad), null);
  assert.equal(parseTelegramStopCallback("stop_yes"), "confirm");
  assert.equal(parseTelegramStopCallback("stop_no"), "cancel");
  assert.equal(parseTelegramStopCallback("stop_maybe"), null);
});

test("/test and /stop are bot commands with honest replies", () => {
  assert.deepEqual(BOT_COMMANDS.map((item) => item.command), ["app", "status", "test", "stop", "help", "start"]);
  assert.equal(parseBotCommand("/test"), "test");
  assert.equal(parseBotCommand("/stop@solonflowai_treker_bot"), "stop");
  const stop = botReply("stop", { appUrl: "https://ritm.test", linked: true });
  assert.deepEqual(stop.reply_markup!.inline_keyboard, [[{ text: "Да, отключить", callback_data: "stop_yes" }, { text: "Отмена", callback_data: "stop_no" }]]);
  assert.match(botReply("stop", { appUrl: "", linked: false }).text, /не подключён/);
  assert.match(botReply("test", { appUrl: "", linked: true }).text, /тестовое/);
  assert.match(botReply("test", { appUrl: "", linked: false }).text, /Профиль → Telegram/);
  assert.match(botReply("help", { appUrl: "", linked: true }).text, /\/test — тестовое сообщение\n\/stop — отключить Telegram/);
  assert.match(botStopOutcome("unlinked"), /^Отключил/);
  const fields = telegramUnlinkFields(at);
  assert.equal(fields.telegram_user_id, null);
  assert.equal(fields.revoked_at, at.toISOString());
  assert.match(fields.token_hash, /^[a-f0-9]{64}$/);
  assert.notEqual(fields.token_hash, telegramUnlinkFields(at).token_hash, "every unlink gets a fresh unguessable hash");
  const args = telegramTestJobArgs("user-1", at);
  assert.equal(args.p_user_id, "user-1");
  assert.equal(args.p_due_at, new Date(at.getTime() + 5000).toISOString());
  assert.ok(args.p_entity_id.startsWith("telegram-diagnostic:"));
});

test("morning plan time is checked in the user's time zone with a three-hour window", () => {
  const setting = { enabled: true, time: "08:00", timeZone: "Europe/Moscow" };
  assert.equal(morningPlanDue(setting, new Date("2026-12-05T04:59:00.000Z")), null, "07:59 in Moscow");
  assert.equal(morningPlanDue(setting, new Date("2026-12-05T05:00:00.000Z")), "2026-12-05");
  assert.equal(morningPlanDue(setting, new Date("2026-12-05T07:59:00.000Z")), "2026-12-05");
  assert.equal(morningPlanDue(setting, new Date("2026-12-05T08:00:00.000Z")), null, "window closed at 11:00");
  assert.equal(morningPlanDue({ ...setting, timeZone: "Asia/Vladivostok" }, new Date("2026-12-04T22:30:00.000Z")), "2026-12-05", "08:30 in Vladivostok");
  assert.equal(morningPlanDue({ ...setting, enabled: false }, new Date("2026-12-05T05:00:00.000Z")), null);
  assert.equal(morningPlanDue(undefined, new Date("2026-12-05T05:00:00.000Z")), null);
  assert.equal(morningPlanDue({ ...setting, timeZone: "Mars/Base" }, new Date("2026-12-05T05:00:00.000Z")), null);
  assert.equal(validTimeZone("Europe/Moscow"), true);
  assert.deepEqual(localClock(new Date("2026-12-05T05:30:00.000Z"), "Europe/Moscow"), { date: "2026-12-05", minutes: 510 });
});

function morningState(): SessionTrackerState {
  const base = createInitialState("2026-12-01") as SessionTrackerState;
  return {
    ...base,
    habits: [
      { id: "gym", title: "Тренировка", type: "workout", schedule: "", daysOfWeek: [6], time: "19:00" },
      { id: "creatine", title: "Креатин", type: "medicine", schedule: "", time: "09:00" },
      { id: "walk", title: "Прогулка", type: "habit", schedule: "" },
      { id: "done", title: "Вода", type: "habit", schedule: "", time: "08:00" },
    ],
    completions: [{ id: "c1", habitId: "done", localDate: "2026-12-05", completedAt: "2026-12-05T05:00:00.000Z", source: "web" }],
    workoutTemplates: [{ id: "tpl", title: "Верх", date: "2026-12-01", exercises: [plain("row", "Тяга", 3), plain("press", "Жим", 2)] }],
  };
}

test("the morning plan lists today's program workout and open habits, without done ones", () => {
  const saturday = buildMorningPlan(morningState(), "2026-12-05");
  assert.equal(saturday.hasContent, true);
  assert.equal(saturday.text, "План на сегодня\n\nТренировка: Верх — 2 упражнения, 5 подходов, в 19:00.\n\nПривычки:\n• 09:00 Креатин\n• Прогулка\n\nДелаем по плану.");
  const friday = buildMorningPlan(morningState(), "2026-12-04");
  assert.doesNotMatch(friday.text, /Тренировка/, "no workout on a non-training day");
  assert.match(friday.text, /• 08:00 Вода/);
  assert.equal(buildMorningPlan({ ...morningState(), habits: [] }, "2026-12-05").hasContent, false);
});

test("the morning planner queues one plan per user per local day and reads full state only for due users", async () => {
  const inserted: Array<Record<string, unknown>> = [];
  const reads: string[] = [];
  const admin = (jobs: Array<Record<string, unknown>>) => ({
    from(table: string) {
      const chain = (data: unknown) => {
        const query = { not: () => query, is: () => query, in: () => query, select: () => query, then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data, error: null }).then(resolve) };
        return query;
      };
      if (table === "telegram_links") return chain([{ user_id: "on" }, { user_id: "off" }, { user_id: "late" }]);
      if (table === "notification_jobs") return {
        select: () => chain(jobs),
        upsert: async (rows: Array<Record<string, unknown>>, options: unknown) => { assert.deepEqual(options, { onConflict: "user_id,source_entity_id,source_version", ignoreDuplicates: true }); inserted.push(...rows); return { error: null }; },
      };
      return { select(columns: string) {
        reads.push(columns);
        return chain(columns.includes("morning:") ? [
          { user_id: "on", morning: { enabled: true, time: "08:00", timeZone: "Europe/Moscow" } },
          { user_id: "off", morning: null },
          { user_id: "late", morning: { enabled: true, time: "23:00", timeZone: "Europe/Moscow" } },
        ] : [{ user_id: "on", payload: morningState() }]);
      } };
    },
  }) as never;
  const now = new Date("2026-12-05T05:10:00.000Z");
  assert.equal(await planMorningPlans(admin([]), now), 1);
  assert.deepEqual(reads, ["user_id, morning:payload->telegramMorning", "user_id, payload"]);
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].user_id, "on");
  assert.equal(inserted[0].source_entity_id, "morning:2026-12-05");
  assert.equal(inserted[0].status, "pending");
  assert.match(String(inserted[0].message), /^План на сегодня/);
  reads.length = 0;
  assert.equal(await planMorningPlans(admin([{ user_id: "on", source_entity_id: "morning:2026-12-05" }]), now), 0, "already planned today");
  assert.deepEqual(reads, ["user_id, morning:payload->telegramMorning"], "no full state read when nothing is due");
});

test("the morning setting is optional, validated, and old data without it still loads", () => {
  const base = createInitialState("2026-12-05") as SessionTrackerState;
  assert.ok(isTrackerPayload(base));
  assert.ok(validateBackupState(base));
  const on = { ...base, telegramMorning: { enabled: true, time: "07:30", timeZone: "Europe/Moscow" } };
  assert.ok(isTrackerPayload(on));
  assert.ok(validateBackupState(on));
  for (const bad of [{ enabled: true, time: "7:30", timeZone: "Europe/Moscow" }, { enabled: "yes", time: "07:30", timeZone: "Europe/Moscow" }, { enabled: true, time: "07:30", timeZone: "" }]) {
    assert.equal(isTrackerPayload({ ...base, telegramMorning: bad }), false);
    assert.equal(validateBackupState({ ...base, telegramMorning: bad }), false);
  }
});

