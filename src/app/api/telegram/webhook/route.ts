import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { BOT_TEST_FAILED, botAppButtons, botLinkReply, botNextSetOutcome, botReply, botStopOutcome, hashTelegramLinkToken, parseBotCommand, parseKachStart, parseTelegramHabitCallback, parseTelegramNextSetCallback, parseTelegramRestCallback, parseTelegramStopCallback, telegramTestJobArgs, telegramUnlinkFields, validateTelegramUpdate, verifyTelegramSecret, type TelegramUpdate } from "@/lib/telegram";
import { applyNextSetFromTelegram } from "@/lib/telegram-next-set";
import type { SessionTrackerState } from "@/lib/workout-session";
import { boundedServerFetch } from "@/lib/server-fetch";

export const runtime = "nodejs";
export const maxDuration = 30;

async function sendBotMessage(botToken: string, chatId: number, reply: { text: string; reply_markup?: unknown }) {
  const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    signal: AbortSignal.timeout(8000), method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text: reply.text, ...(reply.reply_markup ? { reply_markup: reply.reply_markup } : {}) }),
  });
  const body = await response.json().catch(() => ({})) as { ok?: boolean };
  return response.ok && body.ok === true;
}

async function answerCallbackQuery(botToken: string, callbackId: string, text: string) {
  const response = await fetch(`https://api.telegram.org/bot${botToken}/answerCallbackQuery`, {
    method: "POST",
    signal: AbortSignal.timeout(8000),
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ callback_query_id: callbackId, text, show_alert: false }),
  });
  const payload = await response.json().catch(() => ({})) as { ok?: boolean };
  return response.ok && payload.ok === true;
}

/** После нажатия кнопки заменяет сообщение на итог и убирает кнопки, чтобы их нельзя было нажать повторно. Необязательно: ошибки молча пропускаются. */
async function settleReminderMessage(botToken: string, chatId: number, messageId: number, originalText: string, outcome: string, replyMarkup: unknown = { inline_keyboard: [] }) {
  await fetch(`https://api.telegram.org/bot${botToken}/editMessageText`, {
    method: "POST",
    signal: AbortSignal.timeout(8000),
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, message_id: messageId, text: `${originalText.slice(0, 3800)}

${outcome}`, reply_markup: replyMarkup }),
  }).catch(() => undefined);
}

