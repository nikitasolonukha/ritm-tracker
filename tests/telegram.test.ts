import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { hashTelegramLinkToken, jobReplyMarkup, parseKachStart, parseTelegramRestCallback, validateTelegramUpdate, verifyTelegramSecret } from "../src/lib/telegram.ts";

test("Telegram status reads the service table only after account verification and scopes by user", () => {
  const source = fs.readFileSync(new URL("../src/app/api/telegram/link/route.ts", import.meta.url), "utf8");
  const get = source.slice(source.indexOf("export async function GET"), source.indexOf("export async function POST"));
  assert.ok(get.includes("supabase.auth.getUser()"));
  assert.ok(get.indexOf("if (!user)") < get.indexOf('admin.from("telegram_links")'));
  assert.ok(get.includes('.eq("user_id", user.id)'));
  assert.ok(!get.includes('supabase.from("telegram_links")'));
});

test("Telegram webhook secret comparison is exact and timing-safe", () => {
  assert.equal(verifyTelegramSecret("secret", "secret"), true);
  assert.equal(verifyTelegramSecret("secret", "other"), false);
  assert.equal(verifyTelegramSecret(null, "secret"), false);
});

test("Telegram updates require a non-negative update_id", () => {
  assert.equal(validateTelegramUpdate({ update_id: 12 }), true);
  assert.equal(validateTelegramUpdate({ update_id: -1 }), false);
  assert.equal(validateTelegramUpdate({}), false);
});

test("link tokens are stored as hashes, never raw tokens", () => {
  assert.notEqual(hashTelegramLinkToken("one-time-token"), "one-time-token");
  assert.equal(hashTelegramLinkToken("one-time-token"), hashTelegramLinkToken("one-time-token"));
});

test("Telegram rest callbacks accept only bounded, versioned actions", () => {
  assert.deepEqual(parseTelegramRestCallback("rest_add30:exercise-set-1:2"), { action: "reschedule", sourceEntityId: "exercise-set-1", sourceVersion: 2 });
  assert.deepEqual(parseTelegramRestCallback("rest_add30:workout-session:set-1:2"), { action: "reschedule", sourceEntityId: "workout-session:set-1", sourceVersion: 2 });
  assert.deepEqual(parseTelegramRestCallback("rest_skip:exercise-set-1:2"), { action: "cancel", sourceEntityId: "exercise-set-1", sourceVersion: 2 });
  assert.equal(parseTelegramRestCallback("rest_add30:exercise-set-1:0"), null);
  assert.equal(parseTelegramRestCallback("rest_add30:exercise-set-1:not-a-version"), null);
});

test("Telegram delivery SQL fences stale workers and resumes failed updates", () => {
  const migration = fs.readFileSync(new URL("../supabase/migrations/20260911130000_telegram_delivery_fencing.sql", import.meta.url), "utf8");
  assert.match(migration, /lease_token uuid/);
  assert.match(migration, /lease_token = p_lease_token/);
  assert.match(migration, /claim_telegram_update/);
  assert.match(migration, /status in \('received', 'processing', 'processed', 'failed'\)/);
});

test("permanent Telegram delivery failures mark the connection instead of retrying forever", () => {
  const migration = fs.readFileSync(new URL("../supabase/migrations/20260911140000_telegram_link_delivery_status.sql", import.meta.url), "utf8");
  const worker = fs.readFileSync(new URL("../src/app/api/telegram/worker/route.ts", import.meta.url), "utf8");
  assert.match(migration, /delivery_status text not null default 'connected'/);
  assert.match(migration, /telegram_links_delivery_status_check/);
  assert.match(worker, /response\.status === 400 \|\| response\.status === 403/);
  assert.match(worker, /delivery_status: "error"/);
  assert.match(worker, /nextStatus = permanent \? "cancelled"/);
});

