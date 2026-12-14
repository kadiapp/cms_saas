/**
 * PayPal Subscriptions REST API Helper (v1)
 * Supports both Sandbox (default when PAYPAL_ENV !== 'live') and Live production.
 */

export function getPayPalBaseUrl(): string {
  const env = (process.env.PAYPAL_ENV || 'sandbox').toLowerCase();
  return env === 'live'
    ? 'https://api-m.paypal.com'
    : 'https://api-m.sandbox.paypal.com';
}

export function getPayPalPlanId(billingCycle: 'monthly' | 'annual'): string {
  const id =
    billingCycle === 'annual'
      ? process.env.PAYPAL_PLAN_ANNUAL_ID
      : process.env.PAYPAL_PLAN_MONTHLY_ID;

  if (!id) {
    throw new Error(
      `Missing ${billingCycle === 'annual' ? 'PAYPAL_PLAN_ANNUAL_ID' : 'PAYPAL_PLAN_MONTHLY_ID'} environment variable`
    );
  }
  return id.trim();
}

export function resolvePlanTypeFromPayPalPlanId(planId?: string | null): 'pro_monthly' | 'pro_annual' {
  if (planId && process.env.PAYPAL_PLAN_ANNUAL_ID && planId === process.env.PAYPAL_PLAN_ANNUAL_ID.trim()) {
    return 'pro_annual';
  }
  return 'pro_monthly';
}

export async function getPayPalAccessToken(): Promise<string> {
  const clientId = process.env.PAYPAL_CLIENT_ID;
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new Error('PayPal is not configured yet (missing PAYPAL_CLIENT_ID or PAYPAL_CLIENT_SECRET)');
  }

  const baseUrl = getPayPalBaseUrl();
  const basicAuth = Buffer.from(`${clientId.trim()}:${clientSecret.trim()}`).toString('base64');

  const res = await fetch(`${baseUrl}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basicAuth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
    cache: 'no-store',
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`PayPal OAuth failed (${res.status}): ${errText}`);
  }

  const data = await res.json();
  return data.access_token as string;
}

export async function createPayPalSubscription(opts: {
  billingCycle: 'monthly' | 'annual';
  userId: string;
  userEmail?: string;
  returnUrl: string;
  cancelUrl: string;
}): Promise<{ subscriptionId: string; approveUrl: string }> {
  const accessToken = await getPayPalAccessToken();
  const baseUrl = getPayPalBaseUrl();
  const planId = getPayPalPlanId(opts.billingCycle);

  const payload: Record<string, any> = {
    plan_id: planId,
    custom_id: opts.userId,
    application_context: {
      brand_name: '1500 Claim Billing',
      locale: 'en-US',
      shipping_preference: 'NO_SHIPPING',
      user_action: 'SUBSCRIBE_NOW',
      payment_method: {
        payer_selected: 'PAYPAL',
        payee_preferred: 'IMMEDIATE_PAYMENT_REQUIRED',
      },
      return_url: opts.returnUrl,
      cancel_url: opts.cancelUrl,
    },
  };

  if (opts.userEmail) {
    payload.subscriber = {
      email_address: opts.userEmail,
    };
  }

  const res = await fetch(`${baseUrl}/v1/billing/subscriptions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify(payload),
    cache: 'no-store',
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.message || data?.error_description || `PayPal create subscription failed (${res.status})`);
  }

  const approveLink = Array.isArray(data.links)
    ? data.links.find((l: any) => l.rel === 'approve')?.href
    : null;

  if (!approveLink) {
    throw new Error('PayPal did not return an approval URL');
  }

  return {
    subscriptionId: data.id,
    approveUrl: approveLink,
  };
}

export interface PayPalSubscriptionDetails {
  id: string;
  status: string; // APPROVAL_PENDING | APPROVED | ACTIVE | SUSPENDED | CANCELLED | EXPIRED
  plan_id: string;
  custom_id?: string;
  subscriber?: {
    payer_id?: string;
    email_address?: string;
  };
  billing_info?: {
    next_billing_time?: string;
    last_payment?: {
      time?: string;
    };
  };
}

export async function getPayPalSubscription(subscriptionId: string): Promise<PayPalSubscriptionDetails> {
  const accessToken = await getPayPalAccessToken();
  const baseUrl = getPayPalBaseUrl();

  const res = await fetch(`${baseUrl}/v1/billing/subscriptions/${encodeURIComponent(subscriptionId)}`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    cache: 'no-store',
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.message || `Failed to fetch PayPal subscription (${res.status})`);
  }

  return data as PayPalSubscriptionDetails;
}

