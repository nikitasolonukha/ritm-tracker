import { createHash, timingSafeEqual } from "node:crypto";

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

/** Команды из меню бота. Порядок — как в меню Telegram. */
export const BOT_COMMANDS = [
  { command: "app", description: "Открыть Ритм" },
  { command: "status", description: "Подключён ли Telegram к Ритму" },
  { command: "help", description: "Что присылает бот" },
  { command: "start", description: "Начать заново" },
] as const;

/** Профиль бота: имя, «О боте» (до 120 знаков) и описание на пустом чате (до 512). */
export const BOT_PROFILE = {
  name: "Ритм · kacharium",
  shortDescription: "Сигналы Ритма: конец отдыха между подходами, напоминания о привычках и итоги недели.",
  description: "Ритм — дневник тренировок от kacharium. Бот присылает сигнал, когда закончился отдых между подходами (+30 сек и «Пропустить» прямо в чате), напоминает о привычках и раз в неделю подводит итоги.\n\nЧтобы бот знал, кому писать, откройте Ритм → Профиль → Telegram → «Подключить Telegram».",
} as const;

export type BotCommand = "start" | "help" | "app" | "status" | "text";

/** Команда из личного сообщения. `/start <код>` (привязка, промокод) сюда не попадает: у него свой путь. */
export function parseBotCommand(text: unknown): BotCommand | null {
  if (typeof text !== "string" || !text.trim()) return null;
  const match = text.trim().match(/^\/([a-z]+)(?:@[A-Za-z0-9_]+)?$/);
  if (!match) return text.trim().startsWith("/start ") ? null : "text";
  return (["start", "help", "app", "status"] as const).find((command) => command === match[1]) ?? "text";
}

type InlineKeyboard = { inline_keyboard: Array<Array<{ text: string; url: string }>> };

/** Кнопки-ссылки на приложение. Без адреса приложения (не задан NEXT_PUBLIC_APP_URL) — без кнопок. */
export function botAppButtons(appUrl: string, withSettings: boolean): InlineKeyboard | undefined {
  if (!/^https:\/\//.test(appUrl)) return undefined;
  const row = [{ text: "Открыть Ритм", url: `${appUrl}/today` }];
  return { inline_keyboard: withSettings ? [row, [{ text: "Подключить Telegram", url: `${appUrl}/settings` }]] : [row] };
}

const WHAT_COMES = "Сюда приходят:\n• конец отдыха между подходами — с кнопками «+30 сек» и «Пропустить»;\n• напоминания о привычках — «Выполнено», «Пропустить», «+10 минут»;\n• итоги недели.";
const HOW_TO_LINK = "Чтобы бот знал, кому писать: откройте Ритм → Профиль → Telegram → «Подключить Telegram» и нажмите «Старт» по ссылке.";

/** Ответ на команду. `linked` — подключён ли этот Telegram к аккаунту Ритма. */
export function botReply(command: BotCommand, options: { appUrl: string; linked: boolean }): { text: string; reply_markup?: InlineKeyboard } {
  const { appUrl, linked } = options;
  const buttons = botAppButtons(appUrl, !linked);
  const status = linked ? "Telegram подключён к Ритму." : "Telegram пока не подключён к Ритму.";
  switch (command) {
    case "start":
      return { text: `Привет! Это Ритм — дневник тренировок от kacharium.\n\n${WHAT_COMES}\n\n${linked ? "Telegram уже подключён — всё готово." : HOW_TO_LINK}`, reply_markup: buttons };
    case "status":
      return { text: linked ? `${status} Сигналы отдыха, напоминания и итоги недели придут сюда.` : `${status}\n\n${HOW_TO_LINK}`, reply_markup: buttons };
    case "app":
      return { text: "Ритм открывается в браузере: тренировки, таймер отдыха, прогресс.", reply_markup: botAppButtons(appUrl, false) };
    case "help":
      return { text: `${WHAT_COMES}\n\nКоманды:\n/app — открыть Ритм\n/status — подключён ли Telegram\n/help — эта справка\n\n${linked ? status : HOW_TO_LINK}`, reply_markup: buttons };
    default:
      return { text: `Сообщения я не читаю — только присылаю сигналы из Ритма.\n\nКоманды: /app — открыть Ритм, /status — подключение, /help — справка.`, reply_markup: botAppButtons(appUrl, false) };
  }
}

/** Ответ после «Старт» по ссылке привязки. */
export function botLinkReply(connected: boolean, appUrl: string): { text: string; reply_markup?: InlineKeyboard } {
  return connected
    ? { text: `Telegram подключён к Ритму.\n\n${WHAT_COMES}`, reply_markup: botAppButtons(appUrl, false) }
    : { text: "Ссылка истекла или уже использована. Создайте новую: Ритм → Профиль → Telegram → «Подключить Telegram».", reply_markup: botAppButtons(appUrl, true) };
}
