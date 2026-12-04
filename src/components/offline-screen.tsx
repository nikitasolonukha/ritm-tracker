"use client";

import { RefreshCw } from "lucide-react";
import { useEffect, useLayoutEffect } from "react";
import { AppNav } from "@/components/app-nav";
import { Button } from "@/components/ds";
import { EmptyState } from "@/components/ui";
import { setOfflineFallbackShown } from "@/lib/offline-account";

/**
 * Экран «Нет сети»: его отдаёт сервис-воркер, когда страницы нет в кеше, и его же рисуют экраны,
 * которым без сети нечего показать. Нижняя навигация ведёт на сохранённые экраны, «Повторить» перезагружает адрес.
 */
export function OfflineScreen() {
  // Экран «Нет сети» остаётся до появления сети: проверка входа без связи его не подменяет.
  useLayoutEffect(() => { setOfflineFallbackShown(true); return () => setOfflineFallbackShown(false); }, []);
  // Сеть вернулась — открываем маршрут сами, как кнопка «Повторить». Событие online могло прийти, пока вкладка была
  // в фоне, или раньше, чем заработала сеть, поэтому дополнительно проверяем по возвращению во вкладку и раз в 3 с.
  useEffect(() => {
    let stopped = false;
    let checking = false;
    const tryReturn = async () => {
      if (stopped || checking || document.visibilityState === "hidden" || !navigator.onLine) return;
      checking = true;
      try {
        // Спрашиваем тот же адрес, что и синхронизация: под галкой Offline в DevTools HEAD страницы бывает проходит,
        // а /api/sync нет — тогда перезагрузка снова упиралась бы в «нет сети». Сервер ответил хоть чем-то — сеть есть.
        await fetch("/api/sync?probe=1", { cache: "no-store", redirect: "manual" });
        if (!stopped && navigator.onLine) { stopped = true; window.location.reload(); }
      } catch { /* сети ещё нет — попробуем снова */ } finally { checking = false; }
    };
    const onVisible = () => { if (document.visibilityState === "visible") void tryReturn(); };
    const onOnline = () => void tryReturn();
    window.addEventListener("online", onOnline);
    window.addEventListener("focus", onOnline);
    window.addEventListener("pageshow", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    const poll = setInterval(() => void tryReturn(), 3000);
    return () => { stopped = true; clearInterval(poll); window.removeEventListener("online", onOnline); window.removeEventListener("focus", onOnline); window.removeEventListener("pageshow", onOnline); document.removeEventListener("visibilitychange", onVisible); };
  }, []);
  return <main className="shell appPage offlinePage">
    <EmptyState figure="rest" title="Нет *сети*" action={<Button variant="primary" size="lg" block icon={RefreshCw} onClick={() => window.location.reload()}>Повторить</Button>}>
      Этот экран ещё не сохранён на устройстве. Записи на месте: откройте «Сегодня», «Тренировки», «Прогресс» или «Профиль» — они работают без сети.
    </EmptyState>
    <AppNav active="" />
  </main>;
}
