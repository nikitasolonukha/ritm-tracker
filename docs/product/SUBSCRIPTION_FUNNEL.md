# Подписка и воронка «Ритм × Качариум»

Статус: продукт и схема данных. Реальные платежи НЕ подключаются в этом проходе: всё за флагом `RITM_BILLING` (по умолчанию `0`), провайдер — заглушка. Цены и условия помечены «к подтверждению Никитой».

## 1. Воронка
```
Рилс в Instagram  →  тгк и чат kacharium (программы + чат)  →  пост/закреп с кнопкой
   →  t.me/<бот Ритма>?start=kach_<КОД>  →  бот отвечает кнопкой «Открыть Ритм»
   →  https://<app>/join/<КОД>  →  регистрация / вход  →  онбординг  →  7 дней Pro
   →  оплата (когда включена) или Free с лимитами  →  сторис и итоги в чат  →  новые люди в канале
```
Ритм уже имеет Telegram-бота: webhook `src/app/api/telegram/webhook/route.ts`, привязка через `/start <token>` и RPC `confirm_telegram_link`, worker уведомлений, недельный дайджест (`src/lib/weekly-digest.ts`). Воронка встраивается в этого же бота — второго бота не делать.

### 1.1 `/start kach_<КОД>` в боте
В обработчике `/start ` (сейчас строка ~120 webhook) **до** вызова `confirm_telegram_link`:
- если `rawToken` совпадает с `^kach_[A-Z0-9]{4,16}$` — это промо, а не токен привязки;
- ответить `sendMessage` с текстом «Ритм — программы из тгк kacharium с таймером и прогрессом. Твой код: <КОД>» и `reply_markup.inline_keyboard = [[{ text: "Открыть Ритм", url: "${NEXT_PUBLIC_APP_URL}/join/<КОД>" }]]`;
- не трогать `telegram_links`; завершить update через существующий `finishUpdate("processed")`;
- код в боте не проверяется (проверка — при погашении в приложении), но формат валидируется;
- юнит-тест на парсер `parseKachStart(text)` в `src/lib/telegram.ts` + `tests/telegram.test.ts`.
Существующее поведение привязки (личный чат, `senderId === chat.id`) не меняется.

### 1.2 `/join/<КОД>` и `/?ref=kacharium&promo=<КОД>`
См. `docs/design/SCREENS.md` §11. Промокод хранится в localStorage до входа, затем погашается сервером один раз.

## 2. Планы (к подтверждению)
| План | Цена | Условия |
|---|---|---|
| Free | 0 ₽ | Привычки без лимита; до 3 завершённых тренировок в неделю; базовая статистика |
| Pro, месяц | 349 ₽ | 7 дней бесплатно один раз на аккаунт |
| Pro, год | 2 490 ₽ | ≈ 40% выгоды к месяцу |
| Основатель | 1 490 ₽ за первый год | Только по промокоду когорты из чата kacharium, лимит мест |

Pro даёт: безлимит тренировок, программы из тгк, демо упражнений, «Рентген», заморозку серии (1 в неделю), сторис без вотермарки.
Лимит Free никогда не блокирует запись уже начатой тренировки и не удаляет данные: при упоре — пейволл перед стартом 4-й тренировки недели.

## 3. Промокоды по потокам
- Один код на поток (когорту) чата: `KACH01`, `KACH02`… с лимитом мест и сроком.
- Типы: `founder` (цена Основателя), `trial` (N дней Pro), `discount` (процент).
- Код публикуется только в чате; проверку членства в чате ботом (`getChatMember`, бот — админ чата) отложить на потом.
- Погашение: один код на аккаунт для типа `founder`; атомарно увеличивает `used` и не превышает `max_uses`.
- Реферал (позже): друг — 14 дней Pro, пригласивший — месяц после первой оплаты друга.

## 4. Модель доступа (entitlements)
`src/lib/entitlements.ts` (чистые функции + тесты `tests/entitlements.test.ts`):
```ts
type Plan = "free" | "trial" | "pro";
type Entitlement = { plan: Plan; until?: string; source?: "trial" | "promo" | "paid"; founder?: boolean };
entitlement(sub: SubscriptionRow | null, now: Date): Entitlement
can(ent: Entitlement, feature: "unlimited_workouts" | "brand_programs" | "demos" | "xray" | "streak_freeze" | "story_no_watermark"): boolean
workoutsLeftThisWeek(ent, finishedThisWeek: number): number | null // null = без лимита
```
- Источник на клиенте — кешированный ответ `/api/entitlement` (в состоянии трекера НЕ хранить, чтобы офлайн-редактирование JSON не давало Pro). Офлайн: последний полученный ответ, срок кеша 7 дней.
- При `RITM_BILLING=0` и отсутствии Supabase (демо-режим) — `plan: "pro"` для локальной разработки только при `RITM_DEMO_MODE=1`, иначе `free`/`trial` по данным сервера.

