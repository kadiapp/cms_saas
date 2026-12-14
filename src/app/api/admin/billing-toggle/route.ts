import { NextResponse } from 'next/server';
import { getAuthenticatedUser, getSupabaseAdmin } from '@/lib/supabaseAdmin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ADMIN_EMAIL = 'tayebcherifabdelkadermiloud@gmail.com';

export async function getPaywallEnabled(): Promise<boolean> {
  try {
    const admin = getSupabaseAdmin();
    const { data, error } = await admin
      .from('activity_log')
      .select('details')
      .eq('action', 'system_config_paywall')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !data?.details) {
      // Default to OFF (all free) until admin activates paid plans
      return false;
    }
    return Boolean((data.details as any).paywall_enabled);
  } catch {
    return false;
  }
}

export async function GET() {
  const paywallEnabled = await getPaywallEnabled();
  return NextResponse.json({ paywallEnabled });
}

export async function POST(request: Request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user || (user.email || '').toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
      return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
    }

    const body = await request.json();
    const enabled = Boolean(body?.enabled);

    const admin = getSupabaseAdmin();
    const { error } = await admin.from('activity_log').insert([
      {
        user_id: user.id,
        action: 'system_config_paywall',
        details: { paywall_enabled: enabled },
      },
    ]);

    if (error) throw error;

    return NextResponse.json({ paywallEnabled: enabled });
  } catch (err: any) {
    console.error('[API /admin/billing-toggle] Error:', err);
    return NextResponse.json(
      { error: err.message || 'Failed to update paywall setting' },
      { status: 500 }
    );
  }
}