export async function cancelPayPalSubscription(subscriptionId: string, reason = 'Cancelled by subscriber in Settings'): Promise<void> {
  const accessToken = await getPayPalAccessToken();
  const baseUrl = getPayPalBaseUrl();

  const res = await fetch(`${baseUrl}/v1/billing/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ reason }),
    cache: 'no-store',
  });

  if (!res.ok && res.status !== 204) {
    const errText = await res.text();
    throw new Error(`Failed to cancel PayPal subscription (${res.status}): ${errText}`);
  }
}

export async function verifyPayPalWebhookSignature(
  headers: Headers,
  webhookEvent: any
): Promise<boolean> {
  const webhookId = process.env.PAYPAL_WEBHOOK_ID;
  if (!webhookId) {
    console.warn('[PayPal Webhook] PAYPAL_WEBHOOK_ID is not set — skipping cryptographic signature verification');
    return false;
  }

  const transmissionId = headers.get('paypal-transmission-id');
  const transmissionTime = headers.get('paypal-transmission-time');
  const certUrl = headers.get('paypal-cert-url');
  const authAlgo = headers.get('paypal-auth-algo');
  const transmissionSig = headers.get('paypal-transmission-sig');

  if (!transmissionId || !transmissionTime || !certUrl || !authAlgo || !transmissionSig) {
    return false;
  }

  const accessToken = await getPayPalAccessToken();
  const baseUrl = getPayPalBaseUrl();

  const res = await fetch(`${baseUrl}/v1/notifications/verify-webhook-signature`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      auth_algo: authAlgo,
      cert_url: certUrl,
      transmission_id: transmissionId,
      transmission_sig: transmissionSig,
      transmission_time: transmissionTime,
      webhook_id: webhookId.trim(),
      webhook_event: webhookEvent,
    }),
    cache: 'no-store',
  });

  if (!res.ok) return false;
  const data = await res.json();
  return data?.verification_status === 'SUCCESS';
}

export function mapPayPalStatusToLocal(
  status?: string
): 'active' | 'cancelled' | 'suspended' | 'expired' | 'inactive' {
  switch ((status || '').toUpperCase()) {
    case 'ACTIVE':
    case 'APPROVED':
      return 'active';
    case 'CANCELLED':
      return 'cancelled';
    case 'SUSPENDED':
      return 'suspended';
    case 'EXPIRED':
      return 'expired';
    default:
      return 'inactive';
  }
}

export type OrderBillingCycle = 'monthly' | 'annual' | 'team_monthly' | 'team_annual';

const ORDER_CATALOG: Record<OrderBillingCycle, { amount: string; description: string; days: number; seats: number }> = {
  monthly: {
    amount: '29.00',
    description: 'ClaimPilot Pro — 30-Day Pass (Unlimited Access)',
    days: 30,
    seats: 1,
  },
  annual: {
    amount: '240.00',
    description: 'ClaimPilot Pro — 1-Year Pass (365 Days Unlimited Access)',
    days: 365,
    seats: 1,
  },
  team_monthly: {
    amount: '79.00',
    description: 'ClaimPilot Clinic Team — 30-Day Pass (Up to 5 Billers)',
    days: 30,
    seats: 5,
  },
  team_annual: {
    amount: '690.00',
    description: 'ClaimPilot Clinic Team — 1-Year Pass (Up to 5 Billers, Save 27%)',
    days: 365,
    seats: 5,
  },
};

export function getOrderSpec(cycle: OrderBillingCycle) {
  return ORDER_CATALOG[cycle] || ORDER_CATALOG.monthly;
}

/**
 * PayPal Orders API v2 (One-Time Buy Now — enables direct Visa/Mastercard/Amex
 * guest checkout with ZERO PayPal account required).
 */
export async function createPayPalOrder(opts: {
  billingCycle: OrderBillingCycle;
  userId: string;
}): Promise<{ id: string }> {
  const accessToken = await getPayPalAccessToken();
  const baseUrl = getPayPalBaseUrl();
  const spec = getOrderSpec(opts.billingCycle);

  const res = await fetch(`${baseUrl}/v2/checkout/orders`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      intent: 'CAPTURE',
      purchase_units: [
        {
          reference_id: opts.billingCycle,
          custom_id: `${opts.userId}|${opts.billingCycle}`,
          description: spec.description,
          amount: {
            currency_code: 'USD',
            value: spec.amount,
          },
        },
      ],
      application_context: {
        brand_name: '1500 Claim Billing',
        landing_page: 'BILLING',
        shipping_preference: 'NO_SHIPPING',
        user_action: 'PAY_NOW',
      },
    }),
    cache: 'no-store',
  });

  const data = await res.json();
  if (!res.ok || !data?.id) {
    throw new Error(data?.message || `PayPal create order failed (${res.status})`);
  }

  return { id: data.id };
}

export async function capturePayPalOrder(orderId: string): Promise<any> {
  const accessToken = await getPayPalAccessToken();
  const baseUrl = getPayPalBaseUrl();

  const res = await fetch(`${baseUrl}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    cache: 'no-store',
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.message || `PayPal capture order failed (${res.status})`);
  }

  return data;
}
