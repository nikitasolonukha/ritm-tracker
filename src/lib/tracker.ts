export type WeightMode = "total" | "per-hand";

export type ExerciseSet = {
  id: string;
  weightKg: number | null;
  reps: number | null;
  completed: boolean;
  note?: string;
  weightMode?: WeightMode;
  date?: string;
  component?: "single" | "compound-a" | "compound-b";
  segmentId?: string;
  weightDraft?: string;
  repsDraft?: string;
};

export type ExerciseCategory = "warmup" | "working" | "finisher";

/** Разминочный подход: не входит в подходы, объём, рекорды и «в прошлый раз», только в ход тренировки. */
export type WarmupSet = { id: string; weightKg: number | null; reps: number | null; completed: boolean };

export type Exercise = {
  id: string;
  name: string;
  settings?: string;
  muscleGroup?: string;
  equipment?: string;
  equipmentPosition?: string;
  category?: ExerciseCategory;
  /** Отдых после подхода, секунды (30–900). */
  restSec?: number;
  weightFactor?: number;
  /** Сколько разминочных подходов (0–3) добавлять в начало упражнения при старте тренировки. */
  warmupSets?: number;
  /** Разминка в идущей тренировке. */
  warmups?: WarmupSet[];
  /** Заметка к упражнению в этой тренировке («болело плечо»). Не переходит в программу. */
  note?: string;
  sets: ExerciseSet[];
};

export type Workout = {
  id: string;
  date: string;
  title: string;
  exercises: Exercise[];
  sourceText?: string;
};

export type HabitCompletion = {
  id: string;
  habitId: string;
  completedAt: string;
  localDate: string;
  source: "web" | "telegram";
  outcome?: "completed" | "skipped";
  /** Отмечено задним числом: `completedAt` — условный полдень того дня, а не настоящее время события. */
  backfilled?: boolean;
};

export type Habit = {
  id: string;
  /** Локальная дата создания: привычка не попадает в дни до неё, чтобы прошлые серии не обнулялись. */
  createdAt?: string;
  title: string;
  type: "medicine" | "habit" | "workout" | "sleep" | "meal";
  schedule: string;
  privateTitle?: string;
  targetDays?: number;
  archived?: boolean;
  daysOfWeek?: number[];
  time?: string;
  afterHabitId?: string;
  delayMinutes?: number;
  reminderEnabled?: boolean;
  eventRole?: "wake" | "bedtime";
};

export type RestTimer = {
  sourceId?: string;
  startedAt: string;
  endsAt?: string;
  durationSec: number;
  status?: "running" | "expired" | "cancelled";
  version?: number;
  /** Остались ли в тренировке незаписанные подходы (для кнопки «Следующий подход» в Telegram). Нет поля — неизвестно. */
  nextSet?: boolean;
};

export function createRestTimerCommand(
  timer: RestTimer,
  action: "reschedule" | "cancel",
  nowIso: string,
  message: string,
  /** Сдвиг конца отдыха для `reschedule`, в секундах: +30 по умолчанию, −10 укорачивает (но не раньше «сейчас»). */
  deltaSec = 30,
) {
  if (!timer.sourceId) return null;
  const version = (timer.version ?? 0) + 1;
  const nowMs = new Date(nowIso).getTime();
  const baseMs = new Date(timer.endsAt ?? nowIso).getTime();
  const dueMs = action === "reschedule" ? Math.max(baseMs + deltaSec * 1000, nowMs) : nowMs;
  const dueAt = new Date(dueMs).toISOString();
  const expiresAt = new Date(dueMs + 120000).toISOString();
  const shiftSec = Math.round((dueMs - baseMs) / 1000);
  return {
    timer: action === "cancel" ? null : { ...timer, endsAt: dueAt, durationSec: Math.max(1, timer.durationSec + shiftSec), version, status: "running" as const },
    command: {
      id: `timer-${action}-${timer.sourceId}-${version}`,
      entityId: timer.sourceId,
      type: action === "cancel" ? "timer.cancelled" as const : "timer.rescheduled" as const,
      createdAt: nowIso,
      status: "pending" as const,
      version,
      payload: { sourceId: timer.sourceId, dueAt: action === "reschedule" ? dueAt : undefined, expiresAt: action === "reschedule" ? expiresAt : undefined, message },
    },
  };
}

