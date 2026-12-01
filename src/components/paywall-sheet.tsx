"use client";

import Link from "next/link";
import { Check } from "lucide-react";
import { useState } from "react";
import { Button, Caption, Sheet } from "@/components/ds";
import { Coach } from "@/components/mascot";
import { useEntitlement } from "@/components/use-entitlement";
import { parsePromoCode, PLANS_OFFER, REDEEM_MESSAGES } from "@/lib/entitlements";

const PERKS = ["Все программы из ТГК kacharium", "Рентген и аналитика", "Заморозка серии и сторис без вотермарки"];

/**
 * Пейволл: Качарий, три пункта Pro, планы (цены к подтверждению), промокод и пробные 7 дней.
 * Оплата показывается только при `RITM_BILLING=1`; сейчас вместо неё «Скоро».
 */
export function PaywallPanel({ reason, onDone }: { reason?: string; onDone?: () => void }) {
  const { entitlement, billing, redeem, startTrial } = useEntitlement();
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const active = entitlement.plan !== "free";
  const applyCode = async () => {
    const parsed = parsePromoCode(code);
    if (!parsed) { setMessage("Промокод — 4–16 латинских букв и цифр."); return; }
    setBusy(true);
    const status = await redeem(parsed);
    setBusy(false);
    setMessage(status === "network" ? "Нет связи с сервером. Попробуйте позже." : REDEEM_MESSAGES[status]);
    if (status === "applied") onDone?.();
  };
  const trial = async () => {
    setBusy(true);
    const status = await startTrial();
    setBusy(false);
    setMessage(status === "applied" ? "Пробные 7 дней включены." : status === "duplicate" ? "Пробный период уже был на этом аккаунте." : "Нет связи с сервером. Попробуйте позже.");
    if (status === "applied") onDone?.();
  };
  return <div className="paywall">
    <Coach pose={reason ? "crossed" : "flex"} size={200} />
    <Caption as="h2" size="lg" text="Тренируйся *строго*" />
    {reason ? <p className="muted">{reason}</p> : null}
    {billing && active ? <p className="paywallActive" role="status"><Check size={18} />{entitlement.plan === "trial" ? "Пробный Pro" : "Pro"} активен{entitlement.until ? ` до ${new Date(entitlement.until).toLocaleDateString("ru-RU")}` : ""}.</p> : null}
    {!billing ? <p className="paywallActive paywallLead" role="status">Сейчас всё открыто бесплатно:</p> : null}
    <ul className="paywallPerks">{PERKS.map((perk) => <li key={perk}><Check size={18} />{perk}</li>)}</ul>
    {billing ? <>
      <ul className="paywallPlans" aria-label="Планы, цены к подтверждению">
        {PLANS_OFFER.filter((plan) => plan.id !== "founder" || entitlement.founder).map((plan) => <li key={plan.id}><strong>{plan.title}</strong><span>{plan.price}</span><small>{plan.note}</small></li>)}
      </ul>
      <p className="paywallLegal">Цены предварительные, к подтверждению.</p>
      <Button variant="primary" size="lg" block disabled>Оплата подключается</Button>
      {!active ? <Button variant="primary" size="lg" block disabled={busy} onClick={() => void trial()}>7 дней бесплатно</Button> : null}
    </> : <p className="paywallSoon">Подписка — <b>скоро</b>. Промокод из чата можно сохранить уже сейчас.</p>}
    <label className="fieldLabel">Промокод из чата kacharium
      <span className="paywallCode"><input name="promo-code" value={code} maxLength={16} autoCapitalize="characters" autoComplete="off" placeholder="KACH01" onChange={(event) => setCode(event.target.value)} /><Button disabled={busy || !code.trim()} onClick={() => void applyCode()}>Применить</Button></span>
    </label>
    {message ? <p className="muted" role="status">{message}</p> : null}
    <p className="paywallLegal">Без автосписаний: оплата ещё не подключена. Условия — в <Link href="/legal/offer">оферте</Link> (документ готовится).</p>
  </div>;
}

export function PaywallSheet({ open, onClose, reason }: { open: boolean; onClose: () => void; reason?: string }) {
  return <Sheet open={open} onClose={onClose} label="Ритм Pro">
    <PaywallPanel reason={reason} onDone={onClose} />
    <Button variant="ghost" block onClick={onClose}>Закрыть</Button>
  </Sheet>;
}
