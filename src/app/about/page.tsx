import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'About & Official 2027 CMS Data Sources | 1500 Claim Billing',
  description: 'Learn about 1500 Claim Billing (ClaimPilot), our privacy-first architecture, and the official 2027 CMS, X12, FDA, and NUCC medical billing datasets powering our platform.',
};

const DATA_SOURCES = [
  { name: 'CY 2027 Medicare Physician Fee Schedule (RVU27A)', source: 'CMS.gov', coverage: '8,055 CPT/HCPCS codes + all 109 US GPCI localities + Global Days' },
  { name: 'Medicare Clinical Lab (CLFS) & CY 2027 DMEPOS Fees', source: 'CMS.gov', coverage: '1,990 lab codes + 2,067 DMEPOS items + 139 CLIA-waived tests' },
  { name: '2027-Q1 Medicare Part B ASP Drug Pricing & NDC Crosswalk', source: 'CMS.gov + OpenFDA', coverage: '935 ASP+6% drug rates + 7,642 CMS 11-digit NDCs + live OpenFDA API' },
  { name: '2027-Q1 NCCI PTP Bundling Edits & MUE Limits', source: 'CMS.gov (v33.0r0)', coverage: '1.73M+ active NCCI pairs + 15,578 Practitioner, DME & Outpatient MUEs' },
  { name: 'FY 2027 ICD-10-CM & Jan 2027 HCPCS / Modifiers', source: 'CMS.gov + CDC/NCHS', coverage: '75,025 diagnosis codes + 21,984 CPT/HCPCS codes + 409 active modifiers' },
  { name: 'ERA 835 CARC & RARC Denial / Remark Codes', source: 'X12.org', coverage: '1,461 official active claim adjustment & remittance remark codes' },
  { name: 'Medicare LCD & NCD Medical Necessity Coverage', source: 'CMS MCD', coverage: '3,415 CPT LCD diagnosis sets + official CMS preventive & specialty NCDs' },
  { name: 'CMS Place of Service (POS), NUCC Taxonomies & NPPES NPI', source: 'CMS.gov + NUCC.org', coverage: '52 official POS codes + 883 taxonomies + live 8M+ NPI Registry' },
];

export default function AboutPage() {
  return (
    <div style={{ minHeight: '100vh', background: '#080a0f', color: '#f8fafc', padding: '44px 20px 80px', fontFamily: 'system-ui, -apple-system, sans-serif' }}>
      <div style={{ maxWidth: 920, margin: '0 auto', background: '#0f172a', padding: '40px', borderRadius: '14px', border: '1px solid #1e293b' }}>
        <Link href="/" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: '#60a5fa', textDecoration: 'none', marginBottom: 24, fontSize: '0.9rem', fontWeight: 600 }}>
          &larr; Back to Home
        </Link>

        <h1 style={{ fontSize: '2.1rem', fontWeight: 800, marginBottom: '12px', color: '#fff' }}>About 1500 Claim Billing</h1>
        <p style={{ color: '#cbd5e1', fontSize: '1.02rem', lineHeight: 1.65, marginBottom: '32px' }}>
          <strong>1500 Claim Billing (ClaimPilot)</strong> was built to give independent US medical billers, clinics, surgery centers, and coding agencies fast, accurate access to official CMS-1500 claim preparation, 2027 Medicare reimbursement lookup, NCCI bundling checks, and medical necessity verification — at a fraction of legacy enterprise software costs.
        </p>

        <h2 style={{ fontSize: '1.3rem', fontWeight: 700, color: '#fff', marginBottom: '14px' }}>Verified Official 2027 Data Sources</h2>
        <p style={{ color: '#94a3b8', fontSize: '0.92rem', marginBottom: '18px' }}>
          Every fee schedule, edit pair, drug rate, and policy rule in our platform is sourced directly from official US federal and standards-body releases — never guessed or placeholder data:
        </p>

        <div style={{ overflowX: 'auto', marginBottom: '34px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #334155', textAlign: 'left', color: '#93c5fd' }}>
                <th style={{ padding: '10px 12px' }}>Dataset</th>
                <th style={{ padding: '10px 12px' }}>Official Source</th>
                <th style={{ padding: '10px 12px' }}>Live Coverage</th>
              </tr>
            </thead>
            <tbody>
              {DATA_SOURCES.map((row) => (
                <tr key={row.name} style={{ borderBottom: '1px solid #1e293b' }}>
                  <td style={{ padding: '11px 12px', fontWeight: 700, color: '#f8fafc' }}>{row.name}</td>
                  <td style={{ padding: '11px 12px', color: '#34d399', whiteSpace: 'nowrap', fontWeight: 600 }}>{row.source}</td>
                  <td style={{ padding: '11px 12px', color: '#cbd5e1' }}>{row.coverage}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h2 style={{ fontSize: '1.3rem', fontWeight: 700, color: '#fff', marginBottom: '12px' }}>Privacy-First &amp; HIPAA-Minded Design</h2>
        <p style={{ color: '#cbd5e1', lineHeight: 1.65, marginBottom: '26px' }}>
          Our Medical Coding Assistant (Code Dictionary, NCCI Checker, Medical Necessity, Fee Schedules, and NPI Registry) operates completely without storing patient Protected Health Information (PHI). Our AI Auto-Coder follows a strict <strong>Zero Data Retention</strong> pipeline — notes are never used to train AI models. For clinics requiring a signed HIPAA Business Associate Agreement (BAA), please reach out via our <Link href="/contact?topic=hipaa_baa" style={{ color: '#60a5fa' }}>Contact page</Link>.
        </p>

        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', paddingTop: '18px', borderTop: '1px solid #1e293b' }}>
          <Link href="/app/coding-assistant" style={{ background: '#2563eb', color: '#fff', textDecoration: 'none', padding: '11px 20px', borderRadius: '8px', fontWeight: 700, fontSize: '0.92rem' }}>
            Open 2027 Coding Assistant →
          </Link>
          <Link href="/pricing" style={{ background: 'rgba(16,185,129,0.16)', border: '1px solid rgba(16,185,129,0.45)', color: '#34d399', textDecoration: 'none', padding: '11px 20px', borderRadius: '8px', fontWeight: 700, fontSize: '0.92rem' }}>
            View Pro &amp; Clinic Team Plans
          </Link>
          <Link href="/contact" style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid #334155', color: '#e2e8f0', textDecoration: 'none', padding: '11px 20px', borderRadius: '8px', fontWeight: 600, fontSize: '0.92rem' }}>
            Contact Support
          </Link>
        </div>
      </div>
    </div>
  );
}
