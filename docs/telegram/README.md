# Telegram-бот Ритма — оформление

Бот: `@solonflowai_treker_bot`. Webhook — `src/app/api/telegram/webhook/route.ts`, очередь сообщений — `src/app/api/telegram/worker/route.ts` (Next.js на Vercel).
Тексты ответов, команд и профиля — в `src/lib/telegram.ts` (`BOT_PROFILE`, `BOT_COMMANDS`, `botReply`, `botLinkReply`).

## Картинки

- `bot-avatar.png` — аватар 640×640: Качарий (флекс) на тёмно-синем графите `#0e1118`, жёлтое кольцо `#ffc72c`. Telegram сам обрежет в круг.
- `bot-description.png` — картинка описания 640×360 (видна на пустом чате до «Старт»).
- Пересобрать из ассетов бренда: `node scripts/telegram-art.mjs`.

## Что ставит скрипт (Bot API)

```powershell
$env:TELEGRAM_BOT_TOKEN = "<токен из BotFather>"
node --experimental-strip-types scripts/telegram-profile.ts            # применить
node --experimental-strip-types scripts/telegram-profile.ts --dry-run  # только показать
```

- Имя: «Ритм · kacharium».
- «О боте» (short description): «Сигналы Ритма: конец отдыха между подходами, напоминания о привычках и итоги недели.»
- Описание (на пустом чате): что присылает бот и как подключить: Ритм → Профиль → Telegram → «Подключить Telegram».
- Команды: `/app` — открыть Ритм, `/status` — подключён ли Telegram, `/help` — что присылает бот, `/start` — начать заново.
- Кнопка меню: список команд.

Юзернейм (`@solonflowai_treker_bot`) Bot API не меняет; смена юзернейма сломает старые ссылки привязки и ссылки из канала — менять только осознанно, через BotFather.

## Что руками в BotFather

1. `/mybots` → бот → Edit Bot → Edit Botpic → отправить `bot-avatar.png` (как фото).
2. Edit Bot → Edit Description Picture → `bot-description.png`.
3. Если скрипт не запускали: Edit Name / Edit About / Edit Description / Edit Commands — тексты выше (команды списком `app - Открыть Ритм` и т. д.).

## Что умеет бот

- `/start`, `/help`, `/app`, `/status` и любой текст в личке — ответ с кнопкой «Открыть Ритм» (и «Подключить Telegram», если не подключён). В группах молчит.
- `/start <код привязки>` — подключение к аккаунту из Профиля; ответ с кнопкой «Открыть Ритм».
- `/start kach_<КОД>` — ссылка из канала kacharium: промокод и кнопка «Открыть Ритм с промокодом».
- Конец отдыха: кнопки «+30 сек» и «Пропустить»; после нажатия сообщение превращается в итог, кнопки убираются.
- Напоминания о привычках: «Выполнено», «Пропустить», «+10 минут» — так же с итогом.
- Итоги недели и тестовое сообщение из Профиля (приходит через несколько секунд).
