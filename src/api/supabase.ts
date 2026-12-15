import { createClient } from '@supabase/supabase-js';
import posCatalog from '@/data/cms_pos_2027.json';

const POS_CODES: Array<{ code: string; name: string; description: string }> = (posCatalog as any).codes || [];

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Missing Supabase environment variables');
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
const rulesSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_RULES_URL || '';
const rulesSupabaseKey = process.env.NEXT_PUBLIC_SUPABASE_RULES_ANON_KEY || '';
export const supabaseCoding = (rulesSupabaseUrl && rulesSupabaseKey) 
  ? createClient(rulesSupabaseUrl, rulesSupabaseKey)
  : supabase;

const medNecUrl = process.env.NEXT_PUBLIC_SUPABASE_MEDICAL_NECESSITY_URL || '';
const medNecKey = process.env.NEXT_PUBLIC_SUPABASE_MEDICAL_NECESSITY_ANON_KEY || '';
export const supabaseMedicalNecessity = (medNecUrl && medNecKey)
  ? createClient(medNecUrl, medNecKey)
  : supabase;


export interface CodeResult {
  code: string;
  short_description: string;
  long_description?: string;
}

export async function verifyIcdCode(code: string): Promise<CodeResult> {
  const { data, error } = await supabase
    .from('cms_icd10_codes')
    .select('code, short_description, long_description, billable')
    .eq('code', code.replace(/\./g, '').toUpperCase())
    .single();

  if (error || !data) {
    throw new Error('ICD-10 code not found in database');
  }

  return data;
}


export interface NcdCoverageRule {
  cpt_code: string;
  cpt_description?: string | null;
  icd10_code: string;
  icd10_description?: string | null;
  ncd_reference?: string | null;
  lcd_reference?: string | null;
  necessity_rationale?: string | null;
  modifier_requirements?: string[] | null;
  frequency_limit?: number | null;
  frequency_period?: string | null;
  required_documentation?: string[] | null;
}

export interface CodeEnrichment {
  mue?: { mue_value: number; mai: string; rationale: string } | null;
  cliaWaived?: boolean;
  cliaDescription?: string | null;
  hcpcsUnit?: { unit_definition: string; unit_count: number; unit_measure: string } | null;
  drugPricing?: { hcpcs_code: string; drug_name: string; asp_price: number | null; unit: string; effective_quarter: string } | null;
  ndcCrosswalk?: Array<{ ndc_code: string; hcpcs_code: string; drug_name: string; dosage_form: string | null; strength: string | null; package_size: string | null }>;
  ncdRules?: NcdCoverageRule[];
}

export async function getCodeEnrichment(code: string): Promise<CodeEnrichment> {
  const upper = code.trim().toUpperCase();
  const isNdc = upper.startsWith('NDC-');
  const ndcDigits = isNdc ? upper.replace('NDC-', '') : '';

  try {
    const [mueRes, cliaRes, hcpcsRes, drugRes, ndcRes, ncdRes] = await Promise.all([
      supabase.from('cms_mue_limits').select('mue_value, mai, rationale').eq('code', upper).maybeSingle(),
      supabase.from('cms_clia_waived_codes').select('is_waived, description').eq('cpt_code', upper).maybeSingle(),
      supabase.from('cms_hcpcs_codes').select('unit_definition, unit_count, unit_measure').eq('hcpcs_code', upper).maybeSingle(),
      supabase.from('cms_drug_pricing').select('hcpcs_code, drug_name, asp_price, unit, effective_quarter').eq('hcpcs_code', upper).maybeSingle(),
      isNdc
        ? supabase.from('cms_ndc_crosswalk').select('ndc_code, hcpcs_code, drug_name, dosage_form, strength, package_size').eq('ndc_code', ndcDigits).limit(5)
        : supabase.from('cms_ndc_crosswalk').select('ndc_code, hcpcs_code, drug_name, dosage_form, strength, package_size').eq('hcpcs_code', upper).limit(8),
      supabase.from('cpt_icd_mappings').select('cpt_code, cpt_description, icd10_code, icd10_description, ncd_reference, lcd_reference, necessity_rationale, modifier_requirements, frequency_limit, frequency_period, required_documentation').eq('cpt_code', upper).limit(12),
    ]);
    return {
      mue: mueRes.data || null,
      cliaWaived: Boolean(cliaRes.data?.is_waived),
      cliaDescription: cliaRes.data?.description || null,
      hcpcsUnit: hcpcsRes.data || null,
      drugPricing: drugRes.data || null,
      ndcCrosswalk: (ndcRes.data || []) as any[],
      ncdRules: (ncdRes.data || []) as NcdCoverageRule[],
    };
  } catch {
    return {};
  }
}

