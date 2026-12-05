import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Response } from "@playwright/test";
import fs from "node:fs";

/**
 * «Ритм × Качариум»: полный поток плеера, вехи и заморозка, онбординг, /join, Free без пейволла при RITM_BILLING=0,
 * «Рентген», экспорт сторис, офлайн-перезагрузка плеера и авто-проверки вёрстки на четырёх вьюпортах.
 * Запуск: pnpm test:e2e:demo (демо-режим, без Supabase). Скриншоты — artifacts/ui-review/kacharium-qa/<вьюпорт>/.
 */

const SHOTS = "artifacts/ui-review/kacharium-qa";
const STATE_KEY = "ritm-tracker-state-v1:demo";

type Seed = { closedDaysAgo?: number[]; history?: boolean; demoNames?: boolean; undecidedKg?: number };

/** Готовит состояние демо-аккаунта прямо в localStorage и перезагружает страницу. Даты — по Москве. */
async function seed(page: Page, options: Seed) {
  // Демо сохраняет состояние только после первого изменения: «Пропустить» в онбординге ставит onboardedAt.
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "Пропустить" }).click();
  await expect(page).toHaveURL(/\/today$/);
  await expect.poll(() => page.evaluate((key) => Boolean(localStorage.getItem(key)), STATE_KEY)).toBe(true);
  await page.evaluate(({ key, options }) => {
    const state = JSON.parse(localStorage.getItem(key)!);
    const moscow = (offset: number) => {
      const date = new Date(Date.now() - offset * 86_400_000);
      return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
    };
    const habits = state.habits.filter((habit: { archived?: boolean; type: string }) => !habit.archived && habit.type !== "workout");
    for (const ago of options.closedDaysAgo ?? []) {
      const localDate = moscow(ago);
      for (const habit of habits) state.completions.push({ id: `seed-${habit.id}-${localDate}`, habitId: habit.id, completedAt: `${localDate}T08:00:00.000Z`, localDate, source: "web", outcome: "completed" });
    }
    const template = state.workoutTemplates[0];
    if (options.demoNames) {
      template.exercises[0].name = "Приседания со штангой";
      template.exercises[0].muscleGroup = "квадрицепсы";
      template.exercises[1].name = "Отжимания";
      template.exercises[1].muscleGroup = "грудь";
    }
    if (options.undecidedKg) {
      // Режим веса «Уточнить»: вес указан, режима нет.
      template.exercises[0].sets = template.exercises[0].sets.map((set: Record<string, unknown>) => ({ ...set, weightKg: options.undecidedKg, weightMode: undefined }));
    }
    if (options.history) {
      const date = moscow(9);
      state.workouts.push({ id: "seed-history", date, title: "Прошлая тренировка", exercises: template.exercises.slice(0, 2).map((exercise: { id: string; name: string; muscleGroup?: string }, index: number) => ({
        id: `seed-${exercise.id}`, name: exercise.name, muscleGroup: exercise.muscleGroup, category: "working",
        sets: [0, 1, 2].map((n) => ({ id: `seed-${index}-${n}`, weightKg: 2.5, reps: 8, completed: true, weightMode: "total" })),
      })) });
    }
    localStorage.setItem(key, JSON.stringify(state));
  }, { key: STATE_KEY, options });
  await page.reload();
}

async function startWorkout(page: Page) {
  await page.goto("/today");
  await page.getByRole("button", { name: /Начать тренировку/ }).click();
  const anyway = page.getByRole("button", { name: "Всё равно начать" });
  if (await anyway.isVisible({ timeout: 1500 }).catch(() => false)) await anyway.click();
  await expect(page.locator(".workoutProgress")).toBeVisible();
}

async function recordSet(page: Page, reps = "8") {
  const inputs = page.locator(".repsControl input");
  for (let index = 0; index < await inputs.count(); index += 1) await inputs.nth(index).fill(reps);
  await page.getByRole("button", { name: /^Записать/ }).click();
}

async function finishEarly(page: Page) {
  const skip = page.getByRole("button", { name: "Пропустить отдых" });
  if (await skip.isVisible().catch(() => false)) await skip.click();
  await page.getByRole("button", { name: "Меню тренировки" }).click();
  await page.getByRole("button", { name: /^Завершить досрочно/ }).click();
  await page.getByRole("button", { name: "Подтвердить завершение" }).click();
  await expect(page.locator(".summaryMetrics")).toBeVisible();
}

const shot = async (page: Page, viewport: string, name: string) => {
  fs.mkdirSync(`${SHOTS}/${viewport}`, { recursive: true });
  await page.waitForTimeout(700); // анимации появления (листы, карточки) успевают закончиться
  return page.screenshot({ path: `${SHOTS}/${viewport}/${name}.png`, fullPage: true });
};
const vpName = (page: Page) => String(page.viewportSize()?.width ?? "x");

test.describe("workout player", () => {
  test("countdown, set, rest controls, live record and summary with story export", async ({ page }) => {
    test.setTimeout(120_000);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
      Object.defineProperty(navigator, "canShare", { value: undefined, configurable: true });
    });
    await seed(page, { history: true, demoNames: true });
    const vp = vpName(page);
    await page.goto("/workouts");
    await shot(page, vp, "10-workouts-list");
    await startWorkout(page);

    // Отсчёт 3-2-1 внутри кольца, пропускается тапом.
    await expect(page.locator(".wkReady")).toBeVisible();
    await shot(page, vp, "11-workout-countdown");
    await page.getByRole("button", { name: "Пропустить отсчёт" }).click();
    await expect(page.locator(".wkReady")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Приседания со штангой" })).toBeVisible();
    // Демо: у «Приседаний» есть видео, грузится только по показу (preload="none").
    await expect(page.locator(".wkHero video[data-demo=squat]")).toHaveAttribute("preload", "none");
    await shot(page, vp, "12-workout-set");

    // Живой рекорд: вес выше, чем в прошлой тренировке (2,5 кг).
    const plus = page.getByRole("button", { name: /^Увеличить вес/ }).first();
    for (let index = 0; index < 4; index += 1) await plus.click();
    await recordSet(page);
    await expect(page.locator(".wkRecordFlash")).toBeVisible();
    await shot(page, vp, "13-workout-record");

    // Отдых: кольцо в режиме отдыха, секундомер, −10 и +30 двигают таймер, последние 3 секунды — красное кольцо.
    await expect(page.locator(".restState")).toBeVisible();
    await expect(page.locator(".wkStopwatch")).toBeVisible();
    const seconds = async () => {
      const text = (await page.locator(".restState strong").textContent()) ?? "";
      const [m, s] = text.replace(/[^\d:]/g, "").split(":").map(Number);
      return s == null ? m : m * 60 + s;
    };
    const before = await seconds();
    await page.getByRole("button", { name: "−10 секунд" }).click();
    expect(await seconds()).toBeLessThanOrEqual(before - 9);
    await page.getByRole("button", { name: "+30 секунд" }).click();
    expect(await seconds()).toBeGreaterThanOrEqual(before + 18);
    await shot(page, vp, "14-workout-rest");
    await page.getByRole("button", { name: "Пропустить отдых" }).click();
    await expect(page.locator(".restState")).toHaveCount(0);

    // Следующее упражнение и завершение.
    await page.locator(".wkTab").nth(1).click();
    await expect(page.getByRole("heading", { name: "Отжимания" })).toBeVisible();
    await recordSet(page);
    await page.getByRole("button", { name: "Пропустить отдых" }).click();
    await finishEarly(page);
    await expect(page.getByText(/Тренировка (завершена|готова)|Завершена частично/).first()).toBeVisible();
    await expect(page.locator(".xray").first()).toBeVisible();
    await shot(page, vp, "20-summary");

    // Сторис 1080×1920 и карточка 1080×1350 — настоящие PNG.
    for (const [label, width, height, file] of [["В сторис", 1080, 1920, "21-story"], ["Поделиться картинкой", 1080, 1350, "22-card"]] as const) {
      const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: label }).click()]);
      const bytes = fs.readFileSync((await download.path())!);
      expect([...bytes.subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
      expect(bytes.readUInt32BE(16)).toBe(width);
      expect(bytes.readUInt32BE(20)).toBe(height);
      fs.mkdirSync(`${SHOTS}/${vp}`, { recursive: true });
      fs.writeFileSync(`${SHOTS}/${vp}/${file}-export.png`, bytes);
    }
  });

  test("reduced motion: no video, poster only, countdown still works", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await seed(page, { demoNames: true });
    await startWorkout(page);
    await expect(page.locator(".wkReady")).toBeVisible();
    await page.getByRole("button", { name: "Пропустить отсчёт" }).click();
    await expect(page.locator(".wkHero video")).toHaveCount(0);
    await expect(page.locator(".wkHero img[data-demo=squat]")).toBeVisible();
    const animated = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>(".mascot, .ring, .stopwatch, .wkHero *")).filter((el) => getComputedStyle(el).animationName !== "none" && parseFloat(getComputedStyle(el).animationDuration) > 0.01).length);
    expect(animated).toBe(0);
    await context.close();
  });

  test("Free with billing off finishes 4+ workouts in a week without a paywall", async ({ page }) => {
    test.setTimeout(120_000);
    for (let index = 0; index < 4; index += 1) {
      await startWorkout(page);
      await expect(page.getByRole("dialog", { name: "Ритм Pro" })).toHaveCount(0);
      const skip = page.getByRole("button", { name: "Пропустить отсчёт" });
      if (await skip.isVisible().catch(() => false)) await skip.click();
      await recordSet(page);
      await finishEarly(page);
    }
    await page.goto("/today");
    await page.getByRole("button", { name: /Начать тренировку/ }).click();
    const anyway = page.getByRole("button", { name: "Всё равно начать" });
    if (await anyway.isVisible({ timeout: 1500 }).catch(() => false)) await anyway.click();
    await expect(page.locator(".workoutProgress")).toBeVisible();
    await expect(page.getByText(/тренировки в неделю/)).toHaveCount(0);
  });

  // Демо-режим не кеширует страницы аккаунта (нет account-id), поэтому перезагрузку офлайн проверяет product-flow.
  // Здесь: картинки бренда из кеша сервис-воркера без сети и запись подхода с отдыхом офлайн.
  test("offline: brand images come from the cache and sets are still recorded", async ({ page, context }) => {
    await seed(page, { demoNames: true });
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await startWorkout(page);
    await page.waitForLoadState("networkidle");
    const load = (src: string) => page.evaluate((url) => new Promise<number>((resolve) => { const img = new Image(); img.onload = () => resolve(img.naturalWidth); img.onerror = () => resolve(0); img.src = url; }), src);
    expect(await load("/brand/coach/coach-flex@512.webp")).toBe(512);
    // Cache-first: после первого запроса файл лежит в публичном кеше сервис-воркера.
    await expect.poll(() => page.evaluate(async () => Boolean(await (await caches.open("ritm-public-v19")).match("/brand/coach/coach-flex@512.webp")))).toBe(true);
    await context.setOffline(true);
    expect(await load("/brand/coach/coach-flex@512.webp"), "Качарий без сети").toBe(512);
    const skip = page.getByRole("button", { name: "Пропустить отсчёт" });
    if (await skip.isVisible().catch(() => false)) await skip.click();
    await recordSet(page);
    // Отдых пошёл: вверху он в кольце, кнопки отдыха под кольцом.
    await expect(page.locator(".wkRestControls")).toBeVisible();
    await page.getByRole("button", { name: "Пропустить отдых" }).click();
    expect(await page.evaluate(async () => (await caches.keys()).filter((key) => key.startsWith("ritm-public-")))).toEqual(["ritm-public-v19"]);
    await context.setOffline(false);
  });
});

