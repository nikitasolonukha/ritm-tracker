import { expect, test } from "@playwright/test";

test("settings keep decimal drafts and separate sections without overflow", async ({ page }) => {
  await page.goto("/settings");
  await page.getByRole("tab", { name: "Программа", exact: true }).click();
  await page.locator(".exerciseDisclosure:visible summary").first().click();
  const weight = page.getByRole("textbox", { name: "Вес", exact: true }).first();
  await weight.fill("");
  await weight.pressSequentially("12,");
  await expect(weight).toHaveValue("12,");
  await weight.pressSequentially("5");
  await expect(weight).toHaveValue("12,5");
  await weight.press("Tab");
  await expect(weight).toHaveValue("12.5");
  await page.reload();
  await page.getByRole("tab", { name: "Программа", exact: true }).click();
  await page.locator(".exerciseDisclosure:visible summary").first().click();
  await expect(weight).toHaveValue("12.5");
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test("Telegram status failure is not called an expired link", async ({ page }) => {
  await page.route("**/api/telegram/link", (route) => route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"storage_unavailable"}' }));
  await page.goto("/settings");
  await page.getByRole("tab", { name: "Telegram", exact: true }).click();
  await expect(page.getByText("Нет связи с сервером", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Подключить Telegram", exact: true })).toBeVisible();
});

test("morning plan in Telegram is off by default and saves time with the device time zone", async ({ page }) => {
  await page.route("**/api/telegram/link", (route) => route.fulfill({ status: 200, contentType: "application/json", body: '{"status":"connected"}' }));
  await page.goto("/settings");
  await page.getByRole("tab", { name: "Telegram", exact: true }).click();
  const toggle = page.getByRole("checkbox", { name: "План на сегодня в Telegram" });
  await expect(toggle).not.toBeChecked();
  await expect(page.getByRole("textbox", { name: "Время плана на сегодня" })).toHaveCount(0);
  await toggle.check();
  const time = page.getByRole("textbox", { name: "Время плана на сегодня" });
  await expect(time).toHaveValue("08:00");
  await time.fill("");
  await time.pressSequentially("0715");
  await time.press("Tab");
  await expect(page.getByText("каждое утро в 07:15: тренировка по программе и привычки")).toBeVisible();
  const zone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  await expect.poll(() => page.evaluate(() => {
    for (const key of Object.keys(localStorage)) {
      try { const value = JSON.parse(localStorage.getItem(key)!); if (value?.telegramMorning) return value.telegramMorning; } catch { /* не JSON */ }
    }
    return null;
  })).toEqual({ enabled: true, time: "07:15", timeZone: zone });
  await page.reload();
  await page.getByRole("tab", { name: "Telegram", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "План на сегодня в Telegram" })).toBeChecked();
});