export async function getNcdCoverageRules(cptCode: string): Promise<NcdCoverageRule[]> {
  const clean = (cptCode.replace(/^CPT\s*/i, '').trim().toUpperCase().match(/\b[A-Z0-9]{5}\b/) || [cptCode.trim().toUpperCase()])[0];
  if (!clean) return [];
  try {
    const { data, error } = await supabase
      .from('cpt_icd_mappings')
      .select('cpt_code, cpt_description, icd10_code, icd10_description, ncd_reference, lcd_reference, necessity_rationale, modifier_requirements, frequency_limit, frequency_period, required_documentation')
      .eq('cpt_code', clean)
      .limit(20);
    if (error || !data) return [];
    return data as NcdCoverageRule[];
  } catch {
    return [];
  }
}

function parseNdcCode(rawQuery: string): CodeResult[] {
  const q = rawQuery.trim().toUpperCase();
  const ndcClean = q.replace(/^NDC-|^N4/i, '').replace(/\s+(?:UN|ML|GR|F2|ME)[\d.]*$/i, '').trim();
  const hyphenMatch = ndcClean.match(/^(\d{4,5})-(\d{3,4})-(\d{1,2})$/);
  if (hyphenMatch) {
    const p1 = hyphenMatch[1].padStart(5, '0');
    const p2 = hyphenMatch[2].padStart(4, '0');
    const p3 = hyphenMatch[3].padStart(2, '0');
    const eleven = p1 + p2 + p3;
    const formatted542 = `${p1}-${p2}-${p3}`;
    return [{
      code: `NDC-${eleven}`,
      short_description: `11-Digit HIPAA NDC: ${formatted542} | Box 24D Shaded Line: N4${eleven} UN1`,
      long_description: `Official CMS-1500 Box 24D Shaded Line & EDI 837P Loop 2410 Format: Enter "N4${eleven}" in the red shaded area of Box 24D followed by the unit of measure qualifier (UN = Unit, ML = Milliliter, GR = Gram, F2 = International Unit) and quantity (e.g., "N4${eleven} UN1"). Converted from ${ndcClean} into HIPAA 5-4-2 format (${formatted542}).`
    }];
  } else if (/^\d{10,12}$/.test(ndcClean)) {
    const eleven = ndcClean.length === 11 ? ndcClean : ndcClean.slice(-11).padStart(11, '0');
    const formatted542 = `${eleven.slice(0, 5)}-${eleven.slice(5, 9)}-${eleven.slice(9, 11)}`;
    return [{
      code: `NDC-${eleven}`,
      short_description: `11-Digit HIPAA NDC: ${formatted542} | Box 24D Shaded Line: N4${eleven} UN1`,
      long_description: `Official CMS-1500 Box 24D Shaded Line & EDI 837P Loop 2410 Format: Enter "N4${eleven}" in the red shaded area of Box 24D followed by the unit of measure qualifier (UN = Unit, ML = Milliliter, GR = Gram, F2 = International Unit) and quantity (e.g., "N4${eleven} UN1"). Standard 5-4-2 hyphenated format: ${formatted542}.`
    }];
  }
  return [];
}

