import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { telegramTestJobArgs } from "@/lib/telegram";

export const runtime = "nodejs";

export async function POST() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) return NextResponse.json({ error: "storage_unavailable" }, { status: 503 });
  const admin = createAdminClient(url, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } });
  // Через 5 с, а не через минуту: человек ждёт сообщение, открыв Telegram. Очередь та же, что у сигналов отдыха и у /test в боте.
  const args = telegramTestJobArgs(user.id);
  const { data, error } = await admin.rpc("create_telegram_diagnostic_job", args);
  if (error) return NextResponse.json({ error: error.code === "42501" ? "telegram_not_linked" : "storage_unavailable" }, { status: error.code === "42501" ? 409 : 503 });
  return NextResponse.json({ ...data, dueAt: args.p_due_at, expiresAt: args.p_expires_at });
}
