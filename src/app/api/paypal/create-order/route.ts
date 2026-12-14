import { NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/supabaseAdmin';
import { createPayPalOrder } from '@/lib/paypal';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) {
      return NextResponse.json({ error: 'Please sign in before paying.' }, { status: 401 });
    }

    const body = await request.json();
    const billingCycle = body?.billingCycle === 'annual' ? 'annual' : 'monthly';

    const order = await createPayPalOrder({
      billingCycle,
      userId: user.id,
    });

    return NextResponse.json({ id: order.id });
  } catch (error: any) {
    console.error('[API /paypal/create-order] Error:', error);
    return NextResponse.json(
      { error: error.message || 'Failed to create PayPal order' },
      { status: 500 }
    );
  }
}