export async function verifyCptCode(code: string): Promise<CodeResult> {
  const upper = code.trim().toUpperCase();
  const ndc = parseNdcCode(upper);
  if (ndc.length > 0) return ndc[0];

  if (upper.startsWith('POS-')) {
    const posCode = upper.replace('POS-', '').padStart(2, '0');
    const pos = POS_CODES.find((p) => p.code === posCode);
    if (pos) {
      return {
        code: `POS-${pos.code}`,
        short_description: `CMS Place of Service ${pos.code}: ${pos.name}`,
        long_description: `${pos.description}\n\nCMS-1500 Claim Placement: Report "${pos.code}" in Box 24B (Place of Service) for every service line rendered in this setting.`,
      };
    }
  }

  if (upper.startsWith('FL17-')) {
    const dischCode = upper.replace('FL17-', '').padStart(2, '0');
    const { data: d } = await supabase
      .from('cms_discharge_scenarios')
      .select('code, title, desc, patp, note')
      .eq('code', dischCode)
      .maybeSingle();
    if (d) {
      return {
        code: `FL17-${d.code}`,
        short_description: `UB-04 Status ${d.code}: ${d.title} — ${d.desc}`,
        long_description: `${d.note || ''} ${d.patp ? '(Triggers Medicare Post-Acute Care Transfer / PATP Policy)' : '(Does not trigger Medicare PATP reduction)'}`.trim(),
      };
    }
  }

  // Check cms_taxonomies if it's a 10-char NUCC Taxonomy code ending in X (e.g. 207Q00000X, 193200000X)
  if (/^[0-9A-Z]{9}X$/i.test(upper)) {
    const { data: tax } = await supabase
      .from('cms_taxonomies')
      .select('code, provider_type, classification, specialization')
      .eq('code', upper)
      .maybeSingle();
    if (tax) {
      const spec = tax.specialization ? ` — ${tax.specialization}` : '';
      return {
        code: tax.code,
        short_description: `NUCC Taxonomy (${tax.provider_type}): ${tax.classification}${spec}`,
        long_description: `Official 10-Character NUCC Healthcare Provider Taxonomy Code: ${tax.code}. Classification: ${tax.classification}${spec} (${tax.provider_type}). On the CMS-1500 form, report with qualifier "ZZ" in Box 24I (shaded) + "${tax.code}" in Box 24J (shaded), or "ZZ${tax.code}" in Box 33b.`,
      };
    }
  }

  // Check cms_denial_codes if it's a CARC/RARC code (e.g. CO-4, CO-16, MA130, N257)
  if (/^(?:CO|PR|OA|PI)-?\d+$|^MA\d+$|^N\d+$/i.test(upper)) {
    const normalizedDenial = upper.replace(/^(CO|PR|OA|PI)(\d+)$/, '$1-$2');
    const { data: den } = await supabase
      .from('cms_denial_codes')
      .select('code, description, group_name, resolution_steps, prevention_tips')
      .eq('code', normalizedDenial)
      .maybeSingle();
    if (den) {
      const steps = Array.isArray(den.resolution_steps) ? `Resolution Steps: ${den.resolution_steps.join(' · ')}` : '';
      const tips = Array.isArray(den.prevention_tips) ? `Prevention: ${den.prevention_tips.join(' · ')}` : '';
      return {
        code: den.code,
        short_description: `${den.group_name || 'Denial/Remark Code'}: ${den.description}`,
        long_description: [steps, tips].filter(Boolean).join('\n\n') || den.description,
      };
    }
  }

  const { data } = await supabase
    .from('cms_cpt_codes')
    .select('code, short_description, long_description')
    .eq('code', upper)
    .maybeSingle();

  if (data) return data;

  // Fallback to real cms_hcpcs_codes table (modifiers & HCPCS Level II)
  const { data: hcpcs } = await supabase
    .from('cms_hcpcs_codes')
    .select('hcpcs_code, short_description, long_description, unit_definition')
    .eq('hcpcs_code', upper)
    .maybeSingle();

  if (hcpcs) {
    return {
      code: hcpcs.hcpcs_code,
      short_description: hcpcs.short_description,
      long_description: hcpcs.long_description || (hcpcs.unit_definition ? `Official Unit Definition: ${hcpcs.unit_definition}` : hcpcs.short_description),
    };
  }

  throw new Error('CPT/HCPCS code not found in database');
}

