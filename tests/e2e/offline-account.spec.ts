import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import fs from "node:fs";
import { createInitialState, getStorageKey } from "../../src/lib/storage";

/**
 * Вошедший аккаунт (не демо): офлайн не выкидывает на «Войдите», «НЕТ СЕТИ» держится до сети, «отправляем» гаснет сразу.
 * Запуск только через scripts/account-e2e.mjs: боевая сборка с заглушкой Supabase Auth на 127.0.0.1:3006.
 */
test.skip(process.env.RITM_ACCOUNT_E2E !== "1", "нужна сборка с заглушкой входа: pnpm test:e2e:account");

const USER = { id: "11111111-2222-4333-8444-555555555555", email: "offline-qa@ritm.test", aud: "authenticated", role: "authenticated", app_metadata: { provider: "email" }, user_metadata: {}, created_at: "2026-01-01T00:00:00.000Z", is_anonymous: false };
const SHOTS = "artifacts/ui-review/offline-account";
const ROUTES = ["/today", "/workouts", "/progress", "/journal", "/calendar", "/exercises", "/settings", "/pro"];
const STATE_KEY = getStorageKey(USER.id);

/** Сессия Supabase в cookie, как её хранит @supabase/ssr. expiresIn < 0 — токен истёк и без сети не обновится. */
async function signIn(context: BrowserContext, expiresIn = 3600) {
  const session = { access_token: "qa-access-token", refresh_token: "qa-refresh", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + expiresIn, user: USER };
  await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`, domain: "127.0.0.1", path: "/", sameSite: "Lax" }]);
}

/** Сервер синхронизации в памяти. Задержки — как у живой сети; команды таймера нарочно медленные. */
async function mockServer(context: BrowserContext, options = { latency: 120, commandLatency: 1500 }) {
  // Аккаунт уже с данными на сервере: программа и отметка онбординга.
  const putsDone: number[] = [];
  const server = { options, putsDone, puts: [] as number[], gets: 0, payload: { ...createInitialState(), onboardedAt: new Date().toISOString() } as unknown, version: 1, lastPutAt: 0 };
  await context.route(/\/api\//, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    await new Promise((resolve) => setTimeout(resolve, options.latency));
    if (url.pathname === "/api/sync") {
      if (request.method() === "GET") server.gets += 1;
      if (request.method() === "GET") return route.fulfill({ json: { payload: server.payload, version: server.version, legacyImportAllowed: false } });
      const body = request.postDataJSON();
      server.puts.push(body.expectedRevision);
      if (body.expectedRevision !== server.version) return route.fulfill({ status: 409, json: { error: "revision_conflict", revision: server.version, remote: server.payload } });
      server.payload = body.payload;
      server.version += 1;
      await route.fulfill({ json: { revision: server.version } });
      server.lastPutAt = Date.now();
      putsDone.push(Date.now());
      return;
    }
    if (url.pathname.startsWith("/api/workout/")) { await new Promise((resolve) => setTimeout(resolve, options.commandLatency)); return route.fulfill({ json: { ok: true } }); }
    return route.fulfill({ json: {} });
  });
  return server;
}

async function openAccount(page: Page) {
  await page.goto("/today");
  // Новый аккаунт: онбординг пропускаем, как человек.
  const skip = page.getByRole("button", { name: "Пропустить" });
  await expect(skip.or(page.getByRole("button", { name: /Начать тренировку/ })).first()).toBeVisible({ timeout: 20_000 });
  if (await skip.isVisible()) { await skip.click(); await expect(page).toHaveURL(/\/today$/); }
  await expect(page.getByRole("button", { name: /Начать тренировку/ })).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  // Сервис-воркер сам скачал основные экраны аккаунта и запасной экран.
  await expect.poll(() => page.evaluate(async ({ id, routes }) => {
    const cache = await caches.open(`ritm-account-v4-${id}`);
    const found = await Promise.all([...routes, "/workout/offline-shell"].map((path) => cache.match(new URL(path, location.origin).href)));
    return found.every(Boolean) && Boolean(await caches.match("/offline"));
  }, { id: USER.id, routes: ROUTES }), { timeout: 30_000 }).toBe(true);
}

async function startAndRecord(page: Page) {
  await page.goto("/today");
  await page.getByRole("button", { name: /Начать тренировку/ }).click();
  const anyway = page.getByRole("button", { name: "Всё равно начать" });
  if (await anyway.isVisible({ timeout: 1500 }).catch(() => false)) await anyway.click();
  await expect(page.locator(".workoutProgress")).toBeVisible({ timeout: 15_000 });
  const skip = page.getByRole("button", { name: "Пропустить отсчёт" });
  if (await skip.isVisible({ timeout: 1500 }).catch(() => false)) await skip.click();
  const inputs = page.locator(".repsControl input");
  for (let index = 0; index < await inputs.count(); index += 1) await inputs.nth(index).fill("8");
  await page.getByRole("button", { name: /^Записать/ }).click();
}

const loginScreen = (page: Page) => page.getByText(/Не удалось открыть Ритм|Войдите, чтобы открыть/);

for (const vp of [{ name: "360", width: 360, height: 640, mobile: true }, { name: "1280", width: 1280, height: 800, mobile: false }]) {
  test.describe(`signed-in offline at ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile, hasTouch: vp.mobile });

    test("online walk → offline: screens work, a set is logged, an unknown URL keeps «НЕТ СЕТИ» (not «Войдите»), then reloads by itself online", async ({ page, context }) => {
      test.setTimeout(180_000);
      const dir = `${SHOTS}/${vp.name}`;
      fs.mkdirSync(dir, { recursive: true });
      await signIn(context);
      await mockServer(context);
      await openAccount(page);
      for (const route of ROUTES) { await page.goto(route); await expect(page.locator(".bottomNav")).toBeVisible(); }
      await page.screenshot({ path: `${dir}/1-online-today.png` });

      // Токен доступа живёт час: к моменту, когда пропала сеть, он обычно уже истёк и без сети не обновится.
      await signIn(context, -60);
      await context.setOffline(true);
      try {
        for (const route of ROUTES) {
          await page.goto(route);
          await expect(page.locator(".bottomNav"), `${route} без сети`).toBeVisible();
          await expect(loginScreen(page), `${route}: не экран входа`).toHaveCount(0);
        }
        await startAndRecord(page);
        await expect(page.locator(".wkRestControls")).toBeVisible();
        await expect(page.getByText("Нет сети, сохранено на устройстве, отправим позже").or(page.getByText("нет подтверждения сервера")).first()).toBeVisible();
        await page.screenshot({ path: `${dir}/2-offline-set-logged.png` });
        const logged = await page.evaluate((key) => {
          const state = JSON.parse(localStorage.getItem(key)!);
          return state.workouts.flatMap((workout: { exercises: Array<{ sets: Array<{ completed: boolean }> }> }) => workout.exercises.flatMap((exercise) => exercise.sets)).filter((set: { completed: boolean }) => set.completed).length;
        }, STATE_KEY);
        expect(logged, "подход записан без сети").toBe(1);

        await page.goto("/exercises/zzz");
        await expect(page.locator(".offlinePage")).toBeVisible();
        // Раньше через мгновение «НЕТ СЕТИ» сменялась «Не удалось открыть Ритм / Войдите».
        await page.waitForTimeout(3000);
        await expect(page.locator(".offlinePage")).toBeVisible();
        await expect(loginScreen(page)).toHaveCount(0);
        await page.screenshot({ path: `${dir}/3-offline-unknown-url.png` });
      } finally {
        await context.setOffline(false);
      }
      await expect(page.locator(".offlinePage")).toHaveCount(0, { timeout: 10_000 });
      await expect(page).toHaveURL(/\/exercises\/zzz$/);
      await expect(loginScreen(page)).toHaveCount(0);
      await page.screenshot({ path: `${dir}/4-online-reloaded.png` });
    });

    test("first offline /today with an expired persisted session opens the app with data; with no session at all the login screen is expected", async ({ page, context }) => {
      test.setTimeout(120_000);
      const dir = `${SHOTS}/${vp.name}`;
      fs.mkdirSync(dir, { recursive: true });
      await signIn(context);
      await mockServer(context);
      await openAccount(page);
      // Токен истёк, сети нет: обновить его нельзя, но сессия на устройстве есть.
      await signIn(context, -60);
      await context.setOffline(true);
      try {
        await page.goto("/today");
        await expect(page.getByRole("button", { name: /Начать тренировку/ })).toBeVisible({ timeout: 15_000 });
        await page.waitForTimeout(2000);
        await expect(loginScreen(page)).toHaveCount(0);
        await page.screenshot({ path: `${dir}/5-offline-today-expired-session.png` });
        // Сессии нет совсем (вышли): экран входа ожидаем.
        await context.clearCookies();
        await page.evaluate(() => localStorage.removeItem("ritm-last-account"));
        await page.reload();
        await expect(loginScreen(page).first()).toBeVisible({ timeout: 15_000 });
      } finally {
        await context.setOffline(false);
      }
    });
  });
}

