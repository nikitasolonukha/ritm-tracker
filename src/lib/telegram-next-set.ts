import { currentLogicalSet, currentWarmup, goToExercise, needsWeightMode, recordLogicalSet } from "./workout-flow.ts";
import type { SessionTrackerState, WorkoutSession } from "./workout-session.ts";
import type { Exercise, Workout } from "./tracker.ts";

/** Есть ли в тренировке ещё не записанные подходы. */
export function workoutHasOpenSets(workout: Pick<Workout, "exercises"> | undefined): boolean {
  return Boolean(workout?.exercises.some((exercise) => exercise.sets.some((set) => !set.completed)));
}

function activeSessionFor(state: SessionTrackerState, sourceEntityId: string): { session: WorkoutSession; workout: Workout } | null {
  const session = state.workoutSessions?.find((item) => item.status === "active" && sourceEntityId.startsWith(`${item.workoutId}:`));
  const workout = session && state.workouts.find((item) => item.id === session.workoutId);
  return session && workout ? { session, workout } : null;
}

/** Упражнение, с которого продолжит человек: текущее, а если в нём всё записано — следующее с незаписанными подходами. */
function nextExercise(workout: Workout, session: WorkoutSession): { index: number; exercise: Exercise } | null {
  const current = workout.exercises[session.activeExerciseIndex];
  if (current && current.sets.some((set) => !set.completed)) return { index: session.activeExerciseIndex, exercise: current };
  for (let index = session.activeExerciseIndex + 1; index < workout.exercises.length; index += 1) {
    const exercise = workout.exercises[index];
    if (exercise.sets.some((set) => !set.completed)) return { index, exercise };
  }
  return null;
}

export type NextSetResult =
  | { status: "applied"; state: SessionTrackerState; exerciseName: string; setNumber: number; reps: number[]; finished: boolean }
  /** Таймер или тренировка уже не те, что в сообщении: подход отмечен в приложении, тренировка закончена и т. п. */
  | { status: "stale" }
  /** Все подходы записаны. */
  | { status: "done" }
  /** Подход нельзя честно записать из чата: нужна разминка, выбор «общий / на сторону» или повторы не заданы планом. */
  | { status: "needs-app"; reason: "warmup" | "weight-mode" | "reps"; exerciseName: string };

/**
 * «Следующий подход» из сообщения об окончании отдыха. Работает только если отдых в сообщении всё ещё текущий
 * (тот же `sourceId` и та же версия таймера), и записывает подход тем же `recordLogicalSet`, что кнопка в приложении:
 * повторы — из плана подхода, команда и сигнал отдыха — через ту же очередь (`outbox` → триггер базы).
 */
export function applyNextSetFromTelegram(state: SessionTrackerState, sourceEntityId: string, sourceVersion: number, now = new Date()): NextSetResult {
  const timer = state.activeTimer;
  if (!timer || timer.sourceId !== sourceEntityId || (timer.version ?? 0) !== sourceVersion || timer.status === "cancelled") return { status: "stale" };
  const context = activeSessionFor(state, sourceEntityId);
  if (!context) return { status: "stale" };
  const target = nextExercise(context.workout, context.session);
  if (!target) return { status: "done" };
  const { exercise, index } = target;
  if (currentWarmup(exercise)) return { status: "needs-app", reason: "warmup", exerciseName: exercise.name };
  const group = currentLogicalSet(exercise);
  if (!group) return { status: "done" };
  const parts = group.parts.filter((part) => !part.set.completed);
  if (parts.some((part) => needsWeightMode(part.set))) return { status: "needs-app", reason: "weight-mode", exerciseName: exercise.name };
  const entries = parts.map((part) => ({ setId: part.set.id, reps: part.set.reps }));
  if (!entries.length || entries.some((entry) => !Number.isInteger(entry.reps) || entry.reps! < 1 || entry.reps! > 100)) return { status: "needs-app", reason: "reps", exerciseName: exercise.name };
  const moved = goToExercise(state, context.session.id, index);
  const next = recordLogicalSet(moved, context.session.id, exercise.id, entries as Array<{ setId: string; reps: number }>, now);
  const recorded = next.workouts.find((item) => item.id === context.workout.id);
  if (next === moved || !recorded) return { status: "stale" };
  return { status: "applied", state: next, exerciseName: exercise.name, setNumber: group.number, reps: entries.map((entry) => entry.reps!), finished: !workoutHasOpenSets(recorded) };
}
