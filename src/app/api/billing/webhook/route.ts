import { NextRequest, NextResponse } from "next/server";
import { billingEnabled } from "@/lib/entitlements";
import { billingProvider } from "@/lib/billing/provider";

export const runtime = "nodejs";

/**
 * Вебхук оплаты. Пока `RITM_BILLING` не равен 1 — 501, ничего не пишет.
 * TODO(Никита): после выбора провайдера — запись в `subscriptions` сервисным ключом с идемпотентностью по `provider_id`.
 */
export async function POST(request: NextRequest) {
  if (!billingEnabled({ RITM_BILLING: process.env.RITM_BILLING })) return NextResponse.json({ error: "billing_disabled" }, { status: 501 });
  const event = await billingProvider({ BILLING_PROVIDER: process.env.BILLING_PROVIDER }).verifyWebhook(request);
  if (!event) return NextResponse.json({ error: "invalid_signature" }, { status: 400 });
  return NextResponse.json({ error: "not_implemented" }, { status: 501 });
}
