"use client";

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/api/supabase';
import { trackEvent } from '@/utils/analytics';

export type CheckoutCycle = 'monthly' | 'annual' | 'team_monthly' | 'team_annual';

interface PayPalSubscribeButtonsProps {
  billingCycle: CheckoutCycle;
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

/**
 * Loads PayPal JS SDK in Orders Capture mode (intent=capture&enable-funding=card),
 * which unlocks the direct inline "Debit or Credit Card" button (Visa/Mastercard/Amex)
 * with ZERO PayPal account required!
 */
function loadPayPalCardSdk(clientId: string): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.paypal && loadedClientId === clientId) return Promise.resolve();
  if (sdkLoadPromise && loadedClientId === clientId) return sdkLoadPromise;

  loadedClientId = clientId;
  sdkLoadPromise = new Promise((resolve, reject) => {
    const existing = document.getElementById('paypal-orders-card-sdk');
    if (existing) existing.remove();

    const script = document.createElement('script');
    script.id = 'paypal-orders-card-sdk';
    script.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(
      clientId
    )}&currency=USD&intent=capture&components=buttons&enable-funding=card`;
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
  const [subLoading, setSubLoading] = useState(false);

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

  // Load & render inline Debit/Credit Card (Visa/MC/Amex) + PayPal Buy Now buttons
  useEffect(() => {
    if (!authChecked || !userId) return;
    let cancelled = false;

    const init = async () => {
      try {
        const cfg = await fetchPayPalConfig();
        if (!cfg.configured || !cfg.clientId) {
          if (!cancelled) setSdkFailed(true);
          return;
        }

        await loadPayPalCardSdk(cfg.clientId);
        if (cancelled || !containerRef.current || !window.paypal?.Buttons) return;

        containerRef.current.innerHTML = '';

        const buttons = window.paypal.Buttons({
          style: {
            shape: 'rect',
            color: 'blue',
            layout: 'vertical',
            label: 'pay',
            height: 44,
          },
          createOrder: async () => {
            trackEvent('paypal_checkout_started', { billingCycle, source, method: 'card_or_paypal_order' });
            const { data: { session } } = await supabase.auth.getSession();
            if (!session?.access_token) {
              throw new Error('Please sign in first.');
            }
            const res = await fetch('/api/paypal/create-order', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${session.access_token}`,
              },
              body: JSON.stringify({ billingCycle }),
            });
            const data = await res.json();
            if (!res.ok || !data?.id) {
              throw new Error(data?.error || 'Could not create order');
            }
            return data.id;
          },
          onApprove: async (data: any) => {
            setVerifying(true);
            try {
              const { data: { session } } = await supabase.auth.getSession();
              if (!session?.access_token) throw new Error('Session expired. Please sign in again.');

              const res = await fetch('/api/paypal/capture-order', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${session.access_token}`,
                },
                body: JSON.stringify({ orderId: data.orderID }),
              });

              const result = await res.json();
              if (!res.ok) {
                throw new Error(result.error || 'Could not finalize payment');
              }

              await supabase.auth.refreshSession();
              const orderValue =
                billingCycle === 'team_annual'
                  ? 690
                  : billingCycle === 'annual'
                    ? 240
                    : billingCycle === 'team_monthly'
                      ? 79
                      : 29;
              trackEvent('purchase', {
                currency: 'USD',
                value: orderValue,
                payment_type: 'card_or_paypal',
                plan: result.subscription?.plan,
              });

              if (onSuccess) {
                const defaultPlan =
                  billingCycle === 'team_annual'
                    ? 'team_annual'
                    : billingCycle === 'team_monthly'
                      ? 'team_monthly'
                      : billingCycle === 'annual'
                        ? 'pro_annual'
                        : 'pro_monthly';
                onSuccess(result.subscription?.plan || defaultPlan);
              } else {
                router.push(returnPath);
              }
            } catch (err: any) {
              onError?.(err.message || 'Payment capture failed. Please contact support if charged.');
            } finally {
              setVerifying(false);
            }
          },
          onError: (err: any) => {
            console.error('[PayPal Card/Order Buttons] Error:', err);
            onError?.('Checkout could not complete. Please verify your card details or use the auto-renewing PayPal option below.');
          },
        });

        await buttons.render(containerRef.current);
        if (!cancelled) {
          setSdkReady(true);
          setSdkFailed(false);
        }
      } catch (err) {
        console.warn('[PayPal Card/Order Buttons] Falling back to hosted subscription:', err);
        if (!cancelled) setSdkFailed(true);
      }
    };

    init();
    return () => {
      cancelled = true;
    };
  }, [authChecked, userId, billingCycle, returnPath, source, onSuccess, onError, router]);

  // Option 2: Hosted Auto-Renewing PayPal Subscription
  const handleAutoRenewSubscription = async () => {
    setSubLoading(true);
    trackEvent('paypal_checkout_started', { billingCycle, source, method: 'hosted_subscription' });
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
        throw new Error(data.error || 'Could not start PayPal subscription');
      }
      window.location.href = data.approveUrl;
    } catch (err: any) {
      onError?.(err.message || 'Could not start checkout');
      setSubLoading(false);
    }
  };

  const isTeamPlan = billingCycle === 'team_monthly' || billingCycle === 'team_annual';
  const passLabel =
    billingCycle === 'team_annual'
      ? '1-Year Clinic Team Pass ($690 • 5 Billers) — Visa, Mastercard, Amex or PayPal'
      : billingCycle === 'team_monthly'
        ? '30-Day Clinic Team Pass ($79 • 5 Billers) — Visa, Mastercard, Amex or PayPal'
        : billingCycle === 'annual'
          ? '1-Year Pro Pass ($240) — Visa, Mastercard, Amex or PayPal (No PayPal account needed)'
          : '30-Day Pro Pass ($29) — Visa, Mastercard, Amex or PayPal (No PayPal account needed)';

  const signInCtaLabel =
    billingCycle === 'team_annual'
      ? 'Sign In to Buy Clinic Team Pass — $690/yr'
      : billingCycle === 'team_monthly'
        ? 'Sign In to Buy Clinic Team Pass — $79/mo'
        : billingCycle === 'annual'
          ? 'Sign In to Pay with Visa / Card or PayPal — $240/yr'
          : 'Sign In to Pay with Visa / Card or PayPal — $29/mo';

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
          background: isTeamPlan
            ? 'linear-gradient(90deg, #10b981 0%, #059669 100%)'
            : 'linear-gradient(90deg, #2563eb 0%, #1d4ed8 100%)',
          color: '#fff',
          fontWeight: 800,
          fontSize: '0.96rem',
          cursor: 'pointer',
          boxShadow: isTeamPlan
            ? '0 8px 20px rgba(16, 185, 129, 0.35)'
            : '0 8px 20px rgba(37, 99, 235, 0.35)',
        }}
      >
        {signInCtaLabel}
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
          Payment received! Activating your ClaimPilot Pro account...
        </div>
      )}

      {/* White card container so PayPal's black Debit/Credit Card button & inline Visa/Mastercard form stay crisp */}
      {!sdkFailed && (
        <div
          style={{
            background: '#ffffff',
            borderRadius: '12px',
            padding: '14px 12px 10px',
            minHeight: sdkReady ? 'auto' : '124px',
          }}
        >
          <div style={{
            fontSize: '0.75rem',
            fontWeight: 700,
            color: '#334155',
            textAlign: 'center',
            marginBottom: '10px',
          }}>
            {passLabel}
          </div>
          {!sdkReady && (
            <div style={{ textAlign: 'center', color: '#475569', fontSize: '0.85rem', padding: '26px 0' }}>
              Loading secure Card &amp; PayPal checkout...
            </div>
          )}
          <div ref={containerRef} />
        </div>
      )}

      {/* Secondary option: Auto-renewing PayPal Subscription (Solo Pro plans) */}
      {!isTeamPlan && (
        <div style={{ textAlign: 'center', marginTop: '10px' }}>
          <button
            type="button"
            disabled={subLoading}
            onClick={handleAutoRenewSubscription}
            style={{
              background: sdkFailed ? 'linear-gradient(90deg, #0070ba 0%, #003087 100%)' : 'none',
              border: 'none',
              borderRadius: sdkFailed ? '10px' : '0',
              width: sdkFailed ? '100%' : 'auto',
              padding: sdkFailed ? '13px 18px' : '2px',
              color: sdkFailed ? '#ffffff' : '#93c5fd',
              fontSize: sdkFailed ? '0.95rem' : '0.8rem',
              fontWeight: sdkFailed ? 800 : 600,
              cursor: subLoading ? 'wait' : 'pointer',
              textDecoration: sdkFailed ? 'none' : 'underline',
            }}
          >
            {subLoading
              ? 'Opening PayPal Subscription...'
              : billingCycle === 'annual'
                ? 'Prefer automatic annual renewal? Subscribe via PayPal ($240/yr) →'
                : 'Prefer automatic monthly renewal? Subscribe via PayPal ($29/mo) →'}
          </button>
        </div>
      )}
    </div>
  );
}