test.describe("weight mode", () => {
  test("a set with weight but no mode asks for the mode, the volume is not silently 0", async ({ page }) => {
    await seed(page, { demoNames: true, undecidedKg: 5 });
    await startWorkout(page);
    await page.getByRole("button", { name: "Пропустить отсчёт" }).click();
    await recordSet(page, "8");
    const sheet = page.getByRole("dialog", { name: "Как считать вес?" });
    await expect(sheet).toBeVisible();
    await sheet.getByRole("button", { name: "Общий вес" }).click();
    await expect(sheet).toBeHidden();
    await expect(page.locator(".wkVolume")).toHaveText("Объём 40 кг");
    // Режим сохранился: следующий подход записывается без вопроса.
    await page.getByRole("button", { name: "Пропустить отдых" }).click();
    await recordSet(page, "8");
    await expect(page.locator(".wkVolume")).toHaveText("Объём 80 кг");
  });
});

test.describe("promo on login", () => {
  test("no redeem call and no 5xx on /login, even with a saved promo code", async ({ page }) => {
    const calls: string[] = [];
    const failures: string[] = [];
    page.on("response", (response) => {
      const url = new URL(response.url());
      if (url.pathname === "/api/promo/redeem") calls.push(String(response.status()));
      if (url.pathname.startsWith("/api/") && response.status() >= 500) failures.push(`${url.pathname} ${response.status()}`);
    });
    await page.goto("/login");
    await page.evaluate(() => localStorage.setItem("ritm:pending-promo", JSON.stringify({ code: "KACH01", savedAt: new Date().toISOString() })));
    await page.reload();
    await page.waitForTimeout(1500);
    expect(calls, "redeem без сессии не вызывается").toEqual([]);
    expect(failures).toEqual([]);
  });
});

test.describe("desktop centring", () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test("content is centred next to the sidebar; onboarding and its buttons are centred in the window", async ({ page }, info) => {
    test.skip(info.project.name !== "chromium", "один десктопный вьюпорт");
    // Центр блока по горизонтали (без внутренних отступов).
    const centre = (selector: string) => page.locator(selector).first().evaluate((node) => {
      const rect = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      return Math.round((rect.left + parseFloat(style.paddingLeft) + rect.right - parseFloat(style.paddingRight)) / 2);
    });
    await page.goto("/onboarding");
    for (const selector of [".onboardingCard", ".onboardingActions"]) expect(Math.abs(await centre(selector) - 720), selector).toBeLessThanOrEqual(8);
    await page.getByRole("button", { name: "Пропустить" }).click();
    await expect(page).toHaveURL(/\/today$/);
    const sidebar = await page.locator(".bottomNav").evaluate((node) => node.getBoundingClientRect().right);
    const area = Math.round((Math.max(260, sidebar) + 1440) / 2);
    for (const route of ["/today", "/progress", "/settings", "/pro"]) {
      await page.goto(route);
      expect(Math.abs(await centre("main.shell") - (260 + 1440) / 2), route).toBeLessThanOrEqual(12);
      expect(area).toBeGreaterThan(800);
    }
    expect(Math.abs(await centre(".paywall") - (260 + 1440) / 2), "/pro card").toBeLessThanOrEqual(12);
  });
});

test.describe("streaks", () => {
  test("milestone sheet shows once per milestone", async ({ page }) => {
    await seed(page, { closedDaysAgo: [1, 2, 3] });
    const sheet = page.getByRole("dialog", { name: "Веха серии" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("button", { name: "В сторис" })).toBeVisible();
    await shot(page, vpName(page), "30-streak-milestone");
    await sheet.getByRole("button", { name: "Закрыть" }).click();
    await page.reload();
    await expect(page.locator(".streakCard")).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Веха серии" })).toHaveCount(0);
    await shot(page, vpName(page), "31-streak-card");
  });

  test("a broken streak can be saved by freezing yesterday, once a week", async ({ page }) => {
    await seed(page, { closedDaysAgo: [2, 3, 4, 5] });
    const sheet = page.getByRole("dialog", { name: "Веха серии" });
    if (await sheet.isVisible({ timeout: 1500 }).catch(() => false)) await sheet.getByRole("button", { name: "Закрыть" }).click();
    const freeze = page.getByRole("button", { name: /Заморозить вчерашний день/ });
    await expect(freeze).toBeVisible();
    await shot(page, vpName(page), "32-streak-broken");
    await freeze.click();
    await expect(freeze).toHaveCount(0);
    await expect(page.locator(".streakDay.frozen")).toHaveCount(1);
    await expect(page.locator(".streakCount b")).not.toHaveText("0");
  });
});

test.describe("funnel", () => {
  test("onboarding: every step, skip on each step", async ({ page }) => {
    await page.goto("/onboarding");
    for (let step = 1; step <= 5; step += 1) {
      await expect(page.getByText(`Шаг ${step} из 5`)).toBeVisible();
      await shot(page, vpName(page), `40-onboarding-step${step}`);
      if (step < 5) await page.getByRole("button", { name: "Дальше" }).click();
    }
    await page.getByRole("button", { name: "Готово" }).click();
    await expect(page).toHaveURL(/\/today$/);
    expect(await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).onboardedAt, STATE_KEY)).toBeTruthy();
    for (let step = 1; step <= 4; step += 1) {
      await page.goto("/onboarding");
      for (let n = 1; n < step; n += 1) await page.getByRole("button", { name: "Дальше" }).click();
      await page.getByRole("button", { name: "Пропустить" }).click();
      await expect(page).toHaveURL(/\/today$/);
    }
  });

  test("join links keep the promo code and the root link redirects", async ({ page }) => {
    await page.goto("/join/kach01");
    await expect(page.getByText("KACH01")).toBeVisible();
    expect(JSON.parse((await page.evaluate(() => localStorage.getItem("ritm:pending-promo")))!)).toMatchObject({ code: "KACH01", ref: "kacharium" });
    await shot(page, vpName(page), "50-join");
    await page.goto("/?ref=kacharium&promo=KACH02");
    await expect(page).toHaveURL(/\/join\/KACH02$/);
    await page.goto("/pro");
    await expect(page.getByText("Сейчас всё открыто бесплатно:")).toBeVisible();
    await expect(page.getByText(/349/)).toHaveCount(0);
    await shot(page, vpName(page), "51-pro");
  });
});

test.describe("x-ray", () => {
  test("front and back, tap a group, empty state", async ({ page }) => {
    await page.goto("/progress");
    await expect(page.getByText(/Запиши первую/i)).toBeVisible();
    await shot(page, vpName(page), "60-progress-empty");
    await seed(page, { demoNames: true });
    await startWorkout(page);
    await page.getByRole("button", { name: "Пропустить отсчёт" }).click();
    await recordSet(page);
    await page.getByRole("button", { name: "Пропустить отдых" }).click();
    await finishEarly(page);
    await page.goto("/progress");
    const xray = page.locator(".xray").first();
    await expect(xray).toBeVisible();
    await xray.getByRole("button", { name: /Передняя поверхность бедра/ }).first().click();
    const detail = xray.getByRole("region", { name: /Упражнения: Передняя поверхность бедра/ });
    await expect(detail).toBeVisible();
    // Объём в кг, а для собственного веса — повторы (не «объём 0 кг»).
    await expect(detail.getByText(/объём [1-9][\d\s]* кг|повторов: [1-9]/).first()).toBeVisible();
    await expect(xray.getByText("объём 0 кг")).toHaveCount(0);
    await xray.getByRole("button", { name: "Сзади" }).click();
    // Список следует выбранной стороне: квадрицепсы видны только спереди.
    await expect(xray.getByRole("button", { name: /Передняя поверхность бедра/ })).toHaveCount(0);
    await shot(page, vpName(page), "61-progress-xray");
  });
});

/** Авто-проверки вёрстки: переполнение, зоны нажатия, 404, вес бренда на первом экране, контраст (axe). */
const VIEWPORTS = [
  { name: "360", width: 360, height: 780, mobile: true },
  { name: "390", width: 390, height: 844, mobile: true },
  { name: "430", width: 430, height: 932, mobile: true },
  { name: "1440", width: 1440, height: 900, mobile: false },
];
const ROUTES = ["/today", "/workouts", "/progress", "/journal", "/calendar", "/settings", "/exercises", "/pro", "/onboarding", "/join/KACH01", "/legal/offer"];
const BRAND_BUDGET = 350 * 1024;

