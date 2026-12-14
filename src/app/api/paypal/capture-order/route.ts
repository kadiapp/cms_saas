import { NextResponse } from 'next/server';
import { getAuthenticatedUser, syncUserSubscription } from '@/lib/supabaseAdmin';
import { capturePayPalOrder } from '@/lib/paypal';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const orderId = typeof body?.orderId === 'string' ? body.orderId.trim() : '';
    if (!orderId) {
      return NextResponse.json({ error: 'Missing orderId' }, { status: 400 });
    }

    const captured = await capturePayPalOrder(orderId);
    if (captured?.status !== 'COMPLETED') {
      return NextResponse.json(
        { error: `Payment not completed (status: ${captured?.status || 'UNKNOWN'})` },
        { status: 400 }
      );
    }

    const unit = captured.purchase_units?.[0];
    const capture = unit?.payments?.captures?.[0];
    const customId: string = capture?.custom_id || unit?.custom_id || '';
    const [orderUserId, cycleHint] = customId.split('|');

    if (orderUserId && orderUserId !== user.id) {
      return NextResponse.json({ error: 'Order does not match authenticated user' }, { status: 403 });
    }

    const paidAmount = parseFloat(capture?.amount?.value || unit?.amount?.value || '0');
    let plan: 'pro_monthly' | 'pro_annual' | 'team_monthly' | 'team_annual' = 'pro_monthly';
    let durationDays = 30;
    let teamSeats = 1;
    let planTag = 'ONE_TIME_MONTHLY_29';

    if (cycleHint === 'team_annual' || paidAmount >= 600) {
      plan = 'team_annual';
      durationDays = 365;
      teamSeats = 5;
      planTag = 'ONE_TIME_TEAM_ANNUAL_690';
    } else if (cycleHint === 'annual' || paidAmount >= 200) {
      plan = 'pro_annual';
      durationDays = 365;
      teamSeats = 1;
      planTag = 'ONE_TIME_ANNUAL_240';
    } else if (cycleHint === 'team_monthly' || paidAmount >= 70) {
      plan = 'team_monthly';
      durationDays = 30;
      teamSeats = 5;
      planTag = 'ONE_TIME_TEAM_MONTHLY_79';
    }

    const periodEnd = new Date(Date.now() + durationDays * 86400 * 1000).toISOString();

    const record = {
      user_id: user.id,
      plan,
      status: 'active' as const,
      paypal_subscription_id: `ORDER_${captured.id}`,
      paypal_plan_id: planTag,
      paypal_payer_id: captured.payer?.payer_id || null,
      payer_email: captured.payer?.email_address || user.email || null,
      current_period_end: periodEnd,
      team_seats: teamSeats,
      team_member_emails: [],
    };

    await syncUserSubscription(record);

    return NextResponse.json({
      active: true,
      subscription: record,
    });
  } catch (error: any) {
    console.error('[API /paypal/capture-order] Error:', error);
    return NextResponse.json(
      { error: error.message || 'Failed to capture PayPal payment' },
      { status: 500 }
    );
  }
}
