"use client";

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import * as Icon from 'react-feather';
import { supabase } from '@/api/supabase';
import { trackEvent } from '@/utils/analytics';
import type { GateReason } from '@/hooks/useSubscription';
import PayPalSubscribeButtons from '@/components/PayPalSubscribeButtons';

interface UpgradeModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode: GateReason;
  featureLabel?: string;
  returnPath?: string;
}

export default function UpgradeModal({
  isOpen,
  onClose,
  mode,
  featureLabel = 'unlimited daily lookups',
  returnPath = '/app/coding-assistant',
}: UpgradeModalProps) {
  const router = useRouter();
  const [billingCycle, setBillingCycle] = useState<'annual' | 'monthly'>('annual');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleOAuth = async (provider: 'google' | 'azure') => {
    setErrorMsg(null);
    trackEvent('gate_oauth_clicked', { provider, mode });
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: {
          redirectTo: `${window.location.origin}${returnPath}`,
          scopes: provider === 'azure' ? 'email openid profile' : undefined,
        },
      });
      if (error) throw error;
    } catch (e: any) {
      setErrorMsg(e.message || `Could not sign in with ${provider}`);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        background: 'rgba(2, 6, 23, 0.82)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '520px',
          maxHeight: '90vh',
          overflowY: 'auto',
          background: 'linear-gradient(160deg, #0f172a 0%, #090d16 100%)',
          border: '1px solid rgba(59, 130, 246, 0.35)',
          borderRadius: '18px',
          padding: '28px',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.65), 0 0 40px rgba(59, 130, 246, 0.12)',
          position: 'relative',
          color: '#f1f5f9',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close modal"
          style={{
            position: 'absolute',
            top: '16px',
            right: '16px',
            background: 'rgba(255,255,255,0.06)',
            border: '1px solid rgba(255,255,255,0.1)',
            color: '#94a3b8',
            borderRadius: '8px',
            width: '32px',
            height: '32px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <Icon.X size={16} />
        </button>

        {mode === 'signup_required' ? (
          <div>
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              background: 'rgba(59, 130, 246, 0.14)',
              border: '1px solid rgba(59, 130, 246, 0.35)',
              color: '#60a5fa',
              padding: '4px 10px',
              borderRadius: '999px',
              fontSize: '0.75rem',
              fontWeight: 700,
              marginBottom: '14px',
            }}>
              <Icon.Zap size={13} /> FREE ACCOUNT REQUIRED
            </div>

            <h2 style={{ fontSize: '1.45rem', fontWeight: 800, margin: '0 0 8px', color: '#fff', lineHeight: 1.25 }}>
              Continue with a Free Account
            </h2>
            <p style={{ fontSize: '0.92rem', color: '#94a3b8', margin: '0 0 20px', lineHeight: 1.55 }}>
              You&apos;ve reached the 3 anonymous lookups limit for today. Sign in in 10 seconds to unlock{' '}
              <strong style={{ color: '#e2e8f0' }}>5 free lookups/day</strong>,{' '}
              <strong style={{ color: '#e2e8f0' }}>1 free CMS-1500 PDF export/day</strong>, and cloud claim saving.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '18px' }}>
              <button
                type="button"
                onClick={() => handleOAuth('google')}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '10px',
                  padding: '12px 16px',
                  borderRadius: '10px',
                  border: '1px solid rgba(255,255,255,0.15)',
                  background: '#ffffff',
                  color: '#0f172a',
                  fontWeight: 700,
                  fontSize: '0.94rem',
                  cursor: 'pointer',
                }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>
                Continue with Google (1-Click)
              </button>

              <button
                type="button"
                onClick={() => handleOAuth('azure')}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '10px',
                  padding: '12px 16px',
                  borderRadius: '10px',
                  border: '1px solid rgba(255,255,255,0.14)',
                  background: '#1e293b',
                  color: '#f8fafc',
                  fontWeight: 600,
                  fontSize: '0.94rem',
                  cursor: 'pointer',
                }}
              >
                <svg width="17" height="17" viewBox="0 0 21 21"><rect x="1" y="1" width="9" height="9" fill="#f25022"/><rect x="11" y="1" width="9" height="9" fill="#7fba00"/><rect x="1" y="11" width="9" height="9" fill="#00a4ef"/><rect x="11" y="11" width="9" height="9" fill="#ffb900"/></svg>
                Continue with Microsoft Work Account
              </button>

              <button
                type="button"
                onClick={() => router.push(`/login?mode=signup&redirect=${encodeURIComponent(returnPath)}`)}
                style={{
                  width: '100%',
                  padding: '11px 16px',
                  borderRadius: '10px',
                  border: '1px solid rgba(59,130,246,0.35)',
                  background: 'rgba(59,130,246,0.1)',
                  color: '#93c5fd',
                  fontWeight: 600,
                  fontSize: '0.9rem',
                  cursor: 'pointer',
                }}
              >
                Sign Up with Email & Password
              </button>
            </div>

            {errorMsg && (
              <div style={{ color: '#f87171', fontSize: '0.85rem', marginBottom: '12px', textAlign: 'center' }}>
                {errorMsg}
              </div>
            )}

            <div style={{
              borderTop: '1px solid rgba(255,255,255,0.08)',
              paddingTop: '14px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: '0.82rem',
              color: '#94a3b8',
            }}>
              <span>Need unlimited lookups today?</span>
              <button
                type="button"
                onClick={() => router.push('/pricing')}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#60a5fa',
                  fontWeight: 700,
                  cursor: 'pointer',
                  padding: 0,
                }}
              >
                View Pro Plans ($29/mo) →
              </button>
            </div>
          </div>
        ) : (
          <div>
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              background: 'rgba(16, 185, 129, 0.14)',
              border: '1px solid rgba(16, 185, 129, 0.35)',
              color: '#34d399',
              padding: '4px 10px',
              borderRadius: '999px',
              fontSize: '0.75rem',
              fontWeight: 700,
              marginBottom: '14px',
            }}>
              <Icon.Award size={13} /> CLAIMPILOT PRO
            </div>

            <h2 style={{ fontSize: '1.45rem', fontWeight: 800, margin: '0 0 8px', color: '#fff', lineHeight: 1.25 }}>
              Upgrade to Unlock {featureLabel}
            </h2>
            <p style={{ fontSize: '0.9rem', color: '#94a3b8', margin: '0 0 18px', lineHeight: 1.5 }}>
              Preventing just one denied Medicare claim pays for an entire year of ClaimPilot Pro.
            </p>

            {/* Billing Cycle Switcher */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '10px',
              marginBottom: '18px',
            }}>
              <button
                type="button"
                onClick={() => setBillingCycle('annual')}
                style={{
                  textAlign: 'left',
                  padding: '14px',
                  borderRadius: '12px',
                  border: billingCycle === 'annual' ? '2px solid #3b82f6' : '1px solid rgba(255,255,255,0.12)',
                  background: billingCycle === 'annual' ? 'rgba(59, 130, 246, 0.14)' : 'rgba(255,255,255,0.03)',
                  cursor: 'pointer',
                  position: 'relative',
                }}
              >
                <span style={{
                  position: 'absolute',
                  top: '-9px',
                  right: '10px',
                  background: '#10b981',
                  color: '#022c22',
                  fontSize: '0.68rem',
                  fontWeight: 800,
                  padding: '2px 7px',
                  borderRadius: '999px',
                }}>
                  SAVE 31%
                </span>
                <div style={{ fontSize: '0.8rem', color: '#94a3b8', fontWeight: 600 }}>Annual (Clinics)</div>
                <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#fff', marginTop: '2px' }}>
                  $20<span style={{ fontSize: '0.8rem', fontWeight: 500, color: '#94a3b8' }}>/mo</span>
                </div>
                <div style={{ fontSize: '0.74rem', color: '#60a5fa', marginTop: '2px' }}>Billed $240/year</div>
              </button>

              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                style={{
                  textAlign: 'left',
                  padding: '14px',
                  borderRadius: '12px',
                  border: billingCycle === 'monthly' ? '2px solid #3b82f6' : '1px solid rgba(255,255,255,0.12)',
                  background: billingCycle === 'monthly' ? 'rgba(59, 130, 246, 0.14)' : 'rgba(255,255,255,0.03)',
                  cursor: 'pointer',
                }}
              >
                <div style={{ fontSize: '0.8rem', color: '#94a3b8', fontWeight: 600 }}>Monthly</div>
                <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#fff', marginTop: '2px' }}>
                  $29<span style={{ fontSize: '0.8rem', fontWeight: 500, color: '#94a3b8' }}>/mo</span>
                </div>
                <div style={{ fontSize: '0.74rem', color: '#94a3b8', marginTop: '2px' }}>Cancel anytime</div>
              </button>
            </div>

            <ul style={{
              listStyle: 'none',
              padding: 0,
              margin: '0 0 20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              fontSize: '0.88rem',
              color: '#cbd5e1',
            }}>
              {[
                'Unlimited CPT, ICD-10, NCCI, MUE & Medicare LCD lookups',
                'Unlimited official CMS-1500 PDF & ANSI 5010 EDI 837P exports',
                'Unlimited AI Clinical Note Auto-Fill & Auto-Coder runs',
                'Unlimited saved claims, providers & patient profiles in cloud',
              ].map((item, idx) => (
                <li key={idx} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Icon.CheckCircle size={15} color="#10b981" style={{ flexShrink: 0 }} />
                  <span>{item}</span>
                </li>
              ))}
            </ul>

            {errorMsg && (
              <div style={{
                background: 'rgba(239, 68, 68, 0.12)',
                border: '1px solid rgba(239, 68, 68, 0.35)',
                color: '#fca5a5',
                padding: '10px 12px',
                borderRadius: '8px',
                fontSize: '0.84rem',
                marginBottom: '14px',
              }}>
                {errorMsg}
              </div>
            )}

            <PayPalSubscribeButtons
              billingCycle={billingCycle}
              returnPath={returnPath}
              source="upgrade_modal"
              onSuccess={() => {
                onClose();
                window.location.reload();
              }}
              onError={(msg) => setErrorMsg(msg)}
            />

            <div style={{
              marginTop: '10px',
              textAlign: 'center',
              fontSize: '0.78rem',
              color: '#94a3b8',
              lineHeight: 1.5,
            }}>
              <div style={{ color: '#34d399', fontWeight: 700, marginBottom: '4px' }}>
                ✓ 14-Day 100% Money-Back Guarantee · Cancel Anytime in 1 Click
              </div>
              <div>
                Pay with Visa, Mastercard, Amex, Discover, or PayPal — no PayPal account required for card checkout.
              </div>
              <div style={{ marginTop: '4px', fontSize: '0.74rem' }}>
                <a href="/refund-policy" style={{ color: '#60a5fa', textDecoration: 'none' }}>Refund Policy</a>
                {' · '}
                <a href="/terms" style={{ color: '#60a5fa', textDecoration: 'none' }}>Subscription Terms</a>
                {' · '}
                <a href="/contact" style={{ color: '#60a5fa', textDecoration: 'none' }}>Need Help?</a>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
