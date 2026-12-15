import { NextResponse } from 'next/server';
import { NCCI_2027_VERSION, queryNcciForCodeList, queryNcciForSingleCode, type NcciEditRow } from '@/lib/ncci2027';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const singleCode = searchParams.get('code');
  const multiCodes = searchParams.get('codes');

  try {
    let results: NcciEditRow[] = [];
    if (singleCode) {
      results = await queryNcciForSingleCode(singleCode);
    } else if (multiCodes) {
      const list = multiCodes.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 40);
      results = await queryNcciForCodeList(list);
    }

    return NextResponse.json(
      {
        version: NCCI_2027_VERSION,
        results,
      },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=604800, stale-while-revalidate=86400',
        },
      }
    );
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'NCCI lookup failed', results: [] },
      { status: 500 }
    );
  }
}
