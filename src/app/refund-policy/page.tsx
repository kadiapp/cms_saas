import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: '14-Day Refund & Cancellation Policy | 1500 Claim Billing',
  description: 'Clear 14-day money-back guarantee and 1-click cancellation policy for ClaimPilot Pro and Clinic Team subscriptions.',
};

export default function RefundPolicyPage() {
  return (
    <div style={{ minHeight: '100vh', background: '#080a0f', color: '#f8fafc', padding: '44px 20px 80px', fontFamily: 'system-ui, -apple-system, sans-serif' }}>
      <div style={{ maxWidth: 820, margin: '0 auto', background: '#0f172a', padding: '40px', borderRadius: '14px', border: '1px solid #1e293b' }}>
        <Link href="/" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: '#60a5fa', textDecoration: 'none', marginBottom: 24, fontSize: '0.9rem', fontWeight: 600 }}>
          &larr; Back to Home
        </Link>

        <h1 style={{ fontSize: '2rem', fontWeight: 800, marginBottom: '8px', color: '#fff' }}>Refund &amp; Cancellation Policy</h1>
        <p style={{ color: '#94a3b8', marginBottom: '28px' }}>Last Updated: December 2026</p>

        <div style={{ padding: '18px 20px', borderRadius: '10px', background: 'rgba(16, 185, 129, 0.1)', border: '1px solid rgba(16, 185, 129, 0.35)', marginBottom: '28px', color: '#d1fae5', lineHeight: 1.6 }}>
          <strong style={{ color: '#34d399', fontSize: '1.02rem' }}>14-Day 100% Money-Back Guarantee:</strong> If ClaimPilot Pro or Clinic Team does not save your billing team time or meet your expectations, request a full refund within <strong>14 calendar days</strong> of your initial purchase — no hassle and no phone calls required.
        </div>

        <div style={{ lineHeight: 1.7, color: '#cbd5e1', display: 'flex', flexDirection: 'column', gap: '22px' }}>
          <section>
            <h2 style={{ color: '#fff', fontSize: '1.22rem', marginBottom: '10px' }}>1. 14-Day Refund Eligibility</h2>
            <ul style={{ paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <li><strong>First-Time Purchases:</strong> All first-time Solo Pro (Monthly or Annual) and Clinic Team (Monthly or Annual) purchases are eligible for a 100% refund within <strong>14 calendar days</strong> of the payment date.</li>
              <li><strong>Duplicate or Accidental Charges:</strong> If you are accidentally billed twice or forgot to cancel a recurring renewal, contact us within 14 days of the charge and we will promptly refund the duplicate or unwanted renewal.</li>
              <li><strong>After 14 Days:</strong> For recurring plans canceled after the 14-day window, no partial prorated refunds are issued for the unused portion of the current billing cycle, but you retain full Pro/Team access through the end of the period you already paid for.</li>
            </ul>
          </section>

          <section>
            <h2 style={{ color: '#fff', fontSize: '1.22rem', marginBottom: '10px' }}>2. How to Request a Refund</h2>
            <p>You can request a refund in under 60 seconds using either method:</p>
            <ul style={{ paddingLeft: '20px', marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <li>Submit the <Link href="/contact?topic=refund" style={{ color: '#60a5fa' }}>Contact &amp; Support Form</Link> (select <em>&ldquo;14-Day Refund Request&rdquo;</em>) with the email address linked to your account.</li>
              <li>Or email us directly at <a href="mailto:contact@cms1500claimbilling.com" style={{ color: '#60a5fa' }}>contact@cms1500claimbilling.com</a> with your account email and PayPal/card transaction date.</li>
            </ul>
            <p style={{ marginTop: '10px' }}>Approved refunds are issued back to your original payment method (Visa, Mastercard, Amex, Discover, or PayPal) within <strong>3–5 business days</strong> depending on your card issuer.</p>
          </section>

          <section>
            <h2 style={{ color: '#fff', fontSize: '1.22rem', marginBottom: '10px' }}>3. How to Cancel Your Subscription (1-Click Self-Service)</h2>
            <p>We never lock you into contracts or force phone cancellations:</p>
            <ol style={{ paddingLeft: '20px', marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <li>Sign in and open <Link href="/app/settings" style={{ color: '#60a5fa' }}>Settings</Link>.</li>
              <li>Click <strong>&ldquo;Cancel Subscription&rdquo;</strong> in your Billing section.</li>
              <li>Auto-renewal stops immediately. Your Pro or Clinic Team access stays active until the end of your current paid billing period.</li>
            </ol>
            <p style={{ marginTop: '8px', color: '#94a3b8', fontSize: '0.9rem' }}>
              Note: One-time 30-Day Passes and Annual Passes purchased via Card Guest Checkout do <strong>not</strong> auto-renew — there is nothing to cancel.
            </p>
          </section>

          <section>
            <h2 style={{ color: '#fff', fontSize: '1.22rem', marginBottom: '10px' }}>4. Billing Disputes &amp; Fast Resolution</h2>
            <p>If you ever notice an unfamiliar charge or billing issue, please contact us first at <a href="mailto:contact@cms1500claimbilling.com" style={{ color: '#60a5fa' }}>contact@cms1500claimbilling.com</a> or via <Link href="/contact?topic=billing" style={{ color: '#60a5fa' }}>/contact</Link>. We resolve billing and refund requests directly within 1 business day — much faster than opening a card or PayPal dispute.</p>
          </section>

          <hr style={{ borderColor: '#1e293b', margin: '10px 0' }} />

          <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '0.9rem' }}>
            <Link href="/terms" style={{ color: '#60a5fa', textDecoration: 'none', fontWeight: 600 }}>Terms &amp; Subscription Policy →</Link>
            <Link href="/privacy" style={{ color: '#60a5fa', textDecoration: 'none', fontWeight: 600 }}>Privacy Policy &amp; HIPAA BAA →</Link>
            <Link href="/contact" style={{ color: '#34d399', textDecoration: 'none', fontWeight: 600 }}>Contact Support →</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
