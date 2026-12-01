/**
 * Реплики персонажей. Ключевое слово выделяется звёздочками: «НУ ЧТО, *СТРОГО*?» →
 * в интерфейсе <Caption> с <b>СТРОГО</b>. Выбор детерминирован по локальной дате:
 * один и тот же день — одна и та же реплика, без Math.random в рендере.
 * Без оценок здоровья, веса тела и советов.
 */

export type LineContext = "today" | "streak" | "record" | "empty" | "limit" | "rest" | "done";

export const MASCOT_LINES: Readonly<Record<LineContext, readonly string[]>> = {
  today: ["НУ ЧТО, *СТРОГО*?", "ДЕНЬ НЕ *ЗАКРЫТ*", "ДЕЛАЕМ *ПО ПЛАНУ*", "ЗАШЁЛ — *ОТМЕТИЛ*"],
  streak: ["СЕРИЯ *{n}*. НЕ СЛИВАЙСЯ", "*{n}* ПОДРЯД. ДЕРЖИМ", "УЖЕ *{n}*. ДАЛЬШЕ — БОЛЬШЕ"],
  record: ["НОВЫЙ *РЕКОРД*", "ВОТ ЭТО *ВЕС*", "РЕКОРД *ЗАПИСАН*"],
  empty: ["ДОБАВЬ ПЕРВУЮ *ПРИВЫЧКУ*", "ТУТ БУДУТ ТВОИ *ТРЕНИРОВКИ*"],
  limit: ["ЛИМИТ НЕДЕЛИ *ВЫБРАН*", "ХОЧЕШЬ БОЛЬШЕ — *PRO*"],
  rest: ["ОТДЫХ. *ДЫШИ*", "ПАУЗА — *ЧАСТЬ ПЛАНА*"],
  done: ["ТРЕНИРОВКА *ГОТОВА*", "ЗАПИСАНО. *КРАСАВА*"],
};

/** Простой устойчивый хеш строки (FNV-1a), чтобы реплика зависела только от даты и контекста. */
function hash(text: string) {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return value;
}

/** Реплика дня. `vars` подставляет {n} и подобное. */
export function mascotLine(context: LineContext, localDate: string, vars: Record<string, string | number> = {}): string {
  const lines = MASCOT_LINES[context];
  const line = lines[hash(`${context}:${localDate}`) % lines.length];
  return line.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
}

export type LinePart = { text: string; accent: boolean };

/** «A *B* C» → [{A}, {B, accent}, {C}]. Непарная звёздочка остаётся текстом. */
export function splitAccent(line: string): LinePart[] {
  const parts: LinePart[] = [];
  const pattern = /\*([^*]+)\*/g;
  let last = 0;
  for (let match = pattern.exec(line); match; match = pattern.exec(line)) {
    if (match.index > last) parts.push({ text: line.slice(last, match.index), accent: false });
    parts.push({ text: match[1], accent: true });
    last = match.index + match[0].length;
  }
  if (last < line.length) parts.push({ text: line.slice(last), accent: false });
  return parts;
}
