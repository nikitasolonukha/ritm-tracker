"use client";

import { RefreshCw } from "lucide-react";
import { useEffect } from "react";
import { AppNav } from "@/components/app-nav";
import { Button } from "@/components/ds";
import { EmptyState } from "@/components/ui";

/**
 * Запасной экран без сети: сервис-воркер отдаёт его, когда нужной страницы нет в кеше.
 * Нижняя навигация ведёт на сохранённые экраны, «Повторить» перезагружает исходный адрес.
 */
export default function OfflinePage() {
  // Сеть вернулась — повторяем загрузку сами, как кнопка «Повторить».
  useEffect(() => {
    const retry = () => window.location.reload();
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, []);
  return <main className="shell appPage offlinePage">
    <EmptyState figure="rest" title="Нет *сети*" action={<Button variant="primary" size="lg" block icon={RefreshCw} onClick={() => window.location.reload()}>Повторить</Button>}>
      Этот экран ещё не сохранён на устройстве. Записи на месте: откройте «Сегодня», «Тренировки», «Прогресс» или «Профиль» — они работают без сети.
    </EmptyState>
    <AppNav active="" />
  </main>;
}
