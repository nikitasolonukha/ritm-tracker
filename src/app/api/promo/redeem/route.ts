import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { parsePromoCode } from "@/lib/entitlements";

export const runtime = "nodejs";

const MAX_BODY = 1024;
const respond = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Погашение промокода: одна попытка = один вызов RPC. Частоту ограничивает сама функция (10 в час на аккаунт). */
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return respond({ error: "unauthorized" }, 401);
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > MAX_BODY) return respond({ error: "too_large" }, 413);
  let text = "";
  try { text = await request.text(); } catch { return respond({ error: "invalid_json" }, 400); }
  if (text.length > MAX_BODY) return respond({ error: "too_large" }, 413);
  let code: string | null = null;
  try { code = parsePromoCode((JSON.parse(text) as { code?: string }).code); } catch { return respond({ error: "invalid_json" }, 400); }
  if (!code) return respond({ status: "invalid" });
  const { data, error } = await supabase.rpc("redeem_promo_code", { p_code: code });
  // Сбой сервиса (база, функция) — не 5xx: клиент оставит код и попробует при следующем запуске.
  if (error) return respond({ status: "unavailable" });
  const result = (data ?? {}) as { status?: string; plan?: string; until?: string | null };
  return respond({ status: result.status ?? "invalid", plan: result.plan ?? "free", until: result.until ?? null }, result.status === "rate_limited" ? 429 : 200);
}
