/**
 * Доступ к функциям Pro. Источник правды — сервер (`subscriptions`, ответ `/api/entitlement`);
 * в состоянии трекера доступ НЕ хранится, чтобы правка JSON офлайн не давала Pro.
 * Платежи не подключены: `RITM_BILLING=0` по умолчанию, провайдер — заглушка.
 */

export type Plan = "free" | "trial" | "pro";
export type Feature = "unlimited_workouts" | "brand_programs" | "demos" | "xray" | "streak_freeze" | "story_no_watermark";
export type Entitlement = { plan: Plan; until?: string; source?: "trial" | "promo" | "paid" | "open"; founder?: boolean };
export type SubscriptionRow = {
  plan: Plan;
  status: "active" | "canceled" | "expired" | "pending";
  founder?: boolean | null;
  promo_code?: string | null;
  current_period_end?: string | null;
  provider?: string | null;
};

/** Лимит Free: завершённых тренировок в ISO-неделю. Начатая тренировка никогда не блокируется. */
export const FREE_WEEKLY_WORKOUTS = 3;
export const ENTITLEMENT_CACHE_DAYS = 7;
export const FREE: Entitlement = { plan: "free" };
/** Пока оплата выключена (`RITM_BILLING=0`), всё открыто всем: безлимит, программы, демо, «Рентген», заморозка, сторис без вотермарки. */
export const OPEN_ACCESS: Entitlement = { plan: "pro", source: "open" };

/** Доступ с учётом флага оплаты: при выключенной оплате — полный, иначе по подписке. */
export function effectiveEntitlement(ent: Entitlement, billing: boolean): Entitlement {
  return billing ? ent : { ...OPEN_ACCESS, ...(ent.founder ? { founder: true } : {}) };
}

/** Доступ по строке подписки на момент `now`. Отменённая подписка действует до конца оплаченного периода. */
export function entitlement(sub: SubscriptionRow | null | undefined, now: Date, billing = true): Entitlement {
  if (!billing) return effectiveEntitlement(sub?.founder ? { plan: "free", founder: true } : FREE, false);
  if (!sub || sub.plan === "free") return sub?.founder ? { plan: "free", founder: true } : FREE;
  if (sub.status !== "active" && sub.status !== "canceled") return FREE;
  const until = sub.current_period_end ?? undefined;
  if (!until || !Number.isFinite(Date.parse(until)) || Date.parse(until) <= now.getTime()) return sub.founder ? { plan: "free", founder: true } : FREE;
  const source = sub.plan === "pro" ? "paid" : sub.promo_code ? "promo" : "trial";
  return { plan: sub.plan, until, source, ...(sub.founder ? { founder: true } : {}) };
}

export function can(ent: Entitlement, feature: Feature): boolean {
  void feature; // все функции списка входят в Pro и в пробный период
  return ent.plan === "trial" || ent.plan === "pro";
}

/** Сколько тренировок ещё можно начать на этой неделе; `null` — без лимита. */
export function workoutsLeftThisWeek(ent: Entitlement, finishedThisWeek: number): number | null {
  if (can(ent, "unlimited_workouts")) return null;
  return Math.max(0, FREE_WEEKLY_WORKOUTS - Math.max(0, finishedThisWeek));
}

/** Закончился ли срок доступа к моменту `now` (для кеша офлайн). */
export function stillValid(ent: Entitlement, now: Date): Entitlement {
  if (ent.plan === "free" || ent.source === "open") return ent;
  return ent.until && Date.parse(ent.until) > now.getTime() ? ent : { plan: "free", ...(ent.founder ? { founder: true } : {}) };
}

export type EntitlementCache = { entitlement: Entitlement; fetchedAt: string; billing: boolean };

const PLANS: readonly Plan[] = ["free", "trial", "pro"];

