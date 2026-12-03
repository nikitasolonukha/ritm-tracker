const PUBLIC_CACHE = "ritm-public-v15";
const META_CACHE = "ritm-pwa-meta-v1";
const ACCOUNT_CACHE_PREFIX = "ritm-account-v4-";
const ACCOUNT_MARKER = "/__ritm_active_account__";
const OFFLINE_PAGE = "/offline";
// Картинки бренда (фигуры, Качарий, фон зала) — ~400 КБ: без них офлайн-экраны остаются с битыми картинками.
const BRAND_IMAGES = [
  ...["squat", "pushup", "crunch", "rest", "skip", "empty", "cheer"].map((pose) => `/brand/figure/figure-${pose}.webp`),
  ...["flex", "point", "record", "crossed", "wave", "thumbs"].map((pose) => `/brand/coach/coach-${pose}@512.webp`),
  "/brand/scene/gym.webp", "/brand/scene/gym-wide.webp",
  ...["squat", "pushup", "plank", "crunch", "bicycle", "lunge", "glute-bridge", "pullup", "bench-press", "bent-row", "overhead-press", "burpee"].map((key) => `/brand/demos/${key}.webp`),
];
const PUBLIC_SHELL = ["/login", OFFLINE_PAGE, "/manifest.webmanifest", "/icon.svg", "/favicon.ico", ...BRAND_IMAGES];
// Основные экраны: кешируются для аккаунта сразу после входа, чтобы открываться без сети с данными из локального хранилища.
// Плеер — одна оболочка на все тренировки: id тренировки страница берёт из адреса.
const WORKOUT_SHELL = "/workout/offline-shell";
const ACCOUNT_ROUTES = ["/today", "/workouts", "/progress", "/journal", "/calendar", "/exercises", "/settings", "/pro", WORKOUT_SHELL];
const PRECACHE_EVERY_MS = 10 * 60 * 1000;
const lastPrecache = new Map();
let activeAccountId;

function accountCacheName(userId) {
  return ACCOUNT_CACHE_PREFIX + encodeURIComponent(userId);
}

function isStaticAsset(request) {
  return request.destination === "script" || request.destination === "style" || request.destination === "font" || request.destination === "image";
}

function isPrivatePage(path) {
  return ["/today", "/workouts", "/settings", "/progress", "/journal", "/journal/import", "/exercises", "/calendar", "/pro"].includes(path)
    || ["/workout/", "/workouts/templates/", "/journal/workouts/", "/exercises/"].some((prefix) => path.startsWith(prefix));
}

async function loadActiveAccount() {
  const response = await caches.match(ACCOUNT_MARKER, { cacheName: META_CACHE });
  activeAccountId = response ? await response.text() : undefined;
}

async function saveActiveAccount(userId) {
  activeAccountId = userId;
  const meta = await caches.open(META_CACHE);
  await meta.put(ACCOUNT_MARKER, new Response(userId, { headers: { "Content-Type": "text/plain" } }));
}

async function ensureActiveAccount() {
  if (activeAccountId === undefined) await loadActiveAccount();
}

async function clearActiveAccount() {
  await ensureActiveAccount();
  const oldAccount = activeAccountId;
  activeAccountId = undefined;
  await caches.delete(META_CACHE);
  if (oldAccount) await caches.delete(accountCacheName(oldAccount));
}

/** Кладёт в публичный кеш скрипты, стили и шрифты страницы, чтобы она без сети не осталась без оформления и кода. */
async function cacheAssetsOf(html) {
  const cache = await caches.open(PUBLIC_CACHE);
  // Только адреса с полным расширением файла: данные страницы в HTML идут кусками, и строка с адресом может оборваться
  // на границе куска — такие обрывки («/_next/static/css/758a9a4e402a7») давали 404.
  const urls = new Set(html.match(/\/_next\/static\/[A-Za-z0-9_\-./~%]+?\.(?:js|css|woff2?|ttf|otf|png|jpe?g|webp|avif|svg|ico)(?![A-Za-z0-9_\-.])/g) ?? []);
  const fonts = new Set();
  await Promise.all([...urls].map(async (path) => {
    try {
      if (await cache.match(path)) return;
      const response = await fetch(path);
      if (!response.ok) return;
      if (path.endsWith(".css")) (await response.clone().text()).match(/\/_next\/static\/media\/[A-Za-z0-9_\-.]+/g)?.forEach((font) => fonts.add(font));
      await cache.put(path, response);
    } catch { /* без сети докешируем в следующий раз */ }
  }));
  await Promise.all([...fonts].map(async (path) => {
    try { if (!(await cache.match(path))) { const response = await fetch(path); if (response.ok) await cache.put(path, response); } } catch { /* позже */ }
  }));
}

/** Скачивает основные экраны аккаунта и их ресурсы. Не чаще раза в 10 минут на аккаунт. */
async function precacheAccount(id) {
  if (Date.now() - (lastPrecache.get(id) ?? 0) < PRECACHE_EVERY_MS) return;
  lastPrecache.set(id, Date.now());
  const cache = await caches.open(accountCacheName(id));
  await Promise.all(ACCOUNT_ROUTES.map(async (path) => {
    try {
      const response = await fetch(path, { cache: "no-store", headers: { Accept: "text/html" } });
      if (!response.ok || response.redirected || response.headers.get("x-ritm-account-id") !== id || activeAccountId !== id) return;
      await cacheAssetsOf(await response.clone().text());
      await cache.put(new URL(path, self.location.origin).href, response);
    } catch { lastPrecache.delete(id); }
  }));
}