export async function extractClaimFromText(text: string, base64Pdf?: string): Promise<Record<string, unknown>> {
  // Call our native Next.js API route (replaces missing Supabase Edge Function)
  const response = await fetch('/api/extract', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, base64Pdf }),
  });

  const data = await response.json();

  if (!response.ok || data?.error) {
    throw new Error(data?.error || 'Failed to call AI extraction service.');
  }

  if (!data?.data) {
    throw new Error('No data returned from AI extraction.');
  }

  return data.data;
}


export interface SavedClaim {
  id: string;
  user_id: string;
  patient_name: string;
  form_data: any;
  created_at: string;
  updated_at: string;
}

export async function saveClaim(
  userId: string,
  patientName: string,
  formData: any,
  claimId?: string | null
): Promise<string> {
  if (claimId && claimId !== 'new') {
    // Update existing claim
    const { error } = await supabase
      .from('claims')
      .update({ patient_name: patientName, form_data: formData, updated_at: new Date().toISOString() })
      .eq('id', claimId)
      .eq('user_id', userId); // Extra safety check

    if (error) throw new Error(`Failed to update claim: ${error.message}`);
    return claimId;
  } else {
    // Insert new claim
    const { data, error } = await supabase
      .from('claims')
      .insert([
        { user_id: userId, patient_name: patientName, form_data: formData }
      ])
      .select('id')
      .single();

    if (error) throw new Error(`Failed to save claim: ${error.message}`);
    if (!data) throw new Error('No data returned on insert');
    return data.id;
  }
}

export async function getUserClaims(userId: string): Promise<SavedClaim[]> {
  const { data, error } = await supabase
    .from('claims')
    .select('id, user_id, patient_name, created_at, updated_at')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false });

  if (error) throw new Error(`Failed to fetch claims: ${error.message}`);
  return data as SavedClaim[];
}

export async function getClaimById(claimId: string): Promise<SavedClaim> {
  const { data, error } = await supabase
    .from('claims')
    .select('*')
    .eq('id', claimId)
    .single();

  if (error) throw new Error(`Failed to fetch claim: ${error.message}`);
  return data as SavedClaim;
}

export async function deleteClaim(claimId: string, userId: string): Promise<void> {
  const { error } = await supabase
    .from('claims')
    .delete()
    .eq('id', claimId)
    .eq('user_id', userId);

  if (error) throw new Error(`Failed to delete claim: ${error.message}`);
}

export async function getPayerRules(payerId: string) {
  try {
    const { data, error } = await supabase
      .from("payer_rules")
      .select("rules_config")
      .eq("payer_id", payerId)
      .single();
      
    if (error) {
      // PGRST116 means no rows returned, which is fine (payer has no custom rules)
      if (error.code === 'PGRST116') return null;
      throw error;
    }
    return data?.rules_config || null;
  } catch (err: any) {
    console.error("Error fetching payer rules:", err?.message || err);
    return null;
  }
}


export async function checkNcciEdits(codes: string[]): Promise<any[]> {
  if (codes.length < 2) return [];
  const cleanCodes = codes.map((c) => c.trim().toUpperCase()).filter(Boolean);

  // Use official 2027-Q1 NCCI PTP overlay API (base Project #2 + 2026-Q4/2027-Q1 CMS additions, deletions & CCMI updates)
  try {
    if (typeof window === 'undefined') {
      const { queryNcciForCodeList } = await import('@/lib/ncci2027');
      return await queryNcciForCodeList(cleanCodes);
    }
    const res = await fetch(`/api/ncci-check?codes=${encodeURIComponent(cleanCodes.join(','))}`);
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json?.results)) return json.results;
    }
  } catch (err) {
    console.warn('2027-Q1 NCCI overlay fallback:', err);
  }

  const { data, error } = await supabaseCoding
    .from('cms_ncci_edits')
    .select('code_1, code_2, modifier_indicator')
    .in('code_1', cleanCodes)
    .in('code_2', cleanCodes);
    
  if (error) {
    console.warn('Failed to fetch NCCI edits', error);
    return [];
  }
  return data || [];
}

