// Картинки профиля Telegram-бота из ассетов бренда: аватар 640×640 и картинка описания 640×360.
// Запуск: node scripts/telegram-art.mjs → docs/telegram/bot-avatar.png, docs/telegram/bot-description.png.
// Цвета — из src/app/globals.css: фон --bg #0e1118 / --surface-2 #1f2431, акцент --accent #ffc72c.
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
// sharp приходит вместе с Next.js, отдельной зависимостью не ставится.
const sharp = require(require.resolve("sharp", { paths: [require.resolve("next/package.json")] }));
const out = new URL("../docs/telegram/", import.meta.url);
mkdirSync(out, { recursive: true });

const ACCENT = "#ffc72c";
const background = (width, height, cx, cy, r) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
  <defs><radialGradient id="g" cx="${cx}" cy="${cy}" r="${r}"><stop offset="0" stop-color="#283042"/><stop offset="0.55" stop-color="#171b26"/><stop offset="1" stop-color="#0e1118"/></radialGradient></defs>
  <rect width="100%" height="100%" fill="url(#g)"/>
</svg>`);

// Аватар: Telegram режет его в круг — Качарий по центру, крупно: голова и бицепс читаются даже в списке чатов.
const coachFlex = await sharp("public/brand/coach/coach-flex@1024.webp").extract({ left: 90, top: 40, width: 860, height: 860 }).resize(600, 600).toBuffer();
const ring = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640"><circle cx="320" cy="320" r="306" fill="none" stroke="${ACCENT}" stroke-width="10" stroke-opacity="0.9"/></svg>`);
await sharp(background(640, 640, "50%", "42%", "60%"))
  // Кольцо под фигурой: Качарий «выходит» из круга.
  .composite([{ input: ring, left: 0, top: 0 }, { input: coachFlex, left: 20, top: 46 }])
  .png().toFile(new URL("bot-avatar.png", out).pathname.replace(/^\/([A-Za-z]:)/, "$1"));

// Картинка описания (видна на пустом чате до «Старт»): слева название и что делает бот, справа Качарий.
const coachThumbs = await sharp("public/brand/coach/coach-thumbs@512.webp").resize(330, 330).toBuffer();
const text = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360">
  <style>.t{font-family:'Segoe UI','Inter','Arial',sans-serif;fill:#f5f6f8}.a{fill:${ACCENT}}.m{fill:#8c97ab}</style>
  <text x="40" y="96" class="t" font-size="64" font-weight="800">Ритм</text>
  <text x="40" y="132" class="t m" font-size="20" font-weight="600">тренировки kacharium</text>
  <rect x="40" y="160" width="56" height="6" rx="3" class="a"/>
  <text x="40" y="214" class="t" font-size="24" font-weight="700">Конец отдыха</text>
  <text x="40" y="250" class="t" font-size="24" font-weight="700">Привычки</text>
  <text x="40" y="286" class="t" font-size="24" font-weight="700">Итоги недели</text>
  <text x="40" y="326" class="t m" font-size="18">прямо в Telegram</text>
</svg>`);
await sharp(background(640, 360, "75%", "50%", "70%"))
  .composite([{ input: coachThumbs, left: 300, top: 22 }, { input: text, left: 0, top: 0 }])
  .png().toFile(new URL("bot-description.png", out).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
console.log("docs/telegram/bot-avatar.png, docs/telegram/bot-description.png");
