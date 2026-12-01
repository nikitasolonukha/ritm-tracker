import type { Workout } from "./tracker.ts";

/**
 * Программы из тгк kacharium. ПОКА ПРИМЕРЫ-ПЛЕЙСХОЛДЕРЫ: веса не заданы (null), подходы и повторы условные.
 * TODO(Никита): заменить на программы автора канала после его согласия на публикацию.
 */
export type BrandProgram = { id: string; title: string; note: string; example: true; template: Omit<Workout, "date"> };

const sets = (prefix: string, count: number, reps: number) => Array.from({ length: count }, (_, index) => ({ id: `${prefix}-${index + 1}`, weightKg: null, reps, completed: false }));

export const BRAND_PROGRAMS: readonly BrandProgram[] = [
  {
    id: "kach-fullbody-a", title: "Всё тело A", note: "пример", example: true,
    template: { id: "kach-fullbody-a", title: "Качариум · Всё тело A", exercises: [
      { id: "kach-a-squat", name: "Присед", muscleGroup: "квадрицепсы", category: "working", restSec: 180, sets: sets("kach-a-squat", 3, 8) },
      { id: "kach-a-bench", name: "Жим лёжа", muscleGroup: "грудь", category: "working", restSec: 180, sets: sets("kach-a-bench", 3, 8) },
      { id: "kach-a-row", name: "Тяга горизонтального блока", muscleGroup: "спина", category: "working", restSec: 120, sets: sets("kach-a-row", 3, 10) },
    ] },
  },
  {
    id: "kach-fullbody-b", title: "Всё тело B", note: "пример", example: true,
    template: { id: "kach-fullbody-b", title: "Качариум · Всё тело B", exercises: [
      { id: "kach-b-deadlift", name: "Румынская тяга", muscleGroup: "бицепс бедра", category: "working", restSec: 180, sets: sets("kach-b-deadlift", 3, 8) },
      { id: "kach-b-press", name: "Жим гантелей сидя", muscleGroup: "плечи", category: "working", restSec: 120, sets: sets("kach-b-press", 3, 10) },
      { id: "kach-b-pulldown", name: "Тяга верхнего блока", muscleGroup: "спина", category: "working", restSec: 120, sets: sets("kach-b-pulldown", 3, 10) },
    ] },
  },
];

/** Добавляет программу в шаблоны. Повторное добавление ничего не меняет (идемпотентно по id). */
export function addBrandProgram<T extends { workoutTemplates?: Workout[] }>(state: T, programId: string, localDate: string): T {
  const program = BRAND_PROGRAMS.find((item) => item.id === programId);
  if (!program || (state.workoutTemplates ?? []).some((item) => item.id === program.template.id)) return state;
  return { ...state, workoutTemplates: [...(state.workoutTemplates ?? []), { ...structuredClone(program.template), date: localDate }] };
}

/** Цель из онбординга: только подпись-настройка, ни на что медицинское не влияет. */
export const ONBOARDING_GOALS = [
  { id: "strength", label: "Сила" },
  { id: "shape", label: "Форма" },
  { id: "habits", label: "Привычки" },
] as const;
export type OnboardingGoal = (typeof ONBOARDING_GOALS)[number]["id"];
export const isOnboardingGoal = (value: unknown): value is OnboardingGoal => ONBOARDING_GOALS.some((goal) => goal.id === value);