export async function getClinicalRules(): Promise<any[]> {
  const { data, error } = await supabase
    .from('cms_clinical_rules')
    .select('rule_category, rule_key, values_array, description');
    
  if (error) {
    console.warn('Failed to fetch clinical rules', error);
    return [];
  }
  return data || [];
}

export async function getFeeSchedule(codes: string[], localityId?: string): Promise<any[]> {
  if (codes.length === 0) return [];
  const cleanCodes = codes.map((c) => c.trim().toUpperCase()).filter(Boolean);
  const foundMap = new Map<string, any>();

  // 1. Official CY 2027 MPFS + CLFS Clinical Lab + CY 2027 DMEPOS + GPCI Locality engine
  try {
    if (typeof window === 'undefined') {
      const { lookupFee2027 } = await import('@/app/api/cms-fees/route');
      for (const c of cleanCodes) {
        const hit = lookupFee2027(c, localityId);
        if (hit) foundMap.set(c, hit);
      }
    } else {
      const qs = new URLSearchParams({ codes: cleanCodes.join(',') });
      if (localityId) qs.set('locality', localityId);
      const res = await fetch(`/api/cms-fees?${qs.toString()}`);
      if (res.ok) {
        const json = await res.json();
        for (const row of json?.results || []) {
          foundMap.set(row.cpt_code, row);
        }
      }
    }
  } catch (err) {
    console.warn('2027 fee lookup fallback:', err);
  }

  // 2. Fallback to Project #2 cms_fee_schedule for any code not yet in 2027 file (e.g. G2211)
  const missing = cleanCodes.filter((c) => !foundMap.has(c));
  if (missing.length > 0) {
    try {
      const { data } = await supabaseCoding
        .from('cms_fee_schedule')
        .select('cpt_code, non_facility_fee, facility_fee')
        .in('cpt_code', missing);
      for (const row of data || []) {
        foundMap.set(row.cpt_code, {
          ...row,
          source: 'MPFS_2026',
          locality_label: 'National Average (CMS MPFS)',
        });
      }
    } catch (err) {
      console.warn('Fallback fee schedule error:', err);
    }
  }

  return cleanCodes.map((c) => foundMap.get(c)).filter(Boolean);
}


export async function getNcciConflictsForCode(code: string): Promise<any[]> {
  const upper = code.trim().toUpperCase();
  if (!upper) return [];

  // Use official 2027-Q1 NCCI PTP overlay API (base Project #2 + 2026-Q4/2027-Q1 CMS additions, deletions & CCMI updates)
  try {
    if (typeof window === 'undefined') {
      const { queryNcciForSingleCode } = await import('@/lib/ncci2027');
      return await queryNcciForSingleCode(upper);
    }
    const res = await fetch(`/api/ncci-check?code=${encodeURIComponent(upper)}`);
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json?.results)) return json.results;
    }
  } catch (err) {
    console.warn('2027-Q1 NCCI single-code overlay fallback:', err);
  }

  // Fallback: direct Project #2 query
  const { data: data1, error: error1 } = await supabaseCoding
    .from('cms_ncci_edits')
    .select('code_1, code_2, modifier_indicator')
    .eq('code_1', upper);
    
  const { data: data2, error: error2 } = await supabaseCoding
    .from('cms_ncci_edits')
    .select('code_1, code_2, modifier_indicator')
    .eq('code_2', upper);

  if (error1 || error2) {
    console.warn('Failed to fetch NCCI conflicts', error1 || error2);
    return [];
  }
  
  return [...(data1 || []), ...(data2 || [])];
}
export interface ProviderRecord {
  id?: string;
  name: string;
  npi: string;
  tax_id: string;
  taxonomy_code: string;
  address: string;
  phone?: string;
}

