import { exerciseKey } from "./exercises.ts";
import { calculateExerciseVolume, logicalSetKey, type Exercise, type Workout } from "./tracker.ts";

/**
 * «Рентген» нагрузки: объём и подходы по группам мышц за последние 7 дней.
 * Считаются только подтверждённые подходы (план ≠ факт). Объём — как в `calculateWorkoutTotals`
 * (`calculateExerciseVolume`: «на сторону» учитывается так же). Никаких оценок восстановления и советов:
 * только «объём», «подходы», «дней с прошлой нагрузки», «резкий рост объёма».
 */

export type MuscleGroup = "chest" | "back" | "shoulders" | "biceps" | "triceps" | "abs" | "glutes" | "quads" | "hamstrings" | "calves" | "other";

export const MUSCLE_GROUPS: readonly MuscleGroup[] = ["chest", "back", "shoulders", "biceps", "triceps", "abs", "glutes", "quads", "hamstrings", "calves", "other"];

export const MUSCLE_LABELS: Readonly<Record<MuscleGroup, string>> = {
  chest: "Грудь", back: "Спина", shoulders: "Плечи", biceps: "Бицепс", triceps: "Трицепс", abs: "Пресс",
  glutes: "Ягодицы", quads: "Передняя поверхность бедра", hamstrings: "Задняя поверхность бедра", calves: "Икры", other: "Другое",
};

/** Порядок важен: «бицепс бедра» раньше «бицепса», «задняя поверхность бедра» раньше «бедра». */
const SYNONYMS: ReadonlyArray<[MuscleGroup, readonly string[]]> = [
  ["hamstrings", ["бицепс бедра", "задняя поверхность бедра", "задняя бедра", "заднее бедро", "задняя часть бедра", "hamstring"]],
  ["glutes", ["ягодиц", "ягодичн", "glute", "попа"]],
  ["calves", ["икр", "икроножн", "голен", "calf", "calves"]],
  ["quads", ["квадрицепс", "передняя поверхность бедра", "переднее бедро", "бедр", "ноги", "ног", "quad", "legs"]],
  ["chest", ["грудь", "грудн", "груд", "chest", "pec"]],
  ["back", ["спин", "широчайш", "трапец", "поясниц", "ромбовид", "back", "lats"]],
  ["shoulders", ["плеч", "дельт", "shoulder", "delt"]],
  ["triceps", ["трицепс", "triceps", "tricep"]],
  ["biceps", ["бицепс", "biceps", "bicep"]],
  ["abs", ["пресс", "кор", "живот", "косые", "abs", "core"]],
];

const norm = (text: string) => text.toLowerCase().replace(/ё/g, "е").replace(/[^a-zа-я0-9]+/g, " ").trim();

/** Свободный текст группы мышц → одна из групп «Рентгена». Неизвестное → `other`, не теряется. */
export function normalizeMuscleGroup(text: string | null | undefined): MuscleGroup {
  const value = norm(text ?? "");
  if (!value) return "other";
  const words = value.split(" ");
  for (const [group, list] of SYNONYMS) {
    for (const synonym of list) {
      const want = synonym.split(" ");
      for (let start = 0; start + want.length <= words.length; start += 1) {
        if (want.every((word, offset) => words[start + offset].startsWith(word))) return group;
      }
    }
  }
  return "other";
}

export type XrayExercise = { name: string; sets: number; volumeKg: number; reps: number };
export type XrayGroup = {
  group: MuscleGroup;
  label: string;
  /** Объём за 7 дней, кг × повторы по подтверждённым подходам. */
  volumeKg: number;
  /** Подходов за 7 дней (пара «правая + левая» — один подход). */
  sets: number;
  /** Повторов в подтверждённых подходах за 7 дней: для упражнений с собственным весом, где объём 0 кг. */
  reps: number;
  /** Дней с последней подтверждённой нагрузки; `null` — нагрузки не было. */
  daysSince: number | null;
  /** Средний недельный объём за 4 недели до текущих 7 дней. */
  avgWeeklyKg: number;
  /** Объём 7 дней к среднему, %; `null`, если среднего нет. */
  percentOfAverage: number | null;
  /** Объём 7 дней > 130% среднего (и среднее > 0). */
  spike: boolean;
  /** 0…1 для заливки силуэта: доля от максимальной группы недели. */
  intensity: number;
  exercises: XrayExercise[];
};

export const SPIKE_RATIO = 1.3;
const DAY = 86_400_000;
const dayIndex = (date: string) => Math.round(Date.parse(`${date}T12:00:00Z`) / DAY);

/** Группа упражнения: своё поле или известное по названию (шаблоны, прошлые тренировки). */
export function muscleGroupIndex(exercises: Iterable<Pick<Exercise, "name" | "muscleGroup">>): Map<string, string> {
  const index = new Map<string, string>();
  for (const exercise of exercises) {
    const key = exerciseKey(exercise.name);
    const group = exercise.muscleGroup?.trim();
    if (key && group && !index.has(key)) index.set(key, group);
  }
  return index;
}

/**
 * Сводка «Рентгена» на дату `today` (локальная дата Europe/Moscow, YYYY-MM-DD).
 * `workouts` — уже отфильтрованная история (`historyWorkouts`): без активных и отменённых.
 * Группы без единого подтверждённого подхода в истории не возвращаются; группа `other` — в конце.
 */