/** Без сети: точная страница, оболочка плеера, запасной экран /offline, в самом конце — простой текст. */
async function offlineFallback(request) {
  const url = new URL(request.url);
  const accountCache = activeAccountId ? await caches.open(accountCacheName(activeAccountId)) : undefined;
  const exact = accountCache ? await accountCache.match(request, { ignoreSearch: true }) : undefined;
  if (exact) return exact;
  if (accountCache && url.pathname.startsWith("/workout/") && !url.pathname.includes("/summary")) {
    const shell = await accountCache.match(new URL(WORKOUT_SHELL, self.location.origin).href);
    if (shell) return shell;
  }
  const publicPage = await caches.match(request, { cacheName: PUBLIC_CACHE, ignoreSearch: true });
  if (publicPage) return publicPage;
  const fallback = await caches.match(OFFLINE_PAGE, { cacheName: PUBLIC_CACHE }) ?? (accountCache ? await accountCache.match(new URL(OFFLINE_PAGE, self.location.origin).href) : undefined);
  if (fallback) return fallback;
  return offlineResponse();
}

async function offlineResponse() {
  return new Response(
    "<!doctype html><meta charset=\"utf-8\"><title>Ритм офлайн</title><main><h1>Нет связи</h1><p>Синхронизация недоступна. Откройте сохранённую страницу после восстановления сети.</p></main>",
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  );
}

self.addEventListener("install", (event) => {
  // A signed-in user is redirected away from /login: such a redirected response must not be cached for navigation.
  event.waitUntil((async () => {
    const cache = await caches.open(PUBLIC_CACHE);
    await Promise.all(PUBLIC_SHELL.map(async (path) => {
      try {
        const response = await fetch(path, { cache: "reload" });
        if (!response.ok || response.redirected) return;
        // У запасного экрана сразу кешируем его скрипты, стили и шрифты: он нужен ровно тогда, когда сети нет.
        if (path === OFFLINE_PAGE) await cacheAssetsOf(await response.clone().text());
        await cache.put(path, response);
      } catch { /* the shell is refreshed on the next online visit */ }
    }));
  })());
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    await loadActiveAccount();
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key !== PUBLIC_CACHE && key !== META_CACHE && !key.startsWith(ACCOUNT_CACHE_PREFIX)).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "set-account" && typeof event.data.userId === "string") event.waitUntil((async () => {
    const id = event.data.userId;
    await saveActiveAccount(id);
    await precacheAccount(id);
    // Capture the first authenticated shell even when login redirected there before the worker learned the account.
    if (!event.data.url) return;
    const url = new URL(event.data.url);
    if (url.origin !== self.location.origin || !isPrivatePage(url.pathname)) return;
    try {
      const response = await fetch(url.href, { cache: "no-store", headers: { Accept: "text/html" } });
      if (response.ok && !response.redirected && response.headers.get("x-ritm-account-id") === id && activeAccountId === id) await (await caches.open(accountCacheName(id))).put(url.href, response);
    } catch { /* Keep the previous offline shell and all local records. */ }
  })());
  if (event.data?.type === "clear-account") event.waitUntil(clearActiveAccount());
});

// Background Sync: связь вернулась — будим открытые вкладки, очередь лежит в их локальном хранилище.
self.addEventListener("sync", (event) => {
  if (event.tag !== "ritm-sync") return;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => clients.forEach((client) => client.postMessage({ type: "sync-now" }))));
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const isNavigation = event.request.mode === "navigate";
  const isAsset = isStaticAsset(event.request);
  const requestUrl = new URL(event.request.url);
  if (requestUrl.origin !== self.location.origin || requestUrl.pathname.startsWith("/api/")) return;
  const isPublicAsset = isAsset && (requestUrl.pathname.startsWith("/_next/static/") || requestUrl.pathname.startsWith("/machines/") || requestUrl.pathname.startsWith("/brand/") || ["/icon.svg", "/favicon.ico"].includes(requestUrl.pathname));
  if (!isNavigation && !isAsset) return;

  // Картинки бренда не меняются под одним именем: из кеша сразу, в сеть — только в первый раз.
  // Видео (destination "video") сюда не попадают: они грузятся по требованию и не кешируются целиком.
  if (isPublicAsset && requestUrl.pathname.startsWith("/brand/")) {
    event.respondWith((async () => {
      const cached = await caches.match(event.request, { cacheName: PUBLIC_CACHE });
      if (cached) return cached;
      try {
        const response = await fetch(event.request);
        if (response.ok && !response.redirected) { const copy = response.clone(); event.waitUntil(caches.open(PUBLIC_CACHE).then((cache) => cache.put(event.request, copy))); }
        return response;
      } catch { return offlineResponse(); }
    })());
    return;
  }

  event.respondWith((async () => {
    await ensureActiveAccount();
    try {
      const response = await fetch(event.request);
      if (!response.ok) return response;
      const finalPath = new URL(response.url).pathname;
      const copy = response.clone();
      if (isPublicAsset && !response.redirected) {
        event.waitUntil(caches.open(PUBLIC_CACHE).then((cache) => cache.put(event.request, copy)));
      } else if (isNavigation && finalPath === "/login") {
        event.waitUntil(caches.open(PUBLIC_CACHE).then((cache) => cache.put("/login", copy)));
      } else if (isNavigation && activeAccountId && response.headers.get("x-ritm-account-id") === activeAccountId && !response.redirected && finalPath === requestUrl.pathname && !["/login", "/register", "/update-password"].includes(finalPath)) {
        event.waitUntil(caches.open(accountCacheName(activeAccountId)).then((cache) => cache.put(event.request, copy)));
      }
      return response;
    } catch {
      if (isNavigation) return offlineFallback(event.request);
      const cached = await caches.match(event.request, { cacheName: PUBLIC_CACHE });
      return cached ?? offlineResponse();
    }
  })());
});