for (const vp of VIEWPORTS) {
  test.describe(`layout ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile, hasTouch: vp.mobile, deviceScaleFactor: vp.mobile ? 3 : 1 });
    test(`every route at ${vp.name}px`, async ({ page }, info) => {
      test.skip(info.project.name !== "chromium", "четыре вьюпорта задаются здесь, достаточно одного движка");
      test.setTimeout(240_000);
      const weights: Record<string, number> = {};
      for (const [index, route] of ROUTES.entries()) {
        const failed: string[] = [];
        let brand = 0;
        const onResponse = async (response: Response) => {
          const path = new URL(response.url()).pathname;
          if (response.status() >= 400) failed.push(`${response.status()} ${path}`);
          if (path.startsWith("/brand/") && response.request().resourceType() === "image") brand += Number(response.headers()["content-length"] ?? (await response.body().catch(() => Buffer.alloc(0))).length);
        };
        page.on("response", onResponse);
        await page.goto(route);
        await page.waitForLoadState("networkidle");
        page.off("response", onResponse);
        weights[route] = brand;
        expect(failed, `${route}: ответы с ошибкой`).toEqual([]);
        expect(brand, `${route}: картинки бренда на первом экране`).toBeLessThanOrEqual(BRAND_BUDGET);
        const layout = await page.evaluate(() => {
          const small: string[] = [];
          for (const el of Array.from(document.querySelectorAll<HTMLElement>("button, a, [role=button], input, select, textarea"))) {
            const rect = el.getBoundingClientRect();
            if (rect.width < 2 || rect.height < 2 || getComputedStyle(el).visibility === "hidden" || el.closest("[aria-hidden=true]")) continue;
            // Исключения: флажки внутри большой подписи, ссылки внутри текста (WCAG 2.5.8), полоса дат на 7 колонок.
            const label = el.closest("label");
            if (el instanceof HTMLInputElement && ["checkbox", "radio", "file"].includes(el.type) && label && label.getBoundingClientRect().height >= 44) continue;
            if (el.tagName === "A" && el.closest("p, small, li") && !el.className) continue;
            if (el.matches(".dayCapsule, .calendarDay") && rect.height >= 48 && rect.width >= 40) continue;
            if (rect.width < 48 || rect.height < 48) small.push(`${el.tagName.toLowerCase()}.${el.className} «${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30)}» ${Math.round(rect.width)}×${Math.round(rect.height)}`);
          }
          return { overflow: document.documentElement.scrollWidth - window.innerWidth, small };
        });
        expect(layout.overflow, `${route}: горизонтальное переполнение`).toBeLessThanOrEqual(0);
        expect(layout.small, `${route}: зоны нажатия меньше 48×48`).toEqual([]);
        const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
        const contrast = axe.violations.filter((violation) => violation.id === "color-contrast").flatMap((violation) => violation.nodes.map((node) => node.target.join(" ")));
        expect(contrast, `${route}: контраст ниже 4.5:1`).toEqual([]);
        await shot(page, vp.name, `${70 + index}-${route.replace(/^\//, "").replace(/\//g, "-")}-default`);
      }
      fs.writeFileSync(`${SHOTS}/${vp.name}/brand-weights.json`, JSON.stringify(weights, null, 1));
    });
  });
}

/** Доля элемента внутри окна (0…1) — «виден ли таймер» глазами человека. */
/** Листает страницу шагами по 40 px; в каждом положении считает, насколько видимая плашка отдыха залезает на строки таблицы подходов и на нижнюю панель. */
async function worstRestOverlap(page: Page) {
  return page.evaluate(async () => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    let worst = { px: 0, at: 0, shown: 0 };
    for (let y = 0; y <= max + 40; y += 40) {
      window.scrollTo(0, Math.min(y, max));
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const dock = document.querySelector<HTMLElement>(".restDock.shown");
      if (!dock) continue;
      worst.shown += 1;
      const plate = dock.getBoundingClientRect();
      if (plate.height < 1) continue;
      // Верх нижней панели — прозрачный градиент; считаем саму кнопку.
      const bar = document.querySelector(".wkBottom > .btn:last-child, .wkBottom > :last-child")!.getBoundingClientRect();
      const rows = Array.from(document.querySelectorAll(".setTable tr")).map((row) => row.getBoundingClientRect());
      const hits = [...rows, bar].map((r) => Math.min(r.bottom, plate.bottom) - Math.max(r.top, plate.top)).filter((h) => h > 0.5);
      const px = hits.length ? Math.max(...hits) : 0;
      if (px > worst.px) { worst = { ...worst, px: Math.round(px), at: Math.min(y, max) }; (worst as Record<string, unknown>).info = JSON.stringify({ y, plate: [plate.top, plate.bottom], bar: [bar.top, bar.bottom], rows: rows.map((r) => [Math.round(r.top), Math.round(r.bottom)]), slot: document.querySelector(".restDockSlot")!.getBoundingClientRect().height }); }
    }
    return worst;
  });
}

async function viewportRatio(page: Page, selector: string) {
  return page.evaluate((sel) => {
    const element = Array.from(document.querySelectorAll<HTMLElement>(sel)).find((node) => node.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
    if (!element) return 0;
    const rect = element.getBoundingClientRect();
    if (!rect.height) return 0;
    const visible = Math.max(0, Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0));
    return Math.round((visible / rect.height) * 100) / 100;
  }, selector);
}

for (const vp of VIEWPORTS.filter((item) => item.name === "360" || item.name === "390")) {
  test.describe(`rest dock ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
    test(`one rest timer on screen at ${vp.name}px: ring on top, dock after scrolling down`, async ({ page }, info) => {
      test.skip(info.project.name !== "chromium", "вьюпорты задаются здесь");
      test.setTimeout(120_000);
      const before = Boolean(process.env.QA_BEFORE);
      await seed(page, { demoNames: true });
      await startWorkout(page);
      await page.getByRole("button", { name: "Пропустить отсчёт" }).click();
      await recordSet(page);
      await expect(page.locator(".wkRingWrap")).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${SHOTS}/${vp.name}/40-rest-top.png` });
      if (!before) {
        expect(await viewportRatio(page, ".wkRingWrap")).toBeGreaterThan(0.3);
        expect(await viewportRatio(page, ".restState"), "внизу нет второй карточки отдыха").toBe(0);
        // Кнопки отдыха — под кольцом, ровно один комплект доступен.
        await expect(page.getByRole("button", { name: "Пропустить отдых" })).toHaveCount(1);
        await expect(page.locator(".wkRestControls").getByRole("button", { name: "+30 секунд" })).toBeVisible();
      }
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(500);
      // Плашка добавила место под себя: дочитываем до самого конца.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${SHOTS}/${vp.name}/41-rest-scrolled.png` });
      if (!before) {
        expect(await viewportRatio(page, ".wkRingWrap")).toBeLessThan(0.3);
        expect(await viewportRatio(page, ".restState"), "плашка отдыха выехала").toBe(1);
        await expect(page.getByRole("button", { name: "Пропустить отдых" })).toHaveCount(1);
        // Плашка не закрывает ни строки таблицы подходов, ни нижнюю кнопку.
        const worst = await worstRestOverlap(page);
        expect(worst.px, `перекрытие на скролле ${worst.at}px ${(worst as Record<string, unknown>).info}`).toBe(0);
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await page.waitForTimeout(300);
        await page.locator(".restState").getByRole("button", { name: "+30 секунд" }).click();
        await expect(page.locator(".restState")).toBeVisible();
      }
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(500);
      if (!before) {
        expect(await viewportRatio(page, ".restState"), "плашка уехала").toBe(0);
        await expect(page.getByRole("button", { name: "Пропустить отдых" })).toHaveCount(1);
      }
    });
  });
}

test.describe("onboarding headings", () => {
  test("every step heading spans the card width with no extra height; programs have no «(пример)»", async ({ page }) => {
    await page.goto("/onboarding");
    for (let step = 1; step <= 5; step += 1) {
      const box = await page.locator(".onboardingCard > .caption").first().evaluate((node) => {
        const card = node.parentElement!.getBoundingClientRect();
        const rect = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        const range = document.createRange();
        range.selectNodeContents(node);
        const lines = new Set(Array.from(range.getClientRects()).map((line) => Math.round(line.top))).size;
        const lineHeight = parseFloat(style.lineHeight);
        return { width: rect.width / card.width, extra: rect.height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) - lines * lineHeight };
      });
      expect(box.width, `шаг ${step}: ширина заголовка`).toBeGreaterThan(0.97);
      expect(box.extra, `шаг ${step}: лишняя высота`).toBeLessThanOrEqual(4);
      if (step === 4) await expect(page.locator(".onboardingPrograms")).not.toContainText("пример");
      if (step < 5) await page.getByRole("button", { name: "Дальше" }).click();
    }
  });
});

test.describe("onboarding time and Telegram", () => {
  test("time is a 24-hour HH:MM field; a silent Telegram check gives up after ~3 s with a retry", async ({ page }) => {
    // Зависший сервис: ответ не приходит 8 с (дольше таймаута проверки).
    await page.route("**/api/telegram/link", async (route) => { await new Promise((resolve) => setTimeout(resolve, 8000)); await route.abort().catch(() => undefined); });
    await page.goto("/onboarding");
    await page.getByRole("button", { name: "Дальше" }).click();
    await page.getByRole("button", { name: "Дальше" }).click();
    const time = page.getByLabel("Время");
    await expect(time).toHaveAttribute("type", "text");
    await time.fill("");
    await time.pressSequentially("2130");
    await expect(time).toHaveValue("21:30");
    await page.getByRole("button", { name: "Дальше" }).click();
    await page.getByRole("button", { name: "Дальше" }).click();
    const started = Date.now();
    // Сервер не ответил за 3 с — это «Нет связи с сервером» (решение 1.13.0), а не «Не подключён». Проверка не висит, есть «Повторить».
    await expect(page.getByRole("region", { name: "Telegram" }).getByRole("status")).toHaveText("Нет связи с сервером", { timeout: 5000 });
    expect(Date.now() - started).toBeLessThan(5000);
    await expect(page.getByRole("button", { name: "Повторить" })).toBeVisible();
    await page.getByRole("button", { name: "Готово" }).click();
    await expect(page).toHaveURL(/\/today$/);
    const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).habits.find((habit: { type: string; archived?: boolean }) => habit.type === "workout" && !habit.archived)?.time, STATE_KEY);
    expect(saved).toBe("21:30");
  });
});

