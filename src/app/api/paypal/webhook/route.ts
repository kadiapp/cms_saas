import { NextResponse } from 'next/server';
import {
  findUserIdByPayPalSubscriptionId,
  syncUserSubscription,
} from '@/lib/supabaseAdmin';
import {
  getPayPalSubscription,
  mapPayPalStatusToLocal,
  resolvePlanTypeFromPayPalPlanId,
  verifyPayPalWebhookSignature,
} from '@/lib/paypal';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const event = await request.json();

    // Verify webhook signature when PAYPAL_WEBHOOK_ID is configured
    if (process.env.PAYPAL_WEBHOOK_ID) {
      const verified = await verifyPayPalWebhookSignature(request.headers, event);
      if (!verified) {
        console.warn('[PayPal Webhook] Invalid signature rejected');
        return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 401 });
      }
    }

    const eventType: string = event?.event_type || '';
    const resource = event?.resource || {};

    // Subscription ID can be resource.id (for BILLING.SUBSCRIPTION.*) or resource.billing_agreement_id (for PAYMENT.SALE.*)
    const subscriptionId: string | undefined =
      eventType.startsWith('BILLING.SUBSCRIPTION.')
        ? resource.id
        : resource.billing_agreement_id;

    if (!subscriptionId) {
      return NextResponse.json({ received: true, ignored: true });
    }

    // Always fetch authoritative subscription state from PayPal API
    const details = await getPayPalSubscription(subscriptionId);
    const userId =
      details.custom_id ||
      resource.custom_id ||
      (await findUserIdByPayPalSubscriptionId(subscriptionId));

    if (!userId) {
      console.warn('[PayPal Webhook] Could not match subscription to user:', subscriptionId);
      return NextResponse.json({ received: true, unmatched: true });
    }

    let localStatus = mapPayPalStatusToLocal(details.status);
    if (eventType === 'BILLING.SUBSCRIPTION.CANCELLED') localStatus = 'cancelled';
    if (eventType === 'BILLING.SUBSCRIPTION.SUSPENDED') localStatus = 'suspended';
    if (eventType === 'BILLING.SUBSCRIPTION.EXPIRED') localStatus = 'expired';
    if (eventType === 'BILLING.SUBSCRIPTION.ACTIVATED' || eventType === 'PAYMENT.SALE.COMPLETED') {
      localStatus = 'active';
    }

    const plan = resolvePlanTypeFromPayPalPlanId(details.plan_id);

    await syncUserSubscription({
      user_id: userId,
      plan: localStatus === 'expired' || localStatus === 'inactive' ? 'free' : plan,
      status: localStatus,
      paypal_subscription_id: details.id,
      paypal_plan_id: details.plan_id,
      paypal_payer_id: details.subscriber?.payer_id || null,
      payer_email: details.subscriber?.email_address || null,
      current_period_end: details.billing_info?.next_billing_time || null,
    });

    return NextResponse.json({ received: true, eventType, status: localStatus });
  } catch (error: any) {
    console.error('[PayPal Webhook] Error:', error);
    return NextResponse.json(
      { error: error.message || 'Webhook processing error' },
      { status: 500 }
    );
  }
}
