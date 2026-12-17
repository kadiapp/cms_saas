import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Terms of Service & Subscription Policy | 1500 Claim Billing',
  description: 'Terms of Service, Subscription Billing Terms, Clinic Team Seat Licensing, and Official CMS/AMA Disclaimers for 1500 Claim Billing.',
};

export default function TermsPage() {
  return (
    <div style={{ minHeight: '100vh', background: '#080a0f', color: '#f8fafc', padding: '44px 20px 80px', fontFamily: 'system-ui, -apple-system, sans-serif' }}>
      <div style={{ maxWidth: 820, margin: '0 auto', background: '#0f172a', padding: '40px', borderRadius: '14px', border: '1px solid #1e293b' }}>
        <Link href="/" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: '#60a5fa', textDecoration: 'none', marginBottom: 24, fontSize: '0.9rem', fontWeight: 600 }}>
          &larr; Back to Home
        </Link>

        <h1 style={{ fontSize: '2rem', fontWeight: 800, marginBottom: '8px', color: '#fff' }}>Terms of Service &amp; Subscription Policy</h1>
        <p style={{ color: '#94a3b8', marginBottom: '30px' }}>Last Updated: December 2026</p>

        <div style={{ lineHeight: 1.7, color: '#cbd5e1', display: 'flex', flexDirection: 'column', gap: '22px' }}>
          <section>
            <h2 style={{ color: '#fff', fontSize: '1.22rem', marginBottom: '10px' }}>1. Acceptance of Terms</h2>
            <p>By accessing or using <strong>1500 Claim Billing</strong> (&ldquo;ClaimPilot,&rdquo; &ldquo;we,&rdquo; &ldquo;our,&rdquo; or the &ldquo;Service&rdquo;) at <code>cms1500claimbilling.com</code>, you agree to be bound by these Terms of Service, our <Link href="/privacy" style={{ color: '#60a5fa' }}>Privacy Policy &amp; HIPAA BAA</Link>, and our <Link href="/refund-policy" style={{ color: '#60a5fa' }}>14-Day Refund &amp; Cancellation Policy</Link>.</p>
          </section>

          <section>
            <h2 style={{ color: '#fff', fontSize: '1.22rem', marginBottom: '10px' }}>2. Subscription Plans, Billing &amp; Cancellation</h2>
            <ul style={{ paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <li><strong>Free Tier:</strong> Includes limited daily coding lookups (3/day for guests, 5/day for free signed-in accounts), up to 3 saved claims, and 1 PDF claim export per day for evaluation purposes.</li>
              <li><strong>ClaimPilot Pro (Solo Biller):</strong> Available at <strong>$29/month</strong> or <strong>$240/year</strong> ($20/month equivalent) for 1 individual user seat, unlocking unlimited coding lookups, 2027 GPCI locality pricing, Box 24D NDC crosswalks, JW/JZ wastage calculator, full Medicare LCD/NCD lists, unlimited AI Auto-Coder runs, and unlimited CMS-1500 PDF &amp; ANSI 5010 EDI 837P exports.</li>
              <li><strong>Clinic / Billing Team Plan:</strong> Available at <strong>$79/month</strong> or <strong>$690/year</strong> for up to <strong>5 authorized billing staff seats</strong> managed under one clinic account in <Link href="/app/settings" style={{ color: '#60a5fa' }}>Settings</Link>.</li>
              <li><strong>Payment Methods:</strong> Payments are securely processed via PayPal and accept major credit/debit cards (Visa, Mastercard, American Express, Discover) as well as PayPal accounts. We never store your credit card numbers on our servers.</li>
              <li><strong>Auto-Renewal vs. One-Time Passes:</strong> Recurring PayPal Subscriptions renew automatically at the end of each monthly or annual cycle unless canceled beforehand in <Link href="/app/settings" style={{ color: '#60a5fa' }}>Settings</Link>. Direct card checkout 30-Day or Annual Passes do not auto-renew.</li>
              <li><strong>14-Day Money-Back Guarantee:</strong> First-time paid purchases are eligible for a full 14-day refund. See our <Link href="/refund-policy" style={{ color: '#60a5fa' }}>Refund Policy</Link> for full details.</li>
            </ul>
          </section>

          <section>
            <h2 style={{ color: '#fff', fontSize: '1.22rem', marginBottom: '10px' }}>3. Medical Billing &amp; Clinical Coding Disclaimer</h2>
            <p>1500 Claim Billing provides reference lookup tools, automated NCCI/MUE/LCD validation checks, Medicare fee schedule calculations, and AI-assisted code extraction strictly for <strong>informational and administrative workflow support</strong>. We do not provide medical, legal, or payer-auditing advice. Commercial payer policies, state Medicaid rules, and MAC local determinations vary by plan and date of service. The licensed healthcare provider and certified medical biller remain solely responsible for verifying code accuracy, medical necessity documentation, and claim compliance prior to submission.</p>
          </section>

          <section>
            <h2 style={{ color: '#fff', fontSize: '1.22rem', marginBottom: '10px' }}>4. Acceptable Use &amp; Account Licensing</h2>
            <ul style={{ paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <li>Solo Pro accounts are licensed for a single individual user and may not be shared across multiple staff members (please use the 5-seat Clinic Team plan for multi-biller offices).</li>
              <li>Automated scraping, bulk harvesting, reselling, or reverse-engineering of our databases or APIs is strictly prohibited.</li>
            </ul>
          </section>

          <section>
            <h2 style={{ color: '#fff', fontSize: '1.22rem', marginBottom: '10px' }}>5. Official Data Attributions &amp; Intellectual Property</h2>
            <p>CPT® codes and descriptions are copyrighted by the American Medical Association (AMA). All rights reserved. Medicare Physician Fee Schedules (MPFS/RVU), GPCI localities, Part B ASP Drug Pricing, CLFS, DMEPOS, NCCI PTP edits, MUE limits, HCPCS Level II, ICD-10-CM, Place of Service codes, and NPPES data are derived from official public releases by CMS.gov, CDC/NCHS, FDA (OpenFDA), NUCC, and X12.</p>
          </section>

          <section>
            <h2 style={{ color: '#fff', fontSize: '1.22rem', marginBottom: '10px' }}>6. Limitation of Liability</h2>
            <p>To the maximum extent permitted by applicable law, 1500 Claim Billing shall not be liable for any denied insurance claims, delayed reimbursements, lost revenue, or indirect/consequential damages arising from your use of the Service. Our total cumulative liability for any claim arising out of or relating to the Service shall not exceed the total subscription fees paid by you during the twelve (12) months preceding the claim.</p>
          </section>

          <section>
            <h2 style={{ color: '#fff', fontSize: '1.22rem', marginBottom: '10px' }}>7. Contact Information</h2>
            <p>Questions about these Terms or your subscription? Contact us anytime at <a href="mailto:contact@cms1500claimbilling.com" style={{ color: '#60a5fa' }}>contact@cms1500claimbilling.com</a> or via our <Link href="/contact" style={{ color: '#60a5fa' }}>Contact Support page</Link>.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
