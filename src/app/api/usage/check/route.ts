import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import {
  getAuthenticatedUser,
  getSupabaseAdmin,
  getUserSubscription,
} from '@/lib/supabaseAdmin';
import { getPaywallEnabled } from '@/app/api/admin/billing-toggle/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const LIMITS = {
  lookup: { anon: 3, free: 5 },
  pdf: { anon: 0, free: 1 },
  ai: { anon: 0, free: 1 },
} as const;

type QuotaKind = keyof typeof LIMITS;

function getTodayUtcStart(): { iso: string; dateKey: string } {
  const now = new Date();
  const dateKey = now.toISOString().slice(0, 10);
  return { iso: `${dateKey}T00:00:00.000Z`, dateKey };
}

function getClientIpHash(request: Request, dateKey: string): string {
  const forwarded = request.headers.get('x-forwarded-for');
  const realIp = request.headers.get('x-real-ip');
  const cfIp = request.headers.get('cf-connecting-ip');
  const rawIp = (forwarded ? forwarded.split(',')[0] : realIp || cfIp || 'unknown').trim();

  // Privacy-preserving daily salted hash (HIPAA-safe, no raw IP persisted)
  return crypto
    .createHash('sha256')
    .update(`${rawIp}|${dateKey}|cp_quota_v1`)
    .digest('hex')
    .slice(0, 24);
}

function isProActive(sub: { plan: string; status: string; current_period_end?: string | null }): boolean {
  if (!sub || sub.plan === 'free') return false;
  if (sub.status === 'active') {
    if (sub.current_period_end) {
      return new Date(sub.current_period_end).getTime() > Date.now();
    }
    return true;
  }
  if (sub.status === 'cancelled' && sub.current_period_end) {
    return new Date(sub.current_period_end).getTime() > Date.now();
  }
  return false;
}

async function countUsageToday(opts: {
  kind: QuotaKind;
  userId: string | null;
  ipHash: string;
  todayIso: string;
}): Promise<number> {
  const admin = getSupabaseAdmin();
  const actionName = `quota_${opts.kind}`;

  let query = admin
    .from('activity_log')
    .select('id', { count: 'exact', head: true })
    .eq('action', actionName)
    .gte('created_at', opts.todayIso);

  if (opts.userId) {
    query = query.eq('user_id', opts.userId);
  } else {
    query = query.is('user_id', null).eq('details->>ip_hash', opts.ipHash);
  }

  const { count, error } = await query;
  if (error) {
    console.error('[API /usage/check] count error:', error);
    return 0;
  }
  return count || 0;
}

/**
 * GET /api/usage/check
 * Returns current server-side daily usage counts across Incognito / Private windows.
 */
export async function GET(request: Request) {
  try {
    const paywallEnabled = await getPaywallEnabled();
    const user = await getAuthenticatedUser(request);
    const { iso: todayIso, dateKey } = getTodayUtcStart();
    const ipHash = getClientIpHash(request, dateKey);

    let isPro = false;
    let subscription: any = { plan: 'free', status: 'inactive' };
    if (user) {
      subscription = await getUserSubscription(user.id);
      isPro = isProActive(subscription);
    }

    if (!paywallEnabled || isPro) {
      return NextResponse.json({
        paywallEnabled,
        isPro,
        subscription,
        usage: { lookup: 0, pdf: 0, ai: 0 },
        limits: { lookup: 999999, pdf: 999999, ai: 999999 },
      });
    }

    const [lookupUsed, pdfUsed, aiUsed] = await Promise.all([
      countUsageToday({ kind: 'lookup', userId: user?.id || null, ipHash, todayIso }),
      countUsageToday({ kind: 'pdf', userId: user?.id || null, ipHash, todayIso }),
      countUsageToday({ kind: 'ai', userId: user?.id || null, ipHash, todayIso }),
    ]);

    const tier = user ? 'free' : 'anon';

    return NextResponse.json({
      paywallEnabled: true,
      isPro: false,
      subscription,
      usage: { lookup: lookupUsed, pdf: pdfUsed, ai: aiUsed },
      limits: {
        lookup: LIMITS.lookup[tier],
        pdf: LIMITS.pdf[tier],
        ai: LIMITS.ai[tier],
      },
    });
  } catch (err: any) {
    console.error('[API /usage/check GET] Error:', err);
    return NextResponse.json({ error: err.message || 'Quota check failed' }, { status: 500 });
  }
}

/**
 * POST /api/usage/check
 * Body: { kind: 'lookup' | 'pdf' | 'ai', consume?: boolean }
 * Server-side tamper-proof check & increment (survives Incognito / cleared localStorage).
 */
export async function POST(request: Request) {
  try {
    const paywallEnabled = await getPaywallEnabled();
    if (!paywallEnabled) {
      return NextResponse.json({
        allowed: true,
        paywallEnabled: false,
        isPro: false,
        used: 0,
        limit: 999999,
      });
    }

    const body = await request.json().catch(() => ({}));
    const kind: QuotaKind =
      body?.kind === 'pdf' || body?.kind === 'ai' ? body.kind : 'lookup';
    const consume = body?.consume !== false;

    const user = await getAuthenticatedUser(request);
    const { iso: todayIso, dateKey } = getTodayUtcStart();
    const ipHash = getClientIpHash(request, dateKey);

    if (user) {
      const sub = await getUserSubscription(user.id);
      if (isProActive(sub)) {
        return NextResponse.json({
          allowed: true,
          paywallEnabled: true,
          isPro: true,
          used: 0,
          limit: 999999,
        });
      }
    }

    const tier = user ? 'free' : 'anon';
    const limit = LIMITS[kind][tier];
    const used = await countUsageToday({
      kind,
      userId: user?.id || null,
      ipHash,
      todayIso,
    });

    if (used >= limit) {
      return NextResponse.json(
        {
          allowed: false,
          paywallEnabled: true,
          isPro: false,
          reason: user ? 'upgrade_required' : 'signup_required',
          used,
          limit,
        },
        { status: 200 }
      );
    }

    let nextUsed = used;
    if (consume) {
      const admin = getSupabaseAdmin();
      await admin.from('activity_log').insert([
        {
          user_id: user?.id || null,
          action: `quota_${kind}`,
          details: { ip_hash: ipHash, tier },
        },
      ]);
      nextUsed = used + 1;
    }

    return NextResponse.json({
      allowed: true,
      paywallEnabled: true,
      isPro: false,
      used: nextUsed,
      limit,
    });
  } catch (err: any) {
    console.error('[API /usage/check POST] Error:', err);
    return NextResponse.json({ error: err.message || 'Quota check failed' }, { status: 500 });
  }
}