export interface PatientRecord {
  id?: string;
  first_name: string;
  last_name: string;
  dob: string;
  insurance_id: string;
  address: string;
  sex?: string;
  insurance_type?: string;
  phone?: string;
}

export async function getProviders(): Promise<ProviderRecord[]> {
  const { data, error } = await supabase.from('providers').select('*').order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function saveProvider(provider: ProviderRecord): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not logged in");
  
  if (provider.id) {
    const { error } = await supabase.from('providers').update(provider).eq('id', provider.id).eq('user_id', user.id);
    if (error) throw error;
  } else {
    const { error } = await supabase.from('providers').insert([{ ...provider, user_id: user.id }]);
    if (error) throw error;
  }
}

export async function deleteProvider(id: string): Promise<void> {
  await supabase.from('providers').delete().eq('id', id);
}

export async function getPatients(): Promise<PatientRecord[]> {
  const { data, error } = await supabase.from('patients').select('*').order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}

export async function savePatient(patient: PatientRecord): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not logged in");
  
  if (patient.id) {
    const { error } = await supabase.from('patients').update(patient).eq('id', patient.id).eq('user_id', user.id);
    if (error) throw error;
  } else {
    const { error } = await supabase.from('patients').insert([{ ...patient, user_id: user.id }]);
    if (error) throw error;
  }
}

export async function deletePatient(id: string): Promise<void> {
  await supabase.from('patients').delete().eq('id', id);
}

export async function logActivity(action: string, details: any = {}) {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const userId = session?.user?.id || null;
    
    await supabase.from('activity_log').insert([{
      user_id: userId,
      action: action,
      details: details
    }]);
  } catch (err) {
    console.warn('Failed to log activity', err);
  }
}