for (const width of [360, 390]) test(`«отправляем на сервер» hides right after the server confirms, under 1 s from the tap, at ${width}px`, async ({ page, context }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width, height: 800 });
  await signIn(context);
  // Задержка как у живого сервера (~250 мс на запрос), команды таймера — 1,5 с.
  const server = await mockServer(context);
  await openAccount(page);
  // Дальше — задержка как у живого сервера (~350 мс на запрос), команды таймера по 1,5 с.
  server.options.latency = 350;
  await page.goto("/today");
  await page.getByRole("button", { name: /Начать тренировку/ }).click();
  const anyway = page.getByRole("button", { name: "Всё равно начать" });
  if (await anyway.isVisible({ timeout: 1500 }).catch(() => false)) await anyway.click();
  await expect(page.locator(".workoutProgress")).toBeVisible({ timeout: 15_000 });
  const skip = page.getByRole("button", { name: "Пропустить отсчёт" });
  if (await skip.isVisible({ timeout: 1500 }).catch(() => false)) await skip.click();
  // Ждём, пока стихнет синхронизация старта тренировки.
  const status = page.locator(".wkHint[role='status']", { hasText: "отправляем" });
  await expect(status).toHaveCount(0, { timeout: 15_000 });
  await page.waitForTimeout(2500);
  const inputs = page.locator(".repsControl input");
  for (let index = 0; index < await inputs.count(); index += 1) await inputs.nth(index).fill("8");
  // Время появления и исчезновения статуса пишет сама страница.
  await page.evaluate(() => {
    const marks = { shown: 0, hidden: 0, shows: 0, wasVisible: false };
    (window as unknown as { sendingMarks: typeof marks }).sendingMarks = marks;
    new MutationObserver(() => {
      const visible = Array.from(document.querySelectorAll(".wkHint[role='status']")).some((node) => node.textContent?.includes("отправляем"));
      if (visible && !marks.wasVisible) marks.shows += 1;
      marks.wasVisible = visible;
      if (visible && !marks.shown) marks.shown = Date.now();
      if (!visible && marks.shown && !marks.hidden) marks.hidden = Date.now();
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  const putsBefore = server.putsDone.length;
  const tapped = Date.now();
  await page.getByRole("button", { name: /^Записать/ }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { sendingMarks: { hidden: number } }).sendingMarks.hidden), { timeout: 10_000 }).toBeGreaterThan(0);
  const marks = await page.evaluate(() => (window as unknown as { sendingMarks: { shown: number; hidden: number } }).sendingMarks);
  const confirmed = server.putsDone.slice(putsBefore).filter((at) => at <= marks.hidden + 50);
  expect(confirmed.length, "статус погас после подтверждения сервера, а не раньше").toBeGreaterThan(0);
  const afterConfirm = marks.hidden - confirmed[confirmed.length - 1];
  const fromTap = marks.hidden - tapped;
  await page.waitForTimeout(1800);
  const after = await page.evaluate(() => (window as unknown as { sendingMarks: { shows: number } }).sendingMarks);
  const firstPut = server.putsDone.slice(putsBefore)[0];
  console.log(`[sending ${width}] после первого ответа ${marks.hidden - firstPut} мс, от нажатия ${fromTap} мс, PUT на подход: ${server.putsDone.length - putsBefore}, статус показан раз: ${after.shows}`);
  expect(afterConfirm, "гаснет сразу после ответа сервера").toBeLessThan(300);
  expect(fromTap, "от нажатия до «сохранено на сервере»").toBeLessThan(1000);
  // Медленные команды таймера статус не возвращают.
  await page.waitForTimeout(1800);
  await expect(status).toHaveCount(0);
});

