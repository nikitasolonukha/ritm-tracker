import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";

/**
 * Снимки ключевых экранов с данными на 360/390/430/1440: «Рентген» в Прогрессе (спереди, выбранная группа, сзади),
 * итог тренировки с мини-«Рентгеном» и /pro. Папка: artifacts/ui-review/kacharium-qa/<вьюпорт>/9x-*.png.
 * Плюс проверка, что нижняя навигация не закрывает конец страницы.
 */

const SHOTS = "artifacts/ui-review/kacharium-qa";
const STATE_KEY = "ritm-tracker-state-v1:demo";
const VIEWPORTS = [
  { name: "360", width: 360, height: 780, mobile: true },
  { name: "390", width: 390, height: 844, mobile: true },
  { name: "430", width: 430, height: 932, mobile: true },
  { name: "1440", width: 1440, height: 900, mobile: false },
];

async function seedWeek(page: Page) {
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "Пропустить" }).click();
  await expect(page).toHaveURL(/\/today$/);
  await expect.poll(() => page.evaluate((key) => Boolean(localStorage.getItem(key)), STATE_KEY)).toBe(true);
  await page.evaluate((key) => {
    const state = JSON.parse(localStorage.getItem(key)!);
    const day = (ago: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() - ago * 86_400_000));
    const sets = (id: string, count: number, weightKg: number | null, reps: number) => Array.from({ length: count }, (_, n) => ({ id: `${id}-${n}`, weightKg, reps, completed: true, weightMode: "total" }));
    const exercise = (id: string, name: string, muscleGroup: string, count: number, weightKg: number | null, reps: number) => ({ id, name, muscleGroup, category: "working", sets: sets(id, count, weightKg, reps) });
    state.workouts.push(
      { id: "w-old", date: day(16), title: "Старая", exercises: [exercise("o-sq", "Приседания со штангой", "квадрицепсы", 1, 20, 5)] },
      { id: "w-1", date: day(1), title: "Ноги и грудь", exercises: [
        exercise("a-sq", "Приседания со штангой", "квадрицепсы", 3, 60, 8),
        exercise("a-bp", "Жим лёжа", "грудь", 3, 50, 8),
        exercise("a-rdl", "Румынская тяга", "бицепс бедра", 2, 40, 10),
        exercise("a-cr", "Скручивания", "пресс", 3, null, 15),
      ] },
      { id: "w-2", date: day(3), title: "Спина", exercises: [
        exercise("b-row", "Тяга в наклоне", "спина", 3, 40, 10),
        exercise("b-ohp", "Жим стоя", "плечи", 3, 25, 8),
        exercise("b-tri", "Французский жим", "трицепс", 2, 15, 12),
        exercise("b-gl", "Ягодичный мост", "ягодицы", 3, 60, 10),
      ] },
    );
    const template = state.workoutTemplates[0];
    template.exercises[0].name = "Приседания со штангой";
    template.exercises[0].muscleGroup = "квадрицепсы";
    template.exercises[1].name = "Отжимания";
    template.exercises[1].muscleGroup = "грудь";
    localStorage.setItem(key, JSON.stringify(state));
  }, STATE_KEY);
}

async function snap(page: Page, vp: string, name: string) {
  fs.mkdirSync(`${SHOTS}/${vp}`, { recursive: true });
  await page.waitForTimeout(700);
  // fullPage рисует fixed-навигацию на высоте первого экрана, посреди страницы. На снимке ставим её в конец документа, как в конце прокрутки.
  const pinned = await page.evaluate(() => {
    const nav = document.querySelector<HTMLElement>(".bottomNav");
    if (!nav || nav.getBoundingClientRect().width < window.innerWidth * 0.9) return false;
    const top = document.documentElement.scrollHeight - nav.offsetHeight;
    nav.style.setProperty("position", "absolute", "important");
    nav.style.setProperty("top", `${top}px`, "important");
    nav.style.setProperty("bottom", "auto", "important");
    return true;
  });
  await page.screenshot({ path: `${SHOTS}/${vp}/${name}.png`, fullPage: true });
  if (pinned) await page.evaluate(() => { const nav = document.querySelector<HTMLElement>(".bottomNav"); for (const key of ["position", "top", "bottom"]) nav?.style.removeProperty(key); });
}

