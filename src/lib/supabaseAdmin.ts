import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';

export type PlanType = 'free' | 'pro_monthly' | 'pro_annual' | 'team_monthly' | 'team_annual';

export interface SubscriptionRecord {
  user_id: string;
  plan: PlanType;
  status: 'active' | 'cancelled' | 'suspended' | 'expired' | 'inactive';
  paypal_subscription_id?: string | null;
  paypal_plan_id?: string | null;
  paypal_payer_id?: string | null;
  payer_email?: string | null;
  current_period_end?: string | null;
  team_seats?: number;
  team_member_emails?: string[];
  updated_at?: string;
}

let cachedAdmin: SupabaseClient | null = null;

export function getSupabaseAdmin(): SupabaseClient {
  if (cachedAdmin) return cachedAdmin;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY;

  if (!url || !serviceKey) {
    throw new Error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY on server');
  }

  cachedAdmin = createClient(url, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
  return cachedAdmin;
}

/**
 * Verifies the Authorization: Bearer <access_token> header and returns the authenticated Supabase User.
 */
export async function getAuthenticatedUser(request: Request): Promise<User | null> {
  const authHeader = request.headers.get('authorization') || request.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  try {
    const admin = getSupabaseAdmin();
    const { data, error } = await admin.auth.getUser(token);
    if (error || !data?.user) return null;
    return data.user;
  } catch {
    return null;
  }
}

/**
 * Persists subscription status to BOTH:
 * 1) auth.users.app_metadata.subscription (tamper-proof, instant JWT access, works even before SQL migration)
 * 2) public.user_subscriptions table (for SQL reporting & webhook lookups)
 */
export async function syncUserSubscription(record: SubscriptionRecord): Promise<void> {
  const admin = getSupabaseAdmin();
  const now = new Date().toISOString();

  const subPayload = {
    plan: record.plan,
    status: record.status,
    paypal_subscription_id: record.paypal_subscription_id ?? null,
    paypal_plan_id: record.paypal_plan_id ?? null,
    paypal_payer_id: record.paypal_payer_id ?? null,
    payer_email: record.payer_email ?? null,
    current_period_end: record.current_period_end ?? null,
    team_seats: record.team_seats ?? (record.plan.startsWith('team_') ? 5 : 1),
    team_member_emails: record.team_member_emails ?? [],
    updated_at: now,
  };

  // 1. Update tamper-proof app_metadata on auth.users
  try {
    const { data: existing } = await admin.auth.admin.getUserById(record.user_id);
    const prevMeta = existing?.user?.app_metadata || {};
    await admin.auth.admin.updateUserById(record.user_id, {
      app_metadata: {
        ...prevMeta,
        subscription: subPayload,
      },
    });
  } catch (err) {
    console.error('[SupabaseAdmin] Failed to update app_metadata:', err);
  }

  // 2. Upsert into public.user_subscriptions (gracefully ignores schema mismatch if migration pending)
  try {
    const { error } = await admin.from('user_subscriptions').upsert(
      {
        user_id: record.user_id,
        ...subPayload,
      },
      { onConflict: 'user_id' }
    );
    if (error) {
      // Fallback if 20261215_clinic_team_plan.sql migration hasn't been run yet
      console.warn('[SupabaseAdmin] user_subscriptions full upsert failed, trying base columns:', error.message);
      const fallbackPlan =
        record.plan === 'team_annual'
          ? 'pro_annual'
          : record.plan === 'team_monthly'
            ? 'pro_monthly'
            : record.plan;
      await admin.from('user_subscriptions').upsert(
        {
          user_id: record.user_id,
          plan: fallbackPlan,
          status: record.status,
          paypal_subscription_id: record.paypal_subscription_id ?? null,
          paypal_plan_id: record.paypal_plan_id ?? null,
          paypal_payer_id: record.paypal_payer_id ?? null,
          payer_email: record.payer_email ?? null,
          current_period_end: record.current_period_end ?? null,
          updated_at: now,
        },
        { onConflict: 'user_id' }
      );
    }
  } catch (err) {
    console.warn('[SupabaseAdmin] user_subscriptions upsert skipped:', err);
  }
}

/**
 * Looks up a user_id by PayPal subscription ID (checks public.user_subscriptions first, then auth.users).
 */
export async function findUserIdByPayPalSubscriptionId(paypalSubId: string): Promise<string | null> {
  const admin = getSupabaseAdmin();

  try {
    const { data } = await admin
      .from('user_subscriptions')
      .select('user_id')
      .eq('paypal_subscription_id', paypalSubId)
      .maybeSingle();
    if (data?.user_id) return data.user_id;
  } catch {
    // Table may not exist yet; fall through to auth.users scan
  }

  try {
    let page = 1;
    while (page <= 10) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
      if (error || !data?.users?.length) break;
      const found = data.users.find(
        (u) => u.app_metadata?.subscription?.paypal_subscription_id === paypalSubId
      );
      if (found) return found.id;
      if (data.users.length < 200) break;
      page++;
    }
  } catch (err) {
    console.error('[SupabaseAdmin] Fallback user lookup failed:', err);
  }

  return null;
}

/**
 * Reads a user's current subscription record.
 * Prefers auth.users.app_metadata.subscription (always up-to-date with team_annual/team_seats),
 * falling back to public.user_subscriptions.
 */
export async function getUserSubscription(userId: string): Promise<SubscriptionRecord> {
  const admin = getSupabaseAdmin();

  try {
    const { data } = await admin.auth.admin.getUserById(userId);
    const metaSub = data?.user?.app_metadata?.subscription;
    if (metaSub && metaSub.plan && metaSub.plan !== 'free') {
      return {
        user_id: userId,
        plan: metaSub.plan as PlanType,
        status: metaSub.status || 'inactive',
        paypal_subscription_id: metaSub.paypal_subscription_id || null,
        paypal_plan_id: metaSub.paypal_plan_id || null,
        paypal_payer_id: metaSub.paypal_payer_id || null,
        payer_email: metaSub.payer_email || null,
        current_period_end: metaSub.current_period_end || null,
        team_seats: metaSub.team_seats ?? (String(metaSub.plan).startsWith('team_') ? 5 : 1),
        team_member_emails: metaSub.team_member_emails ?? [],
        updated_at: metaSub.updated_at,
      };
    }
  } catch (err) {
    console.error('[SupabaseAdmin] getUserSubscription app_metadata error:', err);
  }

  try {
    const { data } = await admin
      .from('user_subscriptions')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();
    if (data) return data as SubscriptionRecord;
  } catch {
    // Ignore if table unavailable
  }

  return {
    user_id: userId,
    plan: 'free',
    status: 'inactive',
    team_seats: 1,
    team_member_emails: [],
  };
}