export type WorkoutCommand = {
  id: string;
  type: "workout.set.completed";
  entityId: string;
  payload: { exerciseId: string; setId: string; workoutId: string };
  createdAt: string;
  version: number;
  result: "applied" | "duplicate";
};

export type WorkoutSessionState = {
  workout: Workout;
  commands: WorkoutCommand[];
  activeTimer: RestTimer | null;
};

export function getLocalDate(date = new Date(), timeZone = "Europe/Moscow"): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function normalizeDecimalInput(value: string): number | null {
  const normalized = value.trim().replace(",", ".");
  if (!normalized || !/^\d+(?:\.\d+)?$/.test(normalized)) return null;
  const number = Number(normalized);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

export function stableStringify(value: unknown): string {
  return stableJson(value);
}

/** Stable JSON for transport: object undefined values follow JSON.stringify semantics, array holes become null. */
function stableJson(value: unknown): string {
  if (value === undefined || typeof value === "function" || typeof value === "symbol") return "undefined";
  if (value === null) return "null";
  if (typeof value === "number") return Number.isFinite(value) ? JSON.stringify(value) : "null";
  if (typeof value === "bigint") throw new TypeError("BigInt values are not supported in tracker state");
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => { const serialized = stableJson(item); return serialized === "undefined" ? "null" : serialized; }).join(",")}]`;
  if (value instanceof Date) return JSON.stringify(value.toJSON());
  if (typeof value === "object") {
    return `{${Object.keys(value as Record<string, unknown>).sort().flatMap((key) => {
      const serialized = stableJson((value as Record<string, unknown>)[key]);
      return serialized === "undefined" ? [] : [`${JSON.stringify(key)}:${serialized}`];
    }).join(",")}}`;
  }
  return "undefined";
}

export type DraftCommitResult =
  | { status: "untouched" }
  | { status: "empty"; value: null }
  | { status: "valid"; value: number }
  | { status: "invalid" };

export function commitDraftValue(raw: string | undefined, field: "weight" | "reps"): DraftCommitResult {
  if (raw === undefined) return { status: "untouched" };
  if (!raw.trim()) return { status: "empty", value: null };
  const value = field === "weight"
    ? normalizeDecimalInput(raw)
    : /^\d+$/.test(raw.trim()) ? Number(raw) : null;
  return value == null ? { status: "invalid" } : { status: "valid", value };
}

/**
 * Единый ключ «логического подхода». Пара A/B (`compound-a`, `compound-b`) — один подход из двух частей,
 * обычный подход — сам по себе. Ключ не зависит ни от веса, ни от повторов.
 */
export function logicalSetKey(set: Pick<ExerciseSet, "segmentId" | "component">, index: number): string {
  return set.segmentId ?? (set.component && set.component !== "single" ? `pair-${Math.floor(index / 2)}` : `set-${index}`);
}

export const restOptionsSec = [60, 90, 120, 150, 180, 210, 240, 300] as const;

/** «3 мин», «1 мин 30 с», «45 с». */
export function formatRest(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes === 0) return `${rest} с`;
  return rest === 0 ? `${minutes} мин` : `${minutes} мин ${rest} с`;
}

export function calculateExerciseVolume(sets: ExerciseSet[]): number {
  return sets.reduce((sum, set) => {
    if (!set.completed || set.weightKg == null || set.reps == null) {
      return sum;
    }

    if (set.weightMode !== "total" && set.weightMode !== "per-hand") return sum;
    const multiplier = set.weightMode === "per-hand" ? 2 : 1;
    return sum + set.weightKg * multiplier * set.reps;
  }, 0);
}

export function calculateWorkoutTotals(workout: Workout | undefined) {
  let completedSets = 0;
  let completedLogicalSets = 0;
  let unscoredSets = 0;
  let volumeKg = 0;

  if (!workout) return { completedSets: 0, completedLogicalSets: 0, exercises: 0, unscoredSets: 0, volumeKg: 0 };

  for (const exercise of workout.exercises) {
    const logicalDone = new Set<string>();
    for (const [index, set] of exercise.sets.entries()) {
      if (!set.completed) continue;
      completedSets += 1;
      logicalDone.add(logicalSetKey(set, index));

      if (set.weightKg == null || set.reps == null || (set.weightMode !== "total" && set.weightMode !== "per-hand")) {
        unscoredSets += 1;
        continue;
      }

      volumeKg += calculateExerciseVolume([set]);
    }
    completedLogicalSets += logicalDone.size;
  }

  return {
    completedSets,
    completedLogicalSets,
    exercises: workout.exercises.filter((exercise) => exercise.sets.some((set) => set.completed)).length,
    unscoredSets,
    volumeKg,
  };
}

export function applyHabitCompletion(
  completions: HabitCompletion[],
  next: HabitCompletion,
): HabitCompletion[] {
  if (completions.some((item) => item.id === next.id)) {
    return completions;
  }

  if (completions.some((item) => (
    item.habitId === next.habitId && item.localDate === next.localDate
  ))) {
    return completions;
  }

  return [...completions, next].sort((a, b) => a.completedAt.localeCompare(b.completedAt));
}

export function getHabitCommandIdentity(habitId: string, localDate: string, action: "completed" | "cancelled", version: number) {
  return {
    id: `habit-${action}-${habitId}-${localDate}-${version}`,
    entityId: `habit:${habitId}:${localDate}`,
  };
}

export function getMilestoneState(
  completions: HabitCompletion[],
  habitId: string,
  thresholdDays: number,
) {
  const dates = Array.from(new Set(
    completions
      .filter((item) => item.habitId === habitId)
      .map((item) => item.localDate),
  )).sort();

  return {
    count: dates.length,
    dates,
    reached: dates.length >= thresholdDays,
    thresholdDays,
  };
}

export function restoreRestTimer(timer: RestTimer, nowIso = new Date().toISOString()) {
  const startedMs = new Date(timer.startedAt).getTime();
  const nowMs = new Date(nowIso).getTime();
  const endsMs = timer.endsAt ? new Date(timer.endsAt).getTime() : startedMs + timer.durationSec * 1000;
  const remainingSec = Math.max(0, Math.ceil((endsMs - nowMs) / 1000));

  return {
    remainingSec,
    expired: remainingSec === 0,
  };
}

export function completeWorkoutSet(
  state: WorkoutSessionState,
  exerciseId: string,
  setId: string,
  commandId: string,
  nowIso: string,
): WorkoutSessionState {
  const entityId = `${state.workout.id}:${exerciseId}:${setId}`;
  const exercise = state.workout.exercises.find((item) => item.id === exerciseId);
  const target = exercise?.sets.find((set) => set.id === setId);
  if (!exercise || !target || target.completed) return state;
  // A command without a completed set is stale (the set was reopened in the journal): record it again instead of getting stuck.
  const staleCommands = state.commands.filter((command) => command.id === commandId || command.entityId === entityId);

  const restSec = exercise.restSec ?? (exercise.category === "working" && /груд|жим|спин|тя|блок/i.test(exercise.name) ? 240 : 180);
  const command: WorkoutCommand = {
    id: commandId,
    type: "workout.set.completed",
    entityId,
    payload: { exerciseId, setId, workoutId: state.workout.id },
    createdAt: nowIso,
    version: 1,
    result: "applied",
  };

  const nextWorkout: Workout = {
    ...state.workout,
    exercises: state.workout.exercises.map((item) => item.id !== exerciseId ? item : {
      ...item,
      sets: item.sets.map((set) => set.id === setId ? { ...set, completed: true, weightDraft: undefined, repsDraft: undefined } : set),
    }),
  };
  const targetIndex = exercise.sets.findIndex((set) => set.id === setId);
  const segmentKey = logicalSetKey(target, targetIndex);
  const pairedIncomplete = target.component === "compound-a" || target.component === "compound-b"
    ? exercise.sets.some((set, index) => logicalSetKey(set, index) === segmentKey && set.component !== target.component && !set.completed)
    : false;

  return {
    workout: nextWorkout,
    commands: [...state.commands.filter((item) => !staleCommands.includes(item)), command],
    activeTimer: pairedIncomplete ? state.activeTimer : {
      sourceId: command.entityId,
      startedAt: nowIso,
      endsAt: new Date(new Date(nowIso).getTime() + restSec * 1000).toISOString(),
      durationSec: restSec,
      status: "running",
      version: (state.activeTimer?.version ?? 0) + 1,
    },
  };
}

export function parseWorkoutNotes(input: string): Workout {
  const lines = input
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { id: "", date: getLocalDate(), title: "", exercises: [] };
  }

  const rawDate = lines[0] ?? "";
  const explicitDate = parseDate(rawDate) ?? parseRussianDate(rawDate);
  const looksLikeDate = /^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/.test(rawDate)
    || /^(?:\d{1,2})\s+(?:января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)(?:\s|$)/i.test(rawDate);
  if (looksLikeDate && !explicitDate) {
    return { id: "", date: getLocalDate(), title: "", exercises: [] };
  }
  const date = explicitDate ?? getLocalDate();
  const exercises: Exercise[] = [];

  for (let i = parseDate(rawDate) || parseRussianDate(rawDate) ? 1 : 0; i < lines.length; i += 1) {
    const line = lines[i];

    const inline = line.match(/^(.*?)\s*\((.*)\)\s*$/);
    if (inline) {
      const { name, settings } = splitExerciseNameAndSettings(inline[1].trim());
      const sets = parseSetLine(inline[2]);
      if (sets.length === 0) continue;
      exercises.push({ id: slug(`${name}-${i}`), name, settings, category: "working", restSec: 180, sets });
      continue;
    }

    if (looksLikeSetLine(line)) continue;

    const { name, settings } = splitExerciseNameAndSettings(line);
    const sets: ExerciseSet[] = [];
    let nextLineIndex = i + 1;
    while (looksLikeSetLine(lines[nextLineIndex] ?? "")) {
      const offset = sets.length;
      sets.push(...parseSetLine(lines[nextLineIndex]).map((set, index) => ({ ...set, id: `set-${offset + index}-${slug(lines[nextLineIndex])}` })));
      nextLineIndex += 1;
    }

    exercises.push({
      id: slug(`${name}-${i}`),
      name,
      settings,
      category: "working",
      restSec: 180,
      sets,
    });

    if (sets.length > 0) i = nextLineIndex - 1;
  }

  const normalizedInput = lines.map((line) => line.replace(/\s+/g, " ").trim().toLowerCase()).join("\n");
  return {
    id: `import-${date}-${hash(normalizedInput)}`,
    date,
    title: `Импорт ${date}`,
    exercises,
  };
}

export function parseWorkoutNotesBatch(input: string): Workout[] {
  const lines = input.split(/\r?\n/);
  const starts = lines.reduce<number[]>((result, line, index) => {
    if (parseDate(line.trim()) || parseRussianDate(line.trim()) || /^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/.test(line.trim())) result.push(index);
    return result;
  }, []);
  if (starts.length <= 1) {
    const workout = parseWorkoutNotes(input);
    return workout.id ? [workout] : [];
  }
  return starts.map((start, index) => parseWorkoutNotes(lines.slice(start, starts[index + 1] ?? lines.length).join("\n"))).filter((workout) => workout.id && workout.exercises.length > 0);
}

export function suggestNextLoad(history: Array<Pick<ExerciseSet, "weightKg" | "reps" | "completed" | "date">>) {
  void history;
  return null;
}

export const defaultHabits: Habit[] = [
  { id: "wake", title: "Подъём", type: "sleep", schedule: "настроить" },
  { id: "breakfast", title: "Утренний приём пищи", type: "meal", schedule: "настроить" },
  { id: "medicine-am", title: "Утренняя привычка", privateTitle: "настроить", type: "medicine", schedule: "настроить" },
  { id: "chia", title: "Дневная привычка", type: "habit", schedule: "настроить", targetDays: 5 },
  { id: "zinc", title: "Вечерняя привычка", privateTitle: "настроить", type: "medicine", schedule: "настроить" },
  { id: "gym", title: "Тренировка", type: "workout", schedule: "настроить", targetDays: 3 },
];

function looksLikeSetLine(line: string) {
  return /\d+\s*[xх×]\s*\d+|\d+.*отказ/i.test(line);
}

function parseSetLine(line: string): ExerciseSet[] {
  // Consume a complete weight/reps token before treating a comma as the next-set separator.
  const chunks = line.match(/\s*\d+(?:[.,]\d+)?(?:\s*[xх×]\s*\d+)?[^,;\n]*|[^,;\n]+/gi) ?? [];
  return chunks.map((chunk, index) => {
    const trimmed = chunk.trim();
    const match = trimmed.match(/(\d+(?:[.,]\d+)?)\s*[xх×]\s*(\d+)/i);
    if (match) {
      return {
        id: `set-${index}-${slug(trimmed)}`,
        weightKg: Number(match[1].replace(",", ".")),
        reps: Number(match[2]),
        completed: true,
      };
    }

    const unknown = trimmed.match(/(\d+(?:[.,]\d+)?)/);
    return {
      id: `set-${index}-${slug(trimmed)}`,
      weightKg: unknown ? Number(unknown[1].replace(",", ".")) : null,
      reps: null,
      completed: true,
      note: trimmed.replace(unknown?.[0] ?? "", "").trim() || "неполная запись",
    };
  });
}

function splitExerciseNameAndSettings(line: string) {
  const settingsMatch = line.match(/(посадка|ручки|сиденье|наклон).*$/i);
  if (settingsMatch?.index == null || settingsMatch.index === 0) {
    return { name: line };
  }

  return {
    name: line.slice(0, settingsMatch.index).trim(),
    settings: line.slice(settingsMatch.index).trim(),
  };
}

function parseDate(value: string) {
  const match = value.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
  if (!match) return null;

  const year = match[3].length === 2 ? `20${match[3]}` : match[3];
  const iso = `${year}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
  const candidate = new Date(`${iso}T00:00:00Z`);
  return candidate.getUTCFullYear() === Number(year) && candidate.getUTCMonth() + 1 === Number(match[2]) && candidate.getUTCDate() === Number(match[1]) ? iso : null;
}

