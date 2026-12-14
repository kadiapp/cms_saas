/**
 * One-command PayPal Product & Subscription Plan setup script.
 * Creates:
 *   1. PayPal Product: "ClaimPilot Pro (1500 Claim Billing)"
 *   2. Monthly Plan: $29.00 / month
 *   3. Annual Plan:  $240.00 / year
 *
 * Usage:
 *   PAYPAL_ENV=live PAYPAL_CLIENT_ID=... PAYPAL_CLIENT_SECRET=... node scripts/setup-paypal-plans.mjs
 *   (or set them in .env.local and run: node scripts/setup-paypal-plans.mjs)
 */

import fs from 'node:fs';
import path from 'node:path';

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const line of fs.readFileSync(filePath, 'utf-8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx !== -1) {
      const k = trimmed.slice(0, idx).trim();
      const v = trimmed.slice(idx + 1).trim();
      if (!process.env[k]) process.env[k] = v;
    }
  }
}

loadEnvFile(path.resolve(process.cwd(), '.env.local'));

const ENV = (process.env.PAYPAL_ENV || 'sandbox').toLowerCase();
const BASE_URL = ENV === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
const CLIENT_ID = process.env.PAYPAL_CLIENT_ID;
const CLIENT_SECRET = process.env.PAYPAL_CLIENT_SECRET;

if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error('Missing PAYPAL_CLIENT_ID or PAYPAL_CLIENT_SECRET in environment / .env.local');
  process.exit(1);
}

async function getToken() {
  const auth = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64');
  const res = await fetch(`${BASE_URL}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`OAuth error: ${JSON.stringify(data)}`);
  return data.access_token;
}

async function paypalPost(token, endpoint, body) {
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`PayPal ${endpoint} error (${res.status}): ${JSON.stringify(data)}`);
  return data;
}

(async () => {
  console.log(`Connecting to PayPal (${ENV.toUpperCase()}): ${BASE_URL}`);
  const token = await getToken();

  // 1. Create Product
  const product = await paypalPost(token, '/v1/catalogs/products', {
    name: 'ClaimPilot Pro — 1500 Claim Billing',
    description: 'Unlimited CPT/ICD-10/NCCI/LCD medical coding lookups, CMS-1500 PDF & EDI 837P exports, and AI Auto-Fill.',
    type: 'SERVICE',
    category: 'SOFTWARE',
    home_url: 'https://cms1500claimbilling.com/pricing',
  });
  console.log('Created Product:', product.id);

  // 2. Create Monthly Plan ($29/mo)
  const monthlyPlan = await paypalPost(token, '/v1/billing/plans', {
    product_id: product.id,
    name: 'ClaimPilot Pro Monthly ($29/mo)',
    description: 'Unlimited medical coding lookups, CMS-1500 PDF & EDI 837P exports, and AI Auto-Fill.',
    status: 'ACTIVE',
    billing_cycles: [
      {
        frequency: { interval_unit: 'MONTH', interval_count: 1 },
        tenure_type: 'REGULAR',
        sequence: 1,
        total_cycles: 0,
        pricing_scheme: {
          fixed_price: { value: '29.00', currency_code: 'USD' },
        },
      },
    ],
    payment_preferences: {
      auto_bill_outstanding: true,
      setup_fee_failure_action: 'CONTINUE',
      payment_failure_threshold: 3,
    },
  });

  // 3. Create Annual Plan ($240/yr)
  const annualPlan = await paypalPost(token, '/v1/billing/plans', {
    product_id: product.id,
    name: 'ClaimPilot Pro Annual ($240/yr)',
    description: 'Save 31% with annual clinic billing. Unlimited lookups, PDF & EDI 837P exports, and AI Auto-Fill.',
    status: 'ACTIVE',
    billing_cycles: [
      {
        frequency: { interval_unit: 'YEAR', interval_count: 1 },
        tenure_type: 'REGULAR',
        sequence: 1,
        total_cycles: 0,
        pricing_scheme: {
          fixed_price: { value: '240.00', currency_code: 'USD' },
        },
      },
    ],
    payment_preferences: {
      auto_bill_outstanding: true,
      setup_fee_failure_action: 'CONTINUE',
      payment_failure_threshold: 3,
    },
  });

  console.log('\n✅ SUCCESS! Add these to Vercel Environment Variables (and .env.local):\n');
  console.log(`PAYPAL_ENV=${ENV}`);
  console.log(`PAYPAL_PLAN_MONTHLY_ID=${monthlyPlan.id}`);
  console.log(`PAYPAL_PLAN_ANNUAL_ID=${annualPlan.id}`);
})();
