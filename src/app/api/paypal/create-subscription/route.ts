import { NextResponse } from 'next/server';
import { getAuthenticatedUser } from '@/lib/supabaseAdmin';
import { createPayPalSubscription } from '@/lib/paypal';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) {
      return NextResponse.json({ error: 'Please sign in before subscribing.' }, { status: 401 });
    }

    const body = await request.json();
    const billingCycle = body?.billingCycle === 'annual' ? 'annual' : 'monthly';
    const nextPath =
      typeof body?.returnPath === 'string' && body.returnPath.startsWith('/')
        ? body.returnPath
        : '/app/coding-assistant';

    const origin =
      process.env.NEXT_PUBLIC_SITE_URL ||
      request.headers.get('origin') ||
      'https://cms1500claimbilling.com';

    const cleanOrigin = origin.replace(/\/+$/, '');
    const returnUrl = `${cleanOrigin}/pricing?paypal_return=1&plan=${billingCycle}&next=${encodeURIComponent(nextPath)}`;
    const cancelUrl = `${cleanOrigin}/pricing?paypal_cancelled=1`;

    const result = await createPayPalSubscription({
      billingCycle,
      userId: user.id,
      userEmail: user.email,
      returnUrl,
      cancelUrl,
    });

    return NextResponse.json(result);
  } catch (error: any) {
    console.error('[API /paypal/create-subscription] Error:', error);
    return NextResponse.json(
      { error: error.message || 'Could not initiate PayPal checkout.' },
      { status: 500 }
    );
  }
}
