-- ClaimPilot Pro Subscription Tracking (PayPal Subscriptions)
-- Run this in Supabase Dashboard -> SQL Editor

create table if not exists public.user_subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'pro_monthly', 'pro_annual')),
  status text not null default 'inactive' check (status in ('active', 'cancelled', 'suspended', 'expired', 'inactive')),
  paypal_subscription_id text unique,
  paypal_plan_id text,
  paypal_payer_id text,
  payer_email text,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_subscriptions_paypal_sub_id
  on public.user_subscriptions (paypal_subscription_id);

alter table public.user_subscriptions enable row level security;

-- Authenticated users can read ONLY their own subscription row
drop policy if exists "Users can read own subscription" on public.user_subscriptions;
create policy "Users can read own subscription"
  on public.user_subscriptions
  for select
  using (auth.uid() = user_id);

-- Writes are performed exclusively by server-side API routes using the service_role key
