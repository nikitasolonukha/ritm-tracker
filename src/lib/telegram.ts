import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";

export type TelegramUpdate = {
  update_id: number;
  callback_query?: { id: string; data?: string; from?: { id: number }; message?: { chat?: { id: number }; message_id?: number; text?: string } };
  message?: { from?: { id: number }; chat?: { id: number }; text?: string };
};

export function verifyTelegramSecret(actual: string | null, expected: string | undefined): boolean {
  if (!actual || !expected) return false;
  const left = Buffer.from(actual);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function validateTelegramUpdate(update: unknown): update is TelegramUpdate {
  if (!update || typeof update !== "object") return false;
  const candidate = update as Partial<TelegramUpdate>;
  return Number.isSafeInteger(candidate.update_id) && candidate.update_id! >= 0;
}

/** `/start kach_<КОД>` из тгк kacharium: промокод для ссылки на приложение. Иначе `null` (обычная привязка). */
export function parseKachStart(text: unknown): string | null {
  if (typeof text !== "string" || !text.startsWith("/start ")) return null;
  const match = text.slice(7).trim().match(/^kach_([A-Z0-9]{4,16})$/);
  return match ? match[1] : null;
}

export function hashTelegramLinkToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function parseTelegramRestCallback(data: unknown): { action: "cancel" | "reschedule"; sourceEntityId: string; sourceVersion: number } | null {
  if (typeof data !== "string") return null;
  const match = data.match(/^rest_(skip|add30):([A-Za-z0-9_:-]{1,64}):(\d+)$/);
  if (!match) return null;
  const sourceVersion = Number(match[3]);
  if (!Number.isSafeInteger(sourceVersion) || sourceVersion < 1) return null;
  return { action: match[1] === "skip" ? "cancel" : "reschedule", sourceEntityId: match[2], sourceVersion };
}

export function parseTelegramHabitCallback(data: unknown): { action: "done" | "skip" | "later"; jobId: string; sourceVersion: number } | null {
  if (typeof data !== "string" || data.length > 64) return null;
  const match = data.match(/^habit_(done|skip|later):([a-f0-9-]{36}):(\d+)$/);
  if (!match || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(match[2])) return null;
  const version = Number(match[3]);
  return Number.isInteger(version) && version > 0 && version <= 2147483647 ? { action: match[1] as "done" | "skip" | "later", jobId: match[2], sourceVersion: version } : null;
}


/** `rest_next:<jobId>:<версия>` — «Следующий подход» в сообщении об окончании отдыха. */
export function parseTelegramNextSetCallback(data: unknown): { jobId: string; sourceVersion: number } | null {
  if (typeof data !== "string" || data.length > 64) return null;
  const match = data.match(/^rest_next:([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}):(\d+)$/);
  if (!match) return null;
  const version = Number(match[2]);
  return Number.isInteger(version) && version > 0 && version <= 2147483647 ? { jobId: match[1], sourceVersion: version } : null;
}

/** Кнопки подтверждения /stop. */
export function parseTelegramStopCallback(data: unknown): "confirm" | "cancel" | null {
  return data === "stop_yes" ? "confirm" : data === "stop_no" ? "cancel" : null;
}

/** Поля отвязки Telegram: те же, что у «Отключить» в Профиле. Новый случайный хеш — старая ссылка привязки больше не сработает. */
export function telegramUnlinkFields(now = new Date()) {
  const at = now.toISOString();
  return { telegram_user_id: null, confirmed_at: null, connected_at: null, revoked_at: at, token_hash: hashTelegramLinkToken(randomBytes(32).toString("base64url")), expires_at: at, token_expires_at: at };
}

export const TELEGRAM_TEST_MESSAGE = "Ритм: тестовое сообщение. Всё работает — сигналы отдыха, напоминания о привычках и итоги недели придут сюда.";

/** Аргументы `create_telegram_diagnostic_job`: через 5 секунд, живёт 10 минут. Та же очередь, что у сигналов отдыха. */
export function telegramTestJobArgs(userId: string, now = new Date()) {
  const id = randomUUID();
  const dueAt = new Date(now.getTime() + 5_000).toISOString();
  const expiresAt = new Date(now.getTime() + 10 * 60_000).toISOString();
  return { p_user_id: userId, p_command_key: `telegram-diagnostic-${id}`, p_entity_id: `telegram-diagnostic:${id}`, p_due_at: dueAt, p_expires_at: expiresAt, p_message: TELEGRAM_TEST_MESSAGE };
}

/** Команды из меню бота. Порядок — как в меню Telegram. */
export const BOT_COMMANDS = [
  { command: "app", description: "Открыть Ритм" },
  { command: "status", description: "Подключён ли Telegram к Ритму" },
  { command: "test", description: "Прислать тестовое сообщение" },
  { command: "stop", description: "Отключить Telegram от Ритма" },
  { command: "help", description: "Что присылает бот" },
  { command: "start", description: "Начать заново" },
] as const;

/** Профиль бота: имя, «О боте» (до 120 знаков) и описание на пустом чате (до 512). */
export const BOT_PROFILE = {
  name: "Ритм · kacharium",
  shortDescription: "Сигналы Ритма: конец отдыха между подходами, напоминания о привычках и итоги недели.",
  description: "Ритм — дневник тренировок от kacharium. Бот присылает сигнал, когда закончился отдых между подходами (+30 сек, «Пропустить» и «Следующий подход» прямо в чате), напоминает о привычках, по желанию присылает план на утро и раз в неделю подводит итоги.\n\nЧтобы бот знал, кому писать, откройте Ритм → Профиль → Telegram → «Подключить Telegram».",
} as const;

export type BotCommand = "start" | "help" | "app" | "status" | "test" | "stop" | "text";

/** Команда из личного сообщения. `/start <код>` (привязка, промокод) сюда не попадает: у него свой путь. */
export function parseBotCommand(text: unknown): BotCommand | null {
  if (typeof text !== "string" || !text.trim()) return null;
  const match = text.trim().match(/^\/([a-z]+)(?:@[A-Za-z0-9_]+)?$/);
  if (!match) return text.trim().startsWith("/start ") ? null : "text";
  return (["start", "help", "app", "status", "test", "stop"] as const).find((command) => command === match[1]) ?? "text";
}

type InlineButton = { text: string; url: string } | { text: string; callback_data: string };
type InlineKeyboard = { inline_keyboard: Array<Array<InlineButton>> };
export type BotMessage = { text: string; reply_markup?: InlineKeyboard };

/** Кнопки-ссылки на приложение. Без адреса приложения (не задан NEXT_PUBLIC_APP_URL) — без кнопок. */
export function botAppButtons(appUrl: string, withSettings: boolean): InlineKeyboard | undefined {
  if (!/^https:\/\//.test(appUrl)) return undefined;
  const row = [{ text: "Открыть Ритм", url: `${appUrl}/today` }];
  return { inline_keyboard: withSettings ? [row, [{ text: "Подключить Telegram", url: `${appUrl}/settings` }]] : [row] };
}

// Голос Качария: на «ты», коротко, фразами из приложения («Делаем по плану», «Зашёл — отметил», «Записано»).
const WHAT_COMES = "Что я присылаю:\n• конец отдыха — «+30 сек», «Пропустить», «Следующий подход»;\n• напоминания о привычках — «Выполнено», «Пропустить», «+10 минут»;\n• план на сегодня по утрам, если включишь в Профиле;\n• итоги недели.";
const HOW_TO_LINK = "Подключи Telegram: Ритм → Профиль → Telegram → «Подключить Telegram», потом «Старт» по ссылке.";
const COMMANDS = "/app — открыть Ритм\n/status — подключён ли Telegram\n/test — тестовое сообщение\n/stop — отключить Telegram\n/help — эта справка";

/** Ответ на команду. `linked` — подключён ли этот Telegram к аккаунту Ритма. */
export function botReply(command: BotCommand, options: { appUrl: string; linked: boolean }): BotMessage {
  const { appUrl, linked } = options;
  const buttons = botAppButtons(appUrl, !linked);
  switch (command) {
    case "start":
      return { text: `Привет. Я Качарий, бот Ритма.\n\n${WHAT_COMES}\n\n${linked ? "Telegram уже подключён. Делаем по плану." : HOW_TO_LINK}`, reply_markup: buttons };
    case "status":
      return { text: linked ? "Telegram подключён к Ритму. Отдых, привычки и итоги недели — сюда." : `Telegram пока не подключён к Ритму.\n\n${HOW_TO_LINK}`, reply_markup: buttons };
    case "app":
      return { text: "Ритм: тренировки, таймер отдыха, прогресс. Зашёл — отметил.", reply_markup: botAppButtons(appUrl, false) };
    case "help":
      return { text: `${WHAT_COMES}\n\nКоманды:\n${COMMANDS}\n\n${linked ? "Telegram подключён к Ритму." : HOW_TO_LINK}`, reply_markup: buttons };
    case "test":
      return linked ? { text: "Шлю тестовое — придёт через пару секунд." } : { text: `Тестовое некуда слать: Telegram не подключён к Ритму.\n\n${HOW_TO_LINK}`, reply_markup: buttons };
    case "stop":
      return linked
        ? { text: "Отключить Telegram от Ритма? Сигналы отдыха, напоминания и итоги недели перестанут приходить.", reply_markup: { inline_keyboard: [[{ text: "Да, отключить", callback_data: "stop_yes" }, { text: "Отмена", callback_data: "stop_no" }]] } }
        : { text: "Telegram и так не подключён к Ритму.", reply_markup: buttons };
    default:
      return { text: "Переписку не веду — только сигналы из Ритма.\n\nКоманды: /app, /status, /test, /help.", reply_markup: botAppButtons(appUrl, false) };
  }
}

/** Ответ на «Не удалось поставить тестовое сообщение». */
export const BOT_TEST_FAILED = "Не вышло поставить тестовое. Попробуй через минуту.";

/** Итог нажатия кнопок /stop: текст, которым заменяется вопрос. */
export function botStopOutcome(outcome: "unlinked" | "cancelled" | "not-linked"): string {
  return outcome === "unlinked" ? "Отключил. Сигналы больше не придут. Вернуть: Ритм → Профиль → Telegram → «Подключить Telegram»."
    : outcome === "cancelled" ? "Отмена. Всё работает как было."
      : "Telegram уже не подключён к Ритму.";
}

/** Итог «Следующего подхода»: всплывающая подсказка и строка, которой дополняется сообщение. */
export function botNextSetOutcome(result: { status: "applied"; exerciseName: string; setNumber: number; reps: number[]; finished: boolean } | { status: "stale" | "done" | "busy" } | { status: "needs-app"; reason: "warmup" | "weight-mode" | "reps"; exerciseName: string }): { toast: string; line: string; openApp: boolean } {
  switch (result.status) {
    case "applied": {
      const reps = result.reps.join(" + ");
      return result.finished
        ? { toast: "Подход записан", line: `✅ ${result.exerciseName}, подход ${result.setNumber}: ${reps} повт. Записано. Это был последний — заверши тренировку в Ритме.`, openApp: true }
        : { toast: "Подход записан", line: `✅ ${result.exerciseName}, подход ${result.setNumber}: ${reps} повт. Записано. Отдых пошёл — дыши.`, openApp: false };
    }
    case "needs-app": {
      const why = result.reason === "warmup" ? "сначала разминка" : result.reason === "weight-mode" ? "выбери, вес общий или на сторону" : "в плане нет повторов, впиши их";
      return { toast: "Отметь в Ритме", line: `${result.exerciseName}: ${why}. Этот подход отметь в Ритме.`, openApp: true };
    }
    case "done":
      return { toast: "Все подходы записаны", line: "Все подходы уже записаны. Заверши тренировку в Ритме.", openApp: true };
    case "busy":
      return { toast: "Не получилось, повтори", line: "Не получилось записать подход. Отметь его в Ритме.", openApp: true };
    default:
      return { toast: "Тренировка уже изменилась", line: "Тренировка уже изменилась: подход отмечен в Ритме или отдых другой. Актуальный шаг — в приложении.", openApp: true };
  }
}

/** Ответ после «Старт» по ссылке привязки. */
export function botLinkReply(connected: boolean, appUrl: string): BotMessage {
  return connected
    ? { text: `Telegram подключён к Ритму. Делаем по плану.\n\n${WHAT_COMES}`, reply_markup: botAppButtons(appUrl, false) }
    : { text: "Ссылка истекла или уже использована. Создай новую: Ритм → Профиль → Telegram → «Подключить Telegram».", reply_markup: botAppButtons(appUrl, true) };
}

/** Кнопки сообщения из очереди. `appUrl` — для кнопки «Начать» у плана на сегодня. */
export function jobReplyMarkup(job: { id: string; source_entity_id: string; source_version: number }, options: { appUrl: string; nextSet: boolean }): InlineKeyboard | undefined {
  const key = `${job.id}:${job.source_version}`;
  if (job.source_entity_id.startsWith("habit:")) return { inline_keyboard: [[
    { text: "Выполнено", callback_data: `habit_done:${key}` },
    { text: "Пропустить", callback_data: `habit_skip:${key}` },
  ], [{ text: "+10 минут", callback_data: `habit_later:${key}` }]] };
  if (job.source_entity_id.startsWith("morning:")) return /^https:\/\//.test(options.appUrl) ? { inline_keyboard: [[{ text: "Начать", url: `${options.appUrl}/today` }]] } : undefined;
  if (job.source_entity_id.startsWith("telegram-diagnostic:") || job.source_entity_id.startsWith("weekly:")) return undefined;
  const rows: InlineButton[][] = [[
    { text: "+30 сек", callback_data: `rest_add30:${key}` },
    { text: "Пропустить", callback_data: `rest_skip:${key}` },
  ]];
  if (options.nextSet) rows.push([{ text: "Следующий подход", callback_data: `rest_next:${key}` }]);
  return { inline_keyboard: rows };
}
