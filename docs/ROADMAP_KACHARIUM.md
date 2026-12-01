# Роадмап «Ритм × Качариум» — 7 этапов за один проход

Ветка: `feat/kacharium-redesign` от актуального `main`. Правило: **один этап = один коммит** (Conventional Commits, сообщение по-английски, как в истории репозитория: `feat(theme): …`). Не пушить и не открывать PR без явной команды Никиты.

## Проверка после каждого этапа (все должны пройти)
```sh
pnpm install --frozen-lockfile        # только если менялись зависимости
pnpm lint
pnpm exec tsc --noEmit
pnpm test                              # новые тест-файлы добавить в scripts.test и scripts.test:coverage в package.json
pnpm build
```
Если системный pnpm сломан: `npx --yes pnpm@9.15.0 <команда>` (см. README). E2E (`tests/e2e/*`, Playwright) — запускать `pnpm test:e2e:demo`, если окружение позволяет; если нет браузеров/Supabase — записать в отчёт, что не запускалось, и почему. SQL-тесты (`scripts/test-postgres.ps1`) требуют Docker-контейнер — запускать только если доступен, иначе отметить в отчёте.
Скриншоты 390 и 1440 ключевых экранов — в `artifacts/ui-review/kacharium/` (если есть Playwright; иначе пропустить и указать).

---

## Этап 0. Разведка (без коммита)
Прочитать: `AGENTS.md`, `README.md`, `docs/SPEC.md`, `docs/EXECUTION_PLAN.md`, все документы этого пакета. Пройтись по файлам из `KACHARIUM_DESIGN.md` и `SCREENS.md`, подтвердить пути и номера строк (могли сдвинуться). Запустить полную проверку на чистой ветке и зафиксировать исходный статус (что уже падает — не чинить молча, а отметить).
**DoD:** план по этапам с реальными путями; базовый статус проверок записан.

## Этап 1. Токены, шрифты, без оранжевого — `feat(theme): kacharium palette and display font`
- `:root` в `src/app/globals.css` — значения по таблице `KACHARIUM_DESIGN.md` §1 + блок `/* brand: kacharium */`.
- Все жёстко заданные оранжевые значения в `globals.css`, `ds.css`, `share-card.ts`, `public/icon.svg` → токены/жёлтый. PNG-иконки — перегенерировать из SVG (если нет инструмента — оставить TODO в отчёте, не ломать manifest).
- `manifest.webmanifest`: `theme_color`/`background_color` `#0E1118`; `<meta name="theme-color">` в `layout.tsx`, если есть.
- Oswald через `next/font/google` (`--font-display`), Inter остаётся.
**DoD:** `rg -i "ff6b2c|ff8f3f|ff4a2e|ff8a4d|ff8a55|255, ?107, ?44|255, ?90, ?40|255, ?138, ?61" src public` пусто; все проверки зелёные; визуально все экраны читаются (контраст ≥ 4.5:1 для текста).

## Этап 2. Базовые компоненты и карта ассетов — `feat(ds): caption, timer ring modes, stopwatch, gym scene, brand assets`
- `src/lib/brand-assets.ts` — единая карта ассетов (см. `public/brand/README.md`), функции `coachAsset(pose)`, `figureAsset(pose)`, `exerciseDemo(name)`, `sceneAsset()`; отсутствие файла → `undefined`.
- В `src/components/ds.tsx`: `Caption`, расширение `Ring` (`mode`, `glow`), `Stopwatch`, `GymScene`; новый `src/components/mascot.tsx`: `Coach`, `Figure`, `ExerciseDemo` с SVG-плейсхолдерами.
- `EmptyState` (`ui.tsx`) — пропы `figure`/`coach`.
- `src/lib/mascot-lines.ts` — реплики, детерминированный выбор по дате.
- `src/middleware.ts`: в `matcher` исключить `brand/` (как `machines/`). `public/sw.js`: `/brand/` в `isPublicAsset`, поднять `PUBLIC_CACHE` до `ritm-public-v5`.
- Тесты: `tests/brand-assets.test.ts` (поиск демо по названию, нормализация регистра/ё), `tests/mascot-lines.test.ts`.
**DoD:** компоненты рендерятся без ассетов (плейсхолдеры), нет layout shift (фиксированные размеры), `prefers-reduced-motion` учтён, тесты зелёные.