export async function searchCodeDictionary(query: string): Promise<{ cpt: any[], icd: any[] }> {
  const cleanQuery = query.trim().toUpperCase().replace(/^CPT\s+|^HCPCS\s+|^ICD(?:-?10)?\s+/i, '').trim();
  const dotlessQuery = cleanQuery.replace(/[\.\s]/g, '');
  const words = cleanQuery.split(/[\s,-]+/).filter(Boolean);
  
  if (words.length === 0) return { cpt: [], icd: [] };

  const exactTerm = `%${cleanQuery}%`;
  const dotlessTerm = `%${dotlessQuery}%`;
  
  const codeToken = words.find(w => /^[A-Z0-9]{5}$/.test(w.replace(/\./g, '')) || /^[A-Z]\d[A-Z0-9](?:\.[A-Z0-9]{1,4}|[A-Z0-9]{1,4})$/.test(w));
  const cleanCodeToken = codeToken ? codeToken.replace(/\./g, '') : null;

  let cptOrCondition = `code.ilike.${exactTerm},code.ilike.${dotlessTerm},short_description.ilike.${exactTerm},long_description.ilike.${exactTerm}`;
  let icdOrCondition = `code.ilike.${dotlessTerm},code.ilike.${exactTerm},short_description.ilike.${exactTerm},long_description.ilike.${exactTerm}`;
  
  if (words.length > 1) {
    const shortDescAnds = words.map(w => `short_description.ilike.%${w}%`).join(',');
    const longDescAnds = words.map(w => `long_description.ilike.%${w}%`).join(',');
    const tokenCodeClause = cleanCodeToken ? `code.eq.${cleanCodeToken},code.ilike.%${cleanCodeToken}%,` : '';
    cptOrCondition = `${tokenCodeClause}code.ilike.${exactTerm},code.ilike.${dotlessTerm},and(${shortDescAnds}),and(${longDescAnds})`;
    icdOrCondition = `${tokenCodeClause}code.ilike.${dotlessTerm},code.ilike.${exactTerm},and(${shortDescAnds}),and(${longDescAnds})`;
  }

  // Search CPT, ICD-10, official CMS POS codes, UB-04 Discharge Scenarios, X12 Denial Codes, and CPT/HCPCS Modifiers in parallel
  const dischMatch = cleanQuery.match(/^(?:FL17-|DISCHARGE(?:\s+STATUS)?(?:\s+CODE)?\s*)?(\d{1,2})$/);
  const isDischargeQuery = Boolean(dischMatch) || /DISCHARGE|FL\s*17|\bIRF\b|\bSNF\b|\bLTCH\b|NURSING HOME|SWING BED|HOSPICE|\bAMA\b/i.test(cleanQuery);

  const posExplicitMatch = cleanQuery.match(/^(?:POS|PLACE\s+OF\s+SERVICE|BOX\s*24B)[\s-]*(\d{1,2})$/i);
  const isPosKeywordQuery = Boolean(posExplicitMatch) || /^\d{2}$/.test(cleanQuery) || /\bPOS\b|PLACE OF SERVICE|BOX\s*24B|TELEHEALTH|EMERGENCY ROOM|AMBULATORY SURGICAL|URGENT CARE|SKILLED NURSING|INPATIENT HOSPITAL|OUTPATIENT HOSPITAL|OFFICE|HOME HEALTH|HOSPICE|INDEPENDENT LAB/i.test(cleanQuery);

  const modMatch = cleanQuery.match(/^(?:MODIFIER|MOD)?[\s-]*([A-Z0-9]{2})$/i);
  const modCandidate = modMatch ? modMatch[1].toUpperCase() : null;
  const isModifierKeyword = /\bMODIFIER\b/i.test(cleanQuery);

  const [cptRes, icdRes, hcpcsRes, dischRes, denialRes, taxRes] = await Promise.all([
    supabase.from('cms_cpt_codes').select('code, short_description').or(cptOrCondition).limit(20),
    supabase.from('cms_icd10_codes').select('code, short_description').or(icdOrCondition).limit(20),
    modCandidate
      ? supabase.from('cms_hcpcs_codes').select('hcpcs_code, short_description, unit_measure').eq('hcpcs_code', modCandidate).limit(5)
      : isModifierKeyword
        ? supabase.from('cms_hcpcs_codes').select('hcpcs_code, short_description, unit_measure').or(`short_description.ilike.${exactTerm},long_description.ilike.${exactTerm}`).limit(10)
        : Promise.resolve({ data: [] as any[] }),
    isDischargeQuery
      ? (dischMatch
          ? supabase.from('cms_discharge_scenarios').select('code, title, desc').eq('code', dischMatch[1].padStart(2, '0')).limit(5)
          : supabase.from('cms_discharge_scenarios').select('code, title, desc').or(`title.ilike.${exactTerm},desc.ilike.${exactTerm}`).limit(10))
      : Promise.resolve({ data: [] as any[] }),
    /^(?:CO|PR|OA|PI)-?\d+$|^MA\d+$|^M\d+$|^N\d+$/i.test(cleanQuery)
      ? supabase.from('cms_denial_codes').select('code, description, group_name').ilike('code', `%${cleanQuery.replace(/^(CO|PR|OA|PI)(\d+)$/, '$1-$2')}%`).limit(12)
      : Promise.resolve({ data: [] as any[] }),
    /^[0-9A-Z]{9}X$/i.test(dotlessQuery) || /TAXONOMY/i.test(cleanQuery)
      ? supabase.from('cms_taxonomies').select('code, provider_type, classification, specialization').or(`code.ilike.${dotlessTerm},classification.ilike.${exactTerm},specialization.ilike.${exactTerm}`).limit(10)
      : Promise.resolve({ data: [] as any[] }),
  ]);

  const ndcResults = parseNdcCode(query);

  const posMapped: CodeResult[] = isPosKeywordQuery
    ? POS_CODES.filter((p) => {
        if (posExplicitMatch) return p.code === posExplicitMatch[1].padStart(2, '0');
        if (/^\d{2}$/.test(cleanQuery)) return p.code === cleanQuery;
        const cleanSearch = cleanQuery.replace(/\b(?:POS|PLACE OF SERVICE|BOX\s*24B)\b/gi, '').trim();
        if (!cleanSearch) return ['11', '02', '10', '21', '22', '23', '24', '12', '31', '81'].includes(p.code);
        return p.name.toUpperCase().includes(cleanSearch) || p.description.toUpperCase().includes(cleanSearch);
      })
        .slice(0, 10)
        .map((p) => ({
          code: `POS-${p.code}`,
          short_description: `CMS Place of Service ${p.code}: ${p.name}`,
        }))
    : [];

  const dischMapped: CodeResult[] = (dischRes.data || []).map((d: any) => ({
    code: `FL17-${d.code}`,
    short_description: `UB-04 Status ${d.code}: ${d.title} — ${d.desc}`,
  }));
  const denialMapped: CodeResult[] = (denialRes.data || []).map((d: any) => ({
    code: d.code,
    short_description: `${d.group_name || 'Denial Code'}: ${d.description}`,
  }));
  const hcpcsMapped: CodeResult[] = (hcpcsRes.data || []).map((h: any) => ({
    code: h.hcpcs_code,
    short_description: `${/^\d{2}$/.test(h.hcpcs_code) ? 'CPT Modifier' : h.hcpcs_code.length === 2 ? 'HCPCS Modifier' : 'HCPCS'} ${h.hcpcs_code}: ${h.short_description}`,
  }));
  const taxMapped: CodeResult[] = (taxRes.data || []).map((t: any) => ({
    code: t.code,
    short_description: `NUCC Taxonomy (${t.provider_type}): ${t.classification}${t.specialization ? ' — ' + t.specialization : ''}`,
  }));

  const seenCpt = new Set<string>();
  const mergedCpt: CodeResult[] = [];
  for (const item of [...ndcResults, ...posMapped, ...hcpcsMapped, ...dischMapped, ...denialMapped, ...taxMapped, ...(cptRes.data || [])]) {
    if (!seenCpt.has(item.code)) {
      seenCpt.add(item.code);
      mergedCpt.push(item);
    }
  }

  return {
    cpt: mergedCpt,
    icd: icdRes.data || []
  };
}

