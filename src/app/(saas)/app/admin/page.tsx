"use client";

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/api/supabase';
import './AdminDashboard.css';

// IMPORTANT: Replace this with your actual admin email address
const ADMIN_EMAIL = 'tayebcherifabdelkadermiloud@gmail.com'; 

export default function AdminDashboard() {
  const router = useRouter();
  const [isAuthorized, setIsAuthorized] = useState<boolean | null>(null);
  const [paywallEnabled, setPaywallEnabled] = useState<boolean>(false);
  const [togglingPaywall, setTogglingPaywall] = useState<boolean>(false);
  const [waitlist, setWaitlist] = useState<any[]>([]);
  const [messages, setMessages] = useState<any[]>([]);
  const [activities, setActivities] = useState<any[]>([]);
  const [stats, setStats] = useState({
    pdfExports: 0,
    ediExports: 0,
    aiExtractions: 0
  });

  useEffect(() => {
    checkAdmin();
  }, []);

  const checkAdmin = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    
    // Check if the logged in user is the admin.
    // NOTE: You can change this to check a database role, or just change the ADMIN_EMAIL variable above.
    if (!session || session.user.email !== ADMIN_EMAIL) {
      // For development/demo purposes, if ADMIN_EMAIL is untouched, we'll just allow it or show the unauthorized message.
      // If you want it totally locked down immediately, uncomment the router.push
      // router.push('/app');
      setIsAuthorized(false);
      return;
    }
    
    setIsAuthorized(true);
    fetchData();
  };

  const fetchData = async () => {
    // 0. Fetch current Paywall Master Switch status
    try {
      const pwRes = await fetch('/api/admin/billing-toggle', { cache: 'no-store' });
      const pwData = await pwRes.json();
      if (typeof pwData?.paywallEnabled === 'boolean') {
        setPaywallEnabled(pwData.paywallEnabled);
      }
    } catch {}

    // 0b. Fetch Customer Support Inbox Messages
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.access_token) {
        const msgRes = await fetch('/api/contact', {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: 'no-store',
        });
        const msgData = await msgRes.json();
        if (Array.isArray(msgData?.messages)) setMessages(msgData.messages);
      }
    } catch {}

    // 1. Fetch Waitlist
    const { data: waitlistData } = await supabase
      .from('clearinghouse_waitlist')
      .select('*')
      .order('created_at', { ascending: false });
    
    if (waitlistData) setWaitlist(waitlistData);

    // 2. Fetch Activity Log
    const { data: activityData } = await supabase
      .from('activity_log')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50);
      
    if (activityData) {
      setActivities(activityData);
      
      // Calculate basic stats from the recent logs (or we could run a COUNT query)
      const pdfs = activityData.filter(a => a.action === 'export_pdf').length;
      const edis = activityData.filter(a => a.action === 'export_edi').length;
      const ais = activityData.filter(a => a.action === 'ai_extract').length;
      
      setStats({
        pdfExports: pdfs, // Note: this is just from the last 50 events for the demo
        ediExports: edis,
        aiExtractions: ais
      });
    }
  };

  const handleTogglePaywall = async () => {
    setTogglingPaywall(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error('Not signed in');
      const nextValue = !paywallEnabled;
      const res = await fetch('/api/admin/billing-toggle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ enabled: nextValue }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update setting');
      setPaywallEnabled(Boolean(data.paywallEnabled));
    } catch (err: any) {
      alert(err.message || 'Could not toggle paid plans');
    } finally {
      setTogglingPaywall(false);
    }
  };

  if (isAuthorized === null) return <div style={{ padding: '2rem', textAlign: 'center' }}>Loading Admin Panel...</div>;

  if (isAuthorized === false) {
    return (
      <div className="admin-unauthorized">
        <h2>? Unauthorized</h2>
        <p style={{ color: '#94a3b8', marginTop: '1rem', maxWidth: '400px' }}>
          You do not have permission to view the Admin Dashboard. <br/><br/>
          <i>Developer Note: To access this, change the <code>ADMIN_EMAIL</code> variable in <code>src/app/(saas)/app/admin/page.tsx</code> to match your logged-in email.</i>
        </p>
      </div>
    );
  }

  return (
    <div className="admin-container">
      <div className="admin-header">
        <h1>Admin Dashboard</h1>
        <p>Monitor your SaaS performance, waitlist signups, and user milestones.</p>
      </div>

      {/* Master Paywall Switch */}
      <div
        className="glass-card"
        style={{
          marginBottom: '28px',
          padding: '22px 24px',
          borderRadius: '14px',
          border: paywallEnabled
            ? '2px solid rgba(16, 185, 129, 0.55)'
            : '2px solid rgba(251, 191, 36, 0.5)',
          background: paywallEnabled
            ? 'rgba(16, 185, 129, 0.1)'
            : 'rgba(245, 158, 11, 0.1)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '16px',
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
            <h2 style={{ margin: 0, fontSize: '1.15rem', color: '#fff' }}>Paid Plans &amp; Lookup Limits</h2>
            <span
              style={{
                fontSize: '0.74rem',
                fontWeight: 800,
                padding: '3px 10px',
                borderRadius: '999px',
                background: paywallEnabled ? '#10b981' : '#f59e0b',
                color: '#020617',
              }}
            >
              {paywallEnabled ? 'ACTIVE (CHARGING LIVE)' : 'PAUSED — ALL FREE MODE'}
            </span>
          </div>
          <p style={{ margin: 0, fontSize: '0.9rem', color: '#cbd5e1' }}>
            {paywallEnabled
              ? '3 guest / 5 free-account daily limits + EDI/PDF gates + PayPal/Card checkout are LIVE across the site.'
              : 'All tools (Coding Assistant, PDF, EDI 837P, AI Auto-Fill) are currently 100% FREE & UNLIMITED for all visitors.'}
          </p>
        </div>

        <button
          type="button"
          disabled={togglingPaywall}
          onClick={handleTogglePaywall}
          style={{
            padding: '12px 22px',
            borderRadius: '10px',
            border: 'none',
            background: paywallEnabled
              ? '#ef4444'
              : 'linear-gradient(90deg, #10b981 0%, #059669 100%)',
            color: '#fff',
            fontWeight: 800,
            fontSize: '0.92rem',
            cursor: togglingPaywall ? 'wait' : 'pointer',
          }}
        >
          {togglingPaywall
            ? 'Updating...'
            : paywallEnabled
              ? 'Disable Paid Plans (Make All Free)'
              : 'Activate Paid Plans Now →'}
        </button>
      </div>

      <div className="admin-stats-grid">
        <div className="glass-card stat-card">
          <span className="stat-title">Support Messages</span>
          <span className="stat-value" style={{ color: messages.length > 0 ? '#38bdf8' : undefined }}>{messages.length}</span>
        </div>
        <div className="glass-card stat-card">
          <span className="stat-title">Waitlist Signups</span>
          <span className="stat-value">{waitlist.length}</span>
        </div>
        <div className="glass-card stat-card">
          <span className="stat-title">Recent AI Extractions</span>
          <span className="stat-value">{stats.aiExtractions}</span>
        </div>
        <div className="glass-card stat-card">
          <span className="stat-title">Recent PDF Exports</span>
          <span className="stat-value">{stats.pdfExports}</span>
        </div>
      </div>

      <div className="admin-section">
        <h2>Customer Messages &amp; Support Inbox ({messages.length})</h2>
        <div className="glass-card" style={{ overflowX: 'auto' }}>
          <table className="admin-table">
            <thead>
              <tr>
                <th>Date / Ticket</th>
                <th>Customer &amp; Email</th>
                <th>Category</th>
                <th>Message</th>
                <th>Reply</th>
              </tr>
            </thead>
            <tbody>
              {messages.length === 0 ? (
                <tr><td colSpan={5} style={{ textAlign: 'center', padding: '2rem', color: '#64748b' }}>No customer messages yet. Messages sent via /contact appear here instantly.</td></tr>
              ) : (
                messages.map((msg) => {
                  const d = msg.details || {};
                  const replySubject = encodeURIComponent(`Re: ${d.subject || 'Your 1500 Claim Billing Inquiry'} [${d.ticket_id || ''}]`);
                  return (
                    <tr key={msg.id}>
                      <td style={{ whiteSpace: 'nowrap', fontSize: '0.82rem' }}>
                        <div style={{ fontWeight: 700, color: '#38bdf8' }}>{d.ticket_id || 'TICKET'}</div>
                        <div style={{ color: '#94a3b8' }}>{new Date(msg.created_at).toLocaleString()}</div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 700, color: '#fff' }}>{d.name || 'Visitor'}</div>
                        <div style={{ fontSize: '0.84rem', color: '#60a5fa' }}>{d.email || '-'}</div>
                        {d.company && <div style={{ fontSize: '0.76rem', color: '#94a3b8' }}>{d.company}</div>}
                      </td>
                      <td>
                        <span style={{ fontSize: '0.74rem', fontWeight: 700, padding: '3px 8px', borderRadius: '999px', background: d.category === 'refund' ? 'rgba(239,68,68,0.18)' : d.category === 'team_quote' ? 'rgba(16,185,129,0.18)' : 'rgba(59,130,246,0.18)', color: d.category === 'refund' ? '#fca5a5' : d.category === 'team_quote' ? '#6ee7b7' : '#93c5fd', textTransform: 'uppercase' }}>
                          {d.category || 'general'}
                        </span>
                      </td>
                      <td style={{ maxWidth: '420px', fontSize: '0.86rem', color: '#e2e8f0', lineHeight: 1.45 }}>
                        <div style={{ fontWeight: 700, marginBottom: '4px', color: '#fff' }}>{d.subject}</div>
                        <div style={{ whiteSpace: 'pre-wrap' }}>{d.message}</div>
                      </td>
                      <td>
                        {d.email && (
                          <a
                            href={`mailto:${d.email}?subject=${replySubject}`}
                            style={{ display: 'inline-block', padding: '6px 12px', borderRadius: '7px', background: '#2563eb', color: '#fff', textDecoration: 'none', fontSize: '0.8rem', fontWeight: 700, whiteSpace: 'nowrap' }}
                          >
                            Reply Email →
                          </a>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="admin-section">
        <h2>Clearinghouse Waitlist</h2>
        <div className="glass-card" style={{ overflowX: 'auto' }}>
          <table className="admin-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Email</th>
                <th>Clearinghouse Preference</th>
              </tr>
            </thead>
            <tbody>
              {waitlist.length === 0 ? (
                <tr><td colSpan={3} style={{ textAlign: 'center', padding: '2rem', color: '#64748b' }}>No signups yet.</td></tr>
              ) : (
                waitlist.map(lead => (
                  <tr key={lead.id}>
                    <td>{new Date(lead.created_at).toLocaleDateString()}</td>
                    <td style={{ fontWeight: 600 }}>{lead.email}</td>
                    <td>{lead.clearinghouse || '-'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="admin-section">
        <h2>Recent Activity Log (Milestones)</h2>
        <div className="glass-card" style={{ overflowX: 'auto' }}>
          <table className="admin-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>User ID</th>
                <th>Action</th>
                <th>Metadata</th>
              </tr>
            </thead>
            <tbody>
              {activities.length === 0 ? (
                <tr><td colSpan={4} style={{ textAlign: 'center', padding: '2rem', color: '#64748b' }}>No activity logged yet.</td></tr>
              ) : (
                activities.map(act => (
                  <tr key={act.id}>
                    <td>{new Date(act.created_at).toLocaleString()}</td>
                    <td style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem', color: '#64748b' }}>
                      {act.user_id ? act.user_id.substring(0, 8) + '...' : 'Guest'}
                    </td>
                    <td>
                      <span className={`action-badge action-${act.action}`}>{act.action}</span>
                    </td>
                    <td style={{ fontFamily: 'var(--font-mono)', fontSize: '0.8rem' }}>
                      {JSON.stringify(act.details)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  );
}
