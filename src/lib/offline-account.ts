import { isAuthServiceUnavailable } from "./auth.ts";

/** Последний аккаунт, вошедший на этом устройстве: без сети по нему открываются локальные данные. Стирается при выходе. */
export const LAST_ACCOUNT_KEY = "ritm-last-account";

type AuthAnswer = { user?: { id?: string } | null; error?: unknown };

/** Сетевой сбой проверки входа (нет связи, таймаут, 5xx), а не «сессии нет». */
export function isNetworkAuthError(error: unknown): boolean {
  if (!error) return false;
  const probe = error as { status?: number; code?: string; name?: string; message?: unknown };
  if (isAuthServiceUnavailable(probe)) return true;
  if (probe.name === "AbortError" || probe.name === "TimeoutError") return true;
  return /failed to fetch|load failed|networkerror|network request failed|fetch failed/i.test(typeof probe.message === "string" ? probe.message : "");
}

/**
 * Какой аккаунт открыть. С сетью — тот, что подтвердил сервер. Без сети или при сбое связи — локальная сессия
 * (persist), а если её токен нельзя обновить без сети — последний аккаунт этого устройства. Настоящий выход (сервер
 * ответил «сессии нет») возвращает undefined: тогда экран входа ожидаем.
 */
export async function resolveAccountId(options: {
  online: boolean;
  getUser: () => Promise<AuthAnswer>;
  getSession: () => Promise<AuthAnswer>;
  lastAccount: () => string | undefined;
  /** Сколько ждать ответа. Без сети Supabase повторяет обновление истёкшего токена десятки секунд. */
  sessionTimeoutMs?: number;
  userTimeoutMs?: number;
}): Promise<{ id?: string; verified: boolean }> {
  const local = async () => {
    try { const { user } = await withTimeout(options.getSession(), options.sessionTimeoutMs ?? 1500); if (user?.id) return { id: user.id, verified: false }; } catch { /* без сети токен не обновить */ }
    return { id: options.lastAccount(), verified: false };
  };
  if (!options.online) return local();
  let answer: AuthAnswer;
  try { answer = await withTimeout(options.getUser(), options.userTimeoutMs ?? 8000); } catch { return local(); }
  if (answer.user?.id) return { id: answer.user.id, verified: true };
  if (isNetworkAuthError(answer.error)) return local();
  return { id: undefined, verified: true };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error("timeout"), { name: "TimeoutError" })), ms);
    promise.then((value) => { clearTimeout(timer); resolve(value); }, (error) => { clearTimeout(timer); reject(error); });
  });
}

export function readLastAccount(): string | undefined {
  try { return window.localStorage.getItem(LAST_ACCOUNT_KEY) ?? undefined; } catch { return undefined; }
}

export function writeLastAccount(id: string | undefined) {
  try { if (id) window.localStorage.setItem(LAST_ACCOUNT_KEY, id); else window.localStorage.removeItem(LAST_ACCOUNT_KEY); } catch { /* приватный режим */ }
}

/** Запасной экран «Нет сети» на странице: экран ошибки входа его не подменяет. */
let offlineFallbackShown = false;
export function setOfflineFallbackShown(shown: boolean) { offlineFallbackShown = shown; }
export function isOfflineFallbackShown() { return offlineFallbackShown; }
