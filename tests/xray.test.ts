import assert from "node:assert/strict";
import test from "node:test";
import { muscleGroupIndex, normalizeMuscleGroup, xrayAllTime, xrayOfWorkout, xrayWeek, XRAY_PHRASES } from "../src/lib/xray.ts";
import type { Exercise, ExerciseSet, Workout } from "../src/lib/tracker.ts";

let seq = 0;
const set = (weightKg: number | null, reps: number | null, completed = true, extra: Partial<ExerciseSet> = {}): ExerciseSet => ({ id: `s${seq++}`, weightKg, reps, completed, weightMode: "total", ...extra });
const ex = (name: string, muscleGroup: string | undefined, sets: ExerciseSet[]): Exercise => ({ id: `e${seq++}`, name, ...(muscleGroup ? { muscleGroup } : {}), sets });
const wk = (date: string, exercises: Exercise[]): Workout => ({ id: `w${seq++}`, date, title: "T", exercises });

test("muscle group text normalizes by Russian synonyms, unknown goes to other", () => {
  assert.equal(normalizeMuscleGroup("Грудь"), "chest");
  assert.equal(normalizeMuscleGroup("грудные"), "chest");
  assert.equal(normalizeMuscleGroup("Спина, широчайшие"), "back");
  assert.equal(normalizeMuscleGroup("Бицепс бедра"), "hamstrings");
  assert.equal(normalizeMuscleGroup("бицепс"), "biceps");
  assert.equal(normalizeMuscleGroup("Ноги"), "quads");
  assert.equal(normalizeMuscleGroup("ягодицы"), "glutes");
  assert.equal(normalizeMuscleGroup("Дельты"), "shoulders");
  assert.equal(normalizeMuscleGroup("ПРЕСС"), "abs");
  assert.equal(normalizeMuscleGroup("икры"), "calves");
  assert.equal(normalizeMuscleGroup("предплечья"), "other", "«плеч» matches word starts only, forearms are not shoulders");
  assert.equal(normalizeMuscleGroup("что-то своё"), "other");
  assert.equal(normalizeMuscleGroup(""), "other");
  assert.equal(normalizeMuscleGroup(undefined), "other");
});

test("empty history gives no groups", () => {
  assert.deepEqual(xrayWeek([], "2026-12-01"), []);
});

test("one week: volume, sets, days since last load; unconfirmed sets are not counted", () => {
  const rows = xrayWeek([
    wk("2026-11-28", [ex("Жим лёжа", "Грудь", [set(60, 10), set(60, 8), set(60, 8, false)])]),
    wk("2026-11-30", [ex("Тяга", "Спина", [set(50, 10)]), ex("Жим лёжа", "Грудь", [set(null, 10, false)])]),
  ], "2026-12-01");
  const chest = rows.find((row) => row.group === "chest")!;
  assert.equal(chest.volumeKg, 1080);
  assert.equal(chest.sets, 2);
  assert.equal(chest.daysSince, 3, "the unconfirmed set on 30.11 does not move the last load");
  assert.equal(chest.avgWeeklyKg, 0);
  assert.equal(chest.percentOfAverage, null);
  assert.equal(chest.spike, false, "average 0 → no spike flag");
  assert.equal(chest.intensity, 1);
  assert.deepEqual(chest.exercises, [{ name: "Жим лёжа", sets: 2, volumeKg: 1080, reps: 18 }]);
  const back = rows.find((row) => row.group === "back")!;
  assert.equal(back.daysSince, 1);
  assert.ok(back.intensity > 0.15 && back.intensity < 1);
  assert.equal(rows[0].group, "chest", "sorted by volume");
});

test("growth over 130% of the 4-week average sets the spike flag, 130% exactly does not", () => {
  const history = [
    wk("2026-11-03", [ex("Присед", "Ноги", [set(100, 10)])]),
    wk("2026-11-10", [ex("Присед", "Ноги", [set(100, 10)])]),
    wk("2026-11-17", [ex("Присед", "Ноги", [set(100, 10)])]),
    wk("2026-11-23", [ex("Присед", "Ноги", [set(100, 10)])]),
  ];
  const spike = xrayWeek([...history, wk("2026-11-30", [ex("Присед", "Ноги", [set(100, 10), set(100, 4)])])], "2026-12-01")[0];
  assert.equal(spike.avgWeeklyKg, 1000);
  assert.equal(spike.volumeKg, 1400);
  assert.equal(spike.percentOfAverage, 140);
  assert.equal(spike.spike, true);
  const edge = xrayWeek([...history, wk("2026-11-30", [ex("Присед", "Ноги", [set(100, 13)])])], "2026-12-01")[0];
  assert.equal(edge.percentOfAverage, 130);
  assert.equal(edge.spike, false);
});

