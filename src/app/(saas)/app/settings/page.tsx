"use client";

import React, { useState, useEffect } from 'react';
import * as Icon from 'react-feather';
import RuleBuilder from '../rules/page';
import { 
  supabase,
  getProviders, saveProvider, deleteProvider, ProviderRecord,
  getPatients, savePatient, deletePatient, PatientRecord 
} from '@/api/supabase';
import { useSubscription } from '@/hooks/useSubscription';
import Link from 'next/link';
import './Settings.css';

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState<'providers' | 'patients' | 'rules' | 'billing'>('providers');
  const { subscription, hasActivePaidPlan: isPro, refresh: refreshSub } = useSubscription();
  const [billingLoading, setBillingLoading] = useState(false);
  const [billingMessage, setBillingMessage] = useState<string | null>(null);
  const [teamEmailsInput, setTeamEmailsInput] = useState('');
  const [savingSeats, setSavingSeats] = useState(false);

  useEffect(() => {
    if (subscription?.team_member_emails?.length) {
      setTeamEmailsInput(subscription.team_member_emails.join('\n'));
    }
  }, [subscription?.team_member_emails]);

  const handleSaveTeamSeats = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSeats(true);
    setBillingMessage(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error('Please sign in again.');
      const emails = teamEmailsInput
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch('/api/team/seats', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ emails }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save team seats');
      await refreshSub();
      const actCount = data.activated?.length || 0;
      const pendCount = data.pending?.length || 0;
      setBillingMessage(
        `Team seats saved! ${actCount} active colleague(s) unlocked immediately${pendCount > 0 ? `, ${pendCount} pending (ask them to sign up with that email)` : ''}.`
      );
    } catch (err: any) {
      setBillingMessage(err.message || 'Failed to update team seats');
    } finally {
      setSavingSeats(false);
    }
  };
  
  // Providers State
  const [providers, setProviders] = useState<ProviderRecord[]>([]);
  const [editingProvider, setEditingProvider] = useState<Partial<ProviderRecord> | null>(null);
  
  // Patients State
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [editingPatient, setEditingPatient] = useState<Partial<PatientRecord> | null>(null);

  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (activeTab === 'providers' || activeTab === 'patients') {
      loadData();
    }
  }, [activeTab]);

  const handleCancelSubscription = async () => {
    if (!confirm('Cancel your ClaimPilot Pro subscription? You will keep Pro access through the end of your current billing period.')) {
      return;
    }
    setBillingLoading(true);
    setBillingMessage(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) throw new Error('Please sign in again.');
      const res = await fetch('/api/paypal/cancel-subscription', {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not cancel subscription');
      await supabase.auth.refreshSession();
      await refreshSub();
      setBillingMessage('Your subscription has been cancelled. You will not be billed again.');
    } catch (err: any) {
      setBillingMessage(err.message || 'Cancellation failed');
    } finally {
      setBillingLoading(false);
    }
  };

  const loadData = async () => {
    try {
      if (activeTab === 'providers') {
        const data = await getProviders();
        setProviders(data);
      } else {
        const data = await getPatients();
        setPatients(data);
      }
    } catch (err: any) {
      alert(err.message || "Failed to save provider");
      console.error(err);
    }
  };

  const handleProviderSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProvider) return;
    setIsLoading(true);
    try {
      await saveProvider(editingProvider as ProviderRecord);
      setEditingProvider(null);
      await loadData();
    } catch (err: any) {
      alert(err.message || "Failed to save patient");
      console.error(err);
    }
    setIsLoading(false);
  };

  const handlePatientSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPatient) return;
    setIsLoading(true);
    try {
      await savePatient(editingPatient as PatientRecord);
      setEditingPatient(null);
      await loadData();
    } catch (err) {
      console.error(err);
    }
    setIsLoading(false);
  };

  return (
    <div className="settings-container">
      <div className="settings-header">
        <h1><Icon.Settings size={28} /> Workspace Settings</h1>
        <p>Manage your address books for quick autofill during claim creation.</p>
      </div>

      <div className="settings-tabs">
        <button 
          className={`settings-tab ${activeTab === 'providers' ? 'active' : ''}`}
          onClick={() => setActiveTab('providers')}
        >
          <Icon.Briefcase size={18} /> My Providers & Facilities
        </button>
        <button 
          className={`settings-tab ${activeTab === 'patients' ? 'active' : ''}`}
          onClick={() => setActiveTab('patients')}
        >
          <Icon.Users size={18} /> My Patients
        </button>
        <button 
          className={`settings-tab ${activeTab === 'rules' ? 'active' : ''}`}
          onClick={() => setActiveTab('rules')}
        >
          <Icon.Shield size={18} /> Custom Payer Rules
        </button>
        <button 
          className={`settings-tab ${activeTab === 'billing' ? 'active' : ''}`}
          onClick={() => setActiveTab('billing')}
        >
          <Icon.CreditCard size={18} /> Billing &amp; Subscription
        </button>
      </div>

      {activeTab === 'providers' && (
        <div className="settings-content">
          <div className="glass-card settings-card">
            <h3>{editingProvider?.id ? 'Edit Provider' : 'Add New Provider'}</h3>
            <form onSubmit={handleProviderSave}>
              <div className="settings-form-grid">
                <div className="settings-form-group full">
                  <label>Provider / Facility Name</label>
                  <input 
                    required 
                    type="text" 
                    value={editingProvider?.name || ''} 
                    onChange={e => setEditingProvider({...editingProvider, name: e.target.value})} 
                  />
                </div>
                <div className="settings-form-group">
                  <label>National Provider ID (NPI)</label>
                  <input 
                    required 
                    type="text" 
                    maxLength={10}
                    value={editingProvider?.npi || ''} 
                    onChange={e => setEditingProvider({...editingProvider, npi: e.target.value})} 
                  />
                </div>
                <div className="settings-form-group">
                  <label>Tax ID (EIN/SSN)</label>
                  <input 
                    type="text" 
                    value={editingProvider?.tax_id || ''} 
                    onChange={e => setEditingProvider({...editingProvider, tax_id: e.target.value})} 
                  />
                </div>
                <div className="settings-form-group">
                  <label>Taxonomy Code (Optional)</label>
                  <input 
                    type="text" 
                    value={editingProvider?.taxonomy_code || ''} 
                    onChange={e => setEditingProvider({...editingProvider, taxonomy_code: e.target.value})} 
                  />
                </div>
                <div className="settings-form-group full">
                  <label>Street Address</label>
                  <input 
                    type="text" 
                    value={(editingProvider?.address || '').split(',')[0] || ''} 
                    onChange={e => {
                      const parts = (editingProvider?.address || ',,').split(',');
                      parts[0] = e.target.value;
                      setEditingProvider({...editingProvider, address: parts.join(',')});
                    }} 
                  />
                </div>
                <div className="settings-form-group">
                  <label>City</label>
                  <input 
                    type="text" 
                    value={(editingProvider?.address || ',').split(',')[1]?.trim() || ''} 
                    onChange={e => {
                      const parts = (editingProvider?.address || ',,').split(',');
                      parts[1] = ' ' + e.target.value;
                      setEditingProvider({...editingProvider, address: parts.join(',')});
                    }} 
                  />
                </div>
                <div className="settings-form-group" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <div>
                    <label>State</label>
                    <input 
                      type="text" 
                      maxLength={2}
                      style={{ width: '100%' }}
                      value={((editingProvider?.address || ',,').split(',')[2] || '').trim().split(' ')[0] || ''} 
                      onChange={e => {
                        const parts = (editingProvider?.address || ',,').split(',');
                        const stZip = (parts[2] || ' ').trim().split(' ');
                        stZip[0] = e.target.value;
                        parts[2] = ' ' + stZip.join(' ');
                        setEditingProvider({...editingProvider, address: parts.join(',')});
                      }} 
                    />
                  </div>
                  <div>
                    <label>ZIP</label>
                    <input 
                      type="text"
                      style={{ width: '100%' }}
                      value={((editingProvider?.address || ',,').split(',')[2] || '').trim().split(' ')[1] || ''} 
                      onChange={e => {
                        const parts = (editingProvider?.address || ',,').split(',');
                        const stZip = (parts[2] || ' ').trim().split(' ');
                        stZip[1] = e.target.value;
                        parts[2] = ' ' + stZip.join(' ');
                        setEditingProvider({...editingProvider, address: parts.join(',')});
                      }} 
                    />
                  </div>
                </div>
                <div className="settings-form-group">
                  <label>Phone Number</label>
                  <input 
                    type="text" 
                    placeholder="(555) 555-5555"
                    value={editingProvider?.phone || ''} 
                    onChange={e => setEditingProvider({...editingProvider, phone: e.target.value})} 
                  />
                </div>
              </div>
              <div className="settings-form-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setEditingProvider(null)}>Clear</button>
                <button type="submit" className="btn btn-primary" disabled={isLoading || !editingProvider?.name}>
                  <Icon.Save size={16} /> Save Provider
                </button>
              </div>
            </form>
          </div>

          <div className="settings-list">
            {providers.map(p => (
              <div key={p.id} className="settings-list-item">
                <div className="settings-list-info">
                  <strong>{p.name}</strong>
                  <span>NPI: {p.npi} {p.tax_id ? `• Tax ID: ${p.tax_id}` : ''}</span>
                </div>
                <div className="settings-list-actions">
                  <button className="btn-icon" onClick={() => setEditingProvider(p)}><Icon.Edit2 size={16} /></button>
                  <button className="btn-icon danger" onClick={async () => {
                    if (confirm('Delete this provider?')) {
                      await deleteProvider(p.id!);
                      loadData();
                    }
                  }}><Icon.Trash2 size={16} /></button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'patients' && (
        <div className="settings-content">
          <div className="glass-card settings-card">
            <h3>{editingPatient?.id ? 'Edit Patient' : 'Add New Patient'}</h3>
            <form onSubmit={handlePatientSave}>
              <div className="settings-form-grid">
                <div className="settings-form-group">
                  <label>First Name</label>
                  <input 
                    required 
                    type="text" 
                    value={editingPatient?.first_name || ''} 
                    onChange={e => setEditingPatient({...editingPatient, first_name: e.target.value})} 
                  />
                </div>
                <div className="settings-form-group">
                  <label>Last Name</label>
                  <input 
                    required 
                    type="text" 
                    value={editingPatient?.last_name || ''} 
                    onChange={e => setEditingPatient({...editingPatient, last_name: e.target.value})} 
                  />
                </div>
                <div className="settings-form-group">
                  <label>Date of Birth</label>
                  <input 
                    type="date" 
                    value={editingPatient?.dob || ''} 
                    onChange={e => setEditingPatient({...editingPatient, dob: e.target.value})} 
                  />
                </div>
                <div className="settings-form-group">
                  <label>Sex</label>
                  <select 
                    value={editingPatient?.sex || ''} 
                    onChange={e => setEditingPatient({...editingPatient, sex: e.target.value})}
                  >
                    <option value="">Select...</option>
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                  </select>
                </div>
                <div className="settings-form-group">
                  <label>Insurance ID</label>
                  <input 
                    type="text" 
                    value={editingPatient?.insurance_id || ''} 
                    onChange={e => setEditingPatient({...editingPatient, insurance_id: e.target.value})} 
                  />
                </div>
                <div className="settings-form-group">
                  <label>Insurance Type</label>
                  <select 
                    value={editingPatient?.insurance_type || ''} 
                    onChange={e => setEditingPatient({...editingPatient, insurance_type: e.target.value})}
                  >
                    <option value="">Select...</option>
                    <option value="Medicare">Medicare</option>
                    <option value="Medicaid">Medicaid</option>
                    <option value="Tricare">Tricare</option>
                    <option value="FECA">FECA</option>
                    <option value="Group">Group</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div className="settings-form-group full">
                  <label>Street Address</label>
                  <input 
                    type="text" 
                    value={(editingPatient?.address || '').split(',')[0] || ''} 
                    onChange={e => {
                      const parts = (editingPatient?.address || ',,').split(',');
                      parts[0] = e.target.value;
                      setEditingPatient({...editingPatient, address: parts.join(',')});
                    }} 
                  />
                </div>
                <div className="settings-form-group">
                  <label>City</label>
                  <input 
                    type="text" 
                    value={(editingPatient?.address || ',').split(',')[1]?.trim() || ''} 
                    onChange={e => {
                      const parts = (editingPatient?.address || ',,').split(',');
                      parts[1] = ' ' + e.target.value;
                      setEditingPatient({...editingPatient, address: parts.join(',')});
                    }} 
                  />
                </div>
                <div className="settings-form-group" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <div>
                    <label>State</label>
                    <input 
                      type="text" 
                      maxLength={2}
                      style={{ width: '100%' }}
                      value={((editingPatient?.address || ',,').split(',')[2] || '').trim().split(' ')[0] || ''} 
                      onChange={e => {
                        const parts = (editingPatient?.address || ',,').split(',');
                        const stZip = (parts[2] || ' ').trim().split(' ');
                        stZip[0] = e.target.value;
                        parts[2] = ' ' + stZip.join(' ');
                        setEditingPatient({...editingPatient, address: parts.join(',')});
                      }} 
                    />
                  </div>
                  <div>
                    <label>ZIP Code</label>
                    <input 
                      type="text"
                      style={{ width: '100%' }}
                      value={((editingPatient?.address || ',,').split(',')[2] || '').trim().split(' ')[1] || ''} 
                      onChange={e => {
                        const parts = (editingPatient?.address || ',,').split(',');
                        const stZip = (parts[2] || ' ').trim().split(' ');
                        stZip[1] = e.target.value;
                        parts[2] = ' ' + stZip.join(' ');
                        setEditingPatient({...editingPatient, address: parts.join(',')});
                      }} 
                    />
                  </div>
                </div>
                <div className="settings-form-group">
                  <label>Phone Number</label>
                  <input 
                    type="text" 
                    placeholder="(555) 555-5555"
                    value={editingPatient?.phone || ''} 
                    onChange={e => setEditingPatient({...editingPatient, phone: e.target.value})} 
                  />
                </div>
              </div>
              <div className="settings-form-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setEditingPatient(null)}>Clear</button>
                <button type="submit" className="btn btn-primary" disabled={isLoading || !editingPatient?.first_name}>
                  <Icon.Save size={16} /> Save Patient
                </button>
              </div>
            </form>
          </div>

          <div className="settings-list">
            {patients.map(p => (
              <div key={p.id} className="settings-list-item">
                <div className="settings-list-info">
                  <strong>{p.first_name} {p.last_name}</strong>
                  <span>DOB: {p.dob || 'N/A'} • Ins: {p.insurance_id || 'N/A'}</span>
                </div>
                <div className="settings-list-actions">
                  <button className="btn-icon" onClick={() => setEditingPatient(p)}><Icon.Edit2 size={16} /></button>
                  <button className="btn-icon danger" onClick={async () => {
                    if (confirm('Delete this patient?')) {
                      await deletePatient(p.id!);
                      loadData();
                    }
                  }}><Icon.Trash2 size={16} /></button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}


      {activeTab === 'rules' && (
        <div className="settings-content" style={{ marginTop: '-32px' }}>
          <RuleBuilder />
        </div>
      )}

      {activeTab === 'billing' && (
        <div className="settings-content">
          <div className="glass-card settings-card" style={{ maxWidth: '680px' }}>
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
              <Icon.CreditCard size={20} color="#60a5fa" />
              Subscription &amp; Billing (PayPal)
            </h3>

            <div style={{
              padding: '18px',
              borderRadius: '12px',
              background: isPro ? 'rgba(16, 185, 129, 0.1)' : 'rgba(59, 130, 246, 0.08)',
              border: isPro ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid rgba(59, 130, 246, 0.25)',
              marginBottom: '20px',
            }}>
              <div style={{ fontSize: '0.82rem', color: '#94a3b8', marginBottom: '4px' }}>CURRENT PLAN</div>
              <div style={{ fontSize: '1.3rem', fontWeight: 800, color: '#fff', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                {isPro
                  ? subscription.plan === 'team_annual'
                    ? 'Clinic / Billing Team — Annual ($690/yr • 5 Seats)'
                    : subscription.plan === 'team_monthly'
                      ? 'Clinic / Billing Team — Monthly ($79/mo • 5 Seats)'
                      : subscription.plan === 'pro_annual'
                        ? 'ClaimPilot Pro — Annual ($240/yr)'
                        : 'ClaimPilot Pro — Monthly ($29/mo)'
                  : 'Free Plan (5 lookups/day)'}
                <span style={{
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  padding: '3px 9px',
                  borderRadius: '999px',
                  background: isPro ? '#10b981' : '#334155',
                  color: isPro ? '#022c22' : '#cbd5e1',
                  textTransform: 'uppercase',
                }}>
                  {subscription.status === 'active' ? 'ACTIVE' : subscription.status.toUpperCase()}
                </span>
              </div>

              {subscription.current_period_end && (
                <div style={{ fontSize: '0.86rem', color: '#cbd5e1', marginTop: '8px' }}>
                  {subscription.status === 'cancelled' ? 'Pro access ends on: ' : 'Next renewal date: '}
                  <strong>{new Date(subscription.current_period_end).toLocaleDateString()}</strong>
                </div>
              )}

              {subscription.paypal_subscription_id && (
                <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: '6px' }}>
                  PayPal Subscription ID: <code>{subscription.paypal_subscription_id}</code>
                </div>
              )}
            </div>

            {billingMessage && (
              <div style={{
                padding: '12px 14px',
                borderRadius: '8px',
                background: 'rgba(59, 130, 246, 0.12)',
                border: '1px solid rgba(59, 130, 246, 0.35)',
                color: '#e2e8f0',
                fontSize: '0.88rem',
                marginBottom: '16px',
              }}>
                {billingMessage}
              </div>
            )}

            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
              {!isPro ? (
                <Link
                  href="/pricing"
                  className="btn-primary"
                  style={{
                    textDecoration: 'none',
                    padding: '11px 20px',
                    borderRadius: '8px',
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <Icon.Zap size={16} /> Upgrade to ClaimPilot Pro ($29/mo or $240/yr)
                </Link>
              ) : subscription.paypal_subscription_id?.startsWith('ORDER_') || subscription.paypal_subscription_id === 'OWNER_COMPLIMENTARY' ? (
                <div style={{ fontSize: '0.86rem', color: '#94a3b8' }}>
                  {subscription.paypal_subscription_id === 'OWNER_COMPLIMENTARY'
                    ? 'Complimentary Owner Pro access active.'
                    : 'One-Time Pro Pass — no automatic renewal or recurring charges.'}
                </div>
              ) : (
                subscription.status === 'active' && (
                  <button
                    type="button"
                    disabled={billingLoading}
                    onClick={handleCancelSubscription}
                    style={{
                      padding: '10px 18px',
                      borderRadius: '8px',
                      border: '1px solid rgba(239, 68, 68, 0.45)',
                      background: 'rgba(239, 68, 68, 0.12)',
                      color: '#fca5a5',
                      fontWeight: 600,
                      cursor: billingLoading ? 'wait' : 'pointer',
                    }}
                  >
                    {billingLoading ? 'Cancelling...' : 'Cancel PayPal Subscription'}
                  </button>
                )
              )}
            </div>

            {isPro && (subscription.plan === 'team_annual' || subscription.plan === 'team_monthly') && (
              <form
                onSubmit={handleSaveTeamSeats}
                style={{
                  marginTop: '24px',
                  paddingTop: '20px',
                  borderTop: '1px solid rgba(255,255,255,0.1)',
                }}
              >
                <h4 style={{ margin: '0 0 6px', color: '#fff', fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Icon.Users size={17} color="#10b981" /> Manage Your Clinic Team Seats (Up to 4 Colleagues + You = 5 Seats)
                </h4>
                <p style={{ margin: '0 0 12px', fontSize: '0.84rem', color: '#94a3b8' }}>
                  Enter up to 4 colleague email addresses (one per line). Anyone already registered gets Pro access immediately.
                </p>
                <textarea
                  rows={4}
                  value={teamEmailsInput}
                  onChange={(e) => setTeamEmailsInput(e.target.value)}
                  placeholder={'biller1@yourclinic.com\nbiller2@yourclinic.com'}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    background: 'rgba(2, 6, 23, 0.7)',
                    border: '1px solid rgba(255,255,255,0.14)',
                    color: '#f8fafc',
                    fontSize: '0.88rem',
                    marginBottom: '12px',
                    fontFamily: 'monospace',
                  }}
                />
                <button
                  type="submit"
                  disabled={savingSeats}
                  className="btn-primary"
                  style={{ padding: '10px 18px', borderRadius: '8px', fontWeight: 700, cursor: savingSeats ? 'wait' : 'pointer' }}
                >
                  {savingSeats ? 'Saving Team Seats...' : 'Save & Activate Team Seats'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
