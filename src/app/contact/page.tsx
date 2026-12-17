"use client";

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import * as Icon from 'react-feather';
import { supabase } from '@/api/supabase';

function ContactContent() {
  const searchParams = useSearchParams();
  const initialTopic = searchParams?.get('topic') || 'general';

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [category, setCategory] = useState(initialTopic);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [website, setWebsite] = useState(''); // Honeypot
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [ticketId, setTicketId] = useState('');

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data?.user?.email && !email) {
        setEmail(data.user.email);
      }
    }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (session?.access_token) {
        headers.Authorization = `Bearer ${session.access_token}`;
      }

      const res = await fetch('/api/contact', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name,
          email,
          company,
          category,
          subject,
          message,
          website,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || 'Could not send message. Please try again.');
        return;
      }
      setTicketId(data.ticketId || 'CS-RECEIVED');
      setSubject('');
      setMessage('');
    } catch {
      setErrorMsg('Network error. Please email contact@cms1500claimbilling.com directly.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh', background: '#080a0f', color: '#f8fafc', padding: '44px 20px 80px', fontFamily: 'system-ui, -apple-system, sans-serif' }}>
      <div style={{ maxWidth: '1020px', margin: '0 auto' }}>
        <Link href="/" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, color: '#60a5fa', textDecoration: 'none', marginBottom: 24, fontSize: '0.9rem', fontWeight: 600 }}>
          &larr; Back to Home
        </Link>

        <div style={{ marginBottom: '32px' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: 'rgba(59,130,246,0.14)', border: '1px solid rgba(59,130,246,0.35)', color: '#93c5fd', padding: '4px 12px', borderRadius: '999px', fontSize: '0.76rem', fontWeight: 700, marginBottom: '12px' }}>
            <Icon.MessageSquare size={13} /> CUSTOMER SUPPORT &amp; BILLING DESK
          </div>
          <h1 style={{ fontSize: '2.2rem', fontWeight: 800, margin: '0 0 10px', color: '#fff' }}>Contact 1500 Claim Billing</h1>
          <p style={{ color: '#94a3b8', fontSize: '1rem', margin: 0, maxWidth: '680px', lineHeight: 1.6 }}>
            Have a question about a subscription, need a 14-day refund, want a Clinic Team invoice, or spotted a coding/payer update? Leave your message and email below — we reply within 1 business day.
          </p>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '24px', alignItems: 'start' }}>
          {/* Contact Form */}
          <div style={{ gridColumn: 'span 1', background: '#0f172a', border: '1px solid #1e293b', borderRadius: '14px', padding: '28px' }}>
            {ticketId ? (
              <div style={{ textAlign: 'center', padding: '24px 10px' }}>
                <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: 'rgba(16,185,129,0.16)', border: '1px solid rgba(16,185,129,0.45)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: '16px' }}>
                  <Icon.CheckCircle size={28} color="#10b981" />
                </div>
                <h2 style={{ fontSize: '1.35rem', color: '#fff', margin: '0 0 8px' }}>Message Received!</h2>
                <p style={{ color: '#cbd5e1', fontSize: '0.94rem', lineHeight: 1.6, margin: '0 0 16px' }}>
                  Your support reference is <strong style={{ color: '#38bdf8', fontFamily: 'monospace' }}>{ticketId}</strong>. We have saved your email (<strong>{email}</strong>) and will reply within 1 business day.
                </p>
                <button
                  type="button"
                  onClick={() => setTicketId('')}
                  style={{ background: '#2563eb', color: '#fff', border: 'none', borderRadius: '8px', padding: '10px 18px', fontWeight: 700, cursor: 'pointer', fontSize: '0.9rem' }}
                >
                  Send Another Message
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <h2 style={{ fontSize: '1.2rem', fontWeight: 700, color: '#fff', margin: '0 0 4px' }}>Send Us a Message</h2>

                {/* Hidden honeypot field for bot filtering */}
                <input
                  type="text"
                  name="website"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  tabIndex={-1}
                  autoComplete="off"
                  style={{ display: 'none' }}
                  aria-hidden="true"
                />

                <div>
                  <label style={{ display: 'block', fontSize: '0.84rem', color: '#cbd5e1', fontWeight: 600, marginBottom: '6px' }}>
                    Your Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g., Sarah Johnson, CPC"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    style={{ width: '100%', padding: '11px 13px', borderRadius: '8px', border: '1px solid #334155', background: '#020617', color: '#fff', fontSize: '0.94rem' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.84rem', color: '#cbd5e1', fontWeight: 600, marginBottom: '6px' }}>
                    Your Email Address * <span style={{ color: '#64748b', fontWeight: 400 }}>(so we can reply to you)</span>
                  </label>
                  <input
                    type="email"
                    required
                    placeholder="name@clinic.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    style={{ width: '100%', padding: '11px 13px', borderRadius: '8px', border: '1px solid #334155', background: '#020617', color: '#fff', fontSize: '0.94rem' }}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.84rem', color: '#cbd5e1', fontWeight: 600, marginBottom: '6px' }}>
                      Topic *
                    </label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      style={{ width: '100%', padding: '11px 12px', borderRadius: '8px', border: '1px solid #334155', background: '#020617', color: '#fff', fontSize: '0.9rem' }}
                    >
                      <option value="general">General Support</option>
                      <option value="billing">Billing &amp; Subscription</option>
                      <option value="refund">14-Day Refund Request</option>
                      <option value="team_quote">Clinic Team / Multi-Seat</option>
                      <option value="bug_data">Code Data or Bug Report</option>
                      <option value="hipaa_baa">HIPAA BAA Request</option>
                    </select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.84rem', color: '#cbd5e1', fontWeight: 600, marginBottom: '6px' }}>
                      Clinic / Company <span style={{ color: '#64748b', fontWeight: 400 }}>(optional)</span>
                    </label>
                    <input
                      type="text"
                      placeholder="Practice or Agency Name"
                      value={company}
                      onChange={(e) => setCompany(e.target.value)}
                      style={{ width: '100%', padding: '11px 13px', borderRadius: '8px', border: '1px solid #334155', background: '#020617', color: '#fff', fontSize: '0.94rem' }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.84rem', color: '#cbd5e1', fontWeight: 600, marginBottom: '6px' }}>
                    Subject *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Brief summary of your question or request"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    style={{ width: '100%', padding: '11px 13px', borderRadius: '8px', border: '1px solid #334155', background: '#020617', color: '#fff', fontSize: '0.94rem' }}
                  />
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.84rem', color: '#cbd5e1', fontWeight: 600, marginBottom: '6px' }}>
                    Message *
                  </label>
                  <textarea
                    required
                    rows={5}
                    placeholder="Please include details (do NOT include patient names, SSNs, or PHI in support messages)..."
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    style={{ width: '100%', padding: '11px 13px', borderRadius: '8px', border: '1px solid #334155', background: '#020617', color: '#fff', fontSize: '0.94rem', resize: 'vertical' }}
                  />
                  <div style={{ fontSize: '0.75rem', color: '#94a3b8', marginTop: '6px' }}>
                    HIPAA Reminder: Never paste patient Protected Health Information (PHI) into contact forms.
                  </div>
                </div>

                {errorMsg && (
                  <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'rgba(239,68,68,0.14)', border: '1px solid rgba(239,68,68,0.4)', color: '#fca5a5', fontSize: '0.86rem' }}>
                    {errorMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  style={{ background: 'linear-gradient(90deg, #2563eb 0%, #1d4ed8 100%)', color: '#fff', border: 'none', borderRadius: '9px', padding: '13px 20px', fontWeight: 700, fontSize: '0.96rem', cursor: submitting ? 'wait' : 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
                >
                  <Icon.Send size={16} />
                  {submitting ? 'Sending Message...' : 'Send Support Message'}
                </button>
              </form>
            )}
          </div>

          {/* Right Info Sidebar */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            <div style={{ background: '#0f172a', border: '1px solid #1e293b', borderRadius: '14px', padding: '24px' }}>
              <h3 style={{ margin: '0 0 12px', fontSize: '1.08rem', color: '#fff', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Icon.Mail size={18} color="#3b82f6" /> Direct Support Email
              </h3>
              <p style={{ margin: '0 0 10px', fontSize: '0.9rem', color: '#cbd5e1', lineHeight: 1.55 }}>
                Prefer email? Write directly to our support &amp; billing desk:
              </p>
              <a
                href="mailto:contact@cms1500claimbilling.com"
                style={{ display: 'inline-block', color: '#60a5fa', fontWeight: 700, fontSize: '1rem', textDecoration: 'none', marginBottom: '12px' }}
              >
                contact@cms1500claimbilling.com
              </a>
              <div style={{ fontSize: '0.82rem', color: '#94a3b8', display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '12px', borderTop: '1px solid #1e293b' }}>
                <div><strong>Response Time:</strong> Within 24 business hours (Mon–Fri)</div>
                <div><strong>Billing Support:</strong> Priority response for Pro &amp; Clinic Team accounts</div>
              </div>
            </div>

            <div style={{ background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.35)', borderRadius: '14px', padding: '22px' }}>
              <h3 style={{ margin: '0 0 8px', fontSize: '1.02rem', color: '#34d399', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Icon.Shield size={17} /> 14-Day Money-Back Guarantee
              </h3>
              <p style={{ margin: '0 0 12px', fontSize: '0.88rem', color: '#cbd5e1', lineHeight: 1.55 }}>
                Every first-time ClaimPilot Pro and Clinic Team subscription is covered by our full 14-day refund guarantee, and you can cancel anytime in 1 click from your Settings page.
              </p>
              <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', fontSize: '0.84rem' }}>
                <Link href="/refund-policy" style={{ color: '#34d399', fontWeight: 700, textDecoration: 'none' }}>Read Refund Policy →</Link>
                <Link href="/terms" style={{ color: '#93c5fd', fontWeight: 700, textDecoration: 'none' }}>Subscription Terms →</Link>
              </div>
            </div>

            <div style={{ background: '#0f172a', border: '1px solid #1e293b', borderRadius: '14px', padding: '22px' }}>
              <h3 style={{ margin: '0 0 10px', fontSize: '1.02rem', color: '#fff' }}>Quick Self-Service Links</h3>
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: '9px', fontSize: '0.88rem' }}>
                <li><Link href="/app/settings" style={{ color: '#60a5fa', textDecoration: 'none' }}>→ Manage / Cancel Subscription or Team Seats</Link></li>
                <li><Link href="/pricing" style={{ color: '#60a5fa', textDecoration: 'none' }}>→ Compare Solo Pro &amp; Clinic Team Plans</Link></li>
                <li><Link href="/about" style={{ color: '#60a5fa', textDecoration: 'none' }}>→ Official 2027 CMS, X12 &amp; FDA Data Sources</Link></li>
                <li><Link href="/privacy" style={{ color: '#60a5fa', textDecoration: 'none' }}>→ Privacy Policy &amp; HIPAA BAA Information</Link></li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ContactPage() {
  return (
    <Suspense fallback={<div style={{ minHeight: '100vh', background: '#080a0f', color: '#94a3b8', padding: '80px 20px', textAlign: 'center' }}>Loading contact page...</div>}>
      <ContactContent />
    </Suspense>
  );
}
