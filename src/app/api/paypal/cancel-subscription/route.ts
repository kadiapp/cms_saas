import { NextResponse } from 'next/server';
import {
  getAuthenticatedUser,
  getUserSubscription,
  syncUserSubscription,
} from '@/lib/supabaseAdmin';
import { cancelPayPalSubscription } from '@/lib/paypal';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const current = await getUserSubscription(user.id);
    if (!current.paypal_subscription_id) {
      return NextResponse.json({ error: 'No active PayPal subscription found' }, { status: 404 });
    }

    await cancelPayPalSubscription(
      current.paypal_subscription_id,
      'Cancelled by user from Workspace Settings'
    );

    const updated = {
      ...current,
      user_id: user.id,
      status: 'cancelled' as const,
    };

    await syncUserSubscription(updated);

    return NextResponse.json({
      cancelled: true,
      subscription: updated,
    });
  } catch (error: any) {
    console.error('[API /paypal/cancel-subscription] Error:', error);
    return NextResponse.json(
      { error: error.message || 'Failed to cancel PayPal subscription' },
      { status: 500 }
    );
  }
}