test("a quick save never overwrites a newer version saved on another device: the server answers 409 and the full check takes over", async ({ page, context }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(context);
  const server = await mockServer(context);
  await openAccount(page);
  await page.goto("/today");
  await page.getByRole("button", { name: /Начать тренировку/ }).click();
  const anyway = page.getByRole("button", { name: "Всё равно начать" });
  if (await anyway.isVisible({ timeout: 1500 }).catch(() => false)) await anyway.click();
  await expect(page.locator(".workoutProgress")).toBeVisible({ timeout: 15_000 });
  const skip = page.getByRole("button", { name: "Пропустить отсчёт" });
  if (await skip.isVisible({ timeout: 1500 }).catch(() => false)) await skip.click();
  await expect(page.locator(".wkHint[role='status']", { hasText: "отправляем" })).toHaveCount(0, { timeout: 15_000 });
  await page.waitForTimeout(1500);
  // Другое устройство сохранило свою версию: на сервере новая привычка.
  const payload = server.payload as { habits: Array<Record<string, unknown>> };
  server.payload = { ...payload, habits: [...payload.habits, { id: "other-device-habit", type: "habit", title: "С другого устройства", schedule: "", createdAt: "2026-12-01" }] };
  server.version += 1;
  const versionOnServer = server.version;
  const inputs = page.locator(".repsControl input");
  for (let index = 0; index < await inputs.count(); index += 1) await inputs.nth(index).fill("8");
  await page.getByRole("button", { name: /^Записать/ }).click();
  // Быстрое сохранение получило 409, полная сверка увидела обе правки — выбор за человеком, как и раньше.
  await expect(page.getByText(/Данные изменены на другом устройстве|На двух устройствах есть изменения/).first()).toBeVisible({ timeout: 15_000 });
  expect(server.version, "версия другого устройства не перезаписана").toBe(versionOnServer);
  expect((server.payload as { habits: Array<{ id: string }> }).habits.some((habit) => habit.id === "other-device-habit")).toBe(true);
});

