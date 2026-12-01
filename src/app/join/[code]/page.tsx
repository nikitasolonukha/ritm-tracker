"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Caption } from "@/components/ds";
import { Coach } from "@/components/mascot";
import { parsePromoCode, PENDING_PROMO_KEY } from "@/lib/entitlements";

/**
 * Вход из тгк kacharium: `/join/<код>`. Страница открыта без входа: код сохраняется на устройстве
 * и гасится сервером после регистрации или входа (`useEntitlement`). Сама страница ничего не списывает.
 */
export default function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  const [code, setCode] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    void params.then(({ code: raw }) => {
      const parsed = parsePromoCode(decodeURIComponent(raw));
      setCode(parsed);
      if (!parsed) return;
      try { window.localStorage.setItem(PENDING_PROMO_KEY, JSON.stringify({ code: parsed, ref: "kacharium", at: new Date().toISOString() })); } catch { /* приватный режим: код можно ввести вручную */ }
    });
  }, [params]);
  const next = encodeURIComponent("/onboarding");
  return <main className="shell joinPage hasScene">
    <Coach pose="point" size={200} priority />
    <Caption as="h1" size="lg" text="Ритм для *Качариума*" />
    {code === undefined ? <p className="muted">Открываю приглашение…</p>
      : code ? <p>Промокод <b className="joinCode">{code}</b> сохранён. Он применится после входа: 7 дней Pro бесплатно, без оплаты.</p>
        : <p role="alert">Ссылка без промокода или с ошибкой. Промокод можно ввести позже в разделе «Pro».</p>}
    <div className="joinActions">
      <Link className="btn btn-primary btn-lg btn-block" href={`/register?next=${next}`}>Начать</Link>
      <Link className="btn btn-secondary btn-block" href={`/login?next=${next}`}>Уже есть аккаунт</Link>
    </div>
    <p className="muted joinNote">Тренировки, привычки и серия — бесплатно. Pro открывает программы канала, рентген и сторис без вотермарки.</p>
  </main>;
}
