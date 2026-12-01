"use client";

import { useCallback, useEffect, useState } from "react";
import { useTrackerState } from "./tracker-state";
import { effectiveEntitlement, FREE, isFinalRedeemStatus, PENDING_PROMO_KEY, readEntitlementCache, readPendingPromo, type Entitlement, type RedeemStatus } from "@/lib/entitlements";

const cacheKey = (userId: string) => `ritm:entitlement:${userId}`;
const AUTH_PAGES = ["/login", "/register", "/update-password"];

type Loaded = { entitlement: Entitlement; billing: boolean; ready: boolean };

/**
 * Доступ пользователя: ответ `/api/entitlement`, офлайн — последний ответ (до 7 дней), иначе Free.
 * Здесь же один раз гасится промокод из `/join/<код>`: при сетевой ошибке код остаётся и пробуется при следующем запуске.
 */
export function useEntitlement() {
  const { userId } = useTrackerState();
  const [value, setValue] = useState<Loaded>({ entitlement: effectiveEntitlement(FREE, false), billing: false, ready: false });

  /** Обновляет доступ; `true` — сервер подтвердил сессию (ответ 200). */
  const refresh = useCallback(async (): Promise<boolean> => {
    if (!userId) return false;
    try {
      const response = await fetch("/api/entitlement", { cache: "no-store" });
      if (!response.ok) throw new Error(String(response.status));
      const body = await response.json() as { entitlement?: Entitlement; billing?: boolean };
      const next = { entitlement: body.entitlement ?? FREE, billing: body.billing === true };
      try { window.localStorage.setItem(cacheKey(userId), JSON.stringify({ ...next, fetchedAt: new Date().toISOString() })); } catch { /* приватный режим */ }
      setValue({ entitlement: effectiveEntitlement(next.entitlement, next.billing), billing: next.billing, ready: true });
      return true;
    } catch {
      let cached = null;
      try { cached = readEntitlementCache(window.localStorage.getItem(cacheKey(userId)), new Date()); } catch { /* нет хранилища */ }
      // Без ответа сервера: если оплата не была включена (или ответа не было ни разу) — полный доступ.
      const billing = cached?.billing ?? false;
      setValue({ entitlement: effectiveEntitlement(cached?.entitlement ?? FREE, billing), billing, ready: true });
      return false;
    }
  }, [userId]);

  const redeem = useCallback(async (code: string): Promise<RedeemStatus | "network"> => {
    try {
      const response = await fetch("/api/promo/redeem", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
      const body = await response.json() as { status?: RedeemStatus | "unavailable" };
      if (!body.status || body.status === "unavailable") return "network";
      await refresh();
      return body.status;
    } catch { return "network"; }
  }, [refresh]);

  const startTrial = useCallback(async (): Promise<"applied" | "duplicate" | "network"> => {
    try {
      const response = await fetch("/api/trial", { method: "POST" });
      const body = await response.json() as { status?: "applied" | "duplicate" };
      await refresh();
      return body.status ?? "network";
    } catch { return "network"; }
  }, [refresh]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void (async () => {
      const authed = await refresh();
      // Гасим только при подтверждённой сессии, с сохранённым кодом и не на страницах входа.
      if (cancelled || userId === "demo" || !authed || AUTH_PAGES.includes(window.location.pathname)) return;
      let pending = null;
      try { pending = readPendingPromo(window.localStorage.getItem(PENDING_PROMO_KEY)); } catch { /* нет хранилища */ }
      if (!pending) return;
      const status = await redeem(pending.code);
      if (isFinalRedeemStatus(status)) { try { window.localStorage.removeItem(PENDING_PROMO_KEY); } catch { /* ignore */ } }
    })();
    return () => { cancelled = true; };
  }, [userId, refresh, redeem]);

  return { ...value, refresh, redeem, startTrial };
}
