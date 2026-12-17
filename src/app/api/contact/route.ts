import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { getAuthenticatedUser, getSupabaseAdmin } from '@/lib/supabaseAdmin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ADMIN_EMAIL = 'tayebcherifabdelkadermiloud@gmail.com';
const ALLOWED_CATEGORIES = new Set([
  'billing',
  'refund',
  'team_quote',
  'bug_data',
  'hipaa_baa',
  'general',
]);

function getIpHash(request: Request): string {
  const fwd = request.headers.get('x-forwarded-for');
  const raw = (fwd ? fwd.split(',')[0] : request.headers.get('x-real-ip') || 'unknown').trim();
  return crypto.createHash('sha256').update(`${raw}|contact_v1`).digest('hex').slice(0, 20);
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));

    // Silent honeypot check against spam bots
    if (typeof body?.website === 'string' && body.website.trim().length > 0) {
      return NextResponse.json({ ok: true, ticketId: 'CS-OK' });
    }

    const name = String(body?.name || '').trim().slice(0, 120);
    const email = String(body?.email || '').trim().toLowerCase().slice(0, 180);
    const company = String(body?.company || '').trim().slice(0, 140);
    const categoryRaw = String(body?.category || 'general').trim().toLowerCase();
    const category = ALLOWED_CATEGORIES.has(categoryRaw) ? categoryRaw : 'general';
    const subject = String(body?.subject || '').trim().slice(0, 180);
    const message = String(body?.message || '').trim().slice(0, 4000);

    if (!name || name.length < 2) {
      return NextResponse.json({ error: 'Please enter your name.' }, { status: 400 });
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Please enter a valid email address so we can reply to you.' }, { status: 400 });
    }
    if (!message || message.length < 10) {
      return NextResponse.json({ error: 'Please include at least 10 characters in your message.' }, { status: 400 });
    }

    const admin = getSupabaseAdmin();
    const ipHash = getIpHash(request);

    // Basic spam rate limit: max 5 messages per hour per IP
    const oneHourAgo = new Date(Date.now() - 3600 * 1000).toISOString();
    const { count: recentCount } = await admin
      .from('activity_log')
      .select('id', { count: 'exact', head: true })
      .eq('action', 'contact_message')
      .eq('details->>ip_hash', ipHash)
      .gte('created_at', oneHourAgo);

    if ((recentCount || 0) >= 5) {
      return NextResponse.json(
        { error: 'Too many messages sent recently. Please wait a bit or email contact@cms1500claimbilling.com directly.' },
        { status: 429 }
      );
    }

    const user = await getAuthenticatedUser(request);
    const dateStamp = new Date().toISOString().slice(2, 10).replace(/-/g, '');
    const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
    const ticketId = `CS-${dateStamp}-${rand}`;

    const details = {
      ticket_id: ticketId,
      name,
      email,
      company: company || null,
      category,
      subject: subject || `[${category}] Support Request`,
      message,
      status: 'open',
      ip_hash: ipHash,
    };

    const { error: insertErr } = await admin.from('activity_log').insert([
      {
        user_id: user?.id || null,
        action: 'contact_message',
        details,
      },
    ]);

    if (insertErr) {
      console.error('[API /contact] insert error:', insertErr);
      return NextResponse.json({ error: 'Could not save message. Please email contact@cms1500claimbilling.com.' }, { status: 500 });
    }

    // Optional instant Slack notification if webhook is configured
    const slackUrl = process.env.SLACK_WEBHOOK_URL;
    if (slackUrl) {
      fetch(slackUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: `📩 New Support Ticket *${ticketId}* (${category})\n*From:* ${name} <${email}>${company ? ` (${company})` : ''}\n*Subject:* ${details.subject}\n*Message:* ${message.slice(0, 600)}`,
        }),
      }).catch(() => {});
    }

    return NextResponse.json({
      ok: true,
      ticketId,
      message: 'Message received! We will reply to your email within 1 business day.',
    });
  } catch (err: any) {
    console.error('[API /contact POST] Error:', err);
    return NextResponse.json({ error: 'Unexpected error submitting message.' }, { status: 500 });
  }
}

export async function GET(request: Request) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user || user.email?.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
      return NextResponse.json({ error: 'Admin access required' }, { status: 403 });
    }

    const admin = getSupabaseAdmin();
    const { data, error } = await admin
      .from('activity_log')
      .select('id, created_at, user_id, details')
      .eq('action', 'contact_message')
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ messages: data || [] });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Failed to load messages' }, { status: 500 });
  }
}