export async function checkCodePair(code1: string, code2: string): Promise<any> {
  const conflicts = await getNcciConflictsForCode(code1);
  
  const match = conflicts.find(c => 
    (c.code_1 === code1 && c.code_2 === code2) ||
    (c.code_1 === code2 && c.code_2 === code1)
  );

  if (!match) {
    return { status: 'Allowed', modifier_indicator: null };
  }
  
  const indicator = String(match.modifier_indicator);
  if (indicator === '1') {
    return { status: 'Modifier Required', modifier_indicator: '1' };
  } else if (indicator === '0') {
    return { status: 'Mutually Exclusive', modifier_indicator: '0' };
  } else {
    return { status: 'Allowed', modifier_indicator: indicator };
  }
}

export async function getMedicalNecessity(cptCode: string): Promise<string[]> {
  if (!medNecUrl) return [];
  try {
    const { data, error } = await supabaseMedicalNecessity
      .from('cms_medical_necessity')
      .select('icd10_codes')
      .eq('cpt_code', (cptCode.replace(/^CPT\s*/i, '').trim().toUpperCase().match(/\b[A-Z0-9]{5}\b/) || [cptCode.trim().toUpperCase()])[0])
      .maybeSingle();

    if (error || !data || !data.icd10_codes) return [];
    
    // The optimized DB stores them as a single comma-separated string
    return data.icd10_codes.split(',').map((c: string) => c.trim()).filter(Boolean);
  } catch (err) {
    console.error(err);
    return [];
  }
}

