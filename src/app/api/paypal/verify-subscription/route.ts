import { NextResponse } from 'next/server';
import { getAuthenticatedUser, syncUserSubscription } from '@/lib/supabaseAdmin';
import {
  getPayPalSubscription,
  mapPayPalStatusToLocal,
  resolvePlanTypeFromPayPalPlanId,
} from '@/lib/paypal';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const subscriptionId = typeof body?.subscriptionId === 'string' ? body.subscriptionId.trim() : '';
    if (!subscriptionId) {
      return NextResponse.json({ error: 'Missing subscriptionId' }, { status: 400 });
    }

    // Fetch authoritative live status directly from PayPal API
    const details = await getPayPalSubscription(subscriptionId);

    // Ensure subscription belongs to this user if custom_id was set
    if (details.custom_id && details.custom_id !== user.id) {
      return NextResponse.json({ error: 'Subscription does not match authenticated user' }, { status: 403 });
    }

    const localStatus = mapPayPalStatusToLocal(details.status);
    const plan = localStatus === 'active'
      ? resolvePlanTypeFromPayPalPlanId(details.plan_id)
      : 'free';

    const record = {
      user_id: user.id,
      plan,
      status: localStatus,
      paypal_subscription_id: details.id,
      paypal_plan_id: details.plan_id,
      paypal_payer_id: details.subscriber?.payer_id || null,
      payer_email: details.subscriber?.email_address || user.email || null,
      current_period_end: details.billing_info?.next_billing_time || null,
    } as const;

    await syncUserSubscription(record);

    return NextResponse.json({
      active: localStatus === 'active',
      subscription: record,
    });
  } catch (error: any) {
    console.error('[API /paypal/verify-subscription] Error:', error);
    return NextResponse.json(
      { error: error.message || 'Failed to verify PayPal subscription' },
      { status: 500 }
    );
  }
}
