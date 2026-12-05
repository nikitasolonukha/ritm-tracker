import { calculateWorkoutTotals, createRestTimerCommand, getLocalDate, type Workout } from "./tracker.ts";
import type { TrackerState } from "./storage.ts";
import type { ExerciseSet } from "./tracker.ts";
import { planWarmups } from "./warmups.ts";

export type WorkoutSession = {
  id: string;
  workoutId: string;
  templateId: string;
  status: "active" | "completed" | "partial" | "cancelled";
  startedAt: string;
  finishedAt?: string;
  activeExerciseIndex: number;
};

export type SessionTrackerState = TrackerState & { workoutSessions?: WorkoutSession[]; activeSessionId?: string };

function workoutIsActive(state: SessionTrackerState, workoutId: string) {
  return state.activeWorkoutId === workoutId || Boolean(state.workoutSessions?.some((session) => session.workoutId === workoutId && session.status === "active"));
}

function replaceHistoricalWorkout(state: SessionTrackerState, workoutId: string, workout: Workout | null, retired: (entityId: string) => boolean): SessionTrackerState {
  const workouts = workout ? state.workouts.map((item) => item.id === workoutId ? workout : item) : state.workouts.filter((item) => item.id !== workoutId);
  const workoutSessions = workout
    ? state.workoutSessions?.map((session) => {
      if (session.workoutId !== workoutId || (session.status !== "completed" && session.status !== "partial")) return session;
      const done = workout.exercises.length > 0 && workout.exercises.every((exercise) => exercise.sets.every((set) => set.completed));
      return { ...session, status: done ? "completed" as const : "partial" as const };
    })
    : state.workoutSessions?.filter((session) => session.workoutId !== workoutId);
  return {
    ...state,
    workouts,
    workoutSessions,
    outbox: state.outbox.map((command) => command.entityId && retired(command.entityId) && ["pending", "sending", "failed"].includes(command.status) ? { ...command, status: "cancelled" as const } : command),
  };
}

export function removeHistoricalSet(state: SessionTrackerState, workoutId: string, exerciseId: string, setId: string): SessionTrackerState {
  if (workoutIsActive(state, workoutId)) return state;
  const workout = state.workouts.find((item) => item.id === workoutId);
  const exercise = workout?.exercises.find((item) => item.id === exerciseId);
  if (!workout || !exercise?.sets.some((set) => set.id === setId)) return state;
  const sets = exercise.sets.filter((set) => set.id !== setId);
  const exercises = sets.length ? workout.exercises.map((item) => item.id === exerciseId ? { ...item, sets } : item) : workout.exercises.filter((item) => item.id !== exerciseId);
  return replaceHistoricalWorkout(state, workoutId, exercises.length ? { ...workout, exercises } : null, (entityId) => entityId === `${workoutId}:${exerciseId}:${setId}`);
}

export function removeHistoricalExercise(state: SessionTrackerState, workoutId: string, exerciseId: string): SessionTrackerState {
  if (workoutIsActive(state, workoutId)) return state;
  const workout = state.workouts.find((item) => item.id === workoutId);
  const exercise = workout?.exercises.find((item) => item.id === exerciseId);
  if (!workout || !exercise) return state;
  const retired = new Set(exercise.sets.map((set) => `${workoutId}:${exerciseId}:${set.id}`));
  const exercises = workout.exercises.filter((item) => item.id !== exerciseId);
  return replaceHistoricalWorkout(state, workoutId, exercises.length ? { ...workout, exercises } : null, (entityId) => retired.has(entityId));
}

export function removeHistoricalWorkout(state: SessionTrackerState, workoutId: string): SessionTrackerState {
  if (workoutIsActive(state, workoutId)) return state;
  const workout = state.workouts.find((item) => item.id === workoutId);
  if (!workout) return state;
  const retired = new Set(workout.exercises.flatMap((exercise) => exercise.sets.map((set) => `${workoutId}:${exercise.id}:${set.id}`)));
  return replaceHistoricalWorkout(state, workoutId, null, (entityId) => retired.has(entityId));
}

