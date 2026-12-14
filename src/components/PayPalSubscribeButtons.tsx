"use client";

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/api/supabase';
import { trackEvent } from '@/utils/analytics';

interface PayPalSubscribeButtonsProps {
  billingCycle: 'monthly' | 'annual';
  returnPath?: string;
  source?: string;
  onSuccess?: (plan: string) => void;
  onError?: (message: string) => void;
}

interface PayPalPublicConfig {
  configured: boolean;
  clientId?: string;
  monthlyPlanId?: string;
  annualPlanId?: string;
}

declare global {
  interface Window {
    paypal?: any;
  }
}

let cachedConfigPromise: Promise<PayPalPublicConfig> | null = null;
let loadedClientId: string | null = null;
let sdkLoadPromise: Promise<void> | null = null;

function fetchPayPalConfig(): Promise<PayPalPublicConfig> {
  if (!cachedConfigPromise) {
    cachedConfigPromise = fetch('/api/paypal/config')
      .then((r) => r.json())
      .catch(() => ({ configured: false }));
  }
  return cachedConfigPromise;
}

function loadPayPalSdk(clientId: string): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.paypal && loadedClientId === clientId) return Promise.resolve();
  if (sdkLoadPromise && loadedClientId === clientId) return sdkLoadPromise;

  loadedClientId = clientId;
  sdkLoadPromise = new Promise((resolve, reject) => {
    const existing = document.getElementById('paypal-subscriptions-sdk');
    if (existing) existing.remove();

    const script = document.createElement('script');
    script.id = 'paypal-subscriptions-sdk';
    script.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(
      clientId
    )}&vault=true&intent=subscription&components=buttons&enable-funding=card`;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load PayPal checkout script'));
    document.body.appendChild(script);
  });

  return sdkLoadPromise;
}

export default function PayPalSubscribeButtons({
  billingCycle,
  returnPath = '/app/coding-assistant',
  source = 'pricing',
  onSuccess,
  onError,
}: PayPalSubscribeButtonsProps) {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [sdkReady, setSdkReady] = useState(false);
  const [sdkFailed, setSdkFailed] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [fallbackLoading, setFallbackLoading] = useState(false);

  // Check authentication
  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!mounted) return;
      setUserId(session?.user?.id || null);
      setAuthChecked(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_ev, session) => {
      setUserId(session?.user?.id || null);
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  // Load & render PayPal Smart Buttons (PayPal + Debit/Credit Card inline)
  useEffect(() => {
    if (!authChecked || !userId) return;
    let cancelled = false;

    const init = async () => {
      try {
        const cfg = await fetchPayPalConfig();
        if (!cfg.configured || !cfg.clientId || !cfg.monthlyPlanId || !cfg.annualPlanId) {
          if (!cancelled) setSdkFailed(true);
          return;
        }

        await loadPayPalSdk(cfg.clientId);
        if (cancelled || !containerRef.current || !window.paypal?.Buttons) return;

        const planId = billingCycle === 'annual' ? cfg.annualPlanId : cfg.monthlyPlanId;
        containerRef.current.innerHTML = '';

        const buttons = window.paypal.Buttons({
          style: {
            shape: 'rect',
            color: 'blue',
            layout: 'vertical',
            label: 'subscribe',
            height: 44,
          },
          createSubscription: (_data: any, actions: any) => {
            trackEvent('paypal_checkout_started', { billingCycle, source, method: 'smart_buttons' });
            return actions.subscription.create({
              plan_id: planId,
              custom_id: userId,
            });
          },
          onApprove: async (data: any) => {
            setVerifying(true);
            try {
              const { data: { session } } = await supabase.auth.getSession();
              if (!session?.access_token) throw new Error('Session expired. Please sign in again.');

              const res = await fetch('/api/paypal/verify-subscription', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${session.access_token}`,
                },
                body: JSON.stringify({ subscriptionId: data.subscriptionID }),
              });

              const result = await res.json();
              if (!res.ok) {
                throw new Error(result.error || 'Could not activate subscription');
              }

              await supabase.auth.refreshSession();
              trackEvent('purchase', {
                currency: 'USD',
                value: billingCycle === 'annual' ? 240 : 29,
                payment_type: 'paypal_or_card',
                plan: result.subscription?.plan,
              });

              if (onSuccess) {
                onSuccess(result.subscription?.plan || (billingCycle === 'annual' ? 'pro_annual' : 'pro_monthly'));
              } else {
                router.push(`/pricing?paypal_return=1&subscription_id=${encodeURIComponent(data.subscriptionID)}&next=${encodeURIComponent(returnPath)}`);
              }
            } catch (err: any) {
              onError?.(err.message || 'Verification failed. Please refresh in a few seconds.');
            } finally {
              setVerifying(false);
            }
          },
          onError: (err: any) => {
            console.error('[PayPal Smart Buttons] Error:', err);
            onError?.('PayPal checkout encountered an error. You can also try the hosted checkout link below.');
          },
        });

        await buttons.render(containerRef.current);
        if (!cancelled) {
          setSdkReady(true);
          setSdkFailed(false);
        }
      } catch (err) {
        console.warn('[PayPal Smart Buttons] Falling back to hosted checkout:', err);
        if (!cancelled) setSdkFailed(true);
      }
    };

    init();
    return () => {
      cancelled = true;
    };
  }, [authChecked, userId, billingCycle, returnPath, source, onSuccess, onError, router]);

  const handleHostedFallback = async () => {
    setFallbackLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) {
        router.push(`/login?mode=signup&redirect=${encodeURIComponent(`/pricing?next=${returnPath}`)}`);
        return;
      }

      const res = await fetch('/api/paypal/create-subscription', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ billingCycle, returnPath }),
      });

      const data = await res.json();
      if (!res.ok || !data.approveUrl) {
        throw new Error(data.error || 'Could not start PayPal checkout');
      }
      window.location.href = data.approveUrl;
    } catch (err: any) {
      onError?.(err.message || 'Could not start checkout');
      setFallbackLoading(false);
    }
  };

  // If user is not signed in yet, show a clean button that signs them in first
  if (authChecked && !userId) {
    return (
      <button
        type="button"
        onClick={() =>
          router.push(`/login?mode=signup&redirect=${encodeURIComponent(`/pricing?next=${returnPath}`)}`)
        }
        style={{
          width: '100%',
          padding: '14px 18px',
          borderRadius: '10px',
          border: 'none',
          background: 'linear-gradient(90deg, #2563eb 0%, #1d4ed8 100%)',
          color: '#fff',
          fontWeight: 800,
          fontSize: '0.96rem',
          cursor: 'pointer',
          boxShadow: '0 8px 20px rgba(37, 99, 235, 0.35)',
        }}
      >
        {billingCycle === 'annual'
          ? 'Sign In to Subscribe with Card or PayPal — $240/yr'
          : 'Sign In to Subscribe with Card or PayPal — $29/mo'}
      </button>
    );
  }

  return (
    <div style={{ width: '100%' }}>
      {verifying && (
        <div style={{
          padding: '12px',
          borderRadius: '10px',
          background: 'rgba(16, 185, 129, 0.14)',
          border: '1px solid rgba(16, 185, 129, 0.35)',
          color: '#a7f3d0',
          fontSize: '0.88rem',
          textAlign: 'center',
          marginBottom: '12px',
          fontWeight: 600,
        }}>
          Activating your ClaimPilot Pro account...
        </div>
      )}

      {/* White card container so PayPal's black Debit/Credit Card button & inline card form stay crisp & readable */}
      {!sdkFailed && (
        <div
          style={{
            background: '#ffffff',
            borderRadius: '12px',
            padding: '12px',
            minHeight: sdkReady ? 'auto' : '116px',
          }}
        >
          {!sdkReady && (
            <div style={{ textAlign: 'center', color: '#475569', fontSize: '0.85rem', padding: '32px 0' }}>
              Loading secure PayPal &amp; Credit/Debit Card checkout...
            </div>
          )}
          <div ref={containerRef} />
        </div>
      )}

      {/* Fallback hosted redirect button (shown prominently if SDK blocked, or subtly underneath) */}
      {sdkFailed ? (
        <button
          type="button"
          disabled={fallbackLoading}
          onClick={handleHostedFallback}
          style={{
            width: '100%',
            padding: '13px 18px',
            borderRadius: '10px',
            border: 'none',
            background: 'linear-gradient(90deg, #0070ba 0%, #003087 100%)',
            color: '#fff',
            fontWeight: 800,
            fontSize: '0.96rem',
            cursor: fallbackLoading ? 'wait' : 'pointer',
          }}
        >
          {fallbackLoading
            ? 'Redirecting to PayPal...'
            : billingCycle === 'annual'
              ? 'Subscribe via PayPal / Card — $240/yr'
              : 'Subscribe via PayPal / Card — $29/mo'}
        </button>
      ) : (
        <div style={{ textAlign: 'center', marginTop: '8px' }}>
          <button
            type="button"
            disabled={fallbackLoading}
            onClick={handleHostedFallback}
            style={{
              background: 'none',
              border: 'none',
              color: '#94a3b8',
              fontSize: '0.78rem',
              cursor: 'pointer',
              textDecoration: 'underline',
            }}
          >
            {fallbackLoading ? 'Opening hosted checkout...' : 'Prefer hosted PayPal page? Open full checkout →'}
          </button>
        </div>
      )}
    </div>
  );
}
