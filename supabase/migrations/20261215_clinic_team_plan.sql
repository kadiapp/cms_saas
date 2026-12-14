-- Expand user_subscriptions to support Clinic Team Plans ($79/mo & $690/yr, up to 5 seats)
-- Run in Supabase Dashboard -> SQL Editor

alter table public.user_subscriptions
  drop constraint if exists user_subscriptions_plan_check;

alter table public.user_subscriptions
  add constraint user_subscriptions_plan_check
  check (plan in ('free', 'pro_monthly', 'pro_annual', 'team_monthly', 'team_annual'));

alter table public.user_subscriptions
  add column if not exists team_seats integer not null default 1,
  add column if not exists team_member_emails text[] not null default '{}';
