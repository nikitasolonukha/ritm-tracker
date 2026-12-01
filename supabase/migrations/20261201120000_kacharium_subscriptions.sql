-- «Ритм × Качариум»: промокоды по потокам чата, подписки, атомарное погашение и пробный период.
-- Реальные платежи не подключены: оплату пишет только вебхук провайдера за флагом RITM_BILLING (сейчас заглушка, 501).
-- Старые миграции не меняются.

create table public.promo_codes (
  code text primary key check (code ~ '^[A-Z0-9]{4,16}$'),
  kind text not null check (kind in ('founder','trial','discount')),
  trial_days integer not null default 7 check (trial_days between 0 and 90),
  discount_percent integer check (discount_percent between 1 and 90),
  cohort text not null check (length(cohort) between 1 and 64),
  max_uses integer not null check (max_uses > 0),
  used integer not null default 0 check (used >= 0),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  check (used <= max_uses),
  check (kind <> 'discount' or discount_percent is not null)
);
alter table public.promo_codes enable row level security;
revoke all on public.promo_codes from public, anon, authenticated;
grant all on public.promo_codes to service_role;

create table public.subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan text not null check (plan in ('free','trial','pro')),
  status text not null check (status in ('active','canceled','expired','pending')),
  founder boolean not null default false,
  source text check (source is null or length(source) <= 64),
  promo_code text references public.promo_codes(code),
  trial_used boolean not null default false,
  current_period_end timestamptz,
  provider text check (provider is null or provider in ('stub','yookassa','cloudpayments','prodamus')),
  provider_id text unique,
  updated_at timestamptz not null default now()
);
alter table public.subscriptions enable row level security;
revoke all on public.subscriptions from public, anon, authenticated;
grant select on public.subscriptions to authenticated;
create policy subscriptions_own_read on public.subscriptions for select to authenticated
  using (user_id = (select auth.uid()));
grant all on public.subscriptions to service_role;

-- Какие коды уже погашены аккаунтом: повтор того же кода → duplicate, без второго списания мест.
create table public.promo_redemptions (
  user_id uuid not null references auth.users(id) on delete cascade,
  code text not null references public.promo_codes(code),
  redeemed_at timestamptz not null default now(),
  primary key (user_id, code)
);
alter table public.promo_redemptions enable row level security;
revoke all on public.promo_redemptions from public, anon, authenticated;
grant all on public.promo_redemptions to service_role;

-- Ограничение частоты попыток погашения: не больше 10 в час на аккаунт (перебор кодов).
create table public.promo_attempts (
  user_id uuid not null references auth.users(id) on delete cascade,
  window_start timestamptz not null,
  attempts integer not null default 0,
  primary key (user_id, window_start)
);
alter table public.promo_attempts enable row level security;
revoke all on public.promo_attempts from public, anon, authenticated;
grant all on public.promo_attempts to service_role;

-- Один вызов = одна попытка. Ответ: {status: applied|duplicate|expired|exhausted|invalid|rate_limited, plan, until}.
create function public.redeem_promo_code(p_code text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  uid uuid := auth.uid();
  promo public.promo_codes%rowtype;
  sub public.subscriptions%rowtype;
  tries integer;
  period_end timestamptz;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  insert into public.promo_attempts(user_id, window_start, attempts) values (uid, date_trunc('hour', now()), 1)
    on conflict (user_id, window_start) do update set attempts = promo_attempts.attempts + 1
    returning attempts into tries;
  delete from public.promo_attempts where user_id = uid and window_start < now() - interval '2 hours';
  if tries > 10 then return jsonb_build_object('status', 'rate_limited'); end if;
  if p_code is null or p_code !~ '^[A-Z0-9]{4,16}$' then return jsonb_build_object('status', 'invalid'); end if;

  select * into promo from public.promo_codes where code = p_code for update;
  if not found then return jsonb_build_object('status', 'invalid'); end if;
  select * into sub from public.subscriptions where user_id = uid for update;

  if exists (select 1 from public.promo_redemptions where user_id = uid and code = p_code) then
    return jsonb_build_object('status', 'duplicate', 'plan', coalesce(sub.plan, 'free'), 'until', sub.current_period_end);
  end if;
  if promo.expires_at is not null and promo.expires_at <= now() then return jsonb_build_object('status', 'expired'); end if;
  if promo.used >= promo.max_uses then return jsonb_build_object('status', 'exhausted'); end if;
  -- Основатель — один раз на аккаунт, какой бы код когорты ни вводили.
  if promo.kind = 'founder' and coalesce(sub.founder, false) then
    return jsonb_build_object('status', 'duplicate', 'plan', coalesce(sub.plan, 'free'), 'until', sub.current_period_end);
  end if;

  update public.promo_codes set used = used + 1 where code = p_code;
  insert into public.promo_redemptions(user_id, code) values (uid, p_code);

  -- Пробный период выдаётся один раз на аккаунт и не сокращает уже оплаченный Pro.
  if not coalesce(sub.trial_used, false) and promo.trial_days > 0 and coalesce(sub.plan, 'free') <> 'pro' then
    period_end := now() + make_interval(days => promo.trial_days);
    insert into public.subscriptions(user_id, plan, status, founder, source, promo_code, trial_used, current_period_end, updated_at)
      values (uid, 'trial', 'active', promo.kind = 'founder', 'kacharium', p_code, true, period_end, now())
      on conflict (user_id) do update set plan = 'trial', status = 'active', founder = subscriptions.founder or excluded.founder,
        source = coalesce(subscriptions.source, excluded.source), promo_code = excluded.promo_code, trial_used = true,
        current_period_end = excluded.current_period_end, updated_at = now();
  else
    insert into public.subscriptions(user_id, plan, status, founder, source, promo_code, trial_used, updated_at)
      values (uid, 'free', 'active', promo.kind = 'founder', 'kacharium', p_code, coalesce(sub.trial_used, false), now())
      on conflict (user_id) do update set founder = subscriptions.founder or excluded.founder,
        promo_code = excluded.promo_code, updated_at = now();
  end if;

  select * into sub from public.subscriptions where user_id = uid;
  return jsonb_build_object('status', 'applied', 'plan', sub.plan, 'until', sub.current_period_end, 'founder', sub.founder, 'kind', promo.kind);
end; $$;
revoke all on function public.redeem_promo_code(text) from public, anon;
grant execute on function public.redeem_promo_code(text) to authenticated;

-- «7 дней бесплатно» без кода: один раз на аккаунт. Ответ: {status: applied|duplicate, plan, until}.
create function public.start_trial() returns jsonb
language plpgsql security definer set search_path = pg_catalog, public as $$
declare uid uuid := auth.uid(); sub public.subscriptions%rowtype; period_end timestamptz := now() + interval '7 days';
begin
  if uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select * into sub from public.subscriptions where user_id = uid for update;
  if coalesce(sub.trial_used, false) or coalesce(sub.plan, 'free') = 'pro' then
    return jsonb_build_object('status', 'duplicate', 'plan', coalesce(sub.plan, 'free'), 'until', sub.current_period_end);
  end if;
  insert into public.subscriptions(user_id, plan, status, trial_used, current_period_end, updated_at)
    values (uid, 'trial', 'active', true, period_end, now())
    on conflict (user_id) do update set plan = 'trial', status = 'active', trial_used = true, current_period_end = period_end, updated_at = now();
  return jsonb_build_object('status', 'applied', 'plan', 'trial', 'until', period_end);
end; $$;
revoke all on function public.start_trial() from public, anon;
grant execute on function public.start_trial() to authenticated;