for (const width of [360, 390]) {
  test.describe(`profile editor ${width}`, () => {
    test.use({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true });
    test(`Pro card has room above the tabs; exercise fields are not cut; muscle group saves while typing at ${width}px`, async ({ page }, info) => {
      test.skip(info.project.name !== "chromium", "вьюпорты задаются здесь");
      await seed(page, {});
      await page.goto("/settings");
      const gap = await page.evaluate(() => document.querySelector(".settingsTabs")!.getBoundingClientRect().top - document.querySelector(".settingsProLink")!.getBoundingClientRect().bottom);
      expect(gap, "отступ между карточкой Pro и табами").toBeGreaterThanOrEqual(12);
      await page.getByRole("tab", { name: "Программа", exact: true }).click();
      await page.locator(".exerciseDisclosure:visible summary").first().click();
      const editor = page.locator(".exerciseDisclosure[open] .settingExercise").first();
      // Текст поля (значение или подсказка) и выбранный вариант селекта помещаются по ширине.
      const cut = await editor.evaluate((root) => {
        const canvas = document.createElement("canvas").getContext("2d")!;
        const out: string[] = [];
        for (const field of Array.from(root.querySelectorAll<HTMLInputElement | HTMLSelectElement>(".twoCols input, .twoCols select"))) {
          const style = getComputedStyle(field);
          canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
          const text = field instanceof HTMLSelectElement ? field.selectedOptions[0]?.text ?? "" : field.value || field.placeholder;
          const room = field.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
          if (canvas.measureText(text).width > room + 1) out.push(`${text} (${Math.round(canvas.measureText(text).width)} > ${Math.round(room)})`);
        }
        return out;
      });
      expect(cut, "обрезанные поля").toEqual([]);
      const group = editor.getByLabel("Группа мышц");
      await group.fill("верх груди");
      // Без ухода из поля: сразу перезагрузка.
      await page.reload();
      await page.getByRole("tab", { name: "Программа", exact: true }).click();
      await page.locator(".exerciseDisclosure:visible summary").first().click();
      await expect(page.locator(".exerciseDisclosure[open] .settingExercise").first().getByLabel("Группа мышц")).toHaveValue("верх груди");
    });
  });
}

for (const width of [360, 390]) {
  test.describe(`today week stats ${width}`, () => {
    test.use({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true });
    test(`week stat labels and values are not cut at ${width}px`, async ({ page }, info) => {
      test.skip(info.project.name !== "chromium", "вьюпорты задаются здесь");
      await seed(page, { history: true, closedDaysAgo: [0, 1] });
      await page.goto("/today");
      await expect(page.locator(".weekStats")).toBeVisible();
      await expect(page.locator(".weekStats dt").filter({ hasText: "Дни закрыты" })).toHaveCount(1);
      const cut = await page.locator(".weekStats").evaluate((root) => Array.from(root.querySelectorAll<HTMLElement>("dt, dd")).filter((node) => node.scrollWidth > node.clientWidth + 1).map((node) => node.textContent));
      expect(cut).toEqual([]);
    });
  });
}

test.describe("x-ray shapes", () => {
  test("Progress draws the anatomical map with rounded muscle outlines, not raw polygons", async ({ page }) => {
    await seed(page, { history: true, demoNames: true });
    await page.goto("/progress");
    const xray = page.locator(".xray").first();
    await expect(xray).toBeVisible();
    expect(await xray.locator("polygon.xrayPart").count()).toBe(0);
    const paths = await xray.locator("path.xrayPart").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("d") ?? ""));
    expect(paths.length).toBeGreaterThan(20);
    expect(paths.every((d) => d.includes("Q"))).toBe(true);
    fs.mkdirSync(`${SHOTS}/${vpName(page)}`, { recursive: true });
    await xray.screenshot({ path: `${SHOTS}/${vpName(page)}/62-progress-xray-rounded.png` });
  });
});

test.describe("pro copy", () => {
  test("the channel is written as «ТГК kacharium» on /pro", async ({ page }) => {
    await page.goto("/pro");
    await expect(page.locator(".paywallPerks")).toContainText("Все программы из ТГК kacharium");
    await expect(page.locator(".paywall")).not.toContainText("тгк");
  });
});

for (const width of [360, 390]) {
  test.describe(`cosmetics ${width}`, () => {
    test.use({ viewport: { width, height: width === 390 ? 844 : 780 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
    test(`rest bar keeps set rows visible, side hint has no hanging «·», start-anyway fits one line at ${width}px`, async ({ page }, info) => {
      test.skip(info.project.name !== "chromium", "вьюпорты задаются здесь");
      test.setTimeout(120_000);
      await seed(page, { demoNames: true });
      await startWorkout(page);
      await page.getByRole("button", { name: "Пропустить отсчёт" }).click();
      await recordSet(page);
      await expect(page.locator(".wkRestControls")).toBeVisible();
      // Текущая строка таблицы подходов — у самого нижнего края над главной кнопкой.
      await page.evaluate(() => {
        const row = document.querySelector("tr.current")!;
        const bar = document.querySelector(".wkBottom")!.getBoundingClientRect().top;
        window.scrollBy(0, row.getBoundingClientRect().bottom - bar + 4);
      });
      await expect(page.locator(".restDock.shown")).toBeVisible();
      await page.waitForTimeout(900);
      await page.screenshot({ path: `${SHOTS}/${width}/42-rest-dock-rows.png` });
      // Во всех положениях скролла строки таблицы и кнопка видны целиком.
      const worst = await worstRestOverlap(page);
      expect(worst.shown, "плашка показывалась при скролле").toBeGreaterThan(0);
      expect(worst.px, `перекрытие на скролле ${worst.at}px ${(worst as Record<string, unknown>).info}`).toBe(0);
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(page.locator(".wkRestControls")).toBeVisible();
      await finishEarly(page);
      await expect(page.locator(".summaryMetrics")).toBeVisible();
      const hint = page.locator(".xraySide").first();
      await expect(hint).toHaveCSS("white-space", "nowrap");
      const glued = await hint.evaluate((node) => (node.textContent ?? "").startsWith(" ·"));
      expect(glued, "перед «·» неразрывный пробел").toBe(true);
      await page.goto("/today");
      await page.getByRole("button", { name: /Начать тренировку/ }).click();
      const anyway = page.getByRole("button", { name: "Всё равно начать" });
      await expect(anyway).toBeVisible();
      const lines = await anyway.evaluate((node) => { const range = document.createRange(); range.selectNodeContents(node); return new Set(Array.from(range.getClientRects()).map((rect) => Math.round(rect.top))).size; });
      expect(lines, "«Всё равно начать» в одну строку").toBe(1);
      await page.screenshot({ path: `${SHOTS}/${width}/43-start-anyway.png` });
    });
  });
}

test.describe("telegram retry label", () => {
  test("a «Не подключён» answer from the server offers «Повторить»", async ({ page }) => {
    let calls = 0;
    await page.route("**/api/telegram/link", async (route) => { calls += 1; await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "disconnected" }) }); });
    await page.goto("/onboarding");
    for (let step = 1; step < 5; step += 1) await page.getByRole("button", { name: "Дальше" }).click();
    // WebKit в Playwright роняет перехваченный запрос этой страницы — там статус «Нет связи с сервером», кнопка та же.
    await expect(page.getByRole("region", { name: "Telegram" }).getByRole("status")).toHaveText(test.info().project.name === "chromium" ? "Не подключён" : /Не подключён|Нет связи с сервером/);
    const retry = page.getByRole("button", { name: "Повторить" });
    await expect(retry).toBeVisible();
    await expect(page.getByRole("button", { name: "Проверить подключение" })).toHaveCount(0);
    const before = calls;
    await retry.click();
    if (test.info().project.name === "chromium") await expect.poll(() => calls).toBeGreaterThan(before);
    await expect(page.getByRole("button", { name: "Повторить" })).toBeVisible();
  });
});

test.describe("exercise x-ray period", () => {
  test("the exercise page x-ray counts all history and says so", async ({ page }) => {
    await seed(page, { demoNames: true, history: true });
    await page.goto("/exercises");
    await page.getByRole("link", { name: /Приседания со штангой/ }).first().click();
    const xray = page.locator(".xray");
    await expect(xray).toBeVisible();
    await expect(xray).toContainText("нагрузка за всё время");
    await expect(xray).not.toContainText(/нагрузка сегодня|с прошлой нагрузки/);
    // История: одна прошлая тренировка 3×8 по 2,5 кг — 60 кг, хоть она и старше недели.
    await expect(xray.locator(".xrayMeta").first()).toContainText("подходов: 3");
  });
});

test.describe("story toast", () => {
  test("«В сторис» without a share sheet downloads the PNG and shows «Картинка сохранена», which goes away by itself", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
      Object.defineProperty(navigator, "canShare", { value: undefined, configurable: true });
    });
    await seed(page, { demoNames: true });
    await startWorkout(page);
    await page.getByRole("button", { name: "Пропустить отсчёт" }).click();
    await recordSet(page);
    await finishEarly(page);
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "В сторис" }).click()]);
    expect(download.suggestedFilename()).toMatch(/\.png$/);
    const toast = page.locator(".toast");
    await expect(toast).toHaveText("Картинка сохранена");
    await expect(toast).toHaveAttribute("role", "status");
    const box = await toast.boundingBox();
    const viewport = page.viewportSize()!;
    expect(box!.y + box!.height, "тост на экране").toBeLessThanOrEqual(viewport.height);
    expect(box!.x, "тост не вылезает за край").toBeGreaterThanOrEqual(0);
    await page.screenshot({ path: `${SHOTS}/story-toast-${test.info().project.name}.png` });
    await expect(toast).toHaveCount(0, { timeout: 5000 });
  });

  test("with a share sheet the story goes there as a file and no toast is shown", async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __shared?: string };
      Object.defineProperty(navigator, "canShare", { value: (data: { files?: File[] }) => Boolean(data.files?.length), configurable: true });
      Object.defineProperty(navigator, "share", { value: async (data: { files: File[] }) => { w.__shared = data.files[0].type; }, configurable: true });
    });
    await seed(page, { demoNames: true });
    await startWorkout(page);
    await page.getByRole("button", { name: "Пропустить отсчёт" }).click();
    await recordSet(page);
    await finishEarly(page);
    await page.getByRole("button", { name: "В сторис" }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __shared?: string }).__shared)).toBe("image/png");
    await expect(page.locator(".toast")).toHaveCount(0);
  });
});

test.describe("journal workout figures", () => {
  test("«кг объёма» is drawn like the other figures from the first frame", async ({ page }) => {
    await seed(page, { demoNames: true, history: true });
    await page.goto("/journal/workouts/seed-history");
    const tiles = page.locator(".summaryMetrics strong");
    await expect(tiles).toHaveCount(3);
    // Сразу после появления: тот же цвет и полная непрозрачность у всех трёх цифр.
    const look = await tiles.evaluateAll((nodes) => nodes.map((node) => {
      let opacity = 1;
      for (let el: Element | null = node; el; el = el.parentElement) opacity *= Number(getComputedStyle(el).opacity);
      return { color: getComputedStyle(node).color, opacity, text: node.textContent };
    }));
    expect(look[2].text).toMatch(/\d/);
    expect(new Set(look.map((item) => item.color)).size, "один цвет").toBe(1);
    for (const item of look) expect(item.opacity, `непрозрачна: ${item.text}`).toBe(1);
  });
});