test("invalid Telegram callbacks keep their update durable when acknowledgement is unavailable", () => {
  const webhook = fs.readFileSync(new URL("../src/app/api/telegram/webhook/route.ts", import.meta.url), "utf8");
  assert.match(webhook, /answerCallbackQuery\(botToken, callback\.id, "Действие устарело"\)\.catch\(\(\) => false\)/);
  assert.match(webhook, /callbackJob\.source_entity_id/);
  assert.match(webhook, /finishUpdate\("processed"\)/);
});

test("Telegram worker uses the notification job id for bounded callback data", () => {
  const worker = fs.readFileSync(new URL("../src/app/api/telegram/worker/route.ts", import.meta.url), "utf8");
  // Кнопки собирает jobReplyMarkup(job, …) из src/lib/telegram.ts: id задания и версия, а не длинный source_entity_id.
  assert.match(worker, /jobReplyMarkup\(job, /);
  const job = { id: "11111111-1111-4111-8111-111111111111", source_entity_id: `workout-${"x".repeat(80)}:ex:set`, source_version: 2147483647 };
  const data = jobReplyMarkup(job, { appUrl: "", nextSet: true })!.inline_keyboard.flat().map((button) => "callback_data" in button ? button.callback_data : "");
  assert.deepEqual(data, [`rest_add30:${job.id}:${job.source_version}`, `rest_skip:${job.id}:${job.source_version}`, `rest_next:${job.id}:${job.source_version}`]);
  for (const value of data) assert.ok(Buffer.byteLength(value) <= 64, value);
});

test("Telegram timer callback version checks ignore diagnostic commands", () => {
  const migration = fs.readFileSync(new URL("../supabase/migrations/20260911150000_telegram_callback_version_scope.sql", import.meta.url), "utf8");
  assert.match(migration, /command_type like 'workout\.%'/);
});

test("kacharium start links carry a promo code and never look like a link token", () => {
  assert.equal(parseKachStart("/start kach_KACH01"), "KACH01");
  assert.equal(parseKachStart("/start  kach_ABCD "), "ABCD");
  assert.equal(parseKachStart("/start kach_kach01"), null, "codes are upper case only");
  assert.equal(parseKachStart("/start kach_AB"), null);
  assert.equal(parseKachStart("/start kach_" + "A".repeat(17)), null);
  assert.equal(parseKachStart("/start 0123456789abcdef0123456789abcdef"), null, "ordinary link tokens go to confirm_telegram_link");
  assert.equal(parseKachStart("kach_KACH01"), null);
  assert.equal(parseKachStart(undefined), null);
});

test("webhook answers kacharium starts before the link confirmation", () => {
  const source = fs.readFileSync(new URL("../src/app/api/telegram/webhook/route.ts", import.meta.url), "utf8");
  assert.ok(source.indexOf("parseKachStart(message.text)") > 0);
  assert.ok(source.indexOf("parseKachStart(message.text)") < source.indexOf("confirm_telegram_link"));
});

test("bot commands: parsing, and profile texts fit Telegram limits", async () => {
  const { BOT_COMMANDS, BOT_PROFILE, botReply, parseBotCommand } = await import("../src/lib/telegram.ts");
  assert.equal(parseBotCommand("/start"), "start");
  assert.equal(parseBotCommand("/status@solonflowai_treker_bot"), "status");
  assert.equal(parseBotCommand("/start abc"), null, "a link payload has its own path");
  assert.equal(parseBotCommand("привет"), "text");
  assert.equal(parseBotCommand("/STOP"), "text");
  assert.equal(parseBotCommand(""), null);
  assert.equal(parseBotCommand(undefined), null);
  assert.ok(BOT_PROFILE.name.length <= 64);
  assert.ok(BOT_PROFILE.shortDescription.length <= 120);
  assert.ok(BOT_PROFILE.description.length <= 512);
  for (const item of BOT_COMMANDS) { assert.match(item.command, /^[a-z0-9_]{1,32}$/); assert.ok(item.description.length >= 1 && item.description.length <= 256); }
  for (const command of ["start", "help", "app", "status", "text"] as const) for (const linked of [true, false]) assert.ok(botReply(command, { appUrl: "https://ritm.test", linked }).text.length <= 4096);
});
