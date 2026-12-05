import assert from "node:assert/strict";
import test from "node:test";
import { createInitialState } from "../src/lib/storage.ts";
import { recordSet } from "../src/lib/workout-flow.ts";
import { weekOverview } from "../src/lib/week-overview.ts";
import { closeStaleSession, staleActiveSession, startWorkoutSession, type SessionTrackerState } from "../src/lib/workout-session.ts";

type PlanSet = { id: string; weightKg: number | null; reps: number | null; completed: boolean; weightMode?: "total" | "per-hand" };
const at = new Date("2026-12-05T10:00:00.000Z");
function session(exercises: Array<{ id: string; name: string; sets: PlanSet[] }>) {
  const base = createInitialState("2026-12-05") as SessionTrackerState;
  const template = { id: "tpl", title: "Верх", date: "2026-12-05", exercises: exercises.map((exercise) => ({ ...exercise, restSec: 120 as const })) };
  const started = startWorkoutSession({ ...base, workoutTemplates: [template] }, "tpl", at)!;
  return { state: started.state, sessionId: started.sessionId };
}
const plain = (id: string, name: string, count: number) => ({ id, name, sets: Array.from({ length: count }, (_, index) => ({ id: `s${index + 1}`, weightKg: 40, reps: 10, completed: false, weightMode: "total" as const })) });
const workoutOf = (state: SessionTrackerState) => state.workouts.find((workout) => workout.id === state.activeWorkoutId)!;

// QA 1.13.0: счётчик тренировок недели, забытая тренировка.
test("the week counts training days, not workout records: imported rows on one day are one training", () => {
  const base = createInitialState("2026-12-01") as SessionTrackerState;
  const row = (id: string, date: string) => ({ id, title: "Импорт", date, exercises: [{ id: `e-${id}`, name: "Тяга", sets: [{ id: `s-${id}`, weightKg: 40, reps: 10, completed: true, weightMode: "total" as const }] }] });
  const state = { ...base, workouts: [...Array.from({ length: 9 }, (_, index) => row(`a${index}`, "2026-12-01")), ...Array.from({ length: 18 }, (_, index) => row(`b${index}`, "2026-12-02")), row("c", "2026-12-04")] };
  const overview = weekOverview(state, "2026-12-05");
  assert.equal(overview.workouts, 3, "27 records over three days are three trainings, not «27 из 3»");
  assert.equal(overview.volumeKg, 28 * 400, "volume still counts every recorded set");
});

test("a workout left open for more than 12 hours is offered to close; closing keeps recorded sets", () => {
  const { state, sessionId } = session([plain("row", "Тяга", 3)]);
  assert.equal(staleActiveSession(state, new Date(at.getTime() + 11 * 3_600_000)), undefined);
  assert.equal(staleActiveSession(state, new Date(at.getTime() + 13 * 3_600_000))?.id, sessionId);
  const late = new Date(at.getTime() + 42 * 3_600_000);
  const empty = closeStaleSession(state, sessionId, late);
  assert.equal(empty.workoutSessions!.find((item) => item.id === sessionId)!.status, "cancelled", "nothing recorded — closed without a fake result");
  const first = workoutOf(state).exercises[0];
  const recorded = recordSet(state, sessionId, first.id, first.sets[0].id, 10, at);
  const closed = closeStaleSession(recorded, sessionId, late);
  assert.equal(closed.workoutSessions!.find((item) => item.id === sessionId)!.status, "partial");
  assert.equal(closed.activeWorkoutId, undefined);
  assert.equal(closed.activeTimer, null);
  assert.equal(staleActiveSession(closed, late), undefined);
});