export function correctHistoricalSet(state: SessionTrackerState, workoutId: string, exerciseId: string, setId: string, patch: Pick<ExerciseSet, "weightKg" | "reps" | "weightMode" | "completed" | "note">): SessionTrackerState {
  if (state.activeWorkoutId === workoutId || state.workoutSessions?.some((session) => session.workoutId === workoutId && session.status === "active")) return state;
  const workout = state.workouts.find((workout) => workout.id === workoutId);
  if (!workout?.exercises.find((exercise) => exercise.id === exerciseId)?.sets.some((set) => set.id === setId)) return state;
  const entityId = `${workoutId}:${exerciseId}:${setId}`;
  const corrected = { ...workout, exercises: workout.exercises.map((exercise) => exercise.id !== exerciseId ? exercise : { ...exercise, sets: exercise.sets.map((set) => set.id !== setId ? set : { ...set, ...patch, weightDraft: undefined, repsDraft: undefined }) }) };
  return { ...state,
    workouts: state.workouts.map((item) => item.id === workoutId ? corrected : item),
    outbox: patch.completed ? state.outbox : state.outbox.map((command) => command.entityId === entityId && ["pending", "sending", "failed"].includes(command.status) ? { ...command, status: "cancelled" } : command),
    workoutSessions: state.workoutSessions?.map((session) => session.workoutId === workoutId && ["completed", "partial"].includes(session.status) ? { ...session, status: corrected.exercises.every((exercise) => exercise.sets.every((set) => set.completed)) ? "completed" : "partial" } : session),
  };
}

export function startWorkoutSession(state: SessionTrackerState, templateId: string, now = new Date()): { state: SessionTrackerState; sessionId: string; resumed?: boolean } | null {
  const template = state.workoutTemplates?.find((item) => item.id === templateId) ?? state.workouts.find((item) => item.id === templateId);
  if (!template || !template.exercises.length || template.exercises.some((e) => !e.sets.length)) return null;
  const existing = state.workoutSessions?.find((item) => item.status === "active");
  if (existing) return { state: { ...state, activeSessionId: existing.id }, sessionId: existing.id, resumed: true };
  const suffix = globalThis.crypto?.randomUUID?.() ?? `${now.getTime()}-${state.workouts.length}`;
  const sessionId = `session-${suffix}`;
  const workoutId = `workout-${sessionId}`;
  const workout: Workout = {
    ...template,
    id: workoutId,
    date: getLocalDate(now),
    exercises: template.exercises.map((exercise) => ({
      ...exercise,
      sets: exercise.sets.map((set) => ({ ...set, id: `${workoutId}-${exercise.id}-${set.id}`, completed: false, weightDraft: undefined, repsDraft: undefined })),
      warmups: exercise.warmupSets ? planWarmups(exercise.warmupSets, exercise.sets[0]?.weightKg, `${workoutId}-${exercise.id}`) : undefined,
    })),
  };
  const session: WorkoutSession = { id: sessionId, workoutId, templateId, status: "active", startedAt: now.toISOString(), activeExerciseIndex: 0 };
  return { state: { ...state, workouts: [...state.workouts, workout], workoutSessions: [...(state.workoutSessions ?? []), session], activeSessionId: sessionId, activeWorkoutId: workoutId }, sessionId };
}

export function finishWorkoutSession(state: SessionTrackerState, sessionId: string, now = new Date()): SessionTrackerState {
  const session = state.workoutSessions?.find((item) => item.id === sessionId);
  if (!session || session.status !== "active") return state;
  const sets = state.workouts.find((workout) => workout.id === session.workoutId)?.exercises.flatMap((exercise) => exercise.sets) ?? [];
  if (!sets.some((set) => set.completed)) return state;
  const status = sets.every((set) => set.completed) ? "completed" as const : "partial" as const;
  const cancellation = state.activeWorkoutId === session.workoutId && state.activeTimer ? createRestTimerCommand(state.activeTimer, "cancel", now.toISOString(), "Тренировка завершена") : null;
  return {
    ...state,
    outbox: cancellation ? [...state.outbox, cancellation.command] : state.outbox,
    workoutSessions: (state.workoutSessions ?? []).map((session) => session.id === sessionId ? { ...session, status, finishedAt: now.toISOString() } : session),
    activeSessionId: state.activeSessionId === sessionId ? undefined : state.activeSessionId,
    activeWorkoutId: state.activeWorkoutId === session.workoutId ? undefined : state.activeWorkoutId,
    activeTimer: state.activeWorkoutId === session.workoutId ? null : state.activeTimer,
  };
}

