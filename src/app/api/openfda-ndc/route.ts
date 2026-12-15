import { NextResponse } from 'next/server';

export const runtime = 'nodejs';

/**
 * Live FDA OpenFDA NDC Directory Proxy (0 MB DB storage).
 * Converts a 10-digit or 11-digit NDC and queries api.fda.gov/drug/ndc.json
 * for commercial/Medicaid drugs not listed in Medicare Part B ASP crosswalk.
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const raw = (searchParams.get('ndc') || '').trim();
  const digits = raw.replace(/[^0-9]/g, '');

  if (digits.length < 9 || digits.length > 11) {
    return NextResponse.json({ error: 'Enter a valid 10- or 11-digit NDC' }, { status: 400 });
  }

  // Build candidate FDA hyphenated formats (OpenFDA stores product_ndc / packaging.package_ndc in 4-4-2, 5-3-2, or 5-4-1)
  const ndc11 = digits.padStart(11, '0');
  const candidates = new Set<string>([raw]);
  if (ndc11.length === 11) {
    candidates.add(`${ndc11.slice(0, 5)}-${ndc11.slice(5, 9)}-${ndc11.slice(9, 11)}`);
    if (ndc11[0] === '0') candidates.add(`${ndc11.slice(1, 5)}-${ndc11.slice(5, 9)}-${ndc11.slice(9, 11)}`);
    if (ndc11[5] === '0') candidates.add(`${ndc11.slice(0, 5)}-${ndc11.slice(6, 9)}-${ndc11.slice(9, 11)}`);
    if (ndc11[9] === '0') candidates.add(`${ndc11.slice(0, 5)}-${ndc11.slice(5, 9)}-${ndc11.slice(10, 11)}`);
  }

  const queryParts = Array.from(candidates)
    .filter((c) => c.includes('-'))
    .map((c) => `packaging.package_ndc:"${c}"`);

  const searchExpr = queryParts.join('+OR+');
  if (!searchExpr) {
    return NextResponse.json({ found: false });
  }

  try {
    const res = await fetch(`https://api.fda.gov/drug/ndc.json?search=${encodeURIComponent(searchExpr)}&limit=3`, {
      next: { revalidate: 604800 },
    });
    if (!res.ok) {
      return NextResponse.json({ found: false });
    }
    const data = await res.json();
    const item = data?.results?.[0];
    if (!item) return NextResponse.json({ found: false });

    return NextResponse.json(
      {
        found: true,
        ndc11,
        box24d_format: `N4${ndc11} UN1`,
        brand_name: item.brand_name || item.generic_name || 'Unknown Drug',
        generic_name: item.generic_name || '',
        labeler_name: item.labeler_name || '',
        dosage_form: item.dosage_form || '',
        route: Array.isArray(item.route) ? item.route.join(', ') : '',
        active_ingredients: item.active_ingredients || [],
      },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=604800, stale-while-revalidate=86400',
        },
      }
    );
  } catch {
    return NextResponse.json({ found: false });
  }
}
