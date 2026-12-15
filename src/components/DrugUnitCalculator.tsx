"use client";

import React, { useEffect, useMemo, useState } from 'react';
import * as Icon from 'react-feather';

interface DrugUnitCalculatorProps {
  hcpcsCode: string;
  aspPrice: number | null;
  billingUnitStr: string;
  mueLimit?: number | null;
  onSendLinesToClaim?: (lines: Array<{ cpt: string; units: number; modifier?: string; charge?: number }>) => void;
}

function parseBillingUnit(unitStr: string): { size: number; measure: string } {
  const clean = (unitStr || '').trim().toUpperCase();
  const m = clean.match(/^(\d+(?:\.\d+)?)\s*(.*)$/);
  if (m) {
    const size = parseFloat(m[1]);
    const measure = (m[2] || 'UNIT').trim();
    if (Number.isFinite(size) && size > 0) {
      return { size, measure: measure || 'UNIT' };
    }
  }
  return { size: 1, measure: clean || 'UNIT' };
}

export default function DrugUnitCalculator({
  hcpcsCode,
  aspPrice,
  billingUnitStr,
  mueLimit,
  onSendLinesToClaim,
}: DrugUnitCalculatorProps) {
  const parsed = useMemo(() => parseBillingUnit(billingUnitStr), [billingUnitStr]);

  const [vialType, setVialType] = useState<'single' | 'multi'>('single');
  const [vialSize, setVialSize] = useState<string>(String(parsed.size * 2));
  const [administered, setAdministered] = useState<string>(String(parsed.size));

  useEffect(() => {
    setVialSize(String(parsed.size * 2));
    setAdministered(String(parsed.size));
    setVialType('single');
  }, [hcpcsCode, parsed.size]);

  const calc = useMemo(() => {
    const vSize = Math.max(0, parseFloat(vialSize) || 0);
    const adminDose = Math.max(0, parseFloat(administered) || 0);
    const unitSize = parsed.size || 1;

    // CMS billing rule: Administered units round up to next whole HCPCS billing unit when single vial < 1 unit or standard fractional administration;
    // For single-dose vials with remainder, CMS calculates:
    //   Total Vial Units = ceil(vialSize / unitSize)
    //   Administered Units = ceil(adminDose / unitSize) (or floor when remainder >= 1 full billing unit is wasted)
    //   JW Waste Units = max(0, floor(discardedDose / unitSize)) — CMS only pays JW when discarded amount >= 1 full HCPCS unit (or if administered used partial unit, total billed cannot exceed vial content)
    const discardedDose = vialType === 'single' ? Math.max(0, vSize - adminDose) : 0;
    const totalVialUnits = vSize > 0 ? Math.ceil(vSize / unitSize) : 0;

    let adminUnits = adminDose > 0 ? Math.ceil(adminDose / unitSize) : 0;
    let wasteUnits = 0;

    if (vialType === 'single' && discardedDose > 0) {
      // CMS JW Policy: If administered + discarded equals full vial, compute exact full units discarded
      // Example: J1885 (15 mg/unit), 30 mg vial, 15 mg given -> 1 unit given + 1 unit JW waste
      // Example: 30 mg vial, 20 mg given -> 2 units administered (covers 15+5 mg), 10 mg discarded (<1 unit remaining in vial) -> 0 JW units (JZ not applicable if discarded, bill 2 units)
      wasteUnits = Math.max(0, totalVialUnits - adminUnits);
    }

    const totalBilledUnits = adminUnits + wasteUnits;
    const isZeroWasteSingle = vialType === 'single' && discardedDose === 0 && adminUnits > 0;
    const line1Modifier = isZeroWasteSingle ? 'JZ' : undefined;
    const pricePerUnit = aspPrice !== null && Number.isFinite(Number(aspPrice)) ? Number(aspPrice) : null;
    const adminPayment = pricePerUnit !== null ? adminUnits * pricePerUnit : null;
    const wastePayment = pricePerUnit !== null ? wasteUnits * pricePerUnit : null;
    const totalPayment = pricePerUnit !== null ? totalBilledUnits * pricePerUnit : null;
    const exceedsMue = typeof mueLimit === 'number' && mueLimit > 0 && totalBilledUnits > mueLimit;

    return {
      vSize,
      adminDose,
      discardedDose,
      adminUnits,
      wasteUnits,
      totalBilledUnits,
      line1Modifier,
      adminPayment,
      wastePayment,
      totalPayment,
      exceedsMue,
      discardedBelowOneUnit: vialType === 'single' && discardedDose > 0 && wasteUnits === 0,
    };
  }, [vialSize, administered, vialType, parsed.size, aspPrice, mueLimit]);

  return (
    <div
      style={{
        marginTop: '12px',
        padding: '12px 14px',
        borderRadius: '8px',
        background: 'rgba(15, 23, 42, 0.72)',
        border: '1px solid rgba(52, 211, 153, 0.32)',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.84rem', fontWeight: 700, color: '#6ee7b7' }}>
          <Icon.Sliders size={14} /> Interactive J-Code Unit &amp; JW / JZ Wastage Calculator
        </div>
        <div style={{ display: 'inline-flex', borderRadius: '6px', overflow: 'hidden', border: '1px solid rgba(148, 163, 184, 0.3)' }}>
          <button
            type="button"
            onClick={() => setVialType('single')}
            style={{
              padding: '3px 9px',
              fontSize: '0.73rem',
              fontWeight: 700,
              border: 'none',
              cursor: 'pointer',
              background: vialType === 'single' ? '#10b981' : 'transparent',
              color: vialType === 'single' ? '#022c22' : '#94a3b8',
            }}
          >
            Single-Dose Vial
          </button>
          <button
            type="button"
            onClick={() => setVialType('multi')}
            style={{
              padding: '3px 9px',
              fontSize: '0.73rem',
              fontWeight: 700,
              border: 'none',
              cursor: 'pointer',
              background: vialType === 'multi' ? '#3b82f6' : 'transparent',
              color: vialType === 'multi' ? '#ffffff' : '#94a3b8',
            }}
          >
            Multi-Dose Vial
          </button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px', marginBottom: '10px' }}>
        {vialType === 'single' && (
          <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.76rem', color: '#94a3b8' }}>
            <span>Single-Dose Vial Size ({parsed.measure})</span>
            <input
              type="number"
              min="0"
              step="any"
              value={vialSize}
              onChange={(e) => setVialSize(e.target.value)}
              style={{
                background: 'rgba(2, 6, 23, 0.85)',
                border: '1px solid rgba(148, 163, 184, 0.35)',
                borderRadius: '6px',
                padding: '6px 9px',
                color: '#f8fafc',
                fontSize: '0.86rem',
                fontWeight: 600,
              }}
            />
          </label>
        )}
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.76rem', color: '#94a3b8' }}>
          <span>Dose Administered ({parsed.measure})</span>
          <input
            type="number"
            min="0"
            step="any"
            value={administered}
            onChange={(e) => setAdministered(e.target.value)}
            style={{
              background: 'rgba(2, 6, 23, 0.85)',
              border: '1px solid rgba(52, 211, 153, 0.45)',
              borderRadius: '6px',
              padding: '6px 9px',
              color: '#f8fafc',
              fontSize: '0.86rem',
              fontWeight: 600,
            }}
          />
        </label>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.82rem', color: '#e2e8f0' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', padding: '7px 10px', borderRadius: '6px', background: 'rgba(16, 185, 129, 0.1)', border: '1px solid rgba(16, 185, 129, 0.25)' }}>
          <span>
            <strong>Line 1 (Administered):</strong>{' '}
            <code style={{ color: '#34d399', fontWeight: 700 }}>{hcpcsCode}</code>
            {calc.line1Modifier && (
              <>
                {' '}· Modifier <code style={{ color: '#fbbf24', fontWeight: 800 }}>{calc.line1Modifier}</code>
              </>
            )}
            {' '}· <strong>{calc.adminUnits} unit(s)</strong>
          </span>
          {calc.adminPayment !== null && (
            <span style={{ color: '#34d399', fontWeight: 700 }}>
              Est. ${calc.adminPayment.toFixed(2)}
            </span>
          )}
        </div>

        {vialType === 'single' && calc.wasteUnits > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', padding: '7px 10px', borderRadius: '6px', background: 'rgba(245, 158, 11, 0.12)', border: '1px solid rgba(245, 158, 11, 0.35)' }}>
            <span>
              <strong>Line 2 (Discarded Waste):</strong>{' '}
              <code style={{ color: '#fbbf24', fontWeight: 700 }}>{hcpcsCode}</code>
              {' '}· Modifier <code style={{ color: '#fbbf24', fontWeight: 800 }}>JW</code>
              {' '}· <strong>{calc.wasteUnits} unit(s)</strong>{' '}
              <span style={{ color: '#cbd5e1', fontSize: '0.76rem' }}>({calc.discardedDose} {parsed.measure} discarded)</span>
            </span>
            {calc.wastePayment !== null && (
              <span style={{ color: '#fbbf24', fontWeight: 700 }}>
                Est. ${calc.wastePayment.toFixed(2)}
              </span>
            )}
          </div>
        )}

        {calc.discardedBelowOneUnit && (
          <div style={{ fontSize: '0.76rem', color: '#cbd5e1', padding: '5px 8px', borderRadius: '6px', background: 'rgba(148, 163, 184, 0.12)' }}>
            Discarded amount ({calc.discardedDose} {parsed.measure}) is less than 1 full additional HCPCS unit ({parsed.size} {parsed.measure}) — per CMS JW policy, do not bill a separate JW line; the partial remainder is already captured in Line 1&apos;s {calc.adminUnits} billed unit(s).
          </div>
        )}

        {calc.exceedsMue && (
          <div style={{ fontSize: '0.78rem', color: '#fca5a5', padding: '6px 9px', borderRadius: '6px', background: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(239, 68, 68, 0.35)' }}>
            <strong>MUE Warning:</strong> Total calculated units ({calc.totalBilledUnits}) exceed the CMS MUE daily limit of <strong>{mueLimit}</strong> unit(s)/day. Verify vial dosage or prepare medical necessity appeal documentation.
          </div>
        )}
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginTop: '10px', paddingTop: '8px', borderTop: '1px solid rgba(255,255,255,0.08)' }}>
        <div style={{ fontSize: '0.8rem', color: '#cbd5e1' }}>
          Total Billed: <strong style={{ color: '#fff' }}>{calc.totalBilledUnits} unit(s)</strong>
          {calc.totalPayment !== null && (
            <>
              {' '}· Est. Medicare ASP+6%: <strong style={{ color: '#34d399' }}>${calc.totalPayment.toFixed(2)}</strong>
            </>
          )}
        </div>
        {onSendLinesToClaim && calc.adminUnits > 0 && (
          <button
            type="button"
            onClick={() => {
              const lines: Array<{ cpt: string; units: number; modifier?: string; charge?: number }> = [
                {
                  cpt: hcpcsCode,
                  units: calc.adminUnits,
                  modifier: calc.line1Modifier,
                  charge: calc.adminPayment !== null ? Number(calc.adminPayment.toFixed(2)) : undefined,
                },
              ];
              if (vialType === 'single' && calc.wasteUnits > 0) {
                lines.push({
                  cpt: hcpcsCode,
                  units: calc.wasteUnits,
                  modifier: 'JW',
                  charge: calc.wastePayment !== null ? Number(calc.wastePayment.toFixed(2)) : undefined,
                });
              }
              onSendLinesToClaim(lines);
            }}
            style={{
              padding: '5px 12px',
              borderRadius: '6px',
              border: '1px solid rgba(52, 211, 153, 0.5)',
              background: 'rgba(16, 185, 129, 0.2)',
              color: '#a7f3d0',
              fontSize: '0.76rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
            }}
          >
            <Icon.Send size={12} /> Send {calc.wasteUnits > 0 ? '2 Lines (Admin + JW)' : 'Line'} to Claim →
          </button>
        )}
      </div>
    </div>
  );
}