## 5. Supabase: новая миграция
Новый файл `supabase/migrations/2026120XXXXXXX_kacharium_subscriptions.sql` (старые не менять). Стиль как в `20260930161045_multi_account_product.sql`: RLS, `revoke all … from public, anon, authenticated`, функции `security definer set search_path = pg_catalog, public`.

```sql
create table public.promo_codes (
  code text primary key check (code ~ '^[A-Z0-9]{4,16}$'),
  kind text not null check (kind in ('founder','trial','discount')),
  trial_days integer not null default 7 check (trial_days between 0 and 90),
  discount_percent integer check (discount_percent between 1 and 90),
  cohort text not null,
  max_uses integer not null check (max_uses > 0),
  used integer not null default 0,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.promo_codes enable row level security;
revoke all on public.promo_codes from public, anon, authenticated;
grant all on public.promo_codes to service_role;

create table public.subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan text not null check (plan in ('free','trial','pro')),
  status text not null check (status in ('active','canceled','expired','pending')),
  founder boolean not null default false,
  source text,               -- 'kacharium' и т.п.
  promo_code text references public.promo_codes(code),
  trial_used boolean not null default false,
  current_period_end timestamptz,
  provider text,             -- 'stub' | 'yookassa' | 'cloudpayments' | 'prodamus'
  provider_id text unique,   -- идемпотентность вебхука
  updated_at timestamptz not null default now()
);
alter table public.subscriptions enable row level security;
revoke all on public.subscriptions from public, anon;
grant select on public.subscriptions to authenticated;
create policy subscriptions_own_read on public.subscriptions for select to authenticated
  using (user_id = (select auth.uid()));
grant all on public.subscriptions to service_role;

-- Атомарное погашение промокода: один вызов = одна попытка, повтор того же кода тем же пользователем = duplicate.
create function public.redeem_promo_code(p_code text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public as $$ ... $$;
revoke all on function public.redeem_promo_code(text) from public, anon;
grant execute on function public.redeem_promo_code(text) to authenticated;
```
`redeem_promo_code`: берёт `auth.uid()`, проверяет срок и `used < max_uses` с `for update`, при `founder` — `founder = true`, при первом триале — `plan='trial'`, `current_period_end = now() + trial_days`, `trial_used = true`; возвращает `{status: 'applied'|'duplicate'|'expired'|'exhausted'|'invalid', plan, until}`.

Тесты pgTAP в `supabase/tests/kacharium_subscriptions.sql` (по образцу `ritm_rls.sql`): RLS включён, чужую подписку не видно, `max_uses` не превышается, повтор — `duplicate`.

API (Next route handlers, по образцу `src/app/api/sync/route.ts`):
- `GET /api/entitlement` — текущий доступ пользователя.
- `POST /api/promo/redeem` `{ code }` — вызывает RPC, тело ≤ 1 КБ, ограничение частоты как у регистрации.
- `POST /api/billing/webhook` — только при `RITM_BILLING=1`, проверка подписи провайдера, идемпотентность по `provider_id`; в этом проходе — заглушка, возвращающая 501 при `RITM_BILLING=0`.
- Добавить `/api/billing/webhook` в список server endpoints в `src/middleware.ts`.

## 6. Оплата за флагом
- `src/lib/billing/provider.ts`: `interface BillingProvider { createCheckout(plan, userId, promo?): Promise<{ url: string }>; verifyWebhook(req): Promise<WebhookEvent | null> }` + `StubProvider` (кидает «не подключено»).
- `.env.example`: `RITM_BILLING=0`, `BILLING_PROVIDER=stub`, пустые `BILLING_SHOP_ID=`, `BILLING_SECRET=` с комментарием «серверные, без NEXT_PUBLIC».
- Никаких реальных ключей, URL оплаты и автосписаний. Выбор провайдера (ЮKassa / CloudPayments / Prodamus) — за Никитой.

## 7. Юридические блокеры (TODO, не реализуются Claude, кроме заглушек)
- [ ] Публичная оферта и условия подписки (автопродление, отмена, возврат) — заглушка `/legal/offer` с текстом «Документ готовится».
- [ ] Политика обработки персональных данных по 152-ФЗ, согласие при регистрации (чекбокс можно добавить, текст — от юриста), локализация данных граждан РФ (где хостится Supabase).
- [ ] Чеки по 54-ФЗ — через провайдера оплаты (онлайн-касса), настраивается при подключении.
- [ ] Удаление аккаунта: в `docs/EXECUTION_PLAN.md` отмечено как не сделанное; минимально — кнопка «Удалить аккаунт» с подтверждением и серверный route, удаляющий данные пользователя и объекты Storage. Делать, только если укладывается в отдельный небольшой коммит, иначе оставить TODO.
- [ ] Договор с автором канала: права на Качария, Палыча, сцену зала и ролики, доля с оплат по промокодам.
