// Сквозные сценарии ВОШЕДШЕГО аккаунта без Docker: боевая сборка с локальной заглушкой Supabase Auth (только проверка
// токена), а /api/* подменяет сам тест. Нужно для офлайна и статуса синхронизации, которых в демо-режиме нет.
// Запуск: pnpm test:e2e:account [аргументы playwright]
import { spawn, spawnSync } from "node:child_process";
import http from "node:http";

const port = "3002";
const authPort = 3006;
const USER = { id: "11111111-2222-4333-8444-555555555555", email: "offline-qa@ritm.test", aud: "authenticated", role: "authenticated", app_metadata: { provider: "email" }, user_metadata: {}, created_at: "2026-01-01T00:00:00.000Z", is_anonymous: false };
const TOKEN = "qa-access-token";

// Заглушка Auth: GET /auth/v1/user по Bearer-токену, обновление токена, выход. Отвечает и браузеру (CORS).
const auth = http.createServer((request, response) => {
  const cors = { "access-control-allow-origin": request.headers.origin ?? "*", "access-control-allow-credentials": "true", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS" };
  if (request.method === "OPTIONS") { response.writeHead(204, cors); response.end(); return; }
  const json = (status, body) => { response.writeHead(status, { ...cors, "content-type": "application/json" }); response.end(JSON.stringify(body)); };
  const url = new URL(request.url, "http://127.0.0.1");
  if (url.pathname === "/auth/v1/user") {
    if (request.headers.authorization === `Bearer ${TOKEN}`) json(200, USER);
    else json(401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" });
    return;
  }
  if (url.pathname === "/auth/v1/token") {
    json(200, { access_token: TOKEN, refresh_token: "qa-refresh", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: USER });
    return;
  }
  if (url.pathname === "/auth/v1/logout") { response.writeHead(204, cors); response.end(); return; }
  json(404, { msg: "not found" });
});
await new Promise((resolve) => auth.listen(authPort, "127.0.0.1", resolve));

const env = { ...process.env, RITM_DEMO_MODE: "", NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${authPort}`, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "qa-publishable-key", RITM_ACCOUNT_E2E: "1" };
const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const shell = process.platform === "win32";
const args = process.argv.slice(2);
const noBuild = args.includes("--no-build");
// Только асинхронный запуск: синхронный остановил бы заглушку Auth в этом же процессе.
const runAsync = (command, commandArgs) => new Promise((resolve) => spawn(command, commandArgs, { env, stdio: "inherit", shell }).on("exit", (code) => resolve(code ?? 1)));

if (!noBuild) {
  const built = await runAsync(pnpm, ["build"]);
  if (built !== 0) { auth.close(); process.exit(built); }
}
const server = spawn(pnpm, ["exec", "next", "start", "-H", "127.0.0.1", "-p", port], { env, stdio: "ignore", shell });
const stop = () => { if (shell) spawnSync("taskkill", ["/pid", String(server.pid), "/t", "/f"], { stdio: "ignore" }); else server.kill(); auth.close(); };
process.on("exit", stop);
for (let attempt = 0; attempt < 60; attempt += 1) {
  try { const response = await fetch(`http://127.0.0.1:${port}/login`); if (response.ok) break; } catch { /* ещё не поднялся */ }
  await new Promise((resolve) => setTimeout(resolve, 1000));
}
const rest = args.filter((arg) => arg !== "--no-build");
const projects = rest.some((arg) => arg.startsWith("--project")) ? [] : ["--project=chromium"];
const code = await runAsync(pnpm, ["exec", "playwright", "test", "tests/e2e/offline-account.spec.ts", ...projects, "--workers=1", ...rest]);
stop();
process.exit(code);