export async function POST(request: NextRequest) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!verifyTelegramSecret(request.headers.get("x-telegram-bot-api-secret-token"), secret)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  let update: unknown;
  try {
    update = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  if (!validateTelegramUpdate(update)) return NextResponse.json({ error: "invalid_update" }, { status: 400 });
  const telegramUpdate = update as TelegramUpdate;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!url || !serviceRoleKey || !botToken) return NextResponse.json({ error: "storage_unavailable" }, { status: 503 });
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/+$/, "");
  const admin = createClient(url, serviceRoleKey, { auth: { autoRefreshToken: false, persistSession: false }, global: { fetch: boundedServerFetch } });
  const { data: claim, error: claimError } = await admin.rpc("claim_telegram_update", { p_update_id: telegramUpdate.update_id, p_payload: telegramUpdate });
  if (claimError || !claim || typeof claim !== "object") return NextResponse.json({ error: "storage_unavailable" }, { status: 503 });
  const claimStatus = (claim as { status?: string }).status;
  if (claimStatus === "processed") return NextResponse.json({ accepted: true, updateId: telegramUpdate.update_id, duplicate: true });
  if (claimStatus === "busy") return NextResponse.json({ accepted: true, updateId: telegramUpdate.update_id, busy: true }, { status: 202 });
  const processingToken = (claim as { processing_token?: string }).processing_token;
  if (!processingToken) return NextResponse.json({ error: "storage_unavailable" }, { status: 503 });
  async function finishUpdate(status: "processed" | "failed", error?: string) {
    const result = await admin.rpc("finish_telegram_update", {
      p_update_id: telegramUpdate.update_id,
      p_processing_token: processingToken,
      p_status: status,
      p_error: error ?? null,
    });
    return !result.error && result.data === true;
  }
  if (telegramUpdate.callback_query) {
    const callback = telegramUpdate.callback_query;
    const telegramUserId = callback.from?.id;
    const chatId = callback.message?.chat?.id;
    const messageId = callback.message?.message_id;
    const originalText = callback.message?.text;
    // /stop: «Да, отключить» / «Отмена». Отвязывается только Telegram того, кто нажал, и только в личке.
    const stopAction = parseTelegramStopCallback(callback.data);
    if (stopAction && telegramUserId && chatId === telegramUserId) {
      let outcome: "unlinked" | "cancelled" | "not-linked" = "cancelled";
      if (stopAction === "confirm") {
        const revoked = await admin.from("telegram_links").update(telegramUnlinkFields()).eq("telegram_user_id", telegramUserId).is("revoked_at", null).select("user_id");
        if (revoked.error) { await finishUpdate("failed", "telegram unlink unavailable"); return NextResponse.json({ error: "storage_unavailable" }, { status: 503 }); }
        outcome = (revoked.data as unknown[] | null)?.length ? "unlinked" : "not-linked";
      }
      const acknowledged = await answerCallbackQuery(botToken, callback.id, outcome === "unlinked" ? "Отключено" : outcome === "cancelled" ? "Отмена" : "Уже отключено").catch(() => false);
      if (typeof messageId === "number") {
        await fetch(`https://api.telegram.org/bot${botToken}/editMessageText`, {
          method: "POST", signal: AbortSignal.timeout(8000), headers: { "content-type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, message_id: messageId, text: botStopOutcome(outcome), reply_markup: outcome === "cancelled" ? { inline_keyboard: [] } : botAppButtons(appUrl, true) ?? { inline_keyboard: [] } }),
        }).catch(() => undefined);
      }
      if (!await finishUpdate("processed")) return NextResponse.json({ error: "storage_unavailable" }, { status: 503 });
      return NextResponse.json({ accepted: true, stop: outcome, acknowledgement: acknowledged ? "sent" : "unknown" });
    }
    // «Следующий подход»: записывает подход так же, как приложение, если отдых в сообщении всё ещё текущий.
    const nextSetCallback = parseTelegramNextSetCallback(callback.data);
    if (nextSetCallback && telegramUserId && chatId === telegramUserId) {
      const sourceJob = await admin.from("notification_jobs").select("source_entity_id, source_version, user_id")
        .eq("id", nextSetCallback.jobId).eq("source_version", nextSetCallback.sourceVersion).maybeSingle();
      const link = await admin.from("telegram_links").select("user_id, confirmed_at").eq("telegram_user_id", telegramUserId).is("revoked_at", null).maybeSingle();
      if (sourceJob.error || link.error) { await finishUpdate("failed", "next set unavailable"); return NextResponse.json({ error: "storage_unavailable" }, { status: 503 }); }
      type Outcome = Parameters<typeof botNextSetOutcome>[0];
      let result: Outcome = { status: "stale" };
      const owner = sourceJob.data?.user_id;
      if (owner && link.data?.confirmed_at && link.data.user_id === owner) {
        const saved = await admin.from("tracker_state").select("payload, version").eq("user_id", owner).maybeSingle();
        if (saved.error) { await finishUpdate("failed", "tracker state unavailable"); return NextResponse.json({ error: "storage_unavailable" }, { status: 503 }); }
        const version = saved.data?.version;
        const applied = saved.data?.payload && Number.isInteger(version)
          ? applyNextSetFromTelegram(saved.data.payload as SessionTrackerState, sourceJob.data!.source_entity_id as string, nextSetCallback.sourceVersion)
          : { status: "stale" as const };
        if (applied.status === "applied") {
          // Как save_tracker_state: запись только поверх той версии, что прочитали. Изменилось — честно говорим «тренировка уже изменилась».
          const write = await admin.from("tracker_state").update({ payload: applied.state, version: (version as number) + 1, updated_at: new Date().toISOString() })
            .eq("user_id", owner).eq("version", version).select("version");
          result = write.error ? { status: "busy" } : (write.data as unknown[] | null)?.length ? applied : { status: "stale" };
        } else result = applied;
      }
      const outcome = botNextSetOutcome(result);
      const acknowledged = await answerCallbackQuery(botToken, callback.id, outcome.toast).catch(() => false);
      if (typeof messageId === "number" && typeof originalText === "string") {
        await settleReminderMessage(botToken, chatId, messageId, originalText, outcome.line, outcome.openApp ? botAppButtons(appUrl, false) ?? { inline_keyboard: [] } : { inline_keyboard: [] });
      }
      if (!await finishUpdate("processed")) return NextResponse.json({ error: "storage_unavailable" }, { status: 503 });
      return NextResponse.json({ accepted: true, nextSet: result.status, acknowledgement: acknowledged ? "sent" : "unknown" });
    }
    const habitCallback = parseTelegramHabitCallback(callback.data);
    if (habitCallback && telegramUserId && chatId === telegramUserId) {
      const accepted = await admin.rpc("accept_telegram_habit_command", { p_telegram_user_id: telegramUserId, p_command_key: `telegram-callback-${telegramUpdate.update_id}`, p_job_id: habitCallback.jobId, p_source_version: habitCallback.sourceVersion, p_action: habitCallback.action });
      if (accepted.error) { await finishUpdate("failed", "habit command unavailable"); return NextResponse.json({ error: "storage_unavailable" }, { status: 503 }); }
      const status = accepted.data?.status;
      const applied = status === "applied" || status === "duplicate";
      const acknowledged = await answerCallbackQuery(botToken, callback.id, applied ? habitCallback.action === "done" ? "Отмечено" : habitCallback.action === "later" ? "Отложено на 10 минут" : "Пропущено" : status === "limited" ? "Достигнут лимит повторов" : "Действие устарело").catch(() => false);
      if (applied && typeof messageId === "number" && typeof originalText === "string") {
        await settleReminderMessage(botToken, chatId, messageId, originalText, habitCallback.action === "done" ? "✅ Отмечено" : habitCallback.action === "later" ? "⏰ Отложено на 10 минут" : "⏭ Пропущено");
      }
      if (!await finishUpdate("processed")) return NextResponse.json({ error: "storage_unavailable" }, { status: 503 });
      return NextResponse.json({ accepted: true, callback: status, acknowledgement: acknowledged ? "sent" : "unknown" });
    }
    const parsed = parseTelegramRestCallback(callback.data);
    if (!telegramUserId || (chatId != null && chatId !== telegramUserId) || !parsed) {
      const acknowledged = await answerCallbackQuery(botToken, callback.id, "Действие устарело").catch(() => false);
      if (!await finishUpdate("processed")) return NextResponse.json({ error: "storage_unavailable" }, { status: 503 });
      return NextResponse.json({ accepted: true, updateId: telegramUpdate.update_id, callback: "invalid", acknowledgement: acknowledged ? "sent" : "unknown" }, { status: acknowledged ? 200 : 202 });
    }
    const { action, sourceEntityId, sourceVersion } = parsed;
    const { data: callbackJob, error: callbackJobError } = await admin.from("notification_jobs")
      .select("source_entity_id, source_version, user_id")
      .eq("id", sourceEntityId)
      .eq("source_version", sourceVersion)
      .maybeSingle();
    if (callbackJobError || !callbackJob || callbackJob.source_version !== sourceVersion) {
      const acknowledged = await answerCallbackQuery(botToken, callback.id, "Действие устарело").catch(() => false);
      if (!await finishUpdate("processed")) return NextResponse.json({ error: "storage_unavailable" }, { status: 503 });
      return NextResponse.json({ accepted: true, updateId: telegramUpdate.update_id, callback: "invalid", acknowledgement: acknowledged ? "sent" : "unknown" }, { status: acknowledged ? 200 : 202 });
    }
    const { data: command, error: commandError } = await admin.rpc("accept_telegram_timer_command", {
      p_telegram_user_id: telegramUserId,
      p_command_key: `telegram-callback-${telegramUpdate.update_id}`,
      p_entity_id: callbackJob.source_entity_id,
      p_payload: { source: "telegram", callbackId: callback.id, action },
      p_source_version: sourceVersion,
      p_action: action,
    });
    if (commandError) {
      await finishUpdate("failed", "timer command unavailable");
      return NextResponse.json({ error: "storage_unavailable" }, { status: 503 });
    }
    const applied = command?.status === "applied" || command?.status === "duplicate";
    const acknowledged = await answerCallbackQuery(botToken, callback.id, applied ? action === "cancel" ? "Отдых пропущен" : "Отдых продлён на 30 секунд" : "Действие устарело").catch(() => false);
    // Как у привычек: нажатая кнопка превращает сообщение в итог, повторно нажать нечего.
    const timerMessageId = callback.message?.message_id;
    const timerText = callback.message?.text;
    if (applied && chatId != null && typeof timerMessageId === "number" && typeof timerText === "string") {
      await settleReminderMessage(botToken, chatId, timerMessageId, timerText, action === "cancel" ? "⏭ Отдых пропущен" : "⏱ +30 секунд к отдыху");
    }
    if (!await finishUpdate("processed")) return NextResponse.json({ error: "storage_unavailable" }, { status: 503 });
    return NextResponse.json({ accepted: true, updateId: telegramUpdate.update_id, callback: command?.status ?? "accepted", acknowledgement: acknowledged ? "sent" : "unknown" }, { status: acknowledged ? 200 : 202 });
  }
  if (/^\/start\s+\S/.test(telegramUpdate.message?.text ?? "") && telegramUpdate.message?.chat?.id != null) {
    const message = telegramUpdate.message;
    const senderId = message.from?.id;
    if (!senderId || senderId !== message.chat?.id || senderId <= 0) {
      if (!await finishUpdate("processed")) return NextResponse.json({ error: "storage_unavailable" }, { status: 503 });
      return NextResponse.json({ accepted: true, linked: false });
    }
    // Ссылка из канала kacharium: отвечаем ссылкой на приложение с промокодом. Привязку Telegram не трогаем.
    const kachCode = parseKachStart(message.text);
    if (kachCode) {
      let delivered = false;
      if (appUrl) {
        try {
          const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
            signal: AbortSignal.timeout(8000), method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ chat_id: senderId, text: `Ритм — тренировки из тгк kacharium с таймером. Промокод ${kachCode} применится после входа: ${appUrl}/join/${kachCode}`, ...(/^https:\/\//.test(appUrl) ? { reply_markup: { inline_keyboard: [[{ text: "Открыть Ритм с промокодом", url: `${appUrl}/join/${kachCode}` }]] } } : {}) }),
          });
          const body = await response.json();
          delivered = response.ok && body.ok === true;
        } catch { /* ответ не дошёл: пользователь может нажать ссылку в канале ещё раз */ }
      }
      if (!await finishUpdate("processed")) return NextResponse.json({ error: "storage_unavailable" }, { status: 503 });
      return NextResponse.json({ accepted: true, promo: true, confirmation: delivered ? "sent" : "unknown" });
    }
    const rawToken = message.text!.slice(7).trim();
    const { data: linked, error } = await admin.rpc("confirm_telegram_link", {
      p_token_hash: hashTelegramLinkToken(rawToken), p_telegram_user_id: senderId,
    });
    if (error) {
      await finishUpdate("failed", "telegram link update unavailable");
      return NextResponse.json({ error: "storage_unavailable" }, { status: 503 });
    }
    let connected = linked === true;
    if (!connected) {
      const existing = await admin.from("telegram_links").select("confirmed_at")
        .eq("token_hash", hashTelegramLinkToken(rawToken)).eq("telegram_user_id", senderId).is("revoked_at", null).maybeSingle();
      if (existing.error) { await finishUpdate("failed", "telegram link read unavailable"); return NextResponse.json({ error: "storage_unavailable" }, { status: 503 }); }
      connected = Boolean(existing.data?.confirmed_at);
    }
    let confirmation = false;
    try {
      confirmation = await sendBotMessage(botToken, senderId, botLinkReply(connected, appUrl));
    } catch { /* The binding is durable even when the confirmation cannot be delivered. */ }
    if (!await finishUpdate("processed")) return NextResponse.json({ error: "storage_unavailable" }, { status: 503 });
    return NextResponse.json({ accepted: true, linked: connected, confirmation: confirmation ? "sent" : "unknown" });
  }
  // Команды и обычный текст в личке: раньше бот молчал на /start без ссылки, /help и любое сообщение.
  const plain = telegramUpdate.message;
  const command = parseBotCommand(plain?.text);
  if (command && plain?.from?.id && plain.from.id > 0 && plain.chat?.id === plain.from.id) {
    const senderId = plain.from.id;
    const link = await admin.from("telegram_links").select("user_id, confirmed_at").eq("telegram_user_id", senderId).is("revoked_at", null).maybeSingle();
    // База не ответила — отвечаем как неподключённому: справка полезна и так, привязку не трогаем.
    const linked = !link.error && Boolean(link.data?.confirmed_at);
    let reply = botReply(command, { appUrl, linked });
    if (command === "test" && linked) {
      // Тестовое сообщение — та же очередь, что у кнопки «Тестовое сообщение» в Профиле.
      const queued = await admin.rpc("create_telegram_diagnostic_job", telegramTestJobArgs(link.data!.user_id as string));
      if (queued.error) reply = { text: BOT_TEST_FAILED };
    }
    let replied = false;
    try { replied = await sendBotMessage(botToken, senderId, reply); } catch { /* ответ не дошёл — повторять не нужно */ }
    if (!await finishUpdate("processed")) return NextResponse.json({ error: "storage_unavailable" }, { status: 503 });
    return NextResponse.json({ accepted: true, command, reply: replied ? "sent" : "unknown" });
  }
  if (!await finishUpdate("processed")) return NextResponse.json({ error: "storage_unavailable" }, { status: 503 });
  return NextResponse.json({ accepted: true, updateId: telegramUpdate.update_id });
}
