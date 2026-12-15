import { createClient } from '@supabase/supabase-js';
import deltaData from '@/data/cms_ncci_delta_2027q1.json';

export interface NcciEditRow {
  code_1: string;
  code_2: string;
  modifier_indicator: string;
}

export const NCCI_2027_VERSION: string = (deltaData as any).version || '2027-Q1';

const DEL_SET = new Set<string>((deltaData as any).del as string[]);
const CHG_MAP: Record<string, string> = (deltaData as any).chg || {};
const ADD_BY_CODE = new Map<string, NcciEditRow[]>();

for (const entry of ((deltaData as any).add as string[]) || []) {
  const [c1, c2, mi] = entry.split('|');
  if (!c1 || !c2) continue;
  const row: NcciEditRow = { code_1: c1, code_2: c2, modifier_indicator: mi || '1' };
  if (!ADD_BY_CODE.has(c1)) ADD_BY_CODE.set(c1, []);
  ADD_BY_CODE.get(c1)!.push(row);
  if (c2 !== c1) {
    if (!ADD_BY_CODE.has(c2)) ADD_BY_CODE.set(c2, []);
    ADD_BY_CODE.get(c2)!.push(row);
  }
}

function getRulesClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_RULES_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key = process.env.NEXT_PUBLIC_SUPABASE_RULES_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  return createClient(url, key);
}

function apply2027Delta(baseRows: NcciEditRow[], extraAddRows: NcciEditRow[]): NcciEditRow[] {
  const merged = new Map<string, NcciEditRow>();

  for (const r of baseRows) {
    const key = `${r.code_1}|${r.code_2}`;
    if (DEL_SET.has(key)) continue;
    const mod = CHG_MAP[key] !== undefined ? CHG_MAP[key] : String(r.modifier_indicator);
    merged.set(key, { code_1: r.code_1, code_2: r.code_2, modifier_indicator: mod });
  }

  for (const r of extraAddRows) {
    const key = `${r.code_1}|${r.code_2}`;
    if (DEL_SET.has(key)) continue;
    const mod = CHG_MAP[key] !== undefined ? CHG_MAP[key] : String(r.modifier_indicator);
    merged.set(key, { code_1: r.code_1, code_2: r.code_2, modifier_indicator: mod });
  }

  return Array.from(merged.values());
}

export async function queryNcciForSingleCode(rawCode: string): Promise<NcciEditRow[]> {
  const code = rawCode.trim().toUpperCase();
  if (!code) return [];
  const sb = getRulesClient();

  const [res1, res2] = await Promise.all([
    sb.from('cms_ncci_edits').select('code_1, code_2, modifier_indicator').eq('code_1', code),
    sb.from('cms_ncci_edits').select('code_1, code_2, modifier_indicator').eq('code_2', code),
  ]);

  const base: NcciEditRow[] = [...(res1.data || []), ...(res2.data || [])] as NcciEditRow[];
  const extra = ADD_BY_CODE.get(code) || [];
  return apply2027Delta(base, extra);
}

export async function queryNcciForCodeList(rawCodes: string[]): Promise<NcciEditRow[]> {
  const codes = Array.from(new Set(rawCodes.map((c) => c.trim().toUpperCase()).filter(Boolean)));
  if (codes.length < 2) return [];
  const codeSet = new Set(codes);
  const sb = getRulesClient();

  const { data } = await sb
    .from('cms_ncci_edits')
    .select('code_1, code_2, modifier_indicator')
    .in('code_1', codes)
    .in('code_2', codes);

  const extra: NcciEditRow[] = [];
  for (const c of codes) {
    for (const row of ADD_BY_CODE.get(c) || []) {
      if (codeSet.has(row.code_1) && codeSet.has(row.code_2)) {
        extra.push(row);
      }
    }
  }

  return apply2027Delta((data || []) as NcciEditRow[], extra);
}
