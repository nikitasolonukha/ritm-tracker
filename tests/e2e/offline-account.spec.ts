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
const ROUTES = ["/today", "/workouts", "/progress", "/journal", "/calendar", "/exercises", "/settings"];
const STATE_KEY = getStorageKey(USER.id);

/** Сессия Supabase в cookie, как её хранит @supabase/ssr. expiresIn < 0 — токен истёк и без сети не обновится. */
async function signIn(context: BrowserContext, expiresIn = 3600) {
  const session = { access_token: "qa-access-token", refresh_token: "qa-refresh", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + expiresIn, user: USER };
  await context.addCookies([{ name: "sb-127-auth-token", value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`, domain: "127.0.0.1", path: "/", sameSite: "Lax" }]);
}

/** Сервер синхронизации в памяти. Задержки — как у живой сети; команды таймера нарочно медленные. */
async function mockServer(context: BrowserContext, options = { latency: 120, commandLatency: 1500 }) {
  // Аккаунт уже с данными на сервере: программа и отметка онбординга.
  const server = { payload: { ...createInitialState(), onboardedAt: new Date().toISOString() } as unknown, version: 1, lastPutAt: 0 };
  await context.route(/\/api\//, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    await new Promise((resolve) => setTimeout(resolve, options.latency));
    if (url.pathname === "/api/sync") {
      if (request.method() === "GET") return route.fulfill({ json: { payload: server.payload, version: server.version, legacyImportAllowed: false } });
      server.payload = request.postDataJSON().payload;
      server.version += 1;
      await route.fulfill({ json: { revision: server.version } });
      server.lastPutAt = Date.now();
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

for (const width of [360, 390]) test(`«отправляем на сервер» hides within 1 s of the server confirming, at ${width}px`, async ({ page, context }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width, height: 800 });
  await signIn(context);
  const server = await mockServer(context);
  await openAccount(page);
  await startAndRecord(page);
  const status = page.locator(".wkHint[role='status']", { hasText: "отправляем" });
  await expect.poll(() => server.lastPutAt, { timeout: 10_000 }).toBeGreaterThan(0);
  const putSeen = server.lastPutAt;
  await expect(status).toHaveCount(0, { timeout: 10_000 });
  const hiddenAt = Date.now();
  // Все подтверждения сервера, пришедшие до исчезновения статуса: считаем от последнего.
  expect(hiddenAt - Math.max(putSeen, server.lastPutAt), "статус погас после ответа сервера").toBeLessThan(1000);
  // Медленные команды таймера (1,5 с) статус не держат.
  await page.waitForTimeout(300);
  await expect(status).toHaveCount(0);
});