export function xrayWeek(workouts: Workout[], today: string, index: Map<string, string> = new Map()): XrayGroup[] {
  const todayIndex = dayIndex(today);
  type Acc = { volumeKg: number; sets: number; reps: number; lastDay: number | null; previousKg: number; exercises: Map<string, XrayExercise> };
  const acc = new Map<MuscleGroup, Acc>();
  for (const workout of workouts) {
    const day = dayIndex(workout.date);
    const age = todayIndex - day;
    if (age < 0) continue;
    for (const exercise of workout.exercises) {
      const done = exercise.sets.map((set, position) => ({ set, position })).filter(({ set }) => set.completed);
      if (!done.length) continue;
      const group = normalizeMuscleGroup(exercise.muscleGroup || index.get(exerciseKey(exercise.name)));
      const entry = acc.get(group) ?? { volumeKg: 0, sets: 0, reps: 0, lastDay: null, previousKg: 0, exercises: new Map() };
      entry.lastDay = entry.lastDay == null ? day : Math.max(entry.lastDay, day);
      const volume = calculateExerciseVolume(done.map(({ set }) => set));
      if (age < 7) {
        const logical = new Set(done.map(({ set, position }) => logicalSetKey(set, position))).size;
        entry.volumeKg += volume;
        entry.sets += logical;
        const reps = done.reduce((sum, { set }) => sum + (set.reps ?? 0), 0);
        entry.reps += reps;
        const key = exerciseKey(exercise.name);
        const item = entry.exercises.get(key) ?? { name: exercise.name.trim(), sets: 0, volumeKg: 0, reps: 0 };
        item.sets += logical;
        item.volumeKg += volume;
        item.reps += reps;
        entry.exercises.set(key, item);
      } else if (age < 35) {
        entry.previousKg += volume;
      }
      acc.set(group, entry);
    }
  }
  const rows = [...acc.entries()].map(([group, entry]) => {
    const avgWeeklyKg = Math.round((entry.previousKg / 4) * 10) / 10;
    const volumeKg = Math.round(entry.volumeKg * 10) / 10;
    return {
      group,
      label: MUSCLE_LABELS[group],
      volumeKg,
      sets: entry.sets,
      reps: entry.reps,
      daysSince: entry.lastDay == null ? null : todayIndex - entry.lastDay,
      avgWeeklyKg,
      percentOfAverage: avgWeeklyKg > 0 ? Math.round((volumeKg / avgWeeklyKg) * 100) : null,
      spike: avgWeeklyKg > 0 && volumeKg > avgWeeklyKg * SPIKE_RATIO,
      intensity: 0,
      exercises: [...entry.exercises.values()].sort((a, b) => b.volumeKg - a.volumeKg || b.sets - a.sets),
    } satisfies XrayGroup;
  });
  const maxVolume = Math.max(0, ...rows.map((row) => row.volumeKg));
  const maxSets = Math.max(0, ...rows.map((row) => row.sets));
  for (const row of rows) {
    const share = maxVolume > 0 ? row.volumeKg / maxVolume : maxSets > 0 ? row.sets / maxSets : 0;
    row.intensity = row.sets > 0 ? Math.max(0.15, Math.round(share * 100) / 100) : 0;
  }
  return rows.sort((a, b) => (a.group === "other" ? 1 : 0) - (b.group === "other" ? 1 : 0) || b.volumeKg - a.volumeKg || b.sets - a.sets || MUSCLE_GROUPS.indexOf(a.group) - MUSCLE_GROUPS.indexOf(b.group));
}

/** Группы за всю историю (страница упражнения): все тренировки считаются как одна неделя. */
export function xrayAllTime(workouts: Workout[], index: Map<string, string> = new Map()): XrayGroup[] {
  const last = workouts.reduce((max, workout) => (workout.date > max ? workout.date : max), "");
  if (!last) return [];
  return xrayWeek(workouts.map((workout) => ({ ...workout, date: last })), last, index).filter((row) => row.sets > 0);
}

/** Группы одной тренировки (для итога и мини-«Рентгена»). */
export function xrayOfWorkout(workout: Workout, index: Map<string, string> = new Map()): XrayGroup[] {
  return xrayWeek([workout], workout.date, index).filter((row) => row.sets > 0);
}

/** Разрешённые формулировки «Рентгена». Проверяются тестом, чтобы в UI не появились оценки и советы. */
export const XRAY_PHRASES = {
  title: "РЕНТГЕН *НЕДЕЛИ*",
  spike: "РЕЗКИЙ РОСТ *ОБЪЁМА*",
  allTime: "нагрузка за всё время",
  days: (n: number) => n === 0 ? "нагрузка сегодня" : n === 1 ? "1 день с прошлой нагрузки" : `${n} дн. с прошлой нагрузки`,
  load: (percent: number) => `нагрузка недели — ${percent}% к среднему`,
  volume: (kg: number) => `объём ${kg.toLocaleString("ru-RU")} кг`,
  sets: (n: number) => `подходов: ${n}`,
  reps: (n: number) => `повторов: ${n}`,
  /** Объём, а для собственного веса (0 кг) — повторы. */
  amount: (kg: number, reps: number) => (kg > 0 ? `объём ${kg.toLocaleString("ru-RU")} кг` : `повторов: ${reps}`),
} as const;
