"use client";

import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/api/supabase';
import type { User } from '@supabase/supabase-js';

export const ANON_DAILY_LOOKUP_LIMIT = 3;
export const FREE_DAILY_LOOKUP_LIMIT = 5;
export const FREE_DAILY_PDF_LIMIT = 1;
export const FREE_MAX_SAVED_CLAIMS = 3;

export interface SubscriptionInfo {
  plan: 'free' | 'pro_monthly' | 'pro_annual';
  status: 'active' | 'cancelled' | 'suspended' | 'expired' | 'inactive';
  paypal_subscription_id?: string | null;
  current_period_end?: string | null;
}

export type GateReason = 'signup_required' | 'upgrade_required';

function getTodayKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function readDailyCounter(storageKey: string): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    if (parsed.date === getTodayKey()) {
      return Number(parsed.count) || 0;
    }
    return 0;
  } catch {
    return 0;
  }
}

function incrementDailyCounter(storageKey: string): number {
  if (typeof window === 'undefined') return 0;
  const today = getTodayKey();
  const next = readDailyCounter(storageKey) + 1;
  try {
    localStorage.setItem(storageKey, JSON.stringify({ date: today, count: next }));
  } catch {}
  return next;
}

function isSubscriptionActive(sub?: SubscriptionInfo | null): boolean {
  if (!sub) return false;
  if (sub.plan === 'free') return false;
  if (sub.status === 'active') {
    if (sub.current_period_end) {
      return new Date(sub.current_period_end).getTime() > Date.now();
    }
    return true;
  }
  // Allow cancelled subscriptions to keep Pro access until current_period_end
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
  const [dailyLookups, setDailyLookups] = useState(0);
  const [dailyPdfExports, setDailyPdfExports] = useState(0);
  const [dailyAiRuns, setDailyAiRuns] = useState(0);

  const syncLocalCounters = useCallback(() => {
    setDailyLookups(readDailyCounter('cp_daily_lookups'));
    setDailyPdfExports(readDailyCounter('cp_daily_pdfs'));
    setDailyAiRuns(readDailyCounter('cp_daily_ai_runs'));
  }, []);

  const fetchServerStatus = useCallback(async (accessToken: string) => {
    try {
      const res = await fetch('/api/subscription/status', {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.subscription) {
        setSubscription(data.subscription);
      }
    } catch {
      // Fall back silently to JWT app_metadata
    }
  }, []);

  const refresh = useCallback(async () => {
    syncLocalCounters();
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const currentUser = session?.user ?? null;
      setUser(currentUser);

      if (currentUser) {
        const metaSub = currentUser.app_metadata?.subscription as SubscriptionInfo | undefined;
        if (metaSub) {
          setSubscription(metaSub);
        }
        if (session?.access_token) {
          await fetchServerStatus(session.access_token);
        }
      } else {
        setSubscription({ plan: 'free', status: 'inactive' });
      }
    } finally {
      setLoading(false);
    }
  }, [fetchServerStatus, syncLocalCounters]);

  useEffect(() => {
    refresh();

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      const u = session?.user ?? null;
      setUser(u);
      if (u) {
        const metaSub = u.app_metadata?.subscription as SubscriptionInfo | undefined;
        if (metaSub) setSubscription(metaSub);
        if (session?.access_token) {
          fetchServerStatus(session.access_token);
        }
      } else {
        setSubscription({ plan: 'free', status: 'inactive' });
      }
    });

    return () => {
      listener.subscription.unsubscribe();
    };
  }, [refresh, fetchServerStatus]);

  const isPro = isSubscriptionActive(subscription);
  const lookupLimit = isPro
    ? Infinity
    : user
      ? FREE_DAILY_LOOKUP_LIMIT
      : ANON_DAILY_LOOKUP_LIMIT;

  const checkLookupAllowed = useCallback((): {
    allowed: boolean;
    reason?: GateReason;
    used: number;
    limit: number;
  } => {
    const used = readDailyCounter('cp_daily_lookups');
    if (isPro) return { allowed: true, used, limit: Infinity };

    if (!user && used >= ANON_DAILY_LOOKUP_LIMIT) {
      return {
        allowed: false,
        reason: 'signup_required',
        used,
        limit: ANON_DAILY_LOOKUP_LIMIT,
      };
    }

    if (user && used >= FREE_DAILY_LOOKUP_LIMIT) {
      return {
        allowed: false,
        reason: 'upgrade_required',
        used,
        limit: FREE_DAILY_LOOKUP_LIMIT,
      };
    }

    return { allowed: true, used, limit: lookupLimit };
  }, [isPro, user, lookupLimit]);

  const recordLookup = useCallback(() => {
    const next = incrementDailyCounter('cp_daily_lookups');
    setDailyLookups(next);
    return next;
  }, []);

  const checkPdfExportAllowed = useCallback((): { allowed: boolean; reason?: GateReason } => {
    if (isPro) return { allowed: true };
    if (!user) return { allowed: false, reason: 'signup_required' };
    const used = readDailyCounter('cp_daily_pdfs');
    if (used >= FREE_DAILY_PDF_LIMIT) {
      return { allowed: false, reason: 'upgrade_required' };
    }
    return { allowed: true };
  }, [isPro, user]);

  const recordPdfExport = useCallback(() => {
    const next = incrementDailyCounter('cp_daily_pdfs');
    setDailyPdfExports(next);
    return next;
  }, []);

  const checkEdiExportAllowed = useCallback((): { allowed: boolean; reason?: GateReason } => {
    if (isPro) return { allowed: true };
    if (!user) return { allowed: false, reason: 'signup_required' };
    return { allowed: false, reason: 'upgrade_required' };
  }, [isPro, user]);

  const checkAiAutofillAllowed = useCallback((): { allowed: boolean; reason?: GateReason } => {
    if (isPro) return { allowed: true };
    if (!user) return { allowed: false, reason: 'signup_required' };
    const used = readDailyCounter('cp_daily_ai_runs');
    if (used >= 1) return { allowed: false, reason: 'upgrade_required' };
    return { allowed: true };
  }, [isPro, user]);

  const recordAiAutofill = useCallback(() => {
    const next = incrementDailyCounter('cp_daily_ai_runs');
    setDailyAiRuns(next);
    return next;
  }, []);

  return {
    user,
    subscription,
    isPro,
    loading,
    dailyLookups,
    lookupLimit,
    remainingLookups: isPro ? Infinity : Math.max(0, lookupLimit - dailyLookups),
    dailyPdfExports,
    dailyAiRuns,
    checkLookupAllowed,
    recordLookup,
    checkPdfExportAllowed,
    recordPdfExport,
    checkEdiExportAllowed,
    checkAiAutofillAllowed,
    recordAiAutofill,
    refresh,
  };
}
