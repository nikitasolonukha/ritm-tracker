/**
 * Оплата за флагом `RITM_BILLING` (по умолчанию 0). Провайдер не выбран (ЮKassa / CloudPayments / Prodamus — решает Никита),
 * поэтому здесь только интерфейс и заглушка: никаких ключей, URL оплаты и автосписаний.
 * Ключи провайдера — только серверные переменные без NEXT_PUBLIC_.
 */

export type CheckoutPlan = "month" | "year" | "founder";

export type WebhookEvent = {
  /** Идентификатор платежа у провайдера: по нему вебхук идемпотентен (`subscriptions.provider_id`). */
  providerId: string;
  userId: string;
  plan: "pro";
  periodEnd: string;
  status: "active" | "canceled" | "expired";
};

export interface BillingProvider {
  readonly name: "stub" | "yookassa" | "cloudpayments" | "prodamus";
  createCheckout(plan: CheckoutPlan, userId: string, promo?: string): Promise<{ url: string }>;
  /** Проверяет подпись провайдера. `null` — подпись не прошла или событие не наше. */
  verifyWebhook(request: Request): Promise<WebhookEvent | null>;
}

export class BillingNotConnectedError extends Error {
  constructor() { super("Оплата пока не подключена."); }
}

export const StubProvider: BillingProvider = {
  name: "stub",
  async createCheckout() { throw new BillingNotConnectedError(); },
  async verifyWebhook() { return null; },
};

/** Единственная точка выбора провайдера. Пока подключена только заглушка. */
export function billingProvider(env: { BILLING_PROVIDER?: string }): BillingProvider {
  void env.BILLING_PROVIDER; // TODO(Никита): выбрать провайдера и подключить реализацию с проверкой подписи
  return StubProvider;
}
