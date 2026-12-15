import { NextResponse } from 'next/server';
import feesData from '@/data/cms_fees_2027.json';
import gpciData from '@/data/cms_gpci_2027.json';

export const runtime = 'nodejs';

interface RawFeeEntry {
  nf: number;
  fac: number;
  src: 'MPFS_2027' | 'CLFS_2026Q4' | 'DMEPOS_2027';
  glob?: string;
  rvu?: [number, number, number, number]; // [work, nfPe, facPe, mp]
}

interface GpciLocality {
  s: string; // State
  l: string; // Locality code
  n: string; // Name
  pw: number;
  pe: number;
  mp: number;
}

const FEE_MAP = (feesData as any).fees as Record<string, RawFeeEntry>;
const CF_2027 = Number((feesData as any).cf) || 32.6286;
const LOCALITIES = (gpciData as any).localities as GpciLocality[];

export function lookupFee2027(code: string, localityId?: string) {
  const upper = code.trim().toUpperCase();
  const entry = FEE_MAP[upper];
  if (!entry) return null;

  let nonFacilityFee = entry.nf;
  let facilityFee = entry.fac;
  let localityLabel = 'National Average (CY 2027)';

  if (localityId && entry.src === 'MPFS_2027' && entry.rvu) {
    const loc = LOCALITIES.find((l) => `${l.s}-${l.l}` === localityId);
    if (loc) {
      const [work, nfPe, facPe, mp] = entry.rvu;
      const adjNf = (work * loc.pw + nfPe * loc.pe + mp * loc.mp) * CF_2027;
      const adjFac = (work * loc.pw + facPe * loc.pe + mp * loc.mp) * CF_2027;
      nonFacilityFee = Number(adjNf.toFixed(2));
      facilityFee = Number(adjFac.toFixed(2));
      localityLabel = `${loc.n}, ${loc.s} (Locality ${loc.l})`;
    }
  }

  return {
    cpt_code: upper,
    non_facility_fee: nonFacilityFee,
    facility_fee: facilityFee,
    source: entry.src,
    global_days: entry.glob || null,
    rvu: entry.rvu || null,
    locality_label: localityLabel,
  };
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  if (searchParams.get('list_localities') === '1') {
    return NextResponse.json(
      {
        cf: CF_2027,
        localities: LOCALITIES.map((l) => ({
          id: `${l.s}-${l.l}`,
          state: l.s,
          locality: l.l,
          name: l.n,
          pw: l.pw,
          pe: l.pe,
          mp: l.mp,
        })),
      },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=604800, stale-while-revalidate=86400',
        },
      }
    );
  }

  const rawCodes = searchParams.get('codes') || '';
  const locality = searchParams.get('locality') || undefined;
  const codes = rawCodes
    .split(',')
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean)
    .slice(0, 50);

  const results = codes
    .map((code) => lookupFee2027(code, locality))
    .filter(Boolean);

  return NextResponse.json(
    {
      cf: CF_2027,
      results,
    },
    {
      headers: {
        'Cache-Control': 'public, s-maxage=604800, stale-while-revalidate=86400',
      },
    }
  );
}