test("«Нет связи…» and «Повторить синхронизацию» at 360: the text is not squeezed against the button", async ({ page, context }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 360, height: 640 });
  await signIn(context);
  await mockServer(context);
  await openAccount(page);
  await context.setOffline(true);
  try {
    for (const route of ["/exercises/zzz", "/today"]) {
      await page.goto(route);
      await page.waitForTimeout(800);
      // Изменение без сети: появляется строка «Нет связи…» с кнопкой.
      if (route === "/today") { await page.locator(".bottomNav a[href='/settings']").click(); await page.getByRole("button", { name: "Добавить привычку" }).click(); }
      else await page.evaluate(() => window.dispatchEvent(new Event("offline")));
      const line = page.locator(".outboxStatus", { hasText: "Нет связи" });
      if (!(await line.isVisible().catch(() => false))) continue;
      const geometry = await line.evaluate((node) => {
        const button = node.querySelector(".textButton")!.getBoundingClientRect();
        const range = document.createRange(); range.selectNodeContents(node.firstChild!);
        const text = Array.from(range.getClientRects()).filter((rect) => rect.width > 2);
        const sameLine = text.filter((rect) => rect.bottom > button.top + 4 && rect.top < button.bottom - 4);
        const gap = sameLine.length ? button.left - Math.max(...sameLine.map((rect) => rect.right)) : Infinity;
        return { gap: Math.round(gap), overlap: text.some((rect) => rect.right > button.left + 1 && rect.bottom > button.top + 1 && rect.top < button.bottom - 1), inside: button.right <= innerWidth };
      });
      expect(geometry.overlap, `${route}: текст не налезает на кнопку`).toBe(false);
      expect(geometry.gap, `${route}: зазор до кнопки`).toBeGreaterThanOrEqual(12);
      expect(geometry.inside).toBe(true);
      await line.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${SHOTS}/360/6-offline-status${route.replace(/\//g, "-")}.png` });
    }
    // Тот же экран на широком окне — для сравнения.
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/exercises/zzz");
    await page.waitForTimeout(800);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(page.locator(".offlinePage")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/1280/6-offline-status-exercises-zzz.png` });
  } finally {
    await context.setOffline(false);
  }
});

test("a second change during the save (+30 s right after «Записать») does not hold «отправляем» until the second PUT", async ({ page, context }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 360, height: 800 });
  await signIn(context);
  const server = await mockServer(context);
  await openAccount(page);
  server.options.latency = 350;
  await page.goto("/today");
  await page.getByRole("button", { name: /Начать тренировку/ }).click();
  const anyway = page.getByRole("button", { name: "Всё равно начать" });
  if (await anyway.isVisible({ timeout: 1500 }).catch(() => false)) await anyway.click();
  await expect(page.locator(".workoutProgress")).toBeVisible({ timeout: 15_000 });
  const skip = page.getByRole("button", { name: "Пропустить отсчёт" });
  if (await skip.isVisible({ timeout: 1500 }).catch(() => false)) await skip.click();
  const status = page.locator(".wkHint[role='status']", { hasText: "отправляем" });
  await expect(status).toHaveCount(0, { timeout: 15_000 });
  await page.waitForTimeout(2500);
  const inputs = page.locator(".repsControl input");
  for (let index = 0; index < await inputs.count(); index += 1) await inputs.nth(index).fill("8");
  await page.evaluate(() => {
    const marks = { shown: 0, hidden: 0 };
    (window as unknown as { sendingMarks: typeof marks }).sendingMarks = marks;
    new MutationObserver(() => {
      const visible = Array.from(document.querySelectorAll(".wkHint[role='status']")).some((node) => node.textContent?.includes("отправляем"));
      if (visible && !marks.shown) marks.shown = Date.now();
      if (!visible && marks.shown && !marks.hidden) marks.hidden = Date.now();
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  const putsBefore = server.putsDone.length;
  const tapped = Date.now();
  await page.getByRole("button", { name: /^Записать/ }).click();
  // Пока первая отправка в пути — ещё одно изменение: отдых +30 с.
  await page.waitForTimeout(120);
  await page.getByRole("button", { name: "+30 с" }).first().click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { sendingMarks: { hidden: number } }).sendingMarks.hidden), { timeout: 10_000 }).toBeGreaterThan(0);
  const marks = await page.evaluate(() => (window as unknown as { sendingMarks: { shown: number; hidden: number } }).sendingMarks);
  await expect.poll(() => server.putsDone.length - putsBefore, { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
  const [firstPut, secondPut] = server.putsDone.slice(putsBefore);
  console.log(`[sending two puts] PUT на подход: ${server.putsDone.length - putsBefore}, статус погас через ${marks.hidden - firstPut} мс после первого ответа (второй ответ ещё через ${secondPut - firstPut} мс), от нажатия ${marks.hidden - tapped} мс`);
  expect(marks.hidden - firstPut, "гаснет после первого ответа").toBeLessThan(300);
  expect(marks.hidden, "не ждёт второй отправки").toBeLessThan(secondPut);
  expect(marks.hidden - tapped).toBeLessThan(1000);
});

// Цикл QA: страница несуществующего упражнения открыта с сетью → сеть выключили → прямой заход на новый несуществующий
// id → «НЕТ СЕТИ» → сеть вернулась → снова без сети, и так 10 раз. Два способа выключить сеть: как галка Offline в
// DevTools (только у страницы, сервис-воркер в сети) и как обрыв у всего браузера. «Не найдено» при navigator.onLine=false
// не должно появиться ни на одном кадре.
for (const mode of ["devtools", "context"] as const) test(`QA loop signed in, ${mode} offline, 1280, 10 runs`, async ({ page, context }) => {
  test.setTimeout(400_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => {
    const record = () => {
      if (navigator.onLine && !sessionStorage.getItem("qa-offline")) return;
      if (!document.body?.innerText.includes("Упражнение не найдено")) return;
      const seen = JSON.parse(sessionStorage.getItem("qa-notfound") ?? "[]") as string[];
      sessionStorage.setItem("qa-notfound", JSON.stringify([...seen, `${location.pathname}@${Math.round(performance.now())}:onLine=${navigator.onLine}`]));
    };
    new MutationObserver(record).observe(document, { childList: true, subtree: true, characterData: true });
    // Хронология: что на экране, onLine, события сети.
    const log = (what: string) => { const all = JSON.parse(sessionStorage.getItem("qa-log") ?? "[]") as string[]; all.push(`${location.pathname.slice(-12)} ${Math.round(performance.now())} ${what} onLine=${navigator.onLine}`); sessionStorage.setItem("qa-log", JSON.stringify(all.slice(-60))); };
    let last = "";
    new MutationObserver(() => { const text = document.body?.innerText ?? ""; const now = text.includes("Упражнение не найдено") ? "не найдено" : text.includes("НЕТ СЕТИ") || document.querySelector(".offlinePage") ? "НЕТ СЕТИ" : text.includes("Загружаю упражнение") ? "загружаю" : "другое"; if (now !== last) { last = now; log(now); } }).observe(document, { childList: true, subtree: true, characterData: true });
    addEventListener("online", () => log("event online")); addEventListener("offline", () => log("event offline")); addEventListener("pageshow", () => log("pageshow"));
  });
  const heads: string[] = [];
  page.on("requestfailed", (request) => { if (request.method() === "HEAD") heads.push(`${new URL(request.url()).pathname} ${request.failure()?.errorText}`); });
  // Сервис-воркер при установке не запрашивает обрывки адресов /_next/static (раньше было три 404).
  const missingAssets: string[] = [];
  context.on("response", (response) => { if (response.status() === 404 && response.url().includes("/_next/static/")) missingAssets.push(new URL(response.url()).pathname); });
  await signIn(context);
  await mockServer(context);
  await openAccount(page);
  await page.waitForTimeout(1500);
  expect(missingAssets, "нет 404 на /_next/static").toEqual([]);
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  const setOffline = async (offline: boolean) => {
    await page.evaluate((value) => { const all = JSON.parse(sessionStorage.getItem("qa-log") ?? "[]") as string[]; all.push(`${location.pathname.slice(-12)} ${Math.round(performance.now())} ТЕСТ сеть ${value ? "выкл" : "вкл"}`); sessionStorage.setItem("qa-log", JSON.stringify(all.slice(-60))); }, offline).catch(() => undefined);
    if (mode === "devtools") await cdp.send("Network.emulateNetworkConditions", { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    else await context.setOffline(offline);
    // Метка «сети нет» — только после того, как сеть действительно выключена.
    if (offline) await page.evaluate(() => sessionStorage.setItem("qa-offline", "1")).catch(() => undefined);
    if (!offline) await page.evaluate(() => sessionStorage.removeItem("qa-offline")).catch(() => undefined);
  };
  const fails: string[] = [];
  const outcomes: string[] = [];
  const screen = async () => await page.locator(".offlinePage").count() ? "НЕТ СЕТИ" : await page.getByText("Упражнение не найдено").count() ? "не найдено" : (await page.locator("main").first().innerText().catch(() => "")).slice(0, 30).replace(/\s+/g, " ");
  await page.goto("/exercises/qa-missing-0");
  await expect(page.getByText("Упражнение не найдено")).toBeVisible({ timeout: 15_000 });
  for (let run = 1; run <= 10; run += 1) {
    await setOffline(true);
    await page.goto(`/exercises/qa-missing-${run}`).catch(() => undefined);
    await page.waitForTimeout(150);
    const first = await screen();
    await page.waitForTimeout(8000);
    const notFound = await page.evaluate(() => JSON.parse(sessionStorage.getItem("qa-notfound") ?? "[]") as string[]).catch(() => [] as string[]);
    const last = await screen();
    outcomes.push(`${run}:${first}→${last}`);
    if (notFound.length || last === "не найдено") { fails.push(`${run}:${notFound.join(";")}`); console.log(`[qa log run ${run}]\n` + (await page.evaluate(() => JSON.parse(sessionStorage.getItem("qa-log") ?? "[]") as string[]).catch(() => [] as string[])).slice(-25).join("\n")); }
    await page.evaluate(() => sessionStorage.removeItem("qa-notfound")).catch(() => undefined);
    await setOffline(false);
    await expect(page.getByText("Упражнение не найдено")).toBeVisible({ timeout: 15_000 });
  }
  console.log(`[qa ${mode} 1280] ${outcomes.join(", ")}; сбои: ${fails.length ? fails.join(" | ") : "нет"}; HEAD упали: ${heads.length}`);
  expect(fails).toEqual([]);
});

// v1.11.8. У QA под галкой Offline сразу после автоперезагрузки сеть «наполовину»: HEAD страницы проходит, а /api/sync
// падает (ERR_INTERNET_DISCONNECTED), navigator.onLine может быть true. Воспроизводим именно это: /api/* обрывается,
// всё остальное ходит. «Не найдено» нельзя показывать, пока сервер не отдал данные аккаунта на этой странице.
// Нечётные круги: прямой заход уже в «полусети» (у QA на 360 «Загружаю…» → «не найдено»). Чётные: заход без сети
// («НЕТ СЕТИ» из сервис-воркера), потом «полусеть» (у QA на 1280 «НЕТ СЕТИ» → перезагрузка → «не найдено»).
for (const vp of [{ width: 1280, height: 800, runs: 15 }, { width: 360, height: 640, runs: 6 }]) test(`half network after autoreload: HEAD passes, /api/sync fails — never «не найдено», ${vp.width}, ${vp.runs} runs`, async ({ page, context }) => {
  test.setTimeout(600_000);
  await page.setViewportSize({ width: vp.width, height: vp.height });
  await page.addInitScript(() => {
    new MutationObserver(() => {
      if (!sessionStorage.getItem("qa-half") || !document.body?.innerText.includes("Упражнение не найдено")) return;
      const seen = JSON.parse(sessionStorage.getItem("qa-notfound") ?? "[]") as string[];
      sessionStorage.setItem("qa-notfound", JSON.stringify([...seen, `${location.pathname}@${Math.round(performance.now())}:onLine=${navigator.onLine}`]));
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
  await signIn(context);
  await mockServer(context);
  let half = false;
  // Маршрут, добавленный позже, проверяется первым: в «полусети» /api/* обрывается, иначе отвечает заглушка сервера.
  await context.route(/\/api\//, (route) => half ? route.abort("internetdisconnected") : route.fallback());
  await openAccount(page);
  let reloads = 0;
  page.on("framenavigated", (frame) => { if (frame === page.mainFrame() && half) reloads += 1; });
  const setHalf = async (value: boolean) => {
    if (!value) await page.evaluate(() => sessionStorage.removeItem("qa-half")).catch(() => undefined);
    half = value;
    if (value) await page.evaluate(() => sessionStorage.setItem("qa-half", "1")).catch(() => undefined);
  };
  const screen = async () => await page.locator(".offlinePage").count() ? "НЕТ СЕТИ" : await page.getByText("Упражнение не найдено").count() ? "не найдено" : (await page.locator("main").first().innerText().catch(() => "")).slice(0, 24).replace(/\s+/g, " ");
  const fails: string[] = [];
  const outcomes: string[] = [];
  await page.goto("/exercises/half-missing-0");
  await expect(page.getByText("Упражнение не найдено")).toBeVisible({ timeout: 15_000 });
  for (let run = 1; run <= vp.runs; run += 1) {
    reloads = 0;
    if (run % 2) {
      // Метка в sessionStorage — уже на новой странице: старая честно показывает «не найдено» при живой сети.
      half = true;
      await page.goto(`/exercises/half-missing-${run}`).catch(() => undefined);
      reloads = 0;
      await page.evaluate(() => sessionStorage.setItem("qa-half", "1")).catch(() => undefined);
    } else {
      await context.setOffline(true);
      await page.goto(`/exercises/half-missing-${run}`).catch(() => undefined);
      await expect(page.locator(".offlinePage")).toBeVisible({ timeout: 5_000 });
      await setHalf(true);
      await context.setOffline(false);
    }
    await page.waitForTimeout(200);
    const first = await screen();
    await page.waitForTimeout(8500);
    const notFound = await page.evaluate(() => JSON.parse(sessionStorage.getItem("qa-notfound") ?? "[]") as string[]).catch(() => [] as string[]);
    const last = await screen();
    outcomes.push(`${run}:${first}→${last}${reloads ? ` (перезагрузок ${reloads})` : ""}`);
    if (notFound.length || last !== "НЕТ СЕТИ" || reloads > 0) fails.push(`${run}:${last};${notFound.join(";")};перезагрузок ${reloads}`);
    await page.evaluate(() => sessionStorage.removeItem("qa-notfound")).catch(() => undefined);
    // Сеть вернулась целиком — экран сам уходит на честное «не найдено».
    await setHalf(false);
    await expect(page.getByText("Упражнение не найдено")).toBeVisible({ timeout: 15_000 });
  }
  if (vp.width === 360) await page.screenshot({ path: `${SHOTS}/half-network-online-360.png` });
  console.log(`[half network ${vp.width}] ${outcomes.join(", ")}; сбои: ${fails.length ? fails.join(" | ") : "нет"}`);
  expect(fails).toEqual([]);
});