export function latestTemplateRecordDate(state: SessionTrackerState, templateId: string) {
  const dates = (state.workoutSessions ?? [])
    .filter((session) => session.templateId === templateId && (session.status === "completed" || session.status === "partial"))
    .map((session) => state.workouts.find((workout) => workout.id === session.workoutId))
    .filter((workout): workout is Workout => Boolean(workout && calculateWorkoutTotals(workout).completedSets > 0))
    .map((workout) => workout.date)
    .sort();
  return dates.at(-1) ?? null;
}

export function cancelWorkoutSession(state: SessionTrackerState, sessionId: string, now = new Date()): SessionTrackerState {
  const session = state.workoutSessions?.find((item) => item.id === sessionId);
  if (!session || session.status !== "active") return state;
  const cancellation = state.activeWorkoutId === session.workoutId && state.activeTimer ? createRestTimerCommand(state.activeTimer, "cancel", now.toISOString(), "Тренировка отменена") : null;
  return {
    ...state,
    outbox: cancellation ? [...state.outbox, cancellation.command] : state.outbox,
    workoutSessions: (state.workoutSessions ?? []).map((session) => session.id === sessionId ? { ...session, status: "cancelled", finishedAt: now.toISOString() } : session),
    activeSessionId: state.activeSessionId === sessionId ? undefined : state.activeSessionId,
    activeWorkoutId: state.activeWorkoutId === session.workoutId ? undefined : state.activeWorkoutId,
    activeTimer: state.activeWorkoutId === session.workoutId ? null : state.activeTimer,
  };
}

/**
 * Какую программу предложить дальше: ту, что не делали дольше всех (никогда не делали — раньше всех).
 * При равенстве берётся та, что выше в списке. Одна программа — всегда она.
 */
export function suggestNextTemplate(state: SessionTrackerState) {
  const templates = (state.workoutTemplates ?? []).filter((template) => template.exercises.length > 0 && template.exercises.every((exercise) => exercise.sets.length > 0));
  let best: { template: (typeof templates)[number]; last: string | null } | undefined;
  for (const template of templates) {
    const last = latestTemplateRecordDate(state, template.id);
    if (!best || (last ?? "") < (best.last ?? "")) best = { template, last };
  }
  return best ? { template: best.template, lastDate: best.last } : undefined;
}

/** После скольких часов незаконченная тренировка считается забытой. */
export const STALE_SESSION_HOURS = 12;

/** Активная тренировка, начатая больше `hours` часов назад: её стоит мягко предложить завершить. */
export function staleActiveSession(state: SessionTrackerState, now = new Date(), hours = STALE_SESSION_HOURS): WorkoutSession | undefined {
  const session = state.workoutSessions?.find((item) => item.status === "active");
  if (!session) return undefined;
  const started = Date.parse(session.startedAt);
  return Number.isFinite(started) && now.getTime() - started > hours * 3_600_000 ? session : undefined;
}

/** Закрыть забытую тренировку: с записанными подходами — завершить (частично), без них — отменить. */
export function closeStaleSession(state: SessionTrackerState, sessionId: string, now = new Date()): SessionTrackerState {
  const session = state.workoutSessions?.find((item) => item.id === sessionId);
  const workout = session && state.workouts.find((item) => item.id === session.workoutId);
  const recorded = Boolean(workout?.exercises.some((exercise) => exercise.sets.some((set) => set.completed)));
  return recorded ? finishWorkoutSession(state, sessionId, now) : cancelWorkoutSession(state, sessionId, now);
}
