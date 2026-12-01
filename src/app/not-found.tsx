import type { Metadata } from "next";
import { Caption, LinkButton } from "@/components/ds";
import { Coach } from "@/components/mascot";

export const metadata: Metadata = { title: "Страница не найдена · Ритм" };

/** 404 в стиле приложения: Качарий, заголовок Oswald и одна кнопка на главную. */
export default function NotFound() {
  return <main className="shell notFound">
    <Coach pose="crossed" size={160} />
    <p className="notFoundCode">404</p>
    <Caption as="h1" size="lg" text="Такой *страницы нет*" />
    <p className="muted">Ссылка устарела или в адресе опечатка. Тренировки и записи на месте.</p>
    <LinkButton href="/today" variant="primary" size="lg" block>На главную</LinkButton>
  </main>;
}