test("per-hand weight counts like calculateWorkoutTotals and a right+left pair is one set", () => {
  const rows = xrayWeek([wk("2026-12-01", [ex("Сгибания", "Бицепс", [
    set(12, 8, true, { component: "compound-a" }),
    set(12, 8, true, { component: "compound-b" }),
    set(10, 12, true, { weightMode: "per-hand" }),
  ])])], "2026-12-01");
  assert.equal(rows[0].group, "biceps");
  assert.equal(rows[0].sets, 2);
  assert.equal(rows[0].volumeKg, 10 * 12 * 2 + 12 * 8 * 2);
  assert.equal(rows[0].daysSince, 0);
});

test("group comes from the name index when the exercise has none; unknown stays in other at the end", () => {
  const index = muscleGroupIndex([{ name: "Жим  лёжа", muscleGroup: "Грудь" }]);
  const rows = xrayWeek([wk("2026-12-01", [ex("жим лежа", undefined, [set(40, 10)]), ex("Своё", undefined, [set(200, 10)])])], "2026-12-01", index);
  assert.deepEqual(rows.map((row) => row.group), ["chest", "other"]);
});

test("loads older than 5 weeks only set days since, future workouts are ignored", () => {
  const rows = xrayWeek([wk("2026-09-01", [ex("Тяга", "Спина", [set(50, 10)])]), wk("2026-12-05", [ex("Тяга", "Спина", [set(50, 10)])])], "2026-12-01");
  assert.equal(rows[0].volumeKg, 0);
  assert.equal(rows[0].avgWeeklyKg, 0);
  assert.equal(rows[0].daysSince, 91);
  assert.equal(rows[0].intensity, 0);
});

test("workout x-ray lists only the groups worked in that workout", () => {
  const workout = wk("2026-12-01", [ex("Жим", "Грудь", [set(40, 10)]), ex("Тяга", "Спина", [set(40, 10, false)])]);
  assert.deepEqual(xrayOfWorkout(workout).map((row) => row.group), ["chest"]);
});

test("x-ray wording stays within the allowed list", () => {
  const text = [XRAY_PHRASES.title, XRAY_PHRASES.spike, XRAY_PHRASES.days(3), XRAY_PHRASES.load(140), XRAY_PHRASES.volume(1200), XRAY_PHRASES.sets(4)].join(" ").toLowerCase();
  for (const banned of ["травм", "перетрен", "восстановлен", "готово к нагрузке", "рекомендуем", "советуем"]) assert.ok(!text.includes(banned), banned);
});

test("bodyweight work shows reps instead of a 0 kg volume", () => {
  const workout = { id: "bw", date: "2026-12-01", title: "Т", exercises: [{ id: "p", name: "Отжимания", muscleGroup: "грудь", sets: [
    { id: "a", weightKg: null, reps: 12, completed: true }, { id: "b", weightKg: null, reps: 10, completed: true }, { id: "c", weightKg: null, reps: 9, completed: false },
  ] }] };
  const [chest] = xrayOfWorkout(workout);
  assert.equal(chest.volumeKg, 0);
  assert.equal(chest.reps, 22);
  assert.equal(chest.exercises[0].reps, 22);
  assert.equal(XRAY_PHRASES.amount(chest.volumeKg, chest.reps), "повторов: 22");
  assert.equal(XRAY_PHRASES.amount(1200, 30), XRAY_PHRASES.volume(1200));
});

test("all-time x-ray adds up every workout, not only the last week", () => {
  const set = (id: string) => ({ id, weightKg: 50, reps: 8, completed: true, weightMode: "total" as const });
  const workout = (id: string, date: string) => ({ id, date, title: "T", exercises: [{ id: `${id}-e`, name: "Присед", muscleGroup: "квадрицепсы", category: "working" as const, sets: [set(`${id}-1`), set(`${id}-2`)] }] });
  const rows = xrayAllTime([workout("a", "2026-10-01"), workout("b", "2026-11-30")]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].sets, 4);
  assert.equal(rows[0].volumeKg, 1600);
  assert.deepEqual(xrayAllTime([]), []);
  assert.equal(XRAY_PHRASES.allTime, "нагрузка за всё время");
});
