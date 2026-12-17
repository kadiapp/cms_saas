"use client";

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import * as Icon from 'react-feather';
import TopNav from '@/components/TopNav';
import PayPalSubscribeButtons from '@/components/PayPalSubscribeButtons';
import { supabase } from '@/api/supabase';
import { useSubscription } from '@/hooks/useSubscription';
import { trackEvent } from '@/utils/analytics';

function PricingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, subscription, hasActivePaidPlan: isPro, refresh } = useSubscription();

  const [billingCycle, setBillingCycle] = useState<'annual' | 'monthly'>('annual');
  const [verifying, setVerifying] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{ type: 'success' | 'info' | 'error'; text: string } | null>(null);

  const nextPath = searchParams.get('next') || '/app/coding-assistant';

  // Handle return from PayPal Checkout (?paypal_return=1&subscription_id=I-...)
  useEffect(() => {
    const isReturn = searchParams.get('paypal_return') === '1';
    const isCancelled = searchParams.get('paypal_cancelled') === '1';
    const subId = searchParams.get('subscription_id') || searchParams.get('ba_token');

    if (isCancelled) {
      setStatusBanner({
        type: 'info',
        text: 'PayPal checkout was cancelled. No charge was made.',
      });
      return;
    }

    if (isReturn && subId) {
      const verify = async () => {
        setVerifying(true);
        try {
          const { data: { session } } = await supabase.auth.getSession();
          if (!session?.access_token) {
            setStatusBanner({
              type: 'error',
              text: 'Please sign in to finalize activating your Pro subscription.',
            });
            return;
          }

          const res = await fetch('/api/paypal/verify-subscription', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${session.access_token}`,
            },
            body: JSON.stringify({ subscriptionId: subId }),
          });

          const data = await res.json();
          if (!res.ok) {
            throw new Error(data.error || 'Could not verify PayPal subscription');
          }

          await supabase.auth.refreshSession();
          await refresh();

          trackEvent('purchase', {
            currency: 'USD',
            value: data.subscription?.plan === 'pro_annual' ? 240 : 29,
            payment_type: 'paypal',
            plan: data.subscription?.plan,
          });

          setStatusBanner({
            type: 'success',
            text: 'Welcome to ClaimPilot Pro! Your unlimited lookups, EDI 837P exports, and cloud features are now active.',
          });
        } catch (err: any) {
          setStatusBanner({
            type: 'error',
            text: err.message || 'Verification failed. If PayPal charged you, please refresh in 10 seconds.',
          });
        } finally {
          setVerifying(false);
        }
      };

      verify();
    }
  }, [searchParams, refresh]);

  const handleInlineSuccess = async () => {
    await refresh();
    setStatusBanner({
      type: 'success',
      text: 'Welcome to ClaimPilot Pro! Your unlimited lookups, EDI 837P exports, and cloud features are now active.',
    });
  };

  return (
    <div style={{ width: '100%', maxWidth: '1120px', margin: '0 auto', padding: '48px 20px 80px' }}>
      {/* Verification / Status Banner */}
      {(verifying || statusBanner) && (
        <div
          style={{
            marginBottom: '28px',
            padding: '16px 20px',
            borderRadius: '12px',
            border:
              statusBanner?.type === 'success'
                ? '1px solid rgba(16, 185, 129, 0.45)'
                : statusBanner?.type === 'error'
                  ? '1px solid rgba(239, 68, 68, 0.45)'
                  : '1px solid rgba(59, 130, 246, 0.4)',
            background:
              statusBanner?.type === 'success'
                ? 'rgba(16, 185, 129, 0.12)'
                : statusBanner?.type === 'error'
                  ? 'rgba(239, 68, 68, 0.12)'
                  : 'rgba(59, 130, 246, 0.12)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#f8fafc', fontSize: '0.95rem' }}>
            {verifying ? (
              <>
                <Icon.Loader size={18} />
                <span>Verifying your PayPal subscription...</span>
              </>
            ) : (
              <>
                {statusBanner?.type === 'success' ? (
                  <Icon.CheckCircle size={20} color="#10b981" />
                ) : statusBanner?.type === 'error' ? (
                  <Icon.AlertCircle size={20} color="#ef4444" />
                ) : (
                  <Icon.Info size={20} color="#60a5fa" />
                )}
                <span>{statusBanner?.text}</span>
              </>
            )}
          </div>

          {statusBanner?.type === 'success' && (
            <Link
              href={nextPath}
              style={{
                background: '#10b981',
                color: '#022c22',
                fontWeight: 700,
                padding: '8px 16px',
                borderRadius: '8px',
                textDecoration: 'none',
                fontSize: '0.88rem',
              }}
            >
              Open Coding Tools →
            </Link>
          )}
        </div>
      )}

      {/* Hero */}
      <div style={{ textAlign: 'center', maxWidth: '720px', margin: '0 auto 40px' }}>
        <div style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          padding: '5px 12px',
          borderRadius: '999px',
          background: 'rgba(59, 130, 246, 0.12)',
          border: '1px solid rgba(59, 130, 246, 0.3)',
          color: '#60a5fa',
          fontSize: '0.8rem',
          fontWeight: 700,
          marginBottom: '16px',
        }}>
          <Icon.Shield size={14} /> BUILT FOR US MEDICAL BILLERS & CLINICS
        </div>
        <h1 style={{ fontSize: 'clamp(1.9rem, 4vw, 2.75rem)', fontWeight: 800, color: '#fff', margin: '0 0 14px', lineHeight: 1.15 }}>
          Stop Claim Denials Before You Submit
        </h1>
        <p style={{ fontSize: '1.05rem', color: '#94a3b8', margin: '0 0 28px', lineHeight: 1.6 }}>
          All 580+ CMS-1500 &amp; UB-04 billing guides stay 100% free forever. Upgrade to ClaimPilot Pro when you need unlimited code lookups, Medicare LCD checks, and electronic claim exports.
        </p>

        {/* Annual vs Monthly Toggle */}
        <div style={{
          display: 'inline-flex',
          alignItems: 'center',
          background: '#0f172a',
          border: '1px solid rgba(255,255,255,0.1)',
          borderRadius: '12px',
          padding: '4px',
          gap: '4px',
        }}>
          <button
            type="button"
            onClick={() => setBillingCycle('monthly')}
            style={{
              padding: '9px 18px',
              borderRadius: '8px',
              border: 'none',
              background: billingCycle === 'monthly' ? '#1e293b' : 'transparent',
              color: billingCycle === 'monthly' ? '#fff' : '#94a3b8',
              fontWeight: 600,
              fontSize: '0.9rem',
              cursor: 'pointer',
            }}
          >
            Monthly
          </button>
          <button
            type="button"
            onClick={() => setBillingCycle('annual')}
            style={{
              padding: '9px 18px',
              borderRadius: '8px',
              border: 'none',
              background: billingCycle === 'annual' ? '#2563eb' : 'transparent',
              color: billingCycle === 'annual' ? '#fff' : '#94a3b8',
              fontWeight: 700,
              fontSize: '0.9rem',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            Annual Billing
            <span style={{
              background: '#10b981',
              color: '#022c22',
              fontSize: '0.7rem',
              fontWeight: 800,
              padding: '2px 7px',
              borderRadius: '999px',
            }}>
              SAVE UP TO 31%
            </span>
          </button>
        </div>
      </div>

      {/* Pricing Cards Grid */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
        gap: '24px',
        alignItems: 'stretch',
      }}>
        {/* Tier 1: Free Account */}
        <div style={{
          background: 'rgba(15, 23, 42, 0.85)',
          border: '1px solid rgba(255,255,255,0.1)',
          borderRadius: '16px',
          padding: '28px',
          display: 'flex',
          flexDirection: 'column',
        }}>
          <h3 style={{ fontSize: '1.15rem', fontWeight: 700, color: '#cbd5e1', margin: '0 0 6px' }}>Free Account</h3>
          <p style={{ fontSize: '0.86rem', color: '#94a3b8', margin: '0 0 18px' }}>For occasional code lookups and testing the CMS-1500 editor.</p>
          <div style={{ fontSize: '2.3rem', fontWeight: 800, color: '#fff', marginBottom: '20px' }}>
            $0 <span style={{ fontSize: '0.9rem', fontWeight: 500, color: '#64748b' }}>/ forever</span>
          </div>
          <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 24px', display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.9rem', color: '#cbd5e1', flex: 1 }}>
            <li style={{ display: 'flex', gap: '8px' }}><Icon.Check size={16} color="#3b82f6" style={{ flexShrink: 0, marginTop: 2 }} /> Unlimited reading of 580+ billing guides</li>
            <li style={{ display: 'flex', gap: '8px' }}><Icon.Check size={16} color="#3b82f6" style={{ flexShrink: 0, marginTop: 2 }} /> 5 daily lookups (Dictionary, NCCI, MUE, LCD)</li>
            <li style={{ display: 'flex', gap: '8px' }}><Icon.Check size={16} color="#3b82f6" style={{ flexShrink: 0, marginTop: 2 }} /> 1 official CMS-1500 PDF export per day</li>
            <li style={{ display: 'flex', gap: '8px' }}><Icon.Check size={16} color="#3b82f6" style={{ flexShrink: 0, marginTop: 2 }} /> 1 AI Clinical Note Auto-Fill per day</li>
            <li style={{ display: 'flex', gap: '8px' }}><Icon.Check size={16} color="#3b82f6" style={{ flexShrink: 0, marginTop: 2 }} /> Save up to 3 claims in cloud workspace</li>
          </ul>
          <div style={{ fontSize: '0.78rem', color: '#64748b', marginBottom: '12px', textAlign: 'center' }}>
            Guest visitors get 3 free lookups/day with no sign-in required.
          </div>
          {user ? (
            <div style={{
              textAlign: 'center',
              padding: '12px',
              borderRadius: '10px',
              background: 'rgba(59, 130, 246, 0.12)',
              color: '#93c5fd',
              fontWeight: 600,
              fontSize: '0.9rem',
            }}>
              {isPro ? 'Included in Your Active Plan' : 'Your Current Plan'}
            </div>
          ) : (
            <Link
              href="/login?mode=signup&redirect=/app/coding-assistant"
              style={{
                display: 'block',
                textAlign: 'center',
                padding: '12px',
                borderRadius: '10px',
                background: 'rgba(59, 130, 246, 0.18)',
                border: '1px solid rgba(59, 130, 246, 0.45)',
                color: '#fff',
                textDecoration: 'none',
                fontWeight: 700,
                fontSize: '0.92rem',
              }}
            >
              Create Free Account
            </Link>
          )}
        </div>

        {/* Tier 2: ClaimPilot Pro (Solo Biller) */}
        <div style={{
          background: 'linear-gradient(160deg, rgba(30, 58, 138, 0.45) 0%, rgba(15, 23, 42, 0.96) 100%)',
          border: '2px solid #3b82f6',
          borderRadius: '16px',
          padding: '28px',
          display: 'flex',
          flexDirection: 'column',
          position: 'relative',
          boxShadow: '0 16px 48px rgba(37, 99, 235, 0.22)',
        }}>
          <div style={{
            position: 'absolute',
            top: '-13px',
            right: '20px',
            background: '#3b82f6',
            color: '#fff',
            fontSize: '0.72rem',
            fontWeight: 800,
            padding: '4px 10px',
            borderRadius: '999px',
            letterSpacing: '0.03em',
          }}>
            POPULAR — SOLO BILLERS
          </div>
          <h3 style={{ fontSize: '1.2rem', fontWeight: 800, color: '#fff', margin: '0 0 6px' }}>ClaimPilot Pro</h3>
          <p style={{ fontSize: '0.86rem', color: '#bfdbfe', margin: '0 0 18px' }}>1 biller seat — unlimited daily lookups &amp; electronic exports.</p>

          <div style={{ marginBottom: '20px' }}>
            <div style={{ fontSize: '2.4rem', fontWeight: 800, color: '#fff', lineHeight: 1.1 }}>
              {billingCycle === 'annual' ? '$20' : '$29'}
              <span style={{ fontSize: '0.95rem', fontWeight: 500, color: '#93c5fd' }}> / month</span>
            </div>
            <div style={{ fontSize: '0.82rem', color: '#60a5fa', marginTop: '4px' }}>
              {billingCycle === 'annual'
                ? 'Billed $240 once per year (Save $108/yr)'
                : '30-Day Pass or Monthly — cancel anytime'}
            </div>
          </div>

          <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 24px', display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.9rem', color: '#f1f5f9', flex: 1 }}>
            <li style={{ display: 'flex', gap: '8px' }}><Icon.CheckCircle size={16} color="#10b981" style={{ flexShrink: 0, marginTop: 2 }} /> <span><strong>Unlimited</strong> daily CPT, ICD-10, NCCI, MUE &amp; Medicare LCD lookups</span></li>
            <li style={{ display: 'flex', gap: '8px' }}><Icon.CheckCircle size={16} color="#10b981" style={{ flexShrink: 0, marginTop: 2 }} /> <span><strong>Unlimited</strong> official CMS-1500 02/12 PDF exports</span></li>
            <li style={{ display: 'flex', gap: '8px' }}><Icon.CheckCircle size={16} color="#10b981" style={{ flexShrink: 0, marginTop: 2 }} /> <span><strong>Electronic ANSI 5010 EDI 837P</strong> clearinghouse exports</span></li>
            <li style={{ display: 'flex', gap: '8px' }}><Icon.CheckCircle size={16} color="#10b981" style={{ flexShrink: 0, marginTop: 2 }} /> <span><strong>Unlimited</strong> AI Clinical Note Auto-Fill &amp; Auto-Coder</span></li>
            <li style={{ display: 'flex', gap: '8px' }}><Icon.CheckCircle size={16} color="#10b981" style={{ flexShrink: 0, marginTop: 2 }} /> <span><strong>Unlimited</strong> cloud claims, providers &amp; patient address books</span></li>
          </ul>

          {isPro ? (
            <Link
              href="/app/settings"
              style={{
                display: 'block',
                textAlign: 'center',
                padding: '13px',
                borderRadius: '10px',
                background: 'rgba(16, 185, 129, 0.2)',
                border: '1px solid #10b981',
                color: '#34d399',
                textDecoration: 'none',
                fontWeight: 700,
                fontSize: '0.95rem',
              }}
            >
              ✓ Active Plan ({subscription.plan.replace('_', ' ')}) — Manage Billing
            </Link>
          ) : (
            <PayPalSubscribeButtons
              billingCycle={billingCycle}
              returnPath={nextPath}
              source="pricing_page_pro"
              onSuccess={handleInlineSuccess}
              onError={(msg) => setStatusBanner({ type: 'error', text: msg })}
            />
          )}
        </div>

        {/* Tier 3: Clinic / Billing Team (Up to 5 Billers — $690/yr or $79/mo) */}
        <div style={{
          background: 'linear-gradient(160deg, rgba(6, 78, 59, 0.42) 0%, rgba(15, 23, 42, 0.96) 100%)',
          border: '2px solid #10b981',
          borderRadius: '16px',
          padding: '28px',
          display: 'flex',
          flexDirection: 'column',
          position: 'relative',
          boxShadow: '0 16px 48px rgba(16, 185, 129, 0.18)',
        }}>
          <div style={{
            position: 'absolute',
            top: '-13px',
            right: '20px',
            background: '#10b981',
            color: '#022c22',
            fontSize: '0.72rem',
            fontWeight: 800,
            padding: '4px 10px',
            borderRadius: '999px',
            letterSpacing: '0.03em',
          }}>
            BEST FOR CLINICS &amp; AGENCIES
          </div>
          <h3 style={{ fontSize: '1.2rem', fontWeight: 800, color: '#fff', margin: '0 0 6px' }}>Clinic / Billing Team</h3>
          <p style={{ fontSize: '0.86rem', color: '#a7f3d0', margin: '0 0 18px' }}>Up to 5 billing staff seats under one clinic invoice.</p>

          <div style={{ marginBottom: '20px' }}>
            <div style={{ fontSize: '2.4rem', fontWeight: 800, color: '#fff', lineHeight: 1.1 }}>
              {billingCycle === 'annual' ? '$57.50' : '$79'}
              <span style={{ fontSize: '0.95rem', fontWeight: 500, color: '#6ee7b7' }}> / month</span>
            </div>
            <div style={{ fontSize: '0.82rem', color: '#34d399', marginTop: '4px' }}>
              {billingCycle === 'annual'
                ? 'Billed $690 once per year ($11.50/biller/mo • Save $258/yr)'
                : 'Billed $79 for 30 days ($15.80/biller • No auto-renew)'}
            </div>
          </div>

          <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 24px', display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.9rem', color: '#f1f5f9', flex: 1 }}>
            <li style={{ display: 'flex', gap: '8px' }}><Icon.Users size={16} color="#10b981" style={{ flexShrink: 0, marginTop: 2 }} /> <span><strong>Up to 5 Billing Staff Accounts</strong> managed in Settings</span></li>
            <li style={{ display: 'flex', gap: '8px' }}><Icon.CheckCircle size={16} color="#10b981" style={{ flexShrink: 0, marginTop: 2 }} /> <span><strong>Everything in ClaimPilot Pro</strong> for every team member</span></li>
            <li style={{ display: 'flex', gap: '8px' }}><Icon.CheckCircle size={16} color="#10b981" style={{ flexShrink: 0, marginTop: 2 }} /> <span><strong>Zero shared-office IP limits</strong> for clinics &amp; surgery centers</span></li>
            <li style={{ display: 'flex', gap: '8px' }}><Icon.CheckCircle size={16} color="#10b981" style={{ flexShrink: 0, marginTop: 2 }} /> <span><strong>One consolidated corporate card receipt</strong> (Visa/MC/Amex)</span></li>
            <li style={{ display: 'flex', gap: '8px' }}><Icon.CheckCircle size={16} color="#10b981" style={{ flexShrink: 0, marginTop: 2 }} /> <span><strong>Priority payer &amp; CPT rule updates</strong> for your specialty</span></li>
          </ul>

          {isPro && (subscription.plan === 'team_annual' || subscription.plan === 'team_monthly') ? (
            <Link
              href="/app/settings"
              style={{
                display: 'block',
                textAlign: 'center',
                padding: '13px',
                borderRadius: '10px',
                background: 'rgba(16, 185, 129, 0.2)',
                border: '1px solid #10b981',
                color: '#34d399',
                textDecoration: 'none',
                fontWeight: 700,
                fontSize: '0.95rem',
              }}
            >
              ✓ Clinic Team Active — Manage 5 Staff Seats →
            </Link>
          ) : (
            <PayPalSubscribeButtons
              billingCycle={billingCycle === 'annual' ? 'team_annual' : 'team_monthly'}
              returnPath="/app/settings"
              source="pricing_page_team"
              onSuccess={handleInlineSuccess}
              onError={(msg) => setStatusBanner({ type: 'error', text: msg })}
            />
          )}
        </div>
      </div>

      {/* 14-Day Money-Back Guarantee & Trust Strip */}
      <div style={{
        marginTop: '36px',
        padding: '20px 24px',
        borderRadius: '14px',
        background: 'rgba(16, 185, 129, 0.08)',
        border: '1px solid rgba(16, 185, 129, 0.35)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '16px',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1, minWidth: '260px' }}>
          <Icon.Shield size={26} color="#10b981" style={{ flexShrink: 0 }} />
          <div>
            <div style={{ fontSize: '1.02rem', fontWeight: 800, color: '#fff' }}>
              14-Day 100% Money-Back Guarantee · Cancel Anytime in 1 Click
            </div>
            <div style={{ fontSize: '0.86rem', color: '#cbd5e1', marginTop: '3px' }}>
              Try ClaimPilot Pro or Clinic Team risk-free. Not satisfied within 14 days? Request a full refund with zero hassle.
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', fontSize: '0.84rem', fontWeight: 700 }}>
          <Link href="/refund-policy" style={{ color: '#34d399', textDecoration: 'none' }}>Refund Policy →</Link>
          <Link href="/terms" style={{ color: '#93c5fd', textDecoration: 'none' }}>Subscription Terms →</Link>
          <Link href="/contact" style={{ color: '#e2e8f0', textDecoration: 'none' }}>Contact Support →</Link>
        </div>
      </div>

      {/* Clinic FAQ */}
      <div style={{
        marginTop: '36px',
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
        gap: '20px',
      }}>
        {[
          {
            q: 'Can my clinic pay with a business credit card?',
            a: 'Yes. Checkout accepts Visa, Mastercard, American Express, Discover, and PayPal (no PayPal account required for card payment) with instant expense-ready receipts.',
          },
          {
            q: 'What is your refund & cancellation policy?',
            a: 'Every first-time Pro or Clinic Team purchase is backed by a 14-day 100% money-back guarantee. You can also cancel recurring plans in 1 click inside Settings -> Billing.',
          },
          {
            q: 'Are the 2027 CMS databases included?',
            a: 'Yes. Pro includes official 2027-Q1 CMS data: CY 2027 MPFS (RVU27A) with all 109 US GPCI localities, 2027-Q1 Part B ASP drug pricing & JW/JZ calculator, 7,642 NDCs, 15,578 MUE limits, 1.73M 2027-Q1 NCCI pairs, and 3,415 Medicare LCDs.',
          },
        ].map((faq, i) => (
          <div
            key={i}
            style={{
              background: 'rgba(15, 23, 42, 0.6)',
              border: '1px solid rgba(255,255,255,0.07)',
              borderRadius: '12px',
              padding: '20px',
            }}
          >
            <h4 style={{ fontSize: '0.98rem', fontWeight: 700, color: '#f1f5f9', margin: '0 0 8px' }}>{faq.q}</h4>
            <p style={{ fontSize: '0.88rem', color: '#94a3b8', margin: 0, lineHeight: 1.55 }}>{faq.a}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function PricingPage() {
  return (
    <>
      <TopNav />
      <Suspense fallback={<div style={{ minHeight: 'calc(100vh - 64px)' }} />}>
        <PricingContent />
      </Suspense>
    </>
  );
}
