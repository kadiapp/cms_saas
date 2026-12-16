"use client";

import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/api/supabase';
import type { User } from '@supabase/supabase-js';

export const ANON_DAILY_LOOKUP_LIMIT = 3;
export const FREE_DAILY_LOOKUP_LIMIT = 5;
export const FREE_DAILY_PDF_LIMIT = 1;
export const FREE_MAX_SAVED_CLAIMS = 3;

export interface SubscriptionInfo {
  plan: 'free' | 'pro_monthly' | 'pro_annual' | 'team_monthly' | 'team_annual';
  status: 'active' | 'cancelled' | 'suspended' | 'expired' | 'inactive';
  paypal_subscription_id?: string | null;
  current_period_end?: string | null;
  team_seats?: number;
  team_member_emails?: string[];
}

export type GateReason = 'signup_required' | 'upgrade_required';

function isSubscriptionActive(sub?: SubscriptionInfo | null): boolean {
  if (!sub) return false;
  if (sub.plan === 'free') return false;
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

export function useSubscription() {
  const [user, setUser] = useState<User | null>(null);
  const [subscription, setSubscription] = useState<SubscriptionInfo>({
    plan: 'free',
    status: 'inactive',
  });
  const [loading, setLoading] = useState(true);
  const [paywallEnabled, setPaywallEnabled] = useState(false);
  const [dailyLookups, setDailyLookups] = useState(0);
  const [dailyPdfExports, setDailyPdfExports] = useState(0);
  const [dailyAiRuns, setDailyAiRuns] = useState(0);

  const fetchServerUsageAndStatus = useCallback(async (accessToken?: string) => {
    try {
      const headers: Record<string, string> = {};
      if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

      const res = await fetch('/api/usage/check', {
        method: 'GET',
        headers,
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json();
      if (typeof data?.paywallEnabled === 'boolean') {
        setPaywallEnabled(data.paywallEnabled);
      }
      if (data?.subscription) {
        setSubscription(data.subscription);
      }
      if (data?.usage) {
        setDailyLookups(Number(data.usage.lookup) || 0);
        setDailyPdfExports(Number(data.usage.pdf) || 0);
        setDailyAiRuns(Number(data.usage.ai) || 0);
      }
    } catch {
      // Non-fatal fallback
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const currentUser = session?.user ?? null;
      setUser(currentUser);

      if (currentUser) {
        const metaSub = currentUser.app_metadata?.subscription as SubscriptionInfo | undefined;
        if (metaSub) setSubscription(metaSub);
      } else {
        setSubscription({ plan: 'free', status: 'inactive' });
      }

      await fetchServerUsageAndStatus(session?.access_token);
    } finally {
      setLoading(false);
    }
  }, [fetchServerUsageAndStatus]);

  useEffect(() => {
    refresh();

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      const u = session?.user ?? null;
      setUser(u);
      if (u) {
        const metaSub = u.app_metadata?.subscription as SubscriptionInfo | undefined;
        if (metaSub) setSubscription(metaSub);
      } else {
        setSubscription({ plan: 'free', status: 'inactive' });
      }
      fetchServerUsageAndStatus(session?.access_token);
    });

    return () => {
      listener.subscription.unsubscribe();
    };
  }, [refresh, fetchServerUsageAndStatus]);

  const hasActivePaidPlan = isSubscriptionActive(subscription);
  // When paywall is disabled globally, every tool is unlocked & free
  const isPro = !paywallEnabled || hasActivePaidPlan;
  const lookupLimit = isPro
    ? Infinity
    : user
      ? FREE_DAILY_LOOKUP_LIMIT
      : ANON_DAILY_LOOKUP_LIMIT;

  // Keep refs so early setTimeout(..., 50) calls on mount never bypass server quota via stale closure
  const loadingRef = useRef(loading);
  const isProRef = useRef(isPro);
  loadingRef.current = loading;
  isProRef.current = isPro;

  /**
   * Server-side tamper-proof check & consume (survives Incognito / Private windows & cleared storage).
   */
  const consumeQuota = useCallback(
    async (kind: 'lookup' | 'pdf' | 'ai'): Promise<{
      allowed: boolean;
      reason?: GateReason;
      used: number;
      limit: number;
    }> => {
      // Only skip the server call once initial status has finished loading AND user is confirmed Pro/free-mode
      if (!loadingRef.current && isProRef.current) {
        return { allowed: true, used: 0, limit: Infinity };
      }

      try {
        const { data: { session } } = await supabase.auth.getSession();
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (session?.access_token) {
          headers.Authorization = `Bearer ${session.access_token}`;
        }

        const res = await fetch('/api/usage/check', {
          method: 'POST',
          headers,
          body: JSON.stringify({ kind, consume: true }),
          cache: 'no-store',
        });

        const data = await res.json();
        if (res.ok && typeof data?.allowed === 'boolean') {
          if (typeof data.paywallEnabled === 'boolean') {
            setPaywallEnabled(data.paywallEnabled);
          }
          if (typeof data.used === 'number') {
            if (kind === 'lookup') setDailyLookups(data.used);
            if (kind === 'pdf') setDailyPdfExports(data.used);
            if (kind === 'ai') setDailyAiRuns(data.used);
          }
          if (data.paywallEnabled === false || data.isPro) {
            return { allowed: true, used: 0, limit: Infinity };
          }
          return {
            allowed: data.allowed,
            reason: data.reason,
            used: data.used ?? 0,
            limit: data.limit ?? lookupLimit,
          };
        }
      } catch (err) {
        console.warn('[useSubscription] Server quota check fallback:', err);
      }

      // Safe fallback if offline/network hiccup
      const currentUsed = kind === 'lookup' ? dailyLookups : kind === 'pdf' ? dailyPdfExports : dailyAiRuns;
      const fallbackLimit =
        kind === 'lookup'
          ? user ? FREE_DAILY_LOOKUP_LIMIT : ANON_DAILY_LOOKUP_LIMIT
          : user ? 1 : 0;

      if (currentUsed >= fallbackLimit) {
        return {
          allowed: false,
          reason: user ? 'upgrade_required' : 'signup_required',
          used: currentUsed,
          limit: fallbackLimit,
        };
      }
      return { allowed: true, used: currentUsed + 1, limit: fallbackLimit };
    },
    [isPro, user, lookupLimit, dailyLookups, dailyPdfExports, dailyAiRuns]
  );

  const checkEdiExportAllowed = useCallback((): { allowed: boolean; reason?: GateReason } => {
    if (isPro) return { allowed: true };
    if (!user) return { allowed: false, reason: 'signup_required' };
    return { allowed: false, reason: 'upgrade_required' };
  }, [isPro, user]);

  return {
    user,
    subscription,
    paywallEnabled,
    hasActivePaidPlan,
    isPro,
    loading,
    dailyLookups,
    lookupLimit,
    remainingLookups: isPro ? Infinity : Math.max(0, lookupLimit - dailyLookups),
    dailyPdfExports,
    dailyAiRuns,
    consumeLookup: () => consumeQuota('lookup'),
    consumePdfExport: () => consumeQuota('pdf'),
    consumeAiAutofill: () => consumeQuota('ai'),
    checkEdiExportAllowed,
    refresh,
  };
}