/** Читает кеш ответа сервера. Старше 7 дней или битый — `null` (тогда Free до связи с сервером). */
export function readEntitlementCache(raw: string | null, now: Date): EntitlementCache | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<EntitlementCache>;
    const ent = value.entitlement;
    if (!ent || !PLANS.includes(ent.plan) || typeof value.fetchedAt !== "string") return null;
    const age = now.getTime() - Date.parse(value.fetchedAt);
    if (!Number.isFinite(age) || age < 0 || age > ENTITLEMENT_CACHE_DAYS * 86_400_000) return null;
    return { entitlement: stillValid(ent, now), fetchedAt: value.fetchedAt, billing: value.billing === true };
  } catch { return null; }
}

/** Промокод из ввода: пробелы и регистр не важны, формат как в базе. */
export function parsePromoCode(text: string | null | undefined): string | null {
  const code = (text ?? "").trim().toUpperCase();
  return /^[A-Z0-9]{4,16}$/.test(code) ? code : null;
}

export type PendingPromo = { code: string; ref: string; at: string };
export const PENDING_PROMO_KEY = "ritm:pending-promo";

export function readPendingPromo(raw: string | null): PendingPromo | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<PendingPromo>;
    const code = parsePromoCode(value.code);
    if (!code || typeof value.at !== "string") return null;
    return { code, ref: typeof value.ref === "string" ? value.ref.slice(0, 32) : "kacharium", at: value.at };
  } catch { return null; }
}

export type RedeemStatus = "applied" | "duplicate" | "expired" | "exhausted" | "invalid" | "rate_limited";

/** После какого ответа промокод больше не пытаемся погасить (при сетевой ошибке — пробуем снова при следующем запуске). */
export function isFinalRedeemStatus(status: unknown): status is RedeemStatus {
  return status === "applied" || status === "duplicate" || status === "expired" || status === "exhausted" || status === "invalid";
}

export const REDEEM_MESSAGES: Readonly<Record<RedeemStatus, string>> = {
  applied: "Промокод активирован.",
  duplicate: "Этот промокод уже активирован на аккаунте.",
  expired: "Срок промокода закончился.",
  exhausted: "Места по этому промокоду закончились.",
  invalid: "Такого промокода нет. Проверьте написание.",
  rate_limited: "Слишком много попыток. Попробуйте через час.",
};

/** Флаг оплаты: только явное `RITM_BILLING=1`. */
export function billingEnabled(env: { RITM_BILLING?: string }): boolean {
  return env.RITM_BILLING === "1";
}

/** Планы к подтверждению Никитой. Цена «Основателя» — только с промокодом когорты. */
export const PLANS_OFFER = [
  { id: "month", title: "Месяц", price: "349 ₽", note: "7 дней бесплатно один раз" },
  { id: "year", title: "Год", price: "2 490 ₽", note: "≈ 40% выгоды к месяцу" },
  { id: "founder", title: "Основатель", price: "1 490 ₽ за первый год", note: "только по промокоду когорты" },
] as const;

/** Завершённые (в том числе частично) тренировки в ISO-неделе даты `today` по Москве. */
export function finishedThisWeek(sessions: readonly { status: string; startedAt: string; finishedAt?: string }[], today: string, toLocalDate: (date: Date) => string): number {
  const base = new Date(`${today}T12:00:00.000Z`);
  base.setUTCDate(base.getUTCDate() - (base.getUTCDay() + 6) % 7);
  const monday = base.toISOString().slice(0, 10);
  base.setUTCDate(base.getUTCDate() + 6);
  const sunday = base.toISOString().slice(0, 10);
  return sessions.filter((session) => {
    if (session.status !== "completed" && session.status !== "partial") return false;
    const at = Date.parse(session.finishedAt ?? session.startedAt);
    if (!Number.isFinite(at)) return false;
    const date = toLocalDate(new Date(at));
    return date >= monday && date <= sunday;
  }).length;
}

/**
 * Ограничение Free включается только вместе с подпиской (`RITM_BILLING=1`): пока оплаты нет,
 * текущие пользователи не теряют ничего из того, что было до подписки.
 */
export function allowed(ent: Entitlement, billing: boolean, feature: Feature): boolean {
  return !billing || can(ent, feature);
}
