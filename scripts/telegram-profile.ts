// Оформление Telegram-бота Ритма через Bot API: имя, «О боте», описание, команды, кнопка меню.
// Тексты — из src/lib/telegram.ts (BOT_PROFILE, BOT_COMMANDS), те же, что видит пользователь в ответах бота.
// Запуск (PowerShell):  $env:TELEGRAM_BOT_TOKEN = "<токен из BotFather>"; node --experimental-strip-types scripts/telegram-profile.ts
// Проверка без изменений: добавьте --dry-run. Токен не печатается.
// Аватар и картинку описания Bot API не ставит — их загружают в BotFather (/setuserpic, /setdescription → картинка):
// docs/telegram/bot-avatar.png и docs/telegram/bot-description.png (пересобрать: node scripts/telegram-art.mjs).
import { BOT_COMMANDS, BOT_PROFILE } from "../src/lib/telegram.ts";

const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
const dryRun = process.argv.includes("--dry-run");
const calls: Array<[string, Record<string, unknown>]> = [
  ["setMyName", { name: BOT_PROFILE.name }],
  ["setMyShortDescription", { short_description: BOT_PROFILE.shortDescription }],
  ["setMyDescription", { description: BOT_PROFILE.description }],
  ["setMyCommands", { commands: BOT_COMMANDS }],
  // Кнопка меню слева от поля ввода — список команд (/app, /status, /help, /start).
  ["setChatMenuButton", { menu_button: { type: "commands" } }],
];

if (dryRun) {
  for (const [method, body] of calls) console.log(`${method}: ${JSON.stringify(body)}`);
  process.exit(0);
}
if (!token) { console.error("Нет TELEGRAM_BOT_TOKEN в окружении."); process.exit(1); }

async function call(method: string, body: Record<string, unknown> = {}) {
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000),
  });
  return await response.json() as { ok: boolean; result?: unknown; description?: string; parameters?: { retry_after?: number } };
}

const me = await call("getMe");
if (!me.ok) { console.error(`getMe: ${me.description ?? "ошибка"}`); process.exit(1); }
console.log(`Бот: @${(me.result as { username?: string }).username}`);
let failed = 0;
for (const [method, body] of calls) {
  let result = await call(method, body);
  // setMyName часто ограничен по частоте: ждём, сколько просит Telegram (до минуты), и пробуем ещё раз.
  const wait = result.parameters?.retry_after;
  if (!result.ok && wait && wait <= 60) { await new Promise((resolve) => setTimeout(resolve, wait * 1000)); result = await call(method, body); }
  console.log(`${method}: ${result.ok ? "ok" : `ошибка — ${result.description}`}`);
  if (!result.ok) failed += 1;
}
const commands = await call("getMyCommands");
console.log(`Команды сейчас: ${JSON.stringify(commands.result)}`);
process.exit(failed ? 1 : 0);