## Этап 3. Плеер: работа, отсчёт, запись, отдых — `feat(workout): kacharium player`
По `SCREENS.md` §2–§5 в `src/app/workout/[sessionId]/page.tsx` и `.wk*` в `ds.css`.
- Логику сохранения, команды таймера, `useRestAlert`, `useWakeLock` не менять; меняется разметка/стили.
- Отдых: кольцо `mode="rest"`, `Stopwatch`, «−10 с / +10 с / ПРОПУСТИТЬ ОТДЫХ» через `createRestTimerCommand`.
- Рекорд: `Coach pose="record"` 1,5 с.
- Отсчёт 3-2-1 — только визуально, не пишет в состояние.
- `AppNav`: при активном отдыхе — `Stopwatch` вместо `Clock`.
**DoD:** `tests/workout-flow.test.ts`, `tests/workout-session.test.ts` зелёные; e2e `workout-demo.spec.ts` проходит или причина указана; кнопки ≥ 48 px; таймер считается от `dueAt` (без дрейфа после блокировки экрана — существующий механизм не сломан).

## Этап 4. Демо упражнений — `feat(workout): exercise demo slots`
- `exerciseDemo(name)` в `brand-assets.ts` по словарю ключей (12 упражнений из `public/brand/README.md`), видео `muted playsInline loop`, постер; ленивая загрузка (`IntersectionObserver` или `preload="none"`).
- Приоритет в плеере: демо → поза `Figure` по ключу → `ExercisePhoto` → ничего.
**DoD:** без файлов ничего не ломается и нет сетевых 404 в консоли (проверка существования — через карту, а не через запрос); тест на сопоставление названий.

## Этап 5. «Рентген» — `feat(progress): xray muscle load`
- `src/lib/xray.ts` по `KACHARIUM_DESIGN.md` §7, `tests/xray.test.ts`: пусто; одна неделя; рост > 130%; среднее 0 → без флага; неподтверждённые подходы не считаются; `per-hand` учитывается так же, как в `calculateWorkoutTotals`.
- `<XRay>` (SVG) в `src/components/xray.tsx`; блоки в `/progress`, итоге тренировки, `/exercises/[key]`.
**DoD:** тесты зелёные, формулировки только из разрешённого списка, SVG масштабируется (viewBox), доступен скринридеру (`<title>`, текстовый список групп рядом).

## Этап 6. Серии, вехи, сторис — `feat(streaks): milestones, freeze, story cards`
- `STREAK_MILESTONES = [3, 7, 14, 30, 60, 100]` и `nextMilestone` в `src/lib/streaks.ts` вместо литерала в `today/page.tsx`.
- Карточка серии на `/today` с `Coach`, неделя кружками, модалка вехи (один раз на веху).
- Заморозка серии: поле `streakFreezes?: string[]` (даты) в состоянии; `habitStreaks` считает замороженный день как не обрывающий серию; максимум 1 в ISO-неделю; доступна только при `can(ent, "streak_freeze")`. Обновить тип, `payload-validation.ts`, `backup.ts`, тесты восстановления и `tests/streaks.test.ts`.
- `share-card.ts`: перекраска + `SHARE_STORY_SIZE` 1080×1920 + вариант вехи; вотермарка для Free.
**DoD:** тесты серий и бэкапа зелёные, старые бэкапы без новых полей читаются, карточки рисуются офлайн, длинные названия обрезаются многоточием (существующий `fit`).

## Этап 7. Воронка и подписка за флагом — `feat(billing): promo funnel, entitlements, paywall (flagged)`
По `docs/product/SUBSCRIPTION_FUNNEL.md`:
- Миграция `promo_codes` + `subscriptions` + `redeem_promo_code`, pgTAP-тест.
- `src/lib/entitlements.ts` + тесты; `GET /api/entitlement`, `POST /api/promo/redeem`, заглушка `POST /api/billing/webhook` (501 при флаге 0).
- `/join/[code]` (публичный в middleware), `/?ref=…&promo=…`, онбординг `/onboarding`, пейволл-лист и `/pro`.
- Бот: ветка `/start kach_<КОД>` + `parseKachStart` + тест.
- Лимит Free (3 завершённые тренировки в неделю) — проверка перед стартом в `use-start-workout.tsx`, без блокировки активной сессии.
- `.env.example`: `RITM_BILLING=0`, `BILLING_PROVIDER=stub`, пустые серверные ключи.
- Заглушка `/legal/offer`.
**DoD:** без ключей приложение работает (free/trial), промокод гасится один раз и не превышает лимит мест, RLS-тест проходит (или отмечено, что Docker недоступен), в клиентском бандле нет серверных переменных (`rg "BILLING_SECRET|SERVICE_ROLE" .next/static` пусто после build).

## Финал
- Полная проверка ещё раз на последнем коммите.
- Отчёт по формату из `PROMPT.md`.
