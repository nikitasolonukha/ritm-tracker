import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

const respond = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** «7 дней бесплатно» без промокода: один раз на аккаунт, повтор — duplicate. Не списывает деньги. */
export async function POST() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return respond({ error: "unauthorized" }, 401);
  const { data, error } = await supabase.rpc("start_trial");
  if (error) return respond({ error: "unavailable" }, 503);
  const result = (data ?? {}) as { status?: string; plan?: string; until?: string | null };
  return respond({ status: result.status ?? "duplicate", plan: result.plan ?? "free", until: result.until ?? null });
}