/** Конец страницы прокручивается выше нижней навигации (последний элемент контента не под ней). */
async function expectClearOfNav(page: Page, route: string) {
  if (process.env.QA_BEFORE) return; // снимки «до» правки: дефект ожидаем, только фотографируем
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(200);
  const overlap = await page.evaluate(() => {
    const nav = document.querySelector(".bottomNav");
    const main = document.querySelector("main");
    // На десктопе навигация — боковая колонка, контент её не пересекает.
    if (!nav || !main || nav.getBoundingClientRect().width < window.innerWidth * 0.9) return { over: 0, who: "" };
    const items = Array.from(main.querySelectorAll<HTMLElement>("p, a, button, li, h2, h3, section, small")).filter((el) => !el.closest(".bottomNav, .sheet, [role=dialog], .sessionBar, .globalRest") && el.getBoundingClientRect().height > 0 && el.checkVisibility({ visibilityProperty: true }));
    const last = items.reduce((a, b) => (b.getBoundingClientRect().bottom > a.getBoundingClientRect().bottom ? b : a));
    const over = Math.round(last.getBoundingClientRect().bottom - nav.getBoundingClientRect().top);
    return { over: Math.max(0, over), who: `${last.tagName}.${last.className} «${(last.textContent ?? "").trim().slice(0, 40)}»` };
  });
  expect(overlap.over, `${route}: конец контента под нижней навигацией: ${overlap.who}`).toBeLessThanOrEqual(0);
}

const NAV_ROUTES = ["/today", "/workouts", "/progress", "/journal", "/calendar", "/exercises", "/settings", "/pro"];

for (const vp of VIEWPORTS.filter((item) => item.mobile)) {
  test.describe(`nav clearance ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
    test(`content ends above the bottom nav at ${vp.name}px`, async ({ page }, info) => {
      test.skip(info.project.name !== "chromium", "вьюпорты задаются здесь");
      test.setTimeout(120_000);
      await seedWeek(page);
      for (const [index, route] of NAV_ROUTES.entries()) {
        await page.goto(route);
        await expect(page.locator(".bottomNav")).toBeVisible();
        await page.waitForTimeout(500);
        await expectClearOfNav(page, route);
        // Снимок экрана в конце прокрутки: так нижняя навигация стоит там же, где у человека (fullPage рисует её посреди страницы).
        fs.mkdirSync(`${SHOTS}/${vp.name}`, { recursive: true });
        await page.screenshot({ path: `${SHOTS}/${vp.name}/${95 + index}-${route.slice(1)}-end.png` });
      }
    });
  });
}

for (const vp of VIEWPORTS) {
  test.describe(`screens ${vp.name}`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile, hasTouch: vp.mobile, deviceScaleFactor: vp.mobile ? 3 : 1 });
    test(`x-ray, summary and pro at ${vp.name}px`, async ({ page }, info) => {
      test.skip(info.project.name !== "chromium", "вьюпорты задаются здесь");
      test.setTimeout(120_000);
      await seedWeek(page);
      await page.goto("/progress");
      const xray = page.locator(".xray").first();
      await expect(xray).toBeVisible();
      await snap(page, vp.name, "90-progress-xray-front");
      await expectClearOfNav(page, "/progress");
      await xray.getByRole("button", { name: /Передняя поверхность бедра/ }).first().click();
      await snap(page, vp.name, "91-progress-xray-selected");
      await xray.getByRole("button", { name: "Сзади" }).click();
      await snap(page, vp.name, "92-progress-xray-back");
      await page.goto("/pro");
      await expect(page.getByText(/Промокод из чата/).first()).toBeVisible();
      await snap(page, vp.name, "93-pro");
      await expectClearOfNav(page, "/pro");
      // Итог: у засеянной истории нет сессий, поэтому проходим короткую тренировку.
      await page.goto("/today");
      await page.getByRole("button", { name: /Начать тренировку/ }).click();
      const anyway = page.getByRole("button", { name: "Всё равно начать" });
      if (await anyway.isVisible({ timeout: 1500 }).catch(() => false)) await anyway.click();
      const skip = page.getByRole("button", { name: "Пропустить отсчёт" });
      if (await skip.isVisible({ timeout: 1500 }).catch(() => false)) await skip.click();
      const inputs = page.locator(".repsControl input");
      for (let index = 0; index < await inputs.count(); index += 1) await inputs.nth(index).fill("8");
      await page.getByRole("button", { name: /^Записать/ }).click();
      await page.getByRole("button", { name: "Меню тренировки" }).click();
      await page.getByRole("button", { name: /^Завершить досрочно/ }).click();
      await page.getByRole("button", { name: "Подтвердить завершение" }).click();
      await expect(page.locator(".summaryMetrics")).toBeVisible();
      await snap(page, vp.name, "94-summary");
    });
  });
}