test.describe("player menu icons", () => {
  test("«Завершить досрочно» shows a flag, not a play icon", async ({ page }) => {
    await seed(page, { demoNames: true });
    await startWorkout(page);
    await page.getByRole("button", { name: "Меню тренировки" }).click();
    const item = page.getByRole("button", { name: /^Завершить досрочно/ });
    await expect(item.locator("svg.lucide-flag")).toHaveCount(1);
    await expect(item.locator("svg.lucide-play")).toHaveCount(0);
  });
});

test.describe("not found, favicon, manifest", () => {
  test("an unknown address shows the app-styled 404 in Russian with «На главную»", async ({ page }) => {
    const response = await page.goto("/no-such-page");
    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("страницы нет", { ignoreCase: true });
    await expect(page.locator(".notFound img")).toBeVisible();
    const look = await page.evaluate(() => ({ bg: getComputedStyle(document.body).backgroundColor, font: getComputedStyle(document.querySelector("h1")!).fontFamily }));
    expect(look.bg).not.toBe("rgb(255, 255, 255)");
    expect(look.font.toLowerCase()).toContain("oswald");
    await expect(page.getByText("This page could not be found")).toHaveCount(0);
    await page.getByRole("link", { name: "На главную" }).click();
    await expect(page).toHaveURL(/\/(today|onboarding)$/);
  });

  test("favicon.ico is served and linked in the head", async ({ page }) => {
    const icon = await page.request.get("/favicon.ico");
    expect(icon.ok()).toBe(true);
    const bytes = await icon.body();
    expect([...bytes.subarray(0, 4)]).toEqual([0, 0, 1, 0]);
    await page.goto("/onboarding");
    await expect(page.locator("head link[rel~='icon'][href^='/favicon.ico']").first()).toBeAttached();
  });

  test("the manifest lets the app rotate, and the app holds up in landscape", async ({ page }) => {
    const manifest = await (await page.request.get("/manifest.webmanifest")).json();
    expect(manifest.orientation).toBe("any");
    await page.setViewportSize({ width: 844, height: 390 });
    for (const path of ["/onboarding", "/today", "/progress"]) {
      await page.goto(path);
      await page.waitForTimeout(300);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path}: нет горизонтального скролла`).toBeLessThanOrEqual(0);
    }
  });
});

test.describe("adaptive layout", () => {
  const edges = (page: Page, selector: string) => page.locator(selector).first().evaluate((node) => {
    const rect = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    return { left: rect.left + parseFloat(style.paddingLeft), right: rect.right - parseFloat(style.paddingRight), outerLeft: rect.left, outerRight: rect.right };
  });
  async function enter(page: Page) {
    await page.goto("/onboarding");
    await page.getByRole("button", { name: "Пропустить" }).click();
    await expect(page).toHaveURL(/\/today$/);
  }

  for (const width of [768, 900, 1023]) {
    test(`tablet ${width}px: content and navigation are at most 640 px and centred`, async ({ page }, info) => {
      test.skip(info.project.name !== "chromium", "вьюпорты задаются здесь");
      await page.setViewportSize({ width, height: 1024 });
      await enter(page);
      for (const route of ["/today", "/workouts", "/progress", "/settings"]) {
        await page.goto(route);
        const shell = await edges(page, "main.shell");
        expect(shell.outerRight - shell.outerLeft, `${route}: ширина`).toBeLessThanOrEqual(640);
        expect(Math.abs((shell.outerLeft + shell.outerRight) / 2 - width / 2), `${route}: центр`).toBeLessThanOrEqual(2);
        const nav = await edges(page, ".bottomNav");
        expect(nav.outerRight - nav.outerLeft, `${route}: навигация`).toBeLessThanOrEqual(640);
        expect(Math.abs((nav.outerLeft + nav.outerRight) / 2 - width / 2), `${route}: навигация по центру`).toBeLessThanOrEqual(2);
      }
    });
  }

  for (const width of [1024, 1280, 1920]) {
    test(`desktop ${width}px: sidebar and content form one block centred in the window`, async ({ page }, info) => {
      test.skip(info.project.name !== "chromium", "вьюпорты задаются здесь");
      await page.setViewportSize({ width, height: 1000 });
      await enter(page);
      for (const route of ["/today", "/progress", "/settings"]) {
        await page.goto(route);
        const nav = await edges(page, ".bottomNav");
        const shell = await edges(page, "main.shell");
        expect(nav.outerRight, `${route}: сайдбар не наезжает на контент`).toBeLessThanOrEqual(shell.outerLeft);
        expect(shell.right - shell.left, `${route}: ширина контента`).toBeLessThanOrEqual(840);
        // Связка «сайдбар + контент» по центру окна (допуск — поле справа 24 px).
        const middle = (nav.outerLeft + shell.outerRight) / 2;
        expect(Math.abs(middle - width / 2), `${route}: связка по центру`).toBeLessThanOrEqual(24);
        if (width >= 1600) expect(nav.outerLeft, `${route}: слева нет прижатия`).toBeGreaterThan(300);
      }
    });
  }

  for (const width of [390, 768, 1280]) {
    test(`onboarding ${width}px: the main button is 52 px on every step, centred, full content width on 768+`, async ({ page }, info) => {
      test.skip(info.project.name !== "chromium", "вьюпорты задаются здесь");
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/onboarding");
      for (let step = 1; step <= 5; step += 1) {
        const main = page.getByRole("button", { name: step < 5 ? "Дальше" : "Готово" });
        const box = (await main.boundingBox())!;
        expect(Math.round(box.height), `шаг ${step}: высота`).toBe(52);
        expect(Math.abs(box.x + box.width / 2 - width / 2), `шаг ${step}: по центру`).toBeLessThanOrEqual(2);
        if (width >= 768) {
          const content = await edges(page, "main.onboarding");
          expect(Math.abs(box.width - (content.right - content.left)), `шаг ${step}: в ширину контента`).toBeLessThanOrEqual(1);
        }
        if (step < 5) await main.click();
      }
    });
  }
});

test.describe("form fields", () => {
  test("every form field on every screen has an id or name and a label", async ({ page }, info) => {
    test.skip(info.project.name !== "chromium", "разметка одинакова во всех движках");
    test.setTimeout(120_000);
    const problems: string[] = [];
    const audit = async (where: string) => {
      const found = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLInputElement>("input, select, textarea")).filter((field) => field.type !== "hidden").flatMap((field) => {
        const label = Boolean(field.labels?.length) || field.hasAttribute("aria-label") || field.hasAttribute("aria-labelledby");
        const out: string[] = [];
        if (!field.id && !field.name) out.push(`${field.tagName.toLowerCase()} без id/name (${field.placeholder || field.getAttribute("aria-label") || field.closest("label")?.textContent?.slice(0, 30) || "?"})`);
        if (!label) out.push(`${field.tagName.toLowerCase()} без подписи (${field.name || field.id})`);
        return out;
      }));
      for (const item of found) problems.push(`${where}: ${item}`);
    };
    await page.goto("/onboarding");
    for (let step = 1; step <= 5; step += 1) { await audit(`онбординг ${step}`); if (step < 5) await page.getByRole("button", { name: "Дальше" }).click(); }
    await page.goto("/onboarding");
    await page.getByRole("button", { name: "Пропустить" }).click();
    await expect(page).toHaveURL(/\/today$/);
    for (const route of ["/today", "/workouts", "/progress", "/journal", "/journal/import", "/calendar", "/exercises", "/settings", "/pro", "/login", "/register"]) {
      await page.goto(route);
      await page.waitForTimeout(400);
      await audit(route);
    }
    for (const tab of ["Программа", "Telegram", "Данные"]) {
      await page.goto("/settings");
      await page.getByRole("tab", { name: tab, exact: true }).click();
      await page.locator("details summary").first().click({ timeout: 2000 }).catch(() => undefined);
      await audit(`/settings · ${tab}`);
    }
    await startWorkout(page);
    await audit("плеер");
    await page.getByRole("button", { name: "Меню тренировки" }).click();
    await page.getByRole("button", { name: /^Добавить упражнение/ }).click();
    await audit("плеер · добавить упражнение");
    expect(problems).toEqual([]);
  });
});

test.describe("one rest timer", () => {
  for (const vp of [{ width: 390, height: 844 }, { width: 1280, height: 800 }, { width: 1920, height: 1080 }]) {
    test(`exactly one rest timer is visible at every scroll position at ${vp.width}px`, async ({ page }, info) => {
      test.skip(info.project.name !== "chromium", "вьюпорты задаются здесь");
      await page.setViewportSize(vp);
      await seed(page, { demoNames: true });
      await startWorkout(page);
      await page.getByRole("button", { name: "Пропустить отсчёт" }).click();
      await recordSet(page);
      await expect(page.locator(".wkRestControls")).toBeVisible();
      const counts = await page.evaluate(async () => {
        const visibleTimers = () => Array.from(document.querySelectorAll<HTMLElement>(".ringLabel strong, .restDock strong")).filter((el) => {
          if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
          const r = el.getBoundingClientRect();
          return r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
        }).length;
        const max = document.documentElement.scrollHeight - window.innerHeight;
        const out: Array<[number, number]> = [];
        for (let y = 0; y <= max + 30; y += 30) {
          window.scrollTo(0, Math.min(y, max));
          await new Promise((resolve) => setTimeout(resolve, 260));
          out.push([Math.min(y, max), visibleTimers()]);
        }
        return out;
      });
      const wrong = counts.filter(([, count]) => count !== 1);
      expect(wrong, "на каждом шаге скролла ровно один таймер отдыха").toEqual([]);
    });
  }
});

test.describe("background sync", () => {
  test("a Background Sync event from the worker wakes the open page to send its queue", async ({ page, context }, info) => {
    test.skip(info.project.name !== "chromium", "CDP есть только в Chromium");
    await seed(page, { demoNames: true });
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.evaluate(() => {
      const w = window as unknown as { __wake: number };
      w.__wake = 0;
      navigator.serviceWorker.addEventListener("message", (event) => { if (event.data?.type === "sync-now") w.__wake += 1; });
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send("ServiceWorker.enable");
    const registrationId = await new Promise<string>((resolve) => {
      cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => { const found = registrations.find((item: { scopeURL: string; isDeleted: boolean }) => !item.isDeleted); if (found) resolve(found.registrationId); });
    });
    const origin = new URL(page.url()).origin;
    await cdp.send("ServiceWorker.dispatchSyncEvent", { origin, registrationId, tag: "ritm-sync", lastChance: false });
    await expect.poll(() => page.evaluate(() => (window as unknown as { __wake: number }).__wake)).toBeGreaterThan(0);
  });
});

/** Видимые картинки, которые не загрузились (битые). */
const brokenImages = (page: Page) => page.evaluate(() => Array.from(document.images).filter((image) => image.complete && image.naturalWidth === 0 && image.checkVisibility()).map((image) => image.currentSrc || image.src));

test.describe("offline app shell", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("without network every main screen and the player open styled with navigation, a set is logged, unknown pages get the offline screen", async ({ page, context }, info) => {
    test.skip(info.project.name !== "chromium", "офлайн сервис-воркера — один движок");
    test.setTimeout(150_000);
    const dir = `${SHOTS}/offline`;
    fs.mkdirSync(dir, { recursive: true });
    await seed(page, { demoNames: true });
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    // Сервис-воркер сам скачал основные экраны аккаунта после входа.
    const routes = ["/today", "/workouts", "/progress", "/journal", "/calendar", "/exercises", "/settings"];
    await expect.poll(() => page.evaluate(async (paths) => {
      const cache = await caches.open("ritm-account-v4-demo");
      const found = await Promise.all([...paths, "/workout/offline-shell"].map((path) => cache.match(new URL(path, location.origin).href)));
      return found.every(Boolean);
    }, routes), { timeout: 30_000 }).toBe(true);
    await expect.poll(() => page.evaluate(async () => Boolean(await caches.match("/offline")))).toBe(true);

    await context.setOffline(true);
    try {
      for (const route of routes) {
        await page.goto(route);
        await expect(page.locator(".bottomNav"), `${route}: навигация`).toBeVisible();
        const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        expect(bg, `${route}: стили на месте`).not.toBe("rgba(0, 0, 0, 0)");
        await expect(page.getByText("Синхронизация недоступна")).toHaveCount(0);
        await page.waitForTimeout(400);
        expect(await brokenImages(page), `${route}: картинки из кеша`).toEqual([]);
        await page.screenshot({ path: `${dir}/${route.slice(1)}.png` });
      }
      // Переход по нижней навигации без сети.
      await page.goto("/today");
      await page.locator(".bottomNav a[href='/progress']").click();
      await expect(page).toHaveURL(/\/progress$/);
      await expect(page.locator(".bottomNav")).toBeVisible();
      // Тренировка без сети: плеер из общей оболочки, подход записывается в локальное хранилище.
      await page.goto("/today");
      await page.getByRole("button", { name: /Начать тренировку/ }).click();
      const anyway = page.getByRole("button", { name: "Всё равно начать" });
      if (await anyway.isVisible({ timeout: 1500 }).catch(() => false)) await anyway.click();
      await expect(page).toHaveURL(/\/workout\/[^/]+$/);
      await expect(page.locator(".workoutProgress")).toBeVisible({ timeout: 15_000 });
      const skip = page.getByRole("button", { name: "Пропустить отсчёт" });
      if (await skip.isVisible({ timeout: 1500 }).catch(() => false)) await skip.click();
      await recordSet(page);
      await expect(page.locator(".wkRestControls")).toBeVisible();
      expect(await brokenImages(page), "плеер: картинки из кеша").toEqual([]);
      await page.screenshot({ path: `${dir}/player-set-logged.png` });
      const logged = await page.evaluate((key) => {
        const state = JSON.parse(localStorage.getItem(key)!);
        const session = state.workoutSessions.find((item: { status: string }) => item.status === "active");
        const workout = state.workouts.find((item: { id: string }) => item.id === session.workoutId);
        return workout.exercises.flatMap((exercise: { sets: Array<{ completed: boolean }> }) => exercise.sets).filter((set: { completed: boolean }) => set.completed).length;
      }, STATE_KEY);
      expect(logged, "подход записан без сети").toBe(1);
      // Перезагрузка плеера без сети — та же тренировка.
      const url = page.url();
      await page.reload();
      await expect(page).toHaveURL(url);
      await expect(page.locator(".workoutProgress")).toBeVisible({ timeout: 15_000 });
      // Страница, которой нет в кеше: запасной экран в стиле приложения с навигацией и «Повторить».
      await page.goto("/journal/workouts/not-cached");
      await expect(page.locator(".offlinePage")).toBeVisible();
      await expect(page.getByRole("button", { name: "Повторить" })).toBeVisible();
      await expect(page.locator(".bottomNav")).toBeVisible();
      await page.screenshot({ path: `${dir}/fallback.png` });
    } finally {
      await context.setOffline(false);
    }
  });
});

test.describe("cosmetics after QA v1.11", () => {
  test("the offline screen reloads by itself when the network comes back", async ({ page, context }, info) => {
    test.skip(info.project.name !== "chromium", "офлайн сервис-воркера — один движок");
    test.setTimeout(90_000);
    const dir = `${SHOTS}/offline-retry`;
    fs.mkdirSync(dir, { recursive: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await seed(page, {});
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    await expect.poll(() => page.evaluate(async () => Boolean(await caches.match("/offline")))).toBe(true);
    await context.setOffline(true);
    try {
      await page.goto("/journal/workouts/not-cached");
      await expect(page.locator(".offlinePage")).toBeVisible();
      await page.screenshot({ path: `${dir}/1-offline.png` });
    } finally {
      await context.setOffline(false);
    }
    // Без клика по «Повторить»: событие online само перезагружает исходный адрес.
    await expect(page.locator(".offlinePage")).toHaveCount(0, { timeout: 10_000 });
    await expect(page).toHaveURL(/\/journal\/workouts\/not-cached$/);
    await expect(page.getByText("Запись не найдена.")).toBeVisible();
    await page.screenshot({ path: `${dir}/2-online.png` });
  });

  for (const width of [1024, 1280, 1920]) test(`/pro fills the content column like Today at ${width}px`, async ({ page }, info) => {
    test.skip(info.project.name !== "chromium", "вьюпорт задаётся здесь");
    await page.setViewportSize({ width, height: 900 });
    await seed(page, {});
    const column = async (selector: string) => page.locator(selector).first().evaluate((node) => { const box = node.getBoundingClientRect(); return { left: Math.round(box.left), right: Math.round(box.right) }; });
    await page.goto("/today");
    const today = await column("main.shell > :first-child");
    await page.goto("/pro");
    const pro = await column(".proPage .paywall");
    expect(Math.abs(pro.left - today.left), "левый край как у «Сегодня»").toBeLessThanOrEqual(2);
    expect(Math.abs(pro.right - today.right), "правый край как у «Сегодня»").toBeLessThanOrEqual(2);
  });

  test("profile at 360x640: section tabs are not cramped and a long email is cut with an ellipsis and a title", async ({ page }, info) => {
    test.skip(info.project.name !== "chromium", "вьюпорт задаётся здесь");
    await page.setViewportSize({ width: 360, height: 640 });
    await seed(page, {});
    await page.goto("/settings");
    const tabs = page.locator(".settingsTabs[role='tablist'] button");
    await expect(tabs).toHaveCount(4);
    for (let index = 0; index < 4; index += 1) {
      const fit = await tabs.nth(index).evaluate((node) => {
        const range = document.createRange(); range.selectNodeContents(node);
        const text = range.getBoundingClientRect(); const box = node.getBoundingClientRect();
        return { spare: box.width - text.width, height: box.height, overflow: node.scrollWidth > node.clientWidth };
      });
      expect(fit.overflow, `таб ${index + 1} без переполнения`).toBe(false);
      expect(fit.spare, `таб ${index + 1}: у текста есть поля`).toBeGreaterThanOrEqual(16);
      expect(fit.height).toBeGreaterThanOrEqual(48);
    }
    await page.locator(".settingsTabs[role='tablist'] button", { hasText: "Данные" }).click();
    await expect(page.locator(".settingsTabs[role='tablist'] button", { hasText: "Данные" })).toHaveAttribute("aria-selected", "true");
    const email = page.locator(".accountText strong");
    await email.evaluate((node) => { node.textContent = "konstantin.konstantinopolsky@example-mail.com"; });
    const cut = await email.evaluate((node) => {
      const style = getComputedStyle(node); const card = node.closest(".accountCard")!.getBoundingClientRect(); const box = node.getBoundingClientRect();
      return { ellipsis: style.textOverflow === "ellipsis" && style.whiteSpace === "nowrap", clipped: node.scrollWidth > node.clientWidth, inside: box.right <= card.right };
    });
    expect(cut).toEqual({ ellipsis: true, clipped: true, inside: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test("«Открыть в журнале» from the summary always opens that workout's journal record", async ({ page }) => {
    test.setTimeout(90_000);
    // Любая вспышка «Запись не найдена» по дороге — ошибка.
    await page.addInitScript(() => {
      (window as unknown as { notFoundSeen: boolean }).notFoundSeen = false;
      new MutationObserver(() => { if (document.body?.innerText.includes("Запись не найдена")) (window as unknown as { notFoundSeen: boolean }).notFoundSeen = true; })
        .observe(document, { childList: true, subtree: true, characterData: true });
    });
    await seed(page, { history: true });
    for (const round of [1, 2]) {
      await startWorkout(page);
      const skip = page.getByRole("button", { name: "Пропустить отсчёт" });
      if (await skip.isVisible({ timeout: 1500 }).catch(() => false)) await skip.click();
      await recordSet(page, String(5 + round));
      await finishEarly(page);
      const sessionId = page.url().match(/\/workout\/([^/]+)\/summary/)![1];
      await page.getByRole("link", { name: "Открыть в журнале" }).click();
      await expect(page).toHaveURL(new RegExp(`/journal/workouts/${sessionId}$`));
      await expect(page.locator(".journalWorkout")).toBeVisible();
      await expect(page.getByText(/Эта тренировка ещё идёт/)).toHaveCount(0);
      await expect(page.locator(".journalWorkout")).toContainText(`× ${5 + round}`);
      expect(await page.evaluate(() => (window as unknown as { notFoundSeen: boolean }).notFoundSeen), `круг ${round}: без «Запись не найдена»`).toBe(false);
      // Прямая ссылка после перезагрузки — та же запись.
      await page.reload();
      await expect(page.locator(".journalWorkout")).toContainText(`× ${5 + round}`);
      expect(await page.evaluate(() => (window as unknown as { notFoundSeen: boolean }).notFoundSeen)).toBe(false);
    }
  });
});

test.describe("offline polish v1.11.3", () => {
  for (const vp of [{ name: "360", width: 360, height: 640 }, { name: "1280", width: 1280, height: 800 }]) {
    test(`«НЕТ СЕТИ» returns to the route by itself 5 times in a row, with and without the online event, at ${vp.name}px`, async ({ page, context }, info) => {
      test.skip(info.project.name !== "chromium", "офлайн сервис-воркера — один движок");
      test.setTimeout(240_000);
      // Пропущенное событие online: вкладка была в фоне или телефон «заморозил» страницу, пока возвращалась сеть.
      await page.addInitScript(() => { window.addEventListener("online", (event) => { if (sessionStorage.getItem("qa-drop-online")) event.stopImmediatePropagation(); }, true); });
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await seed(page, {});
      await page.evaluate(() => navigator.serviceWorker.ready);
      await page.reload();
      await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
      await expect.poll(() => page.evaluate(async () => Boolean(await caches.match("/offline")))).toBe(true);
      const results: Record<string, boolean[]> = { "с событием online": [], "событие пропущено": [] };
      for (const [label, drop] of [["с событием online", false], ["событие пропущено", true]] as const) {
        for (let run = 1; run <= 5; run += 1) {
          await context.setOffline(true);
          await page.goto(`/journal/workouts/not-cached-${drop ? "missed" : "event"}-${run}`);
          await expect(page.locator(".offlinePage")).toBeVisible();
          await page.evaluate((dropOnline) => { if (dropOnline) sessionStorage.setItem("qa-drop-online", "1"); else sessionStorage.removeItem("qa-drop-online"); (window as unknown as { qaMark: number }).qaMark = 1; }, drop);
          await context.setOffline(false);
          const returned = await expect.poll(() => page.evaluate(() => !(window as unknown as { qaMark?: number }).qaMark && !document.querySelector(".offlinePage")).catch(() => false), { timeout: 10_000 }).toBe(true).then(() => true, () => false);
          results[label].push(returned && /not-cached-/.test(page.url()));
        }
      }
      await page.evaluate(() => sessionStorage.removeItem("qa-drop-online"));
      const summary = Object.entries(results).map(([label, runs]) => `${label}: ${runs.filter(Boolean).length}/5`).join(", ");
      console.log(`[autoreload ${vp.name}] ${summary}`);
      expect(summary).toBe("с событием online: 5/5, событие пропущено: 5/5");
    });
  }

  test("without network /pro opens from the cache, other unvisited routes show the styled «НЕТ СЕТИ», never the 404 page", async ({ page, context }, info) => {
    test.skip(info.project.name !== "chromium", "офлайн сервис-воркера — один движок");
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 360, height: 640 });
    await seed(page, {});
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    await expect.poll(() => page.evaluate(async () => Boolean(await (await caches.open("ritm-account-v4-demo")).match(new URL("/pro", location.origin).href))), { timeout: 30_000 }).toBe(true);
    await context.setOffline(true);
    try {
      await page.goto("/pro");
      await expect(page.locator(".proPage .paywall")).toBeVisible();
      await expect(page.locator(".bottomNav")).toBeVisible();
      for (const route of ["/journal/import", "/exercises/zzz", "/workouts/templates/zzz", "/join/KACH01", "/legal/offer", "/onboarding", "/no-such-page"]) {
        await page.goto(route);
        await expect(page.locator(".offlinePage"), route).toBeVisible();
        await expect(page.getByText("Такой страницы нет")).toHaveCount(0);
      }
      // Переход ссылкой внутри приложения (next/link) на /pro.
      await page.goto("/today");
      await page.locator(".bottomNav a[href='/settings']").click();
      await expect(page).toHaveURL(/\/settings$/);
      await page.locator("a.settingsProLink").click();
      await expect(page).toHaveURL(/\/pro$/);
      await expect(page.locator(".proPage .paywall")).toBeVisible();
      await expect(page.getByText("Такой страницы нет")).toHaveCount(0);
    } finally {
      await context.setOffline(false);
    }
  });

  test("demo pictures of every exercise are cached for offline, and a picture that fails to load turns into the figure, not a broken icon", async ({ page }, info) => {
    test.skip(info.project.name !== "chromium", "кеш сервис-воркера — один движок");
    await seed(page, {});
    await page.evaluate(() => navigator.serviceWorker.ready);
    const demos = ["squat", "pushup", "plank", "crunch", "bicycle", "lunge", "glute-bridge", "pullup", "bench-press", "bent-row", "overhead-press", "burpee"].map((key) => `/brand/demos/${key}.webp`);
    await expect.poll(() => page.evaluate(async (paths) => (await Promise.all(paths.map((path) => caches.match(path)))).every(Boolean), demos), { timeout: 30_000 }).toBe(true);
  });

  test("a demo picture that fails to load is replaced by the figure", async ({ browser }, info) => {
    test.skip(info.project.name !== "chromium", "один движок");
    const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    try {
      await page.route(/\/brand\/demos\/.*\.(webp|webm|mp4)$/, (route) => route.abort("internetdisconnected"));
      await seed(page, { demoNames: true });
      await startWorkout(page);
      await page.waitForTimeout(800);
      expect(await brokenImages(page), "битых картинок нет").toEqual([]);
      await page.goto("/exercises");
      await page.waitForTimeout(800);
      expect(await brokenImages(page)).toEqual([]);
    } finally {
      await context.close();
    }
  });

  for (const height of [640, 740, 800]) test(`player at 360x${height}: the exercise name and «Далее» stay above the bottom panel, «Упражнение» is one word`, async ({ page }, info) => {
    test.skip(info.project.name !== "chromium", "вьюпорт задаётся здесь");
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 360, height });
    await seed(page, {});
    await page.evaluate((key) => {
      const state = JSON.parse(localStorage.getItem(key)!);
      state.workoutTemplates[0].exercises[0].name = "Жим штанги лёжа на наклонной скамье";
      state.workoutTemplates[0].exercises[1].name = "Тяга верхнего блока широким хватом";
      localStorage.setItem(key, JSON.stringify(state));
    }, STATE_KEY);
    await page.reload();
    await startWorkout(page);
    const skip = page.getByRole("button", { name: "Пропустить отсчёт" });
    if (await skip.isVisible({ timeout: 1500 }).catch(() => false)) await skip.click();
    const covered = () => page.evaluate(() => {
      const blockers = [".wkBottom", ".restDockSlot > .restDock.shown"].map((selector) => document.querySelector(selector)?.getBoundingClientRect()).filter((box): box is DOMRect => Boolean(box && box.height));
      return [".wkTitle", ".wkPlanLine"].flatMap((selector) => {
        const node = document.querySelector(selector);
        if (!node) return [];
        const box = node.getBoundingClientRect();
        return blockers.some((blocker) => Math.min(blocker.bottom, box.bottom) - Math.max(blocker.top, box.top) > 0) ? [selector] : [];
      });
    });
    const sets = await page.locator(".wkProgressDots, .setTable tbody tr, .setRow").count();
    for (let step = 1; step <= 4; step += 1) {
      await recordSet(page);
      await page.waitForTimeout(500);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(400);
      if (process.env.QA_TRACE) console.log(`[layout ${height} step${step}]`, await page.evaluate(() => [".wkRingWrap", ".wkTitle", ".wkPlanLine", ".wkBottom", ".workoutProgress"].map((selector) => { const box = document.querySelector(selector)?.getBoundingClientRect(); return box ? `${selector} ${Math.round(box.top)}-${Math.round(box.bottom)}` : `${selector} -`; }).join(" | ")));
      expect(await covered(), `подход ${step} из 4 (строк ${sets}): название и «Далее» не под нижней панелью`).toEqual([]);
      const skipRest = page.getByRole("button", { name: "Пропустить отдых" });
      if (step < 4 && await skipRest.first().isVisible().catch(() => false)) await skipRest.first().click();
    }
    await page.screenshot({ path: `${SHOTS}/player-360x${height}-last-set.png` });
    // После последнего подхода: «Ещё подход» и «Упражнение» — каждая надпись в одну строку.
    const buttons = page.locator(".wkMore .btn");
    await expect(buttons).toHaveCount(2);
    for (let index = 0; index < 2; index += 1) {
      const fit = await buttons.nth(index).evaluate((node) => {
        // Строки считаем только по тексту: у иконки своя рамка.
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        const tops: number[] = [];
        for (let text = walker.nextNode(); text; text = walker.nextNode()) { const range = document.createRange(); range.selectNodeContents(text); for (const rect of Array.from(range.getClientRects())) if (rect.width > 2) tops.push(rect.top); }
        const lines = new Set(tops.map((top) => Math.round(top / 6)));
        return { lines: lines.size, overflow: node.scrollWidth > node.clientWidth + 1, text: node.textContent };
      });
      expect(fit, `кнопка «${fit.text}»`).toEqual({ lines: 1, overflow: false, text: fit.text });
    }
  });
});

test.describe("offline exercise page v1.11.4", () => {
  test("first offline visit of an exercise after an online reload: «НЕТ СЕТИ» or the exercise itself, never «Упражнение не найдено», 5 runs", async ({ page, context }, info) => {
    test.skip(info.project.name !== "chromium", "офлайн сервис-воркера — один движок");
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await seed(page, { demoNames: true, history: true });
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    await expect.poll(() => page.evaluate(async () => Boolean(await caches.match("/offline")))).toBe(true);
    const outcomes: string[] = [];
    for (let run = 1; run <= 5; run += 1) {
      await page.goto("/exercises");
      await page.reload();
      await expect(page.locator("a[href^='/exercises/']").first()).toBeVisible();
      // «Не найдено» ловим даже на мгновение.
      await page.evaluate(() => { (window as unknown as { qaNotFound: boolean }).qaNotFound = false; new MutationObserver(() => { if (document.body.innerText.includes("Упражнение не найдено")) (window as unknown as { qaNotFound: boolean }).qaNotFound = true; }).observe(document.body, { childList: true, subtree: true, characterData: true }); });
      await context.setOffline(true);
      try {
        const links = page.locator("a[href^='/exercises/']");
        await links.nth((run - 1) % await links.count()).click();
        await expect(page.locator(".offlinePage").or(page.locator(".exerciseHeader, .exercisePage h1, main h1")).first()).toBeVisible({ timeout: 10_000 });
        await page.waitForTimeout(1500);
        const notFound = await page.getByText("Упражнение не найдено").count() > 0 || await page.evaluate(() => Boolean((window as unknown as { qaNotFound?: boolean }).qaNotFound)).catch(() => false);
        const shown = notFound ? "не найдено" : await page.locator(".offlinePage").count() ? "НЕТ СЕТИ" : "экран упражнения";
        outcomes.push(shown);
        if (run === 1) await page.screenshot({ path: `${SHOTS}/offline-exercise-first-visit.png` });
      } finally {
        await context.setOffline(false);
      }
      // Экран «Нет сети» сам перезагрузится, когда вернётся сеть: ждём, чтобы не оборвать следующий переход.
      await expect(page.locator(".offlinePage")).toHaveCount(0, { timeout: 10_000 });
      await page.waitForLoadState("load");
    }
    console.log(`[exercise offline] ${outcomes.join(", ")}`);
    expect(outcomes.filter((outcome) => outcome === "не найдено"), "ни разу «Упражнение не найдено»").toEqual([]);
  });
});

test.describe("offline exercise race v1.11.5", () => {
  test("1280: offline /exercises/<id> not on the device never shows «Упражнение не найдено», 15 runs incl. right after the auto-reload", async ({ page, context }, info) => {
    test.skip(info.project.name !== "chromium", "офлайн сервис-воркера — один движок");
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    // «Не найдено» без сети ловим даже на мгновение, с первого кадра страницы.
    // В чётных прогонах браузер «не замечает» пропажу сети: navigator.onLine врёт true (так бывает на живой сети).
    await page.addInitScript(() => {
      if (sessionStorage.getItem("qa-lie")) Object.defineProperty(Navigator.prototype, "onLine", { get: () => true, configurable: true });
      const record = () => {
        if (!sessionStorage.getItem("qa-offline") || !document.body?.innerText.includes("Упражнение не найдено")) return;
        const seen = JSON.parse(sessionStorage.getItem("qa-notfound") ?? "[]") as string[];
        if (!seen.includes(location.pathname)) sessionStorage.setItem("qa-notfound", JSON.stringify([...seen, location.pathname]));
      };
      new MutationObserver(record).observe(document, { childList: true, subtree: true, characterData: true });
    });
    await seed(page, { demoNames: true, history: true });
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    await expect.poll(() => page.evaluate(async () => Boolean(await caches.match("/offline")))).toBe(true);
    await page.goto("/exercises");
    const keys = await page.locator("a[href^='/exercises/']").evaluateAll((links) => links.map((link) => link.getAttribute("href")!));
    // Метка «сети нет» — только после того, как сеть действительно выключена.
    const goOffline = async () => { await context.setOffline(true); await page.evaluate(() => sessionStorage.setItem("qa-offline", "1")).catch(() => undefined); };
    const goOnline = async () => { await context.setOffline(false); await page.evaluate(() => sessionStorage.removeItem("qa-offline")).catch(() => undefined); };
    const outcomes: string[] = [];
    const settle = async () => {
      await expect(page.locator(".offlinePage").or(page.locator("main h1")).or(page.getByText("Упражнение не найдено")).first()).toBeVisible({ timeout: 10_000 });
      await page.waitForTimeout(2500);
      const notFound = await page.evaluate(() => JSON.parse(sessionStorage.getItem("qa-notfound") ?? "[]").includes(location.pathname) || document.body.innerText.includes("Упражнение не найдено"));
      return notFound ? "не найдено" : await page.locator(".offlinePage").count() ? "НЕТ СЕТИ" : "экран упражнения";
    };
    for (let run = 1; run <= 15; run += 1) {
      const afterReload = run <= 5;
      // 11–12: переход внутри приложения с открытой с сетью страницы упражнения на другую (компонент страницы тот же);
      // 13–15: сеть пропала молча (событий offline нет, onLine врёт), проверка HEAD висит 1,5 с и падает.
      const extra = run > 10 ? (run <= 12 ? "client" : "slow-head") : "";
      const lie = run % 2 === 0 || extra === "slow-head";
      await page.evaluate((value) => { if (value) sessionStorage.setItem("qa-lie", "1"); else sessionStorage.removeItem("qa-lie"); }, lie);
      await page.reload();
      try {
        if (extra === "client") {
          await page.goto(`/exercises/client-missing-${run}`);
          await expect(page.getByText("Упражнение не найдено")).toBeVisible({ timeout: 10_000 });
          const next = `/exercises/client-other-${run}`;
          // Адрес заранее загружен роутером (как при наведении на ссылку), дальше сеть пропадает.
          await page.evaluate((url) => (window as unknown as { next: { router: { prefetch: (href: string, options?: unknown) => void } } }).next.router.prefetch(url, { kind: "full" }), next);
          await page.waitForTimeout(1500);
          await goOffline();
          await page.evaluate((url) => { sessionStorage.removeItem("qa-notfound"); (window as unknown as { next: { router: { push: (href: string) => void } } }).next.router.push(url); }, next);
          await page.waitForURL(`**${next}`, { timeout: 10_000 }).catch(() => undefined);
        } else if (extra === "slow-head") {
          await page.goto(`/exercises/slow-missing-${run}`);
          await expect(page.getByText("Упражнение не найдено")).toBeVisible({ timeout: 10_000 });
          // HEAD к странице висит 1,5 с и падает как без сети; navigator.onLine врёт, событий offline нет.
          await page.route("**/exercises/slow-missing-*", async (route) => {
            if (route.request().method() !== "HEAD") return route.fallback();
            await new Promise((resolve) => setTimeout(resolve, 1500));
            await route.abort("internetdisconnected");
          });
          // Событие offline не доходит до страницы — сеть пропала «тихо».
          await page.evaluate(() => window.addEventListener("offline", (event) => event.stopImmediatePropagation(), { capture: true }));
          await goOffline();
          // Страница снова на экране — перепроверка.
          await page.evaluate(() => { sessionStorage.removeItem("qa-notfound"); window.dispatchEvent(new Event("focus")); });
        } else if (afterReload) {
          // Без сети по несуществующему id — «НЕТ СЕТИ»; сеть вернулась — заглушка сама перезагрузила адрес.
          await goOffline();
          await page.goto(`/exercises/missing-${run}`).catch(() => undefined);
          await expect(page.locator(".offlinePage")).toBeVisible({ timeout: 10_000 });
          await goOnline();
          await expect(page.locator(".offlinePage")).toHaveCount(0, { timeout: 10_000 });
          await page.waitForLoadState("load");
          // Сразу после автоперезагрузки сеть снова пропала: тот же адрес уже не может честно сказать «не найдено».
          await goOffline();
          if (!lie) outcomes.push(`${run}:тот же адрес:${await settle()}`);
          if (run % 2) await page.goto(`/exercises/also-missing-${run}`).catch(() => undefined);
          else { await page.goto("/exercises"); await page.locator(`a[href='${keys[run % keys.length]}']`).first().click().catch(() => undefined); }
        } else {
          // Обычный первый заход без сети: прямой адрес и переход по ссылке.
          await page.goto("/exercises");
          await page.reload();
          await goOffline();
          if (run % 2) await page.goto(`/exercises/zz-${run}`).catch(() => undefined);
          else await page.locator(`a[href='${keys[run % keys.length]}']`).first().click();
        }
        outcomes.push(`${run}${extra === "client" ? "(переход в приложении)" : extra === "slow-head" ? "(HEAD висит и падает)" : lie ? "(onLine врёт)" : ""}:${await settle()}`);
      } finally {
        await page.unrouteAll({ behavior: "ignoreErrors" });
        await goOnline();
      }
      await expect(page.locator(".offlinePage")).toHaveCount(0, { timeout: 10_000 });
      await page.waitForLoadState("load");
    }
    console.log(`[exercise race 1280] ${outcomes.join(", ")}`);
    // С сетью несуществующее упражнение по-прежнему честно «не найдено».
    await page.goto("/exercises/definitely-missing");
    await expect(page.getByText("Упражнение не найдено")).toBeVisible({ timeout: 10_000 });
    await page.screenshot({ path: `${SHOTS}/exercise-missing-online-1280.png` });
    expect(outcomes.filter((outcome) => outcome.endsWith("не найдено")), "ни разу «Упражнение не найдено» без сети").toEqual([]);
  });
});

test.describe("QA fixes v1.13.0", () => {
  test("a workout left open for more than 12 hours is offered to close from Today", async ({ page }) => {
    await seed(page, {});
    await startWorkout(page);
    await recordSet(page);
    // Сдвигаем начало тренировки на 42 часа назад, как в находке QA.
    await page.evaluate((key) => {
      const state = JSON.parse(localStorage.getItem(key)!);
      state.workoutSessions = state.workoutSessions.map((session: { status: string; startedAt: string }) => session.status === "active" ? { ...session, startedAt: new Date(Date.now() - 42 * 3_600_000).toISOString() } : session);
      localStorage.setItem(key, JSON.stringify(state));
    }, STATE_KEY);
    await page.goto("/today");
    await page.reload();
    const hero = page.locator(".heroCard");
    await expect(hero.getByText("Тренировка не завершена")).toBeVisible();
    await expect(hero.getByRole("link", { name: "Продолжить" })).toBeVisible();
    await hero.getByRole("button", { name: "Завершить тренировку" }).click();
    await expect(hero.getByText("Тренировка не завершена")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Начать тренировку/ })).toBeVisible();
    const sessions = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).workoutSessions.map((session: { status: string }) => session.status), STATE_KEY);
    expect(sessions).toEqual(["partial"]);
  });

  test("the reminders counter includes the weekly digest", async ({ page }) => {
    await page.goto("/settings");
    await page.getByRole("tab", { name: "Telegram", exact: true }).click();
    const heading = page.locator("#reminders-heading").locator("xpath=..");
    const digest = page.getByRole("checkbox", { name: "Недельная сводка в Telegram" });
    await expect(digest).toBeChecked();
    const count = async () => Number((await heading.locator(".muted").innerText()).match(/\d+/)![0]);
    const on = await count();
    expect(on).toBeGreaterThanOrEqual(1);
    await digest.uncheck();
    await expect.poll(count).toBe(on - 1);
  });
});
