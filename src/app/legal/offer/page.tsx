import Link from "next/link";

export const metadata = { title: "Оферта — Ритм" };

/** Заглушка. TODO(Никита): текст оферты, политика конфиденциальности, реквизиты — до включения RITM_BILLING=1. */
export default function OfferPage() {
  return <main className="shell appPage legalPage">
    <h1>Публичная оферта</h1>
    <p role="note"><b>Документ готовится.</b> Оплата в Ритме не подключена, автосписаний нет. Пока доступны только бесплатные функции, промокоды и пробный период.</p>
    <p className="muted">Здесь появятся условия подписки, порядок отмены и возврата, реквизиты и политика обработки данных.</p>
    <Link className="btn btn-secondary" href="/today">На главную</Link>
  </main>;
}
