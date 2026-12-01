begin;
select plan(16);

select has_table('public', 'promo_codes', 'promo codes table exists');
select has_table('public', 'subscriptions', 'subscriptions table exists');
select row_security_active('public.promo_codes');
select row_security_active('public.subscriptions');

insert into auth.users(id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-0000000000a1', 'authenticated', 'authenticated', 'a1@example.test', '', now(), '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000000a2', 'authenticated', 'authenticated', 'a2@example.test', '', now(), '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-0000000000a3', 'authenticated', 'authenticated', 'a3@example.test', '', now(), '{}', '{}', now(), now());
insert into public.promo_codes(code, kind, trial_days, cohort, max_uses) values ('KACH01', 'founder', 7, 'cohort-1', 2);
insert into public.promo_codes(code, kind, trial_days, cohort, max_uses, expires_at) values ('OLDONE', 'trial', 7, 'cohort-0', 5, now() - interval '1 day');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select is((public.redeem_promo_code('KACH01'))->>'status', 'applied', 'first redemption applies');
select is((public.redeem_promo_code('KACH01'))->>'status', 'duplicate', 'repeat by the same account is a duplicate');
select is((select plan from public.subscriptions where user_id = '00000000-0000-0000-0000-0000000000a1'), 'trial', 'trial granted');
select is((public.redeem_promo_code('OLDONE'))->>'status', 'expired', 'expired code is refused');
select is((public.redeem_promo_code('nope!'))->>'status', 'invalid', 'malformed code is invalid');
select is((public.start_trial())->>'status', 'duplicate', 'trial is once per account');
select throws_ok($$ select * from public.promo_codes $$, '42501', null, 'codes are not readable by users');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select is((select count(*)::integer from public.subscriptions), 0, 'another account does not see foreign subscriptions');
select is((public.redeem_promo_code('KACH01'))->>'status', 'applied', 'second seat applies');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}', true);
select is((public.redeem_promo_code('KACH01'))->>'status', 'exhausted', 'max_uses is never exceeded');
select is((public.start_trial())->>'status', 'applied', 'trial without a code works once');

reset role;
select is((select used from public.promo_codes where code = 'KACH01'), 2, 'used counter equals redeemed seats');

select * from finish();
rollback;
