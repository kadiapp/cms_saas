import { NextResponse } from 'next/server';
import {
  getAuthenticatedUser,
  getSupabaseAdmin,
  getUserSubscription,
  syncUserSubscription,
} from '@/lib/supabaseAdmin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/team/seats
 * Allows a Clinic Team Plan owner (team_monthly / team_annual) to assign up to 4 colleague emails (5 total seats).
 * Immediately grants active Pro access to matching Supabase users.
 */
export async function POST(request: Request) {
  try {
    const owner = await getAuthenticatedUser(request);
    if (!owner) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const ownerSub = await getUserSubscription(owner.id);
    const isTeamOwner =
      (ownerSub.plan === 'team_annual' || ownerSub.plan === 'team_monthly') &&
      ownerSub.status === 'active';

    if (!isTeamOwner) {
      return NextResponse.json(
        { error: 'Team seat management requires an active Clinic Team Plan.' },
        { status: 403 }
      );
    }

    const body = await request.json();
    const rawEmails: string[] = Array.isArray(body?.emails) ? body.emails : [];
    const maxColleagues = Math.max(1, (ownerSub.team_seats || 5) - 1);

    const cleanedEmails = Array.from(
      new Set(
        rawEmails
          .map((e) => String(e || '').trim().toLowerCase())
          .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e !== (owner.email || '').toLowerCase())
      )
    ).slice(0, maxColleagues);

    // Update owner's seat roster
    await syncUserSubscription({
      ...ownerSub,
      user_id: owner.id,
      team_member_emails: cleanedEmails,
    });

    // Activate matching registered colleague accounts immediately
    const admin = getSupabaseAdmin();
    const activated: string[] = [];
    const pending: string[] = [];

    if (cleanedEmails.length > 0) {
      const { data: list } = await admin.auth.admin.listUsers({ perPage: 200 });
      const allUsers = list?.users || [];

      for (const email of cleanedEmails) {
        const member = allUsers.find((u) => (u.email || '').toLowerCase() === email);
        if (member) {
          await syncUserSubscription({
            user_id: member.id,
            plan: ownerSub.plan,
            status: 'active',
            paypal_subscription_id: `TEAM_SEAT_${owner.id.slice(0, 8)}`,
            paypal_plan_id: ownerSub.paypal_plan_id,
            payer_email: owner.email || null,
            current_period_end: ownerSub.current_period_end,
            team_seats: 1,
            team_member_emails: [],
          });
          activated.push(email);
        } else {
          pending.push(email);
        }
      }
    }

    return NextResponse.json({
      saved: true,
      team_member_emails: cleanedEmails,
      activated,
      pending,
    });
  } catch (err: any) {
    console.error('[API /team/seats] Error:', err);
    return NextResponse.json({ error: err.message || 'Failed to update team seats' }, { status: 500 });
  }
}
