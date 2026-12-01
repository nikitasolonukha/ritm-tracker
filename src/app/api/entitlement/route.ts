import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { billingEnabled, entitlement, type SubscriptionRow } from "@/lib/entitlements";

export const runtime = "nodejs";

const respond = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

/** Текущий доступ пользователя. Клиент кеширует ответ на 7 дней для офлайна. */
export async function GET() {
  const billing = billingEnabled({ RITM_BILLING: process.env.RITM_BILLING });
  // Локальная демо-сборка без Supabase: доступ как у пользователя без подписки (при RITM_BILLING=0 — полный). На Vercel не включается.
  if (process.env.RITM_DEMO_MODE === "1" && process.env.VERCEL !== "1") return respond({ entitlement: entitlement(null, new Date(), billing), billing, demo: true });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return respond({ error: "unauthorized" }, 401);
  const { data, error } = await supabase.from("subscriptions").select("plan, status, founder, promo_code, current_period_end").eq("user_id", user.id).maybeSingle();
  // Таблицы ещё нет (миграция не применена) или база недоступна: Free, без ошибки для интерфейса.
  if (error) return respond({ entitlement: entitlement(null, new Date(), billing), billing, degraded: true });
  return respond({ entitlement: entitlement(data as SubscriptionRow | null, new Date(), billing), billing });
}