function parseRussianDate(value: string) {
  const match = value.toLowerCase().match(/(\d{1,2})\s+(января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)(?:\s+(\d{4}))?/);
  if (!match) return null;
  const month = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"].indexOf(match[2]) + 1;
  const year = Number(match[3] ?? getLocalDate().slice(0, 4));
  const day = Number(match[1]);
  const candidate = new Date(Date.UTC(year, month - 1, day));
  return candidate.getUTCFullYear() === year && candidate.getUTCMonth() + 1 === month && candidate.getUTCDate() === day
    ? `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
    : null;
}

function slug(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-zа-я0-9]+/gi, "-")
    .replace(/^-|-$/g, "") || "item";
}

export function visibleCopy(value?: string | null) {
  const text = value?.trim();
  return text && text.toLowerCase() !== "настроить" ? text : "";
}

export function russianWord(count: number, one: string, few: string, many: string) {
  const mod100 = Math.abs(count) % 100;
  const mod10 = mod100 % 10;
  if (mod100 > 10 && mod100 < 20) return many;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

export function formatLocalDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(`${value}T12:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return value;
  return new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", timeZone: "UTC" }).format(date);
}

function hash(value: string) {
  let output = 0;
  for (let i = 0; i < value.length; i += 1) {
    output = Math.imul(31, output) + value.charCodeAt(i) | 0;
  }
  return Math.abs(output).toString(36);
}
