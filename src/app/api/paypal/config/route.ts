import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Returns ONLY public PayPal identifiers (Client ID & Plan IDs) needed to load the
 * client-side PayPal Smart Buttons SDK (PayPal + Debit/Credit Card inline buttons).
 * Never exposes PAYPAL_CLIENT_SECRET or PAYPAL_WEBHOOK_ID.
 */
export async function GET() {
  const clientId = (process.env.PAYPAL_CLIENT_ID || '').trim();
  const monthlyPlanId = (process.env.PAYPAL_PLAN_MONTHLY_ID || '').trim();
  const annualPlanId = (process.env.PAYPAL_PLAN_ANNUAL_ID || '').trim();

  if (!clientId || !monthlyPlanId || !annualPlanId) {
    return NextResponse.json(
      { configured: false },
      { status: 200 }
    );
  }

  return NextResponse.json(
    {
      configured: true,
      clientId,
      monthlyPlanId,
      annualPlanId,
    },
    {
      headers: {
        'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
      },
    }
  );
}
