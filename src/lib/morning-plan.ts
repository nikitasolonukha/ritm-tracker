import type { SupabaseClient } from "@supabase/supabase-js";
import { habitsForDate } from "./habits.ts";
import { russianWord } from "./tracker.ts";
import { logicalSets } from "./workout-flow.ts";
import { suggestNextTemplate, type SessionTrackerState } from "./workout-session.ts";

export type MorningSetting = { enabled: boolean; time: string; timeZone: string };

export const DEFAULT_MORNING_TIME = "08:00";
export const DEFAULT_TIME_ZONE = "Europe/Moscow";
/** Окно отправки после выбранного времени: включил в 10:30 при времени 08:00 — план всё равно придёт сегодня. */
const WINDOW_MINUTES = 180;
const HOURS_3 = 3 * 3_600_000;
export const MORNING_PER_RUN = 20;
const IN_CHUNK = 100;

/** Часовой пояс устройства, если он известен браузеру, иначе Москва. */
export function deviceTimeZone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zone && validTimeZone(zone) ? zone : DEFAULT_TIME_ZONE;
  } catch { return DEFAULT_TIME_ZONE; }
}

export function validTimeZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || !zone || zone.length > 64) return false;
  try { new Intl.DateTimeFormat("en-CA", { timeZone: zone }); return true; } catch { return false; }
}

/** Локальная дата и минуты от полуночи в часовом поясе `timeZone`. */
export function localClock(now: Date, timeZone: string): { date: string; minutes: number } | null {
  if (!validTimeZone(timeZone)) return null;
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, minutes: Number(get("hour")) * 60 + Number(get("minute")) };
}

/** Локальная дата, на которую пора отправить план, или `null`: выключено, не настало время или окно уже прошло. */
export function morningPlanDue(setting: unknown, now: Date): string | null {
  if (!setting || typeof setting !== "object") return null;
  const { enabled, time, timeZone } = setting as Partial<MorningSetting>;
  if (enabled !== true || typeof time !== "string") return null;
  const match = time.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  const clock = localClock(now, typeof timeZone === "string" ? timeZone : DEFAULT_TIME_ZONE);
  if (!match || !clock) return null;
  const start = Number(match[1]) * 60 + Number(match[2]);
  return clock.minutes >= start && clock.minutes < start + WINDOW_MINUTES ? clock.date : null;
}

/**
 * Текст «План на сегодня»: тренировка по программе (если сегодня день тренировки) и неотмеченные привычки дня.
 * Только план из настроек, без оценок и советов. `hasContent` ложно — отправлять нечего.
 */
export function buildMorningPlan(state: SessionTrackerState, localDate: string): { text: string; hasContent: boolean } {
  const weekday = new Date(`${localDate}T12:00:00Z`).getUTCDay();
  const workoutHabit = state.habits.find((habit) => !habit.archived && habit.type === "workout" && (!habit.daysOfWeek?.length || habit.daysOfWeek.includes(weekday)));
  const lines: string[] = [];
  if (workoutHabit) {
    const template = suggestNextTemplate(state)?.template;
    const at = workoutHabit.time ? `, в ${workoutHabit.time}` : "";
    if (template) {
      const sets = template.exercises.reduce((sum, exercise) => sum + logicalSets(exercise).length, 0);
      lines.push(`Тренировка: ${template.title} — ${template.exercises.length} ${russianWord(template.exercises.length, "упражнение", "упражнения", "упражнений")}, ${sets} ${russianWord(sets, "подход", "подхода", "подходов")}${at}.`);
    } else lines.push(`Тренировка по плану${at}. Программу выбери в Ритме.`);
  }
  const done = new Set(state.completions.filter((item) => item.localDate === localDate).map((item) => item.habitId));
  const habits = habitsForDate(state.habits, localDate).filter((habit) => !done.has(habit.id))
    .sort((left, right) => (left.time || "99:99").localeCompare(right.time || "99:99"));
  if (habits.length) {
    const shown = habits.slice(0, 8).map((habit) => `• ${habit.time ? `${habit.time} ` : ""}${habit.title}`);
    if (habits.length > 8) shown.push(`• и ещё ${habits.length - 8}`);
    lines.push(`Привычки:\n${shown.join("\n")}`);
  }
  if (!lines.length) return { text: "", hasContent: false };
  return { text: `План на сегодня\n\n${lines.join("\n\n")}\n\nДелаем по плану.`, hasContent: true };
}

/**
 * Ставит «План на сегодня» в общую очередь Telegram тем, кто включил его и у кого настало выбранное время.
 * Задание уникально по (пользователь, `morning:<локальная дата>`, версия 1): повторные запуски воркера ничего не дублируют.
 * Пока у человека выключено — читается только крошечное поле настроек. Ошибки базы тихо пропускаются, как у недельной сводки.
 */
export async function planMorningPlans(admin: SupabaseClient, now: Date): Promise<number> {
  try {
    const links = await admin.from("telegram_links").select("user_id").not("telegram_user_id", "is", null).not("confirmed_at", "is", null).is("revoked_at", null);
    if (links.error || !links.data?.length) return 0;
    const userIds = links.data.map((row) => row.user_id as string);
    const due = new Map<string, string>();
    for (let index = 0; index < userIds.length; index += IN_CHUNK) {
      const settings = await admin.from("tracker_state").select("user_id, morning:payload->telegramMorning").in("user_id", userIds.slice(index, index + IN_CHUNK));
      if (settings.error) return 0;
      for (const row of settings.data ?? []) {
        const date = morningPlanDue((row as { morning?: unknown }).morning, now);
        if (date) due.set(row.user_id as string, `morning:${date}`);
      }
    }
    if (!due.size) return 0;
    const existing = await admin.from("notification_jobs").select("user_id, source_entity_id").in("user_id", [...due.keys()]).in("source_entity_id", [...new Set(due.values())]);
    if (existing.error) return 0;
    for (const row of existing.data ?? []) if (due.get(row.user_id as string) === row.source_entity_id) due.delete(row.user_id as string);
    const missing = [...due.keys()].slice(0, MORNING_PER_RUN);
    if (!missing.length) return 0;
    const states = await admin.from("tracker_state").select("user_id, payload").in("user_id", missing);
    if (states.error) return 0;
    const dueAt = now.toISOString();
    const expiresAt = new Date(now.getTime() + HOURS_3).toISOString();
    const rows = (states.data ?? []).map((row) => {
      const source = due.get(row.user_id as string)!;
      const base = { user_id: row.user_id as string, source_entity_id: source, source_version: 1, due_at: dueAt, expires_at: expiresAt };
      try {
        const plan = buildMorningPlan(row.payload as SessionTrackerState, source.slice("morning:".length));
        return plan.hasContent ? { ...base, message: plan.text, status: "pending" } : { ...base, message: "", status: "cancelled", last_error: "empty plan" };
      } catch {
        return { ...base, message: "", status: "cancelled", last_error: "plan error" };
      }
    });
    if (!rows.length) return 0;
    const result = await admin.from("notification_jobs").upsert(rows, { onConflict: "user_id,source_entity_id,source_version", ignoreDuplicates: true });
    return result.error ? 0 : rows.filter((row) => row.status === "pending").length;
  } catch {
    return 0;
  }
}
