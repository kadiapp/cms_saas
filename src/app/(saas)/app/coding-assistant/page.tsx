"use client";

import React, { useState, useEffect } from 'react';
import * as Icon from 'react-feather';
import { useRouter, useSearchParams } from 'next/navigation';
import { EMPTY_FORM } from '@/types';
import { verifyNpi, type NpiResult } from '@/api/nppes';
import { supabase, verifyCptCode, verifyIcdCode, getFeeSchedule, getCodeEnrichment, getNcdCoverageRules, type CodeEnrichment, type NcdCoverageRule, searchCodeDictionary, checkCodePair, getNcciConflictsForCode, getMedicalNecessity, logActivity } from '@/api/supabase';
import { extractTextFromPdf } from '@/pdfTextExtractor';
import { trackEvent as sendAnalyticsEvent, trackCodingSearch, trackSendToClaimEditor } from '@/utils/analytics';
import { useSubscription, type GateReason } from '@/hooks/useSubscription';
import UpgradeModal from '@/components/UpgradeModal';
import DrugUnitCalculator from '@/components/DrugUnitCalculator';
import './CodingAssistant.css';

function ProgressiveAutoCoderText() {
  const [phase, setPhase] = useState(0);
  const phases = [
    "Reading clinical note...",
    "Extracting clinical concepts...",
    "Querying vector database...",
    "Cross-referencing ICD-10 & CPT codes...",
    "Formulating final suggestions..."
  ];

  useEffect(() => {
    const interval = setInterval(() => {
      setPhase(p => (p + 1) % phases.length);
    }, 2500);
    return () => clearInterval(interval);
  }, []);

  return <p>{phases[phase]}</p>;
}

export default function CodingAssistant() {
  const searchParams = useSearchParams();
  const {
    user: subUser,
    paywallEnabled,
    hasActivePaidPlan,
    isPro,
    dailyLookups,
    lookupLimit,
    remainingLookups,
    consumeLookup,
  } = useSubscription();

  const [gateModal, setGateModal] = useState<{
    open: boolean;
    mode: GateReason;
    featureLabel: string;
  }>({ open: false, mode: 'signup_required', featureLabel: 'unlimited daily coding lookups' });

  const enforceLookupGate = async (featureLabel = 'unlimited daily coding lookups'): Promise<boolean> => {
    const res = await consumeLookup();
    if (!res.allowed && res.reason) {
      sendAnalyticsEvent('lookup_limit_reached', {
        reason: res.reason,
        used: res.used,
        limit: res.limit,
      });
      setGateModal({ open: true, mode: res.reason, featureLabel });
      return false;
    }
    return true;
  };

  const showProPreviewGate = paywallEnabled && !isPro;

  const openProFeatureGate = (featureKey: string, featureLabel: string) => {
    sendAnalyticsEvent('pro_feature_clicked', {
      feature: featureKey,
      code: selectedCodeDetails?.code || medNecSearchedCode || '',
    });
    logActivity('pro_feature_clicked', {
      feature: featureKey,
      code: selectedCodeDetails?.code || medNecSearchedCode || '',
    });
    setGateModal({ open: true, mode: 'upgrade_required', featureLabel });
  };

  const trackEvent = (eventName: string, params: Record<string, any> = {}) => {
    sendAnalyticsEvent(eventName, params);
  };

  const [activeTab, setActiveTab] = useState<'dictionary' | 'ncci' | 'auto' | 'mednec' | 'npi'>('dictionary');
  
  useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const tab = params.get('tab');
      if (tab === 'dictionary' || tab === 'ncci' || tab === 'auto' || tab === 'mednec' || tab === 'npi') {
        setActiveTab(tab as any);
      } else {
        setActiveTab('dictionary');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const changeTab = (tab: 'dictionary' | 'ncci' | 'auto' | 'mednec' | 'npi') => {
    setActiveTab(tab);
    window.history.pushState(null, '', `?tab=${tab}`);

    const candidateCpt = (selectedCodeType === 'CPT' && selectedCodeDetails?.code)
      || (dictQuery.trim().match(/^[A-Z0-9]{5}$/i)?.[0])
      || code1.trim()
      || medNecSearchedCode.trim()
      || '';

    if (tab === 'ncci' && candidateCpt && !code1) {
      const upper = candidateCpt.toUpperCase();
      setCode1(upper);
      setTimeout(() => handleNcciCheck(undefined, upper, code2), 30);
    } else if (tab === 'mednec' && candidateCpt && !medNecQuery) {
      const upper = candidateCpt.toUpperCase();
      setMedNecQuery(upper);
      setTimeout(() => handleMedNecSearch(undefined, upper), 30);
    } else if (tab === 'dictionary' && candidateCpt && !dictQuery) {
      const upper = candidateCpt.toUpperCase();
      setDictQuery(upper);
      setTimeout(() => handleDictSearch(undefined, upper), 30);
    }
  };

  // NPI Tab State
  const [npiQuery, setNpiQuery] = useState('');
  const [isNpiLoading, setIsNpiLoading] = useState(false);
  const [npiResult, setNpiResult] = useState<NpiResult | null>(null);
  const [npiError, setNpiError] = useState('');
  
  const handleNpiSearch = async (e?: React.FormEvent, directNpi?: string) => {
    if (e) e.preventDefault();
    const queryToUse = directNpi || npiQuery;
    if (!queryToUse.trim()) return;
    if (!(await enforceLookupGate('unlimited Provider NPI lookups'))) return;
    trackEvent('npi_search_clicked', { query: queryToUse });
    trackCodingSearch('npi', queryToUse.trim());
    setIsNpiLoading(true);
    setNpiError('');
    setNpiResult(null);
    try {
      const result = await verifyNpi(queryToUse.trim());
      setNpiResult(result);
      logActivity('npi_search', { npi: queryToUse.trim() });
    } catch(err: any) {
      if (err.message?.includes('not found')) {
        setNpiError('NPI not found in registry.');
      } else {
        setNpiError('Error searching NPI registry.');
      }
    } finally {
      setIsNpiLoading(false);
    }
  };

  // Tab 1: Dictionary State
  const [dictQuery, setDictQuery] = useState('');
  const [isDictLoading, setIsDictLoading] = useState(false);
  const [dictResults, setDictResults] = useState<{cpt: any[], icd: any[]} | null>(null);
  const [selectedCodeDetails, setSelectedCodeDetails] = useState<any>(null);
  const [selectedCodeType, setSelectedCodeType] = useState<'CPT' | 'ICD'>('CPT');
  const [selectedFee, setSelectedFee] = useState<any>(null);
  const [selectedEnrichment, setSelectedEnrichment] = useState<CodeEnrichment | null>(null);
  const [openFdaInfo, setOpenFdaInfo] = useState<any>(null);
  const [selectedLocality, setSelectedLocality] = useState<string>('');
  const [localities, setLocalities] = useState<Array<{ id: string; state: string; name: string }>>([]);
  const [medNecNcdRules, setMedNecNcdRules] = useState<NcdCoverageRule[]>([]);

  useEffect(() => {
    fetch('/api/cms-fees?list_localities=1')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d?.localities)) setLocalities(d.localities);
      })
      .catch(() => {});
  }, []);

  const handleLocalityChange = async (locId: string) => {
    if (locId && showProPreviewGate) {
      openProFeatureGate('gpci_locality', 'exact 2027 Medicare fees for all 109 US GPCI localities');
      return;
    }
    setSelectedLocality(locId);
    if (selectedCodeType === 'CPT' && selectedCodeDetails?.code) {
      const fees = await getFeeSchedule([selectedCodeDetails.code], locId || undefined);
      if (fees && fees.length > 0) setSelectedFee(fees[0]);
    }
  };
  
  // Saved Codes (Favorites) State
  const [savedCodes, setSavedCodes] = useState<any[]>([]);
  const [currentUser, setCurrentUser] = useState<any>(null);

  useEffect(() => {
    let localCodes: any[] = [];
    try {
      const saved = localStorage.getItem('ca_saved_codes');
      if (saved) {
        localCodes = JSON.parse(saved);
        setSavedCodes(localCodes);
      }
    } catch (e) {}

    supabase.auth.getUser().then(({ data }) => {
      const u = data?.user || null;
      setCurrentUser(u);
      if (u) {
        const cloudCodes: any[] = Array.isArray(u.user_metadata?.saved_codes) ? u.user_metadata.saved_codes : [];
        const map = new Map<string, any>();
        [...cloudCodes, ...localCodes].forEach(item => {
          if (item && item.code) map.set(item.code, item);
        });
        const merged = Array.from(map.values());
        setSavedCodes(merged);
        localStorage.setItem('ca_saved_codes', JSON.stringify(merged));
        if (merged.length !== cloudCodes.length) {
          supabase.auth.updateUser({ data: { saved_codes: merged } }).catch(() => {});
        }
      }
    });
  }, []);

  const toggleSaveCode = () => {
    if (!selectedCodeDetails) return;
    const exists = savedCodes.find(c => c.code === selectedCodeDetails.code);
    let newSaved = [...savedCodes];
    if (exists) {
      newSaved = newSaved.filter(c => c.code !== selectedCodeDetails.code);
    } else {
      newSaved.push({ ...selectedCodeDetails, type: selectedCodeType });
    }
    setSavedCodes(newSaved);
    localStorage.setItem('ca_saved_codes', JSON.stringify(newSaved));
    if (currentUser) {
      supabase.auth.updateUser({ data: { saved_codes: newSaved } }).catch(() => {});
    }
  };

  // Tab 3: Auto-Coder State
  const [autoNote, setAutoNote] = useState('');
  const [isAutoLoading, setIsAutoLoading] = useState(false);
  const [autoResults, setAutoResults] = useState<any>(null);
  const [autoMedNecWarnings, setAutoMedNecWarnings] = useState<any[]>([]);

  // Tab 4: Medical Necessity State
  const [medNecQuery, setMedNecQuery] = useState('');
  const [medNecFilter, setMedNecFilter] = useState('');
  const [isMedNecLoading, setIsMedNecLoading] = useState(false);
  const [medNecResults, setMedNecResults] = useState<string[] | null>(null);
  const [medNecSearchedCode, setMedNecSearchedCode] = useState('');
  const [medNecVisibleCount, setMedNecVisibleCount] = useState(120);
  
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [isPdfLoading, setIsPdfLoading] = useState(false);

  React.useEffect(() => {
    if (searchParams) {
      const tab = searchParams.get('tab');
      if (tab === 'dictionary' || tab === 'ncci' || tab === 'auto' || tab === 'mednec' || tab === 'npi') {
        setActiveTab(tab);
        
        if (tab === 'dictionary') {
          const dictQ = searchParams.get('q') || searchParams.get('code');
          if (dictQ) {
            setDictQuery(dictQ);
            setTimeout(() => handleDictSearch(undefined, dictQ), 50);
          }
        }
        if (tab === 'ncci') {
          const c1 = searchParams.get('code1') || '';
          const c2 = searchParams.get('code2') || '';
          if (c1 || c2) {
            setCode1(c1);
            setCode2(c2);
            if (c1) {
              setTimeout(() => handleNcciCheck(undefined, c1, c2), 50);
            }
          }
        }
        if (tab === 'mednec') {
          const c = searchParams.get('code') || '';
          if (c) {
            setMedNecQuery(c);
            setTimeout(() => handleMedNecSearch(undefined, c), 50);
          }
        }
        if (tab === 'npi' && searchParams.get('npi')) {
          const incomingNpi = searchParams.get('npi') || '';
          setNpiQuery(incomingNpi);
          setTimeout(() => handleNpiSearch(undefined, incomingNpi), 50);
        }
        if (tab === 'auto' && searchParams.get('note')) {
          const savedNote = searchParams.get('note') || '';
          setAutoNote(savedNote);
          setTimeout(() => runAutoCoder(savedNote), 50);
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsPdfLoading(true);
    try {
      const arrayBuffer = await file.arrayBuffer();
      const text = await extractTextFromPdf(arrayBuffer);
      setAutoNote(text);
      runAutoCoder(text); // Automatically run the AI after successful upload
    } catch (err) {
      console.error(err);
      alert("Failed to extract text from PDF.");
    } finally {
      setIsPdfLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };
  
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  
  const handleCopyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 2000);
  };
  
  // Tab 2: NCCI State
  const [code1, setCode1] = useState('');
  const [code2, setCode2] = useState('');
  const [isNcciLoading, setIsNcciLoading] = useState(false);
  const [ncciResult, setNcciResult] = useState<any>(null);
  const [ncciConflicts, setNcciConflicts] = useState<any[] | null>(null);
  const [ncciError, setNcciError] = useState('');

  // -----------------------------------------------------
  // Auto-Coder Logic
  // -----------------------------------------------------
  const router = useRouter();

  const handleSendToClaim = () => {
    if (!autoResults) return;
    trackEvent('send_to_claim_clicked', { source: 'ai_autocoder' });
    trackSendToClaimEditor('ai_autocoder');
    
    // Parse existing or start fresh
    let savedForm;
    try {
      const saved = localStorage.getItem('cms1500_autosave');
      savedForm = saved ? JSON.parse(saved) : JSON.parse(JSON.stringify(EMPTY_FORM));
    } catch (e) {
      savedForm = JSON.parse(JSON.stringify(EMPTY_FORM));
    }

    // Ensure arrays exist
    if (!savedForm.diagnosisCodes) savedForm.diagnosisCodes = Array(12).fill('');
    if (!savedForm.serviceLines) savedForm.serviceLines = JSON.parse(JSON.stringify(EMPTY_FORM.serviceLines));

    // 1. Populate ICD-10 into Box 21 (without decimals)
    const extractedDiags = (autoResults.diagnoses || []).map((d: any) => d.code.replace(/\./g, ''));
    extractedDiags.slice(0, 12).forEach((code: string, i: number) => {
      savedForm.diagnosisCodes[i] = code;
    });

    // 2. Populate CPT into Box 24D
    const extractedProcs = autoResults.procedures || [];
    extractedProcs.slice(0, 6).forEach((proc: any, i: number) => {
      if (savedForm.serviceLines[i]) {
        savedForm.serviceLines[i].cptCode = proc.code;
        // Default point to first diagnosis (A) if not already set and we have diags
        if (!savedForm.serviceLines[i].diagnosisPointer && extractedDiags.length > 0) {
          savedForm.serviceLines[i].diagnosisPointer = 'A';
        }
      }
    });

    localStorage.setItem('cms1500_autosave', JSON.stringify(savedForm));
    router.push('/app/editor');
  };

  const handleQuickAddToClaim = (opts: {
    cpt?: string;
    cpt2?: string;
    modifier2?: string;
    icd?: string;
    fee?: number;
  }) => {
    trackEvent('send_to_claim_clicked', opts);
    trackSendToClaimEditor('coding_assistant_tab', opts.cpt || opts.icd, opts.cpt ? 'CPT' : 'ICD');
    let savedForm;
    try {
      const saved = localStorage.getItem('cms1500_autosave');
      savedForm = saved ? JSON.parse(saved) : JSON.parse(JSON.stringify(EMPTY_FORM));
    } catch (e) {
      savedForm = JSON.parse(JSON.stringify(EMPTY_FORM));
    }
    if (!savedForm.diagnosisCodes) savedForm.diagnosisCodes = Array(12).fill('');
    if (!savedForm.serviceLines) savedForm.serviceLines = JSON.parse(JSON.stringify(EMPTY_FORM.serviceLines));

    if (opts.icd) {
      const cleanIcd = opts.icd.replace(/\./g, '').toUpperCase();
      if (!savedForm.diagnosisCodes.includes(cleanIcd)) {
        const emptyIdx = savedForm.diagnosisCodes.findIndex((d: string) => !d);
        const targetIdx = emptyIdx !== -1 ? emptyIdx : 0;
        savedForm.diagnosisCodes[targetIdx] = cleanIcd;
      }
    }

    if (opts.cpt) {
      const cleanCpt = opts.cpt.toUpperCase();
      if (cleanCpt.startsWith('NDC-')) {
        const ndc11 = cleanCpt.replace('NDC-', '');
        savedForm.additionalClaimInfo = `N4${ndc11} UN1`;
      } else if (cleanCpt.startsWith('POS-')) {
        const pos2 = cleanCpt.replace('POS-', '').slice(0, 2);
        const targetIdx = savedForm.serviceLines.findIndex((l: any) => l.cptCode);
        savedForm.serviceLines[targetIdx !== -1 ? targetIdx : 0].placeOfService = pos2;
      } else if (/^[A-Z0-9]{2}$/.test(cleanCpt)) {
        const targetIdx = savedForm.serviceLines.findIndex((l: any) => l.cptCode);
        const line = savedForm.serviceLines[targetIdx !== -1 ? targetIdx : 0];
        if (!line.modifier1) line.modifier1 = cleanCpt;
        else if (!line.modifier2) line.modifier2 = cleanCpt;
        else if (!line.modifier3) line.modifier3 = cleanCpt;
        else line.modifier4 = cleanCpt;
      } else if (cleanCpt.startsWith('FL17-')) {
        savedForm.dischargeStatus = cleanCpt.replace('FL17-', '');
      } else if (/^[0-9A-Z]{9}X$/i.test(cleanCpt)) {
        savedForm.taxonomyCode = cleanCpt;
        savedForm.billingProviderOtherIdQual = 'ZZ';
        savedForm.billingProviderOtherId = cleanCpt;
      } else {
        const emptyLineIdx = savedForm.serviceLines.findIndex((l: any) => !l.cptCode);
        const line1Idx = emptyLineIdx !== -1 ? emptyLineIdx : 0;
        savedForm.serviceLines[line1Idx].cptCode = cleanCpt;
        if (opts.fee && !savedForm.serviceLines[line1Idx].charges) {
          savedForm.serviceLines[line1Idx].charges = Number(opts.fee).toFixed(2);
        }
        if (!savedForm.serviceLines[line1Idx].daysUnits) savedForm.serviceLines[line1Idx].daysUnits = '1';
        if (!savedForm.serviceLines[line1Idx].placeOfService) savedForm.serviceLines[line1Idx].placeOfService = '11';
        if (!savedForm.serviceLines[line1Idx].diagnosisPointer) savedForm.serviceLines[line1Idx].diagnosisPointer = 'A';

        if (opts.cpt2 && savedForm.serviceLines[line1Idx + 1]) {
          savedForm.serviceLines[line1Idx + 1].cptCode = opts.cpt2.toUpperCase();
          if (opts.modifier2) savedForm.serviceLines[line1Idx + 1].modifier1 = opts.modifier2;
          if (!savedForm.serviceLines[line1Idx + 1].daysUnits) savedForm.serviceLines[line1Idx + 1].daysUnits = '1';
          if (!savedForm.serviceLines[line1Idx + 1].placeOfService) savedForm.serviceLines[line1Idx + 1].placeOfService = '11';
          if (!savedForm.serviceLines[line1Idx + 1].diagnosisPointer) savedForm.serviceLines[line1Idx + 1].diagnosisPointer = 'A';
        }
      }
    }

    logActivity('send_to_claim', opts);
    localStorage.setItem('cms1500_autosave', JSON.stringify(savedForm));
    router.push('/app/editor');
  };

  const handleSendDrugLinesToClaim = (lines: Array<{ cpt: string; units: number; modifier?: string; charge?: number }>) => {
    if (!lines.length) return;
    trackEvent('send_to_claim_clicked', { source: 'drug_unit_calculator', cpt: lines[0].cpt, lineCount: lines.length });
    trackSendToClaimEditor('drug_unit_calculator', lines[0].cpt, 'CPT');
    let savedForm;
    try {
      const saved = localStorage.getItem('cms1500_autosave');
      savedForm = saved ? JSON.parse(saved) : JSON.parse(JSON.stringify(EMPTY_FORM));
    } catch (e) {
      savedForm = JSON.parse(JSON.stringify(EMPTY_FORM));
    }
    if (!savedForm.serviceLines) savedForm.serviceLines = JSON.parse(JSON.stringify(EMPTY_FORM.serviceLines));

    let nextIdx = savedForm.serviceLines.findIndex((l: any) => !l.cptCode);
    if (nextIdx === -1) nextIdx = 0;

    lines.forEach((dl) => {
      if (!savedForm.serviceLines[nextIdx]) return;
      const row = savedForm.serviceLines[nextIdx];
      row.cptCode = dl.cpt.toUpperCase();
      row.daysUnits = String(dl.units);
      if (dl.modifier) row.modifier1 = dl.modifier;
      if (typeof dl.charge === 'number') row.charges = dl.charge.toFixed(2);
      if (!row.placeOfService) row.placeOfService = '11';
      if (!row.diagnosisPointer) row.diagnosisPointer = 'A';
      nextIdx += 1;
    });

    logActivity('send_to_claim', { source: 'drug_unit_calculator', lines });
    localStorage.setItem('cms1500_autosave', JSON.stringify(savedForm));
    router.push('/app/editor');
  };

  const handleSendNpiToClaim = (role: 'referring' | 'billing') => {
    if (!npiResult) return;
    trackEvent('send_npi_to_claim_clicked', { role, npi: npiResult.number });
    trackSendToClaimEditor('coding_assistant_npi', npiResult.number, role);
    let savedForm;
    try {
      const saved = localStorage.getItem('cms1500_autosave');
      savedForm = saved ? JSON.parse(saved) : JSON.parse(JSON.stringify(EMPTY_FORM));
    } catch (e) {
      savedForm = JSON.parse(JSON.stringify(EMPTY_FORM));
    }
    const fullName = npiResult.type === 'individual'
      ? `${npiResult.firstName || ''} ${npiResult.lastName || ''}`.trim()
      : (npiResult.organizationName || '');

    if (role === 'referring') {
      savedForm.referringProviderQual = 'DN';
      savedForm.referringProviderName = fullName;
      savedForm.referringProviderNpi = npiResult.number;
    } else {
      savedForm.billingProviderName = fullName;
      savedForm.billingNpi = npiResult.number;
    }
    logActivity('send_to_claim', { role, npi: npiResult.number });
    localStorage.setItem('cms1500_autosave', JSON.stringify(savedForm));
    router.push('/app/editor');
  };

  const runAutoCoder = async (noteText: string) => {
    if (!noteText.trim()) return;
    if (!(await enforceLookupGate('unlimited AI Auto-Coder runs'))) return;
    trackEvent('ai_autocoder_clicked', { noteLength: noteText.length });
    trackCodingSearch('auto', noteText.slice(0, 80));
    setIsAutoLoading(true);
    setAutoResults(null);
    try {
      const res = await fetch('/api/code-suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ note: noteText })
      });
      if (!res.ok) throw new Error("Failed to process note");
      const data = await res.json();
      const results = data.data;

      // Run medical necessity checks on extracted codes
      const warnings = [];
      if (results.procedures && results.diagnoses) {
        for (const proc of results.procedures) {
          const cptCode = proc.code;
          const coveredIcds = await getMedicalNecessity(cptCode);
          if (coveredIcds.length > 0) {
            const extractedIcds = results.diagnoses.map((d: any) => d.code.replace(/\./g, ''));
            const hasCovered = extractedIcds.some((icd: string) => coveredIcds.includes(icd));
            if (!hasCovered) {
              warnings.push({
                cpt: cptCode,
                message: `None of the extracted diagnoses are on the strict Medicare LCD/NCD covered list for CPT ${cptCode}.`
              });
            }
          }
        }
      }
      setAutoMedNecWarnings(warnings);
      setAutoResults(results);
      logActivity('ai_autocoder', { noteLength: noteText.length });
    } catch(err) {
      console.error(err);
      alert("Error processing clinical note.");
    } finally {
      setIsAutoLoading(false);
    }
  };

  const handleAutoCode = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAutoCoder(autoNote);
  };

  React.useEffect(() => {
    const savedNote = sessionStorage.getItem('pending_auto_note');
    if (savedNote) {
      setActiveTab('auto');
      setAutoNote(savedNote);
      sessionStorage.removeItem('pending_auto_note');
      setTimeout(() => runAutoCoder(savedNote), 50);
    }
  }, []);


  // -----------------------------------------------------
  // Medical Necessity Logic
  // -----------------------------------------------------
  const handleMedNecSearch = async (e?: React.FormEvent, directCode?: string) => {
    if (e) e.preventDefault();
    const rawQuery = (directCode ?? medNecQuery).replace(/^CPT\s*/i, '').trim().toUpperCase();
    const queryToUse = (rawQuery.match(/\b[A-Z0-9]{5}\b/) || [rawQuery])[0];
    if (!queryToUse) return;
    if (!(await enforceLookupGate('unlimited Medicare LCD medical necessity checks'))) return;
    trackEvent('mednec_search_clicked', { code: queryToUse });
    trackCodingSearch('mednec', queryToUse);

    setIsMedNecLoading(true);
    setMedNecResults(null);
    setMedNecNcdRules([]);
    setMedNecVisibleCount(120);
    setMedNecSearchedCode(queryToUse);
    try {
      const [results, ncdRules] = await Promise.all([
        getMedicalNecessity(queryToUse),
        getNcdCoverageRules(queryToUse),
      ]);
      setMedNecResults(results);
      setMedNecNcdRules(ncdRules);
      logActivity('mednec_search', { code: queryToUse, count: results.length + ncdRules.length });
    } catch (err) {
      console.error(err);
    } finally {
      setIsMedNecLoading(false);
    }
  };


  // -----------------------------------------------------
  // Dictionary Logic
  // -----------------------------------------------------
  const handleDictSearch = async (e?: React.FormEvent, directQuery?: string) => {
    if (e) e.preventDefault();
    const queryToUse = directQuery || dictQuery;
    if (!queryToUse.trim()) return;
    if (!(await enforceLookupGate('unlimited CPT & ICD-10 code lookups'))) return;
    trackEvent('dictionary_search_clicked', { query: queryToUse });
    trackCodingSearch('dictionary', queryToUse.trim());

    setIsDictLoading(true);
    setSelectedCodeDetails(null);
    try {
      const results = await searchCodeDictionary(queryToUse.trim());
      setDictResults(results);
      logActivity('dictionary_search', { query: queryToUse.trim() });

      // UX Improvement: Auto-select if there is exactly 1 result
      const totalCount = (results?.cpt?.length || 0) + (results?.icd?.length || 0);
      if (totalCount === 1) {
        if (results?.cpt?.length === 1) {
          handleSelectCode(results.cpt[0].code, 'CPT');
        } else if (results?.icd?.length === 1) {
          handleSelectCode(results.icd[0].code, 'ICD');
        }
      }
    } catch (err: any) {
      console.error(err);
    } finally {
      setIsDictLoading(false);
    }
  };

  const handleSelectCode = async (code: string, type: 'CPT' | 'ICD') => {
    setIsDictLoading(true);
    setSelectedCodeDetails(null);
    setSelectedFee(null);
    setSelectedEnrichment(null);
    setOpenFdaInfo(null);
    try {
      if (type === 'CPT') {
        const [details, fees, enrichment] = await Promise.all([
          verifyCptCode(code),
          getFeeSchedule([code], selectedLocality || undefined),
          getCodeEnrichment(code),
        ]);
        setSelectedCodeDetails(details);
        setSelectedCodeType('CPT');
        if (fees && fees.length > 0) setSelectedFee(fees[0]);
        setSelectedEnrichment(enrichment);

        // If user searched an NDC not in Medicare Part B ASP crosswalk, query live OpenFDA NDC API (0 MB DB storage)
        if (code.toUpperCase().startsWith('NDC-') && (!enrichment?.ndcCrosswalk || enrichment.ndcCrosswalk.length === 0)) {
          const digits = code.replace(/^NDC-/i, '');
          fetch(`/api/openfda-ndc?ndc=${encodeURIComponent(digits)}`)
            .then((r) => r.json())
            .then((d) => { if (d?.found) setOpenFdaInfo(d); })
            .catch(() => {});
        }
      } else {
        const details = await verifyIcdCode(code);
        setSelectedCodeDetails(details);
        setSelectedCodeType('ICD');
      }
    } catch (err: any) {
      console.error(err);
    } finally {
      setIsDictLoading(false);
    }
  };

  // -----------------------------------------------------
  // NCCI Logic
  // -----------------------------------------------------
  const handleNcciCheck = async (e?: React.FormEvent, directCode1?: string, directCode2?: string) => {
    if (e) e.preventDefault();
    const raw1 = (directCode1 !== undefined ? directCode1 : code1).replace(/^CPT\s*/i, '').trim().toUpperCase();
    const raw2 = (directCode2 !== undefined ? directCode2 : code2).replace(/^CPT\s*/i, '').trim().toUpperCase();
    const c1 = (raw1.match(/\b[A-Z0-9]{5}\b/) || [raw1])[0];
    const c2 = (raw2.match(/\b[A-Z0-9]{5}\b/) || [raw2])[0];
    if (!c1) return;
    if (!(await enforceLookupGate('unlimited NCCI bundling edit checks'))) return;
    trackEvent('ncci_search_clicked', { code1: c1, code2: c2 });
    trackCodingSearch('ncci', c2 ? `${c1}+${c2}` : c1);

    setIsNcciLoading(true);
    setNcciResult(null);
    setNcciConflicts(null);
    setNcciError('');

    try {
      const conflicts = await getNcciConflictsForCode(c1);
      setNcciConflicts(conflicts || []);

      if (c2) {
        const result = await checkCodePair(c1, c2);
        setNcciResult({
          c1, c2, ...result
        });
      }
      logActivity('ncci_check', { c1, c2: c2 || 'all_conflicts', conflictsCount: conflicts?.length || 0 });
    } catch(err: any) {
      setNcciError(err.message || 'Error querying NCCI database');
    } finally {
      setIsNcciLoading(false);
    }
  };

  return (
    <div className="coding-assistant-container">
      <div className="ca-header">
        <h1><Icon.Database size={28} /> Medical Coding Assistant</h1>
        <p>Universal Code Dictionary and Dual-Code NCCI Edit Checker.</p>
      </div>

      <div className="ca-tabs">
        <button 
          className={`ca-tab ${activeTab === 'dictionary' ? 'active' : ''}`}
          onClick={() => changeTab('dictionary')}
        >
          <Icon.BookOpen size={18} /> Code Dictionary
        </button>
        <button 
          className={`ca-tab ${activeTab === 'ncci' ? 'active' : ''}`}
          onClick={() => changeTab('ncci')}
        >
          <Icon.Shield size={18} /> NCCI Edit Checker
        </button>
        <button 
          className={`ca-tab ${activeTab === 'auto' ? 'active' : ''}`}
          onClick={() => changeTab('auto')}
          style={{color: '#3b82f6'}}
        >
          <Icon.Cpu size={18} /> AI Auto-Coder
        </button>
        <button 
          className={`ca-tab ${activeTab === 'mednec' ? 'active' : ''}`}
          onClick={() => changeTab('mednec')}
          style={{color: '#10b981'}}
        >
          <Icon.CheckCircle size={18} /> Medical Necessity
        </button>
        <button 
          className={`ca-tab ${activeTab === 'npi' ? 'active' : ''}`}
          onClick={() => changeTab('npi')}
          style={{color: '#8b5cf6'}}
        >
          <Icon.UserCheck size={18} /> Provider NPI
        </button>
      </div>

      {/* Daily Usage / Pro Plan Status Bar (hidden cleanly while Paid Plans are disabled in Admin) */}
      {!paywallEnabled ? null : hasActivePaidPlan ? (
        <div
          style={{
            marginBottom: '22px',
            padding: '12px 18px',
            borderRadius: '12px',
            background: 'rgba(16, 185, 129, 0.1)',
            border: '1px solid rgba(16, 185, 129, 0.35)',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontSize: '0.88rem',
            color: '#a7f3d0',
          }}
        >
          <Icon.Award size={18} color="#10b981" />
          <span><strong style={{ color: '#fff' }}>ClaimPilot Pro Active</strong> — Unlimited daily CPT, ICD-10, NCCI &amp; Medicare LCD lookups unlocked.</span>
        </div>
      ) : remainingLookups === 0 ? (
        <div
          style={{
            marginBottom: '24px',
            padding: '22px 24px',
            borderRadius: '16px',
            background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.16) 0%, rgba(30, 58, 138, 0.42) 55%, rgba(15, 23, 42, 0.95) 100%)',
            border: '2px solid rgba(251, 191, 36, 0.65)',
            boxShadow: '0 12px 36px rgba(245, 158, 11, 0.16), 0 0 0 1px rgba(59, 130, 246, 0.25)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '18px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '14px', flex: 1, minWidth: '260px' }}>
            <div style={{
              width: '44px',
              height: '44px',
              borderRadius: '12px',
              background: 'rgba(251, 191, 36, 0.18)',
              border: '1px solid rgba(251, 191, 36, 0.5)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}>
              <Icon.Lock size={22} color="#fbbf24" />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' }}>
                <span style={{ fontSize: '1.08rem', fontWeight: 800, color: '#ffffff' }}>
                  Daily Free Limit Reached ({dailyLookups}/{lookupLimit} Lookups Used)
                </span>
                <span style={{
                  fontSize: '0.7rem',
                  fontWeight: 800,
                  padding: '2px 8px',
                  borderRadius: '999px',
                  background: '#fbbf24',
                  color: '#1e1b4b',
                  letterSpacing: '0.03em',
                }}>
                  {!subUser ? 'FREE ACCOUNT = 5/DAY' : 'PRO FROM $20/MO'}
                </span>
              </div>
              <p style={{ margin: '0 0 8px', fontSize: '0.9rem', color: '#e2e8f0', lineHeight: 1.45 }}>
                {!subUser
                  ? 'Sign in free in 10 seconds to get 5 lookups/day, or unlock unlimited lookups & EDI 837P claim exports with Pro.'
                  : 'Unlock unlimited CPT, ICD-10, NCCI bundling, MUE limits, Medicare LCD coverage & EDI 837P exports.'}
              </p>
              <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', fontSize: '0.78rem', color: '#93c5fd', fontWeight: 600 }}>
                <span>✓ Visa / Mastercard / Amex accepted</span>
                <span>✓ No PayPal account required</span>
                <span>✓ Instant unlock</span>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            {!subUser && (
              <button
                type="button"
                onClick={() => setGateModal({ open: true, mode: 'signup_required', featureLabel: '5 free daily lookups' })}
                style={{
                  background: 'rgba(255, 255, 255, 0.1)',
                  color: '#ffffff',
                  border: '1px solid rgba(255, 255, 255, 0.28)',
                  borderRadius: '10px',
                  padding: '12px 18px',
                  fontSize: '0.9rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Sign In Free (5/day)
              </button>
            )}
            <button
              type="button"
              onClick={() => setGateModal({ open: true, mode: 'upgrade_required', featureLabel: 'unlimited daily coding lookups' })}
              style={{
                background: 'linear-gradient(90deg, #f59e0b 0%, #ea580c 100%)',
                color: '#ffffff',
                border: 'none',
                borderRadius: '10px',
                padding: '12px 22px',
                fontSize: '0.94rem',
                fontWeight: 800,
                cursor: 'pointer',
                boxShadow: '0 8px 24px rgba(245, 158, 11, 0.38)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <Icon.Unlock size={16} /> Unlock Unlimited Pro →
            </button>
          </div>
        </div>
      ) : (
        <div
          style={{
            marginBottom: '22px',
            padding: '12px 18px',
            borderRadius: '12px',
            background: 'rgba(37, 99, 235, 0.1)',
            border: '1px solid rgba(59, 130, 246, 0.32)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '0.88rem', color: '#e2e8f0', flex: 1, minWidth: '220px' }}>
            <Icon.Zap size={18} color="#60a5fa" style={{ flexShrink: 0 }} />
            <div style={{ flex: 1 }}>
              <div style={{ marginBottom: '5px' }}>
                <strong style={{ color: '#fff' }}>{remainingLookups} of {lookupLimit}</strong> free daily lookups remaining{' '}
                <span style={{ color: '#94a3b8' }}>
                  {!subUser ? '(Guest Mode — sign in free for 5/day)' : '(Free Plan)'}
                </span>
              </div>
              <div style={{ width: '100%', maxWidth: '220px', height: '5px', borderRadius: '999px', background: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${Math.min(100, Math.round((dailyLookups / lookupLimit) * 100))}%`,
                    height: '100%',
                    borderRadius: '999px',
                    background: remainingLookups <= 1 ? '#f59e0b' : '#3b82f6',
                    transition: 'width 0.25s ease',
                  }}
                />
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {!subUser && (
              <button
                type="button"
                onClick={() => setGateModal({ open: true, mode: 'signup_required', featureLabel: '5 free daily lookups' })}
                style={{
                  background: 'rgba(59, 130, 246, 0.2)',
                  color: '#bfdbfe',
                  border: '1px solid rgba(59, 130, 246, 0.45)',
                  borderRadius: '8px',
                  padding: '7px 14px',
                  fontSize: '0.83rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Sign In Free (5/day)
              </button>
            )}
            <button
              type="button"
              onClick={() => setGateModal({ open: true, mode: 'upgrade_required', featureLabel: 'unlimited daily coding lookups' })}
              style={{
                background: '#2563eb',
                color: '#fff',
                border: 'none',
                borderRadius: '8px',
                padding: '7px 14px',
                fontSize: '0.83rem',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Go Pro — Unlimited →
            </button>
          </div>
        </div>
      )}

      {activeTab === 'dictionary' && (
        <div className="ca-tab-content">
          <div className="ca-search-box glass-card" style={{ marginBottom: '24px' }}>
            <form onSubmit={handleDictSearch} className="ca-form">
              <div className="ca-input-wrapper" style={{ flex: 1 }}>
                <Icon.Search size={20} className="ca-search-icon" />
                <input 
                  type="text" 
                  placeholder="Search CPT (99214, J1885), ICD-10, Modifier (25, 59, XE), POS (POS 11, POS 02), Denial (CO-16), or keyword..." 
                  value={dictQuery}
                  onChange={(e) => {
                    setDictQuery(e.target.value);
                    if (!e.target.value.trim()) {
                      setDictResults(null);
                      setSelectedCodeDetails(null);
                    }
                  }}
                  className="ca-input"
                  style={{ width: '100%' }}
                />
              </div>
              <button
                type="submit"
                className={`btn btn-primary ca-btn ${isDictLoading ? 'loading' : ''}`}
                disabled={isDictLoading}
                style={
                  !isPro && remainingLookups === 0
                    ? {
                        background: 'linear-gradient(90deg, #f59e0b 0%, #ea580c 100%)',
                        borderColor: '#f59e0b',
                        color: '#fff',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                      }
                    : undefined
                }
              >
                {isDictLoading ? (
                  <><Icon.Loader size={16} className="spinning" style={{marginRight: 8}} /> Searching...</>
                ) : !isPro && remainingLookups === 0 ? (
                  <><Icon.Lock size={15} /> Unlock Pro</>
                ) : (
                  'Search'
                )}
              </button>
            </form>
          </div>

          <div className="ca-dict-layout">
            {!dictResults && savedCodes.length > 0 && (
              <div className="ca-dict-results glass-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
                  <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: 0 }}>
                    <Icon.Star size={18} color="#fbbf24" fill="#fbbf24" /> Saved Codes
                  </h3>
                  {currentUser ? (
                    <span style={{ fontSize: '0.75rem', color: '#10b981', background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.3)', padding: '3px 8px', borderRadius: '999px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <Icon.Cloud size={12} /> Synced to Cloud
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => router.push('/login?mode=signup&redirect=/app/coding-assistant')}
                      style={{ fontSize: '0.78rem', color: '#60a5fa', background: 'rgba(59,130,246,0.12)', border: '1px solid rgba(59,130,246,0.35)', padding: '4px 10px', borderRadius: '6px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px', fontWeight: 600 }}
                    >
                      <Icon.Cloud size={13} /> Sync to Free Account →
                    </button>
                  )}
                </div>
                <div className="ca-result-list">
                  {savedCodes.map(c => (
                    <div key={c.code} className="ca-result-item" onClick={() => handleSelectCode(c.code, c.type)}>
                      <span className={`ca-badge ${c.type.toLowerCase()}`}>{c.type}</span>
                      <div style={{ flex: 1 }}><strong>{c.code}</strong> - {c.short_description}</div>
                      <Icon.ChevronRight size={16} color="#64748b" />
                    </div>
                  ))}
                </div>
              </div>
            )}
            {dictResults && (dictResults.cpt.length === 0 && dictResults.icd.length === 0) ? (
              <div className="ca-dict-results glass-card" style={{ textAlign: 'center', padding: '40px 20px', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <Icon.Search size={48} color="#475569" style={{ marginBottom: '16px' }} />
                <h3 style={{ fontSize: '1.2rem', marginBottom: '8px' }}>No exact matches found</h3>
                <p style={{ color: '#94a3b8', marginBottom: '24px', fontSize: '0.95rem', maxWidth: '400px' }}>
                  We couldn't find a direct dictionary match for <strong>"{dictQuery}"</strong>. 
                  Are you trying to extract codes from a complex clinical scenario?
                </p>
                <button 
                  className="btn btn-primary ca-btn"
                  onClick={() => {
                    setAutoNote(dictQuery);
                    changeTab('auto');
                    setTimeout(() => runAutoCoder(dictQuery), 50);
                  }}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                >
                  <Icon.Cpu size={16} />
                  Ask AI Auto-Coder
                </button>
              </div>
            ) : dictResults && (
              <div className="ca-dict-results glass-card">
                <h3>Search Results</h3>
                <div className="ca-result-list">
                  {dictResults.cpt.length > 0 && (
                    <>
                      <h4 className="ca-result-header">CPT / HCPCS Codes ({dictResults.cpt.length})</h4>
                      {dictResults.cpt.map(c => (
                        <div key={c.code} className="ca-result-item" onClick={() => handleSelectCode(c.code, 'CPT')}>
                          <span className="ca-badge cpt">CPT</span>
                          <div style={{ flex: 1 }}><strong>{c.code}</strong> - {c.short_description}</div>
                          <Icon.ChevronRight size={16} color="#64748b" />
                        </div>
                      ))}
                    </>
                  )}
  
                  {dictResults.icd.length > 0 && (
                    <>
                      <h4 className="ca-result-header" style={{ marginTop: dictResults.cpt.length > 0 ? '24px' : '0' }}>ICD-10 Diagnoses ({dictResults.icd.length})</h4>
                      {dictResults.icd.map(c => (
                        <div key={c.code} className="ca-result-item" onClick={() => handleSelectCode(c.code, 'ICD')}>
                          <span className="ca-badge icd">ICD</span>
                          <div style={{ flex: 1 }}><strong>{c.code}</strong> - {c.short_description}</div>
                          <Icon.ChevronRight size={16} color="#64748b" />
                        </div>
                      ))}
                    </>
                  )}
                </div>
                {dictResults.cpt.length === 0 && dictResults.icd.length === 0 && (
                  <div className="ca-empty-state" style={{ padding: '40px 20px', textAlign: 'center', color: '#94a3b8' }}>
                    <Icon.Search size={32} style={{ marginBottom: '16px', opacity: 0.5 }} />
                    <p style={{ margin: 0, fontSize: '1.1rem', color: '#fff' }}>No codes found</p>
                    <p style={{ marginTop: '8px', fontSize: '0.9rem' }}>We couldn't find any CPT or ICD-10 codes matching "{dictQuery}". Try using broader keywords or a specific code.</p>
                  </div>
                )}
              </div>
            )}

            {selectedCodeDetails ? (
              <div className="ca-dict-details glass-card">
                <div className="ca-details-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <span className={`ca-badge large ${selectedCodeType.toLowerCase()}`}>{selectedCodeType}</span>
                    <h2 style={{ marginTop: '8px' }}>{selectedCodeDetails.code}</h2>
                  </div>
                  <button 
                    onClick={toggleSaveCode}
                    style={{ background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', padding: '8px 12px', cursor: 'pointer', color: savedCodes.find(c => c.code === selectedCodeDetails.code) ? '#fbbf24' : '#94a3b8', transition: 'all 0.2s', display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem', fontWeight: 600 }}
                    title={savedCodes.find(c => c.code === selectedCodeDetails.code) ? "Remove from Favorites" : "Save to Favorites"}
                  >
                    <Icon.Star fill={savedCodes.find(c => c.code === selectedCodeDetails.code) ? '#fbbf24' : 'none'} size={18} />
                    {savedCodes.find(c => c.code === selectedCodeDetails.code) ? 'Saved' : 'Save Code'}
                  </button>
                </div>

                {!currentUser && savedCodes.find(c => c.code === selectedCodeDetails.code) && (
                  <div style={{ marginTop: '12px', padding: '10px 14px', background: 'rgba(59,130,246,0.1)', border: '1px solid rgba(59,130,246,0.3)', borderRadius: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', fontSize: '0.85rem', color: '#cbd5e1' }}>
                    <span>☁️ Saved to this browser! Sync your cheat sheet across work & home for free.</span>
                    <button
                      type="button"
                      onClick={() => router.push('/login?mode=signup&redirect=/app/coding-assistant')}
                      style={{ background: '#3b82f6', color: '#fff', border: 'none', borderRadius: '6px', padding: '5px 12px', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}
                    >
                      Sync to Free Account →
                    </button>
                  </div>
                )}
                
                <div className="ca-detail-section">
                  <h4>Short Description</h4>
                  <p>{selectedCodeDetails.short_description}</p>
                </div>
                
                {selectedCodeDetails.long_description && (
                  <div className="ca-detail-section">
                    <h4>Official Long Description</h4>
                    <p className="long-desc">{selectedCodeDetails.long_description}</p>
                  </div>
                )}

                {selectedCodeType === 'CPT' && selectedFee && (
                  <div className="ca-detail-section fee-section">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '10px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <h4 style={{ margin: 0 }}>
                          {selectedFee.source === 'CLFS_2026Q4'
                            ? 'Medicare Clinical Lab Fee Schedule (CLFS)'
                            : selectedFee.source === 'DMEPOS_2027'
                              ? '2027 Medicare DMEPOS Fee Schedule'
                              : '2027 Medicare Physician Fee Schedule (RVU27A)'}
                        </h4>
                        {selectedFee.global_days && (
                          <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: 'rgba(139, 92, 246, 0.18)', border: '1px solid rgba(139, 92, 246, 0.4)', color: '#c4b5fd' }}>
                            Global Period: {selectedFee.global_days}
                          </span>
                        )}
                      </div>
                      {selectedFee.source === 'MPFS_2027' && localities.length > 0 && (
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          {showProPreviewGate && (
                            <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '2px 7px', borderRadius: '999px', background: 'rgba(245, 158, 11, 0.2)', border: '1px solid rgba(245, 158, 11, 0.5)', color: '#fbbf24', letterSpacing: '0.03em' }}>
                              PRO · 109 LOCALITIES
                            </span>
                          )}
                          <select
                            aria-label="Select Medicare GPCI Locality"
                            value={selectedLocality}
                            onChange={(e) => handleLocalityChange(e.target.value)}
                            style={{
                              background: 'rgba(15, 23, 42, 0.9)',
                              border: showProPreviewGate ? '1px solid rgba(245, 158, 11, 0.55)' : '1px solid rgba(59, 130, 246, 0.4)',
                              color: '#e2e8f0',
                              borderRadius: '6px',
                              padding: '5px 10px',
                              fontSize: '0.78rem',
                              maxWidth: '240px',
                              cursor: 'pointer',
                            }}
                          >
                            <option value="">National Average (CY 2027)</option>
                            {localities.map((l) => (
                              <option key={l.id} value={l.id}>
                                {showProPreviewGate ? '🔒 ' : ''}{l.state} — {l.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: '40px', marginTop: '12px', flexWrap: 'wrap' }}>
                      <div>
                        <div style={{ color: '#94a3b8', fontSize: '0.85rem', marginBottom: '4px' }}>
                          {selectedFee.source === 'CLFS_2026Q4'
                            ? 'Medicare Lab Limit'
                            : selectedFee.source === 'DMEPOS_2027'
                              ? 'Ceiling / Non-Rural Rate'
                              : 'Non-Facility (Office)'}
                        </div>
                        <div className="fee-amount" style={{ margin: 0 }}>${Number(selectedFee.non_facility_fee).toFixed(2)}</div>
                      </div>
                      <div>
                        <div style={{ color: '#94a3b8', fontSize: '0.85rem', marginBottom: '4px' }}>
                          {selectedFee.source === 'DMEPOS_2027' ? 'Floor / Minimum Rate' : 'Facility (Hospital)'}
                        </div>
                        <div className="fee-amount" style={{ margin: 0, color: '#a78bfa' }}>${Number(selectedFee.facility_fee).toFixed(2)}</div>
                      </div>
                    </div>
                    <p className="fee-disclaimer" style={{ marginTop: '14px' }}>
                      {selectedFee.locality_label || 'Official CMS National Rate'} • Source: {selectedFee.source || 'CMS MPFS'}.
                    </p>
                  </div>
                )}

                {selectedCodeType === 'CPT' && selectedEnrichment?.drugPricing && (
                  <div className="ca-detail-section" style={{ marginTop: '14px', padding: '14px 16px', background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.35)', borderRadius: '10px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
                      <h4 style={{ margin: 0, color: '#34d399' }}>Medicare Part B ASP Drug Pricing ({selectedEnrichment.drugPricing.effective_quarter})</h4>
                      <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: 'rgba(16, 185, 129, 0.2)', color: '#a7f3d0' }}>
                        CMS ASP+6% Limit
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: '32px', flexWrap: 'wrap', alignItems: 'baseline' }}>
                      <div>
                        <div style={{ color: '#94a3b8', fontSize: '0.8rem' }}>Payment Allowance Limit</div>
                        <div style={{ fontSize: '1.55rem', fontWeight: 800, color: '#34d399' }}>
                          {selectedEnrichment.drugPricing.asp_price !== null
                            ? `$${Number(selectedEnrichment.drugPricing.asp_price).toFixed(3)}`
                            : 'Contractor Priced'}
                        </div>
                      </div>
                      <div>
                        <div style={{ color: '#94a3b8', fontSize: '0.8rem' }}>HCPCS Billing Unit</div>
                        <div style={{ fontSize: '1rem', fontWeight: 700, color: '#f8fafc' }}>{selectedEnrichment.drugPricing.unit}</div>
                      </div>
                    </div>
                    <div style={{ marginTop: '10px', fontSize: '0.82rem', color: '#fde68a', background: 'rgba(245, 158, 11, 0.1)', border: '1px solid rgba(245, 158, 11, 0.3)', padding: '8px 10px', borderRadius: '6px' }}>
                      <strong>JW / JZ Wastage Rule:</strong> Single-dose vials require Modifier <strong>JZ</strong> (zero drug wasted) or a separate line with Modifier <strong>JW</strong> (discarded amount) + 11-digit NDC in Box 24D.
                    </div>
                    {showProPreviewGate ? (
                      <div style={{ position: 'relative', marginTop: '12px', borderRadius: '8px', overflow: 'hidden' }}>
                        <div style={{ filter: 'blur(4px)', pointerEvents: 'none', userSelect: 'none', opacity: 0.55 }} aria-hidden="true">
                          <DrugUnitCalculator
                            hcpcsCode={selectedEnrichment.drugPricing.hcpcs_code}
                            aspPrice={selectedEnrichment.drugPricing.asp_price}
                            billingUnitStr={selectedEnrichment.drugPricing.unit}
                            mueLimit={selectedEnrichment.mue?.mue_value ?? null}
                          />
                        </div>
                        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '16px', textAlign: 'center', background: 'rgba(2, 6, 23, 0.68)', border: '1px solid rgba(251, 191, 36, 0.45)', borderRadius: '8px' }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#fbbf24', fontSize: '0.86rem', fontWeight: 800 }}>
                            <Icon.Lock size={14} /> Pro Tool: Interactive JW / JZ Wastage Calculator
                          </div>
                          <p style={{ margin: 0, fontSize: '0.78rem', color: '#e2e8f0', maxWidth: '340px' }}>
                            Auto-calculate exact billable units, JW discarded waste lines, MUE warnings &amp; ASP+6% reimbursement.
                          </p>
                          <button
                            type="button"
                            onClick={() => openProFeatureGate('jw_jz_calculator', 'the interactive J-Code JW/JZ wastage calculator')}
                            style={{ marginTop: '2px', background: 'linear-gradient(90deg, #f59e0b 0%, #ea580c 100%)', color: '#fff', border: 'none', borderRadius: '7px', padding: '7px 15px', fontSize: '0.8rem', fontWeight: 800, cursor: 'pointer', boxShadow: '0 6px 18px rgba(245, 158, 11, 0.3)' }}
                          >
                            Unlock Pro ($20/mo) →
                          </button>
                        </div>
                      </div>
                    ) : (
                      <DrugUnitCalculator
                        hcpcsCode={selectedEnrichment.drugPricing.hcpcs_code}
                        aspPrice={selectedEnrichment.drugPricing.asp_price}
                        billingUnitStr={selectedEnrichment.drugPricing.unit}
                        mueLimit={selectedEnrichment.mue?.mue_value ?? null}
                        onSendLinesToClaim={handleSendDrugLinesToClaim}
                      />
                    )}
                  </div>
                )}

                {selectedCodeType === 'CPT' && selectedEnrichment?.ndcCrosswalk && selectedEnrichment.ndcCrosswalk.length > 0 && (
                  <div className="ca-detail-section" style={{ marginTop: '14px', padding: '14px 16px', background: 'rgba(15, 23, 42, 0.7)', border: '1px solid rgba(99, 102, 241, 0.35)', borderRadius: '10px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
                      <h4 style={{ margin: 0, color: '#a5b4fc' }}>
                        Official CMS FDA NDC-to-HCPCS Crosswalk ({selectedEnrichment.ndcCrosswalk.length} Verified Box 24D NDCs)
                      </h4>
                      {showProPreviewGate && (
                        <span style={{ fontSize: '0.68rem', fontWeight: 800, padding: '2px 8px', borderRadius: '999px', background: 'rgba(245, 158, 11, 0.2)', border: '1px solid rgba(245, 158, 11, 0.5)', color: '#fbbf24' }}>
                          PRO FEATURE
                        </span>
                      )}
                    </div>
                    {showProPreviewGate ? (
                      <div style={{ position: 'relative', borderRadius: '8px', overflow: 'hidden', minHeight: '148px' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', filter: 'blur(4.5px)', pointerEvents: 'none', userSelect: 'none', opacity: 0.55 }} aria-hidden="true">
                          {selectedEnrichment.ndcCrosswalk.slice(0, 3).map((row) => (
                            <div key={row.ndc_code} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', padding: '8px 10px', background: 'rgba(255,255,255,0.03)', borderRadius: '6px', fontSize: '0.83rem' }}>
                              <div>
                                <strong style={{ color: '#fff', fontFamily: 'monospace' }}>N4{row.ndc_code}</strong>{' '}
                                <span style={{ color: '#cbd5e1' }}>— {row.drug_name}</span>
                              </div>
                              <span style={{ padding: '4px 10px', borderRadius: '5px', background: 'rgba(99, 102, 241, 0.2)', color: '#c7d2fe', fontSize: '0.75rem' }}>Copy Box 24D</span>
                            </div>
                          ))}
                        </div>
                        <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '7px', padding: '14px', textAlign: 'center', background: 'rgba(2, 6, 23, 0.72)', border: '1px solid rgba(99, 102, 241, 0.45)', borderRadius: '8px' }}>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#fff', fontSize: '0.88rem', fontWeight: 800 }}>
                            <Icon.Lock size={14} color="#fbbf24" /> Unlock All {selectedEnrichment.ndcCrosswalk.length} Verified 11-Digit Box 24D NDCs
                          </div>
                          <p style={{ margin: 0, fontSize: '0.77rem', color: '#cbd5e1', maxWidth: '360px' }}>
                            View exact HIPAA 5-4-2 NDC codes ({selectedEnrichment.ndcCrosswalk[0]?.drug_name}) &amp; 1-click Box 24D shaded-line copy.
                          </p>
                          <button
                            type="button"
                            onClick={() => openProFeatureGate('ndc_crosswalk', 'all verified 11-digit Box 24D NDC crosswalks & 1-click copy')}
                            style={{ marginTop: '2px', background: 'linear-gradient(90deg, #f59e0b 0%, #ea580c 100%)', color: '#fff', border: 'none', borderRadius: '7px', padding: '7px 15px', fontSize: '0.8rem', fontWeight: 800, cursor: 'pointer', boxShadow: '0 6px 18px rgba(245, 158, 11, 0.3)' }}
                          >
                            Unlock Pro — Instant Access →
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '220px', overflowY: 'auto' }}>
                        {selectedEnrichment.ndcCrosswalk.map((row) => (
                          <div key={row.ndc_code} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap', padding: '8px 10px', background: 'rgba(255,255,255,0.03)', borderRadius: '6px', fontSize: '0.83rem' }}>
                            <div>
                              <strong style={{ color: '#fff', fontFamily: 'monospace' }}>N4{row.ndc_code}</strong>{' '}
                              <span style={{ color: '#cbd5e1' }}>— {row.drug_name}</span>
                              {row.strength && <div style={{ fontSize: '0.76rem', color: '#94a3b8' }}>Units: {row.strength} • Dosage: {row.dosage_form || 'Standard'}</div>}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopyCode(`N4${row.ndc_code} UN1`)}
                              style={{ padding: '4px 10px', borderRadius: '5px', border: '1px solid rgba(99, 102, 241, 0.45)', background: 'rgba(99, 102, 241, 0.16)', color: '#c7d2fe', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer' }}
                            >
                              {copiedCode === `N4${row.ndc_code} UN1` ? '✓ Copied' : 'Copy Box 24D'}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {selectedCodeType === 'CPT' && openFdaInfo && (
                  <div className="ca-detail-section" style={{ marginTop: '14px', padding: '14px 16px', background: 'rgba(15, 23, 42, 0.7)', border: '1px solid rgba(56, 189, 248, 0.35)', borderRadius: '10px' }}>
                    <h4 style={{ margin: '0 0 8px', color: '#38bdf8' }}>Live OpenFDA NDC Directory Match</h4>
                    <div style={{ fontSize: '0.86rem', color: '#e2e8f0', lineHeight: 1.5 }}>
                      <div><strong>Drug:</strong> {openFdaInfo.brand_name} {openFdaInfo.generic_name ? `(${openFdaInfo.generic_name})` : ''}</div>
                      <div><strong>Labeler:</strong> {openFdaInfo.labeler_name || 'N/A'} • <strong>Form:</strong> {openFdaInfo.dosage_form || 'N/A'}</div>
                      <div><strong>CMS-1500 Box 24D Format:</strong> <code style={{ color: '#4ade80' }}>{openFdaInfo.box24d_format}</code></div>
                    </div>
                  </div>
                )}

                {selectedCodeType === 'CPT' && selectedEnrichment && (selectedEnrichment.mue || selectedEnrichment.cliaWaived || selectedEnrichment.hcpcsUnit) && (
                  <div className="ca-detail-section" style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '14px', padding: '14px 16px', background: 'rgba(15, 23, 42, 0.6)', border: '1px solid rgba(59, 130, 246, 0.25)', borderRadius: '10px' }}>
                    <h4 style={{ margin: 0, color: '#60a5fa' }}>Official CMS Billing &amp; Unit Edits</h4>
                    {selectedEnrichment.mue && (
                      <div style={{ fontSize: '0.88rem', color: '#e2e8f0' }}>
                        <strong>Max Daily Units (CMS MUE):</strong>{' '}
                        <span style={{ color: '#4ade80', fontWeight: 700 }}>{selectedEnrichment.mue.mue_value} unit(s)/day</span>
                        {' · '}
                        <span style={{ color: '#94a3b8' }}>MAI: {selectedEnrichment.mue.mai}</span>
                        {' · '}
                        <span style={{ color: '#94a3b8' }}>Rationale: {selectedEnrichment.mue.rationale}</span>
                      </div>
                    )}
                    {selectedEnrichment.hcpcsUnit?.unit_definition && (
                      <div style={{ fontSize: '0.88rem', color: '#e2e8f0' }}>
                        <strong>Official HCPCS Unit Definition:</strong>{' '}
                        <span style={{ color: '#fbbf24', fontWeight: 600 }}>{selectedEnrichment.hcpcsUnit.unit_definition}</span>
                      </div>
                    )}
                    {selectedEnrichment.cliaWaived && (
                      <div style={{ fontSize: '0.88rem', color: '#10b981', fontWeight: 600 }}>
                        {selectedEnrichment.cliaDescription?.includes('NOT required')
                          ? '✓ CLIA-Waived Laboratory Test — Modifier QW is NOT required for this test per CMS'
                          : '✓ CLIA-Waived Laboratory Test — Append Modifier QW in CMS-1500 Box 24D'}
                      </div>
                    )}
                  </div>
                )}

                {selectedCodeType === 'CPT' && selectedEnrichment?.ncdRules && selectedEnrichment.ncdRules.length > 0 && (
                  <div className="ca-detail-section" style={{ marginTop: '14px', padding: '14px 16px', background: 'rgba(16, 185, 129, 0.07)', border: '1px solid rgba(16, 185, 129, 0.3)', borderRadius: '10px' }}>
                    <h4 style={{ margin: '0 0 10px', color: '#34d399' }}>Official CMS Coverage, NCD &amp; Billing Policy</h4>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      {selectedEnrichment.ncdRules.slice(0, 4).map((rule, idx) => (
                        <div key={`${rule.cpt_code}-${rule.icd10_code}-${idx}`} style={{ padding: '10px 12px', borderRadius: '8px', background: 'rgba(15, 23, 42, 0.65)', border: '1px solid rgba(255,255,255,0.08)', fontSize: '0.84rem', color: '#e2e8f0', lineHeight: 1.5 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', marginBottom: '4px' }}>
                            <strong style={{ color: '#fff' }}>
                              {rule.ncd_reference || rule.lcd_reference || 'CMS Coverage Policy'}
                            </strong>
                            {rule.icd10_code && (
                              <span style={{ fontSize: '0.74rem', padding: '2px 8px', borderRadius: '999px', background: 'rgba(59,130,246,0.18)', color: '#93c5fd', fontFamily: 'monospace', fontWeight: 700 }}>
                                {rule.icd10_code}{rule.icd10_description ? ` — ${rule.icd10_description}` : ''}
                              </span>
                            )}
                          </div>
                          {rule.necessity_rationale && <p style={{ margin: '4px 0 6px', color: '#cbd5e1' }}>{rule.necessity_rationale}</p>}
                          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', fontSize: '0.78rem', color: '#94a3b8' }}>
                            {Array.isArray(rule.modifier_requirements) && rule.modifier_requirements.length > 0 && (
                              <span><strong style={{ color: '#fbbf24' }}>Modifiers:</strong> {rule.modifier_requirements.join(', ')}</span>
                            )}
                            {rule.frequency_period && (
                              <span><strong style={{ color: '#a5b4fc' }}>Frequency:</strong> {rule.frequency_limit ? `${rule.frequency_limit} / ` : ''}{rule.frequency_period}</span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                
                {selectedCodeType === 'CPT' && (
                  <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginTop: '20px', paddingTop: '16px', borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                    <button
                      type="button"
                      className="btn btn-primary ca-btn"
                      onClick={() => handleQuickAddToClaim({ cpt: selectedCodeDetails.code, fee: selectedFee?.non_facility_fee })}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.88rem' }}
                    >
                      <Icon.Send size={16} /> Add {selectedCodeDetails.code} to CMS-1500 Claim →
                    </button>
                    {/^[A-Z0-9]{5}$/.test(selectedCodeDetails.code) && (
                      <>
                        <button
                          type="button"
                          className="btn btn-secondary ca-btn"
                          onClick={() => {
                            const c = selectedCodeDetails.code;
                            setCode1(c);
                            setActiveTab('ncci');
                            window.history.pushState(null, '', `?tab=ncci&code1=${c}`);
                            setTimeout(() => handleNcciCheck(undefined, c, code2), 30);
                          }}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.88rem' }}
                        >
                          <Icon.Shield size={16} color="#3b82f6" /> Check NCCI Edits
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary ca-btn"
                          onClick={() => {
                            const c = selectedCodeDetails.code;
                            setMedNecQuery(c);
                            setActiveTab('mednec');
                            window.history.pushState(null, '', `?tab=mednec&code=${c}`);
                            setTimeout(() => handleMedNecSearch(undefined, c), 30);
                          }}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.88rem' }}
                        >
                          <Icon.CheckCircle size={16} color="#10b981" /> Check Medical Necessity
                        </button>
                      </>
                    )}
                  </div>
                )}

                {selectedCodeType === 'ICD' && selectedCodeDetails && (
                  <>
                    <div className="ca-detail-section fee-section" style={{ background: selectedCodeDetails.billable ? 'rgba(16, 185, 129, 0.05)' : 'rgba(239, 68, 68, 0.05)', border: `1px solid ${selectedCodeDetails.billable ? 'rgba(16, 185, 129, 0.2)' : 'rgba(239, 68, 68, 0.2)'}` }}>
                       <h4>Billable Status</h4>
                       {selectedCodeDetails.billable ? (
                         <div style={{ color: '#10b981', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '8px' }}>
                           <Icon.CheckCircle size={18} /> Valid for Submission
                         </div>
                       ) : (
                         <div style={{ color: '#ef4444', fontWeight: 'bold', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                           <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                             <Icon.XCircle size={18} /> Not Billable (Requires greater specificity)
                           </div>
                           <span style={{ fontSize: '0.85rem', color: '#fca5a5', fontWeight: 'normal' }}>You cannot bill this code. You must select a more specific child code.</span>
                         </div>
                       )}
                    </div>
                    {selectedCodeDetails.billable && (
                      <div style={{ marginTop: '16px' }}>
                        <button
                          type="button"
                          className="btn btn-primary ca-btn"
                          onClick={() => handleQuickAddToClaim({ icd: selectedCodeDetails.code })}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.88rem' }}
                        >
                          <Icon.Send size={16} /> Add {selectedCodeDetails.code} to CMS-1500 Box 21 →
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            ) : dictResults && (dictResults.cpt.length > 0 || dictResults.icd.length > 0) ? (
              <div className="ca-dict-details glass-card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: '#94a3b8', minHeight: '300px', textAlign: 'center', padding: '40px' }}>
                <Icon.MousePointer size={48} style={{ opacity: 0.2, marginBottom: '16px' }} />
                <h3 style={{ color: '#fff', fontSize: '1.2rem', marginBottom: '8px' }}>Select a Code</h3>
                <p>Click on any code in the search results to view its official details, guidelines, and Medicare fee schedules.</p>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {activeTab === 'ncci' && (
        <div className="ca-tab-content">
          <div className="ca-ncci-box glass-card">
            <h2>Check Code Compatibility</h2>
            <p className="ca-ncci-subtitle">Enter a primary CPT/HCPCS code to view all NCCI bundled edits, or enter two codes to compare a specific pair.</p>
            
            <form onSubmit={handleNcciCheck} className="ca-ncci-form">
              <div className="ca-ncci-inputs">
                <div className="ca-ncci-field">
                  <label>Code 1 (Primary)</label>
                  <input type="text" placeholder="e.g. 74178" value={code1} onChange={e=>setCode1(e.target.value.toUpperCase())} required maxLength={10} />
                </div>
                <div className="ca-ncci-vs">VS</div>
                <div className="ca-ncci-field">
                  <label>Code 2 (Optional Pair)</label>
                  <input type="text" placeholder="Optional (e.g. 74176)" value={code2} onChange={e=>setCode2(e.target.value.toUpperCase())} maxLength={10} />
                </div>
              </div>
              <button type="submit" className={`btn btn-primary ${isNcciLoading ? 'loading' : ''}`} disabled={isNcciLoading}>
                {isNcciLoading ? <><Icon.Loader size={16} className="spinning" style={{marginRight: 8}} /> Checking Database...</> : 'Check NCCI Edits'}
              </button>
            </form>
            {ncciError && <div className="ca-error"><Icon.AlertCircle size={16} /> {ncciError}</div>}
          </div>

          {ncciResult && (
            <div className={`ca-ncci-result-card glass-card status-${ncciResult.status.replace(/\s+/g, '-').toLowerCase()}`}>
              <div className="ncci-result-header">
                {ncciResult.status === 'Allowed' && <Icon.CheckCircle size={40} color="#10b981" />}
                {ncciResult.status === 'Modifier Required' && <Icon.AlertTriangle size={40} color="#f59e0b" />}
                {ncciResult.status === 'Mutually Exclusive' && <Icon.XCircle size={40} color="#ef4444" />}
                
                <div className="ncci-result-title">
                  <h3>{ncciResult.c1} + {ncciResult.c2}</h3>
                  <div className="status-badge">{ncciResult.status}</div>
                </div>
              </div>
              
              <div className="ncci-result-body">
                {ncciResult.status === 'Allowed' && (
                  <p>No NCCI conflicts found. These codes can generally be billed together without special modifiers, assuming clinical necessity.</p>
                )}
                {ncciResult.status === 'Modifier Required' && (
                  <>
                    <p><strong>Modifier Indicator 1:</strong> These codes are mutually exclusive, BUT you may bill them together if an appropriate NCCI-associated modifier (e.g., 59, 25, RT/LT) is appended to indicate a distinct procedural service.</p>
                    <div className="modifier-tip">Ensure the medical record clearly documents that these were distinct, separate procedures.</div>
                  </>
                )}
                {ncciResult.status === 'Mutually Exclusive' && (
                  <p><strong>Modifier Indicator 0:</strong> These codes cannot be billed together under any circumstances. They are considered mutually exclusive or inherently part of the same procedure. Do not append a modifier.</p>
                )}
                {ncciResult.status !== 'Mutually Exclusive' && (
                  <div style={{ marginTop: '16px', paddingTop: '14px', borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                    <button
                      type="button"
                      className="btn btn-primary ca-btn"
                      onClick={() => handleQuickAddToClaim({
                        cpt: ncciResult.c1,
                        cpt2: ncciResult.c2,
                        modifier2: ncciResult.status === 'Modifier Required' ? '59' : undefined
                      })}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.88rem' }}
                    >
                      <Icon.Send size={16} /> Send {ncciResult.c1} + {ncciResult.c2}{ncciResult.status === 'Modifier Required' ? ' (Mod 59)' : ''} to CMS-1500 Claim →
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {ncciConflicts && (
            <div className="ca-ncci-box glass-card" style={{ marginTop: '24px' }}>
              <h3 style={{ margin: '0 0 8px 0', fontSize: '1.15rem', color: '#f8fafc' }}>
                {ncciConflicts.length > 0
                  ? `${ncciConflicts.length} NCCI Edit Conflicts Found for ${code1.trim().toUpperCase()}`
                  : `0 NCCI Bundling Conflicts Found for ${code1.trim().toUpperCase()}`}
              </h3>
              <p style={{ margin: '0 0 16px 0', fontSize: '0.9rem', color: '#94a3b8' }}>
                {ncciConflicts.length > 0
                  ? 'Click any conflicting code below to inspect the exact bundling rule and modifier indicator:'
                  : 'This code has no active Procedure-to-Procedure (PTP) bundling conflicts in our NCCI database.'}
              </p>
              {ncciConflicts.length > 0 && (
                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', maxHeight: '340px', overflowY: 'auto' }}>
                  {ncciConflicts.map((conf: any, idx: number) => {
                    const cleanC1 = (code1.replace(/^CPT\s*/i, '').trim().toUpperCase().match(/\b[A-Z0-9]{5}\b/) || [code1.trim().toUpperCase()])[0];
                    const otherCode = conf.code_1 === cleanC1 ? conf.code_2 : conf.code_1;
                    const ind = String(conf.modifier_indicator);
                    const isModAllowed = ind === '1';
                    return (
                      <button
                        key={`${conf.code_1}-${conf.code_2}-${idx}`}
                        type="button"
                        onClick={() => {
                          setCode2(otherCode);
                          handleNcciCheck(undefined, cleanC1, otherCode);
                        }}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '8px',
                          background: isModAllowed ? 'rgba(245, 158, 11, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                          border: `1px solid ${isModAllowed ? 'rgba(245, 158, 11, 0.35)' : 'rgba(239, 68, 68, 0.35)'}`,
                          color: '#f8fafc',
                          padding: '8px 12px',
                          borderRadius: '8px',
                          cursor: 'pointer',
                          fontFamily: 'monospace',
                          fontSize: '0.9rem'
                        }}
                      >
                        <strong>{otherCode}</strong>
                        <span style={{
                          fontSize: '0.72rem',
                          fontFamily: 'sans-serif',
                          padding: '2px 6px',
                          borderRadius: '4px',
                          background: isModAllowed ? 'rgba(245, 158, 11, 0.2)' : 'rgba(239, 68, 68, 0.2)',
                          color: isModAllowed ? '#fbbf24' : '#f87171'
                        }}>
                          {isModAllowed ? 'Mod 59/X Allowed (1)' : 'Never Bill Together (0)'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      
      {activeTab === 'auto' && (
        <div className="ca-tab-content">
          <div className="ca-card">
            <h2 className="ca-card-title">AI Auto-Coder</h2>
            <p className="ca-card-subtitle" style={{marginBottom: 20}}>Paste a clinical note, operative report, or visit summary. Our AI will extract the medical concepts and use semantic search to suggest validated CPT and ICD-10 codes.</p>
            
            <form onSubmit={handleAutoCode} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <textarea
                  value={autoNote}
                  onChange={e => setAutoNote(e.target.value)}
                  placeholder="Patient presents today with severe right knee pain. X-rays were taken showing advanced osteoarthritis. Administered a 40mg Kenalog injection into the right knee joint under ultrasound guidance..."
                  style={{ width: '100%', height: '200px', padding: '16px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(0,0,0,0.3)', color: '#fff', fontSize: '1rem', resize: 'vertical' }}
                />
                <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                  <button type="submit" className={`btn btn-primary ca-btn ${isAutoLoading ? 'loading' : ''}`} disabled={isAutoLoading || !autoNote.trim()}>
                    {isAutoLoading ? <><Icon.Loader size={16} className="spinning" style={{marginRight: 8}} /> Analyzing Note...</> : 'Auto-Code Note'}
                  </button>
                  <input type="file" accept="application/pdf" ref={fileInputRef} style={{ display: 'none' }} onChange={handlePdfUpload} />
                  <button type="button" className="btn btn-secondary ca-btn" onClick={() => fileInputRef.current?.click()} disabled={isPdfLoading}>
{isPdfLoading ? 'Reading PDF...' : <><Icon.Upload size={16} style={{marginRight: 8}}/> Upload PDF</>}
                  </button>
                </div>
              </form>
          </div>
          
          {isAutoLoading && (
            <div className="ca-card" style={{ marginTop: 24, textAlign: 'center', padding: 40, color: '#94a3b8' }}>
              <Icon.Loader size={32} className="spinning" style={{marginBottom: 16}} />
              <ProgressiveAutoCoderText />
            </div>
          )}
          
          {autoResults && (
            <div style={{ marginTop: 24, display: 'flex', flexDirection: 'column', gap: 24 }}>
              
              {autoResults.diagnoses?.length > 0 && (
                <div className="ca-card">
                  <h3 style={{ fontSize: '1.2rem', marginBottom: '16px', color: '#fff' }}>ICD-10 Diagnoses</h3>
                  {autoResults.diagnoses.map((diag: any, i: number) => (
                    <div key={i} style={{ padding: '16px', background: 'rgba(0,0,0,0.2)', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.05)', marginBottom: '16px' }}>
                      <div style={{ fontWeight: 'bold', color: '#60a5fa', marginBottom: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span>Concept: {diag.concept}</span>
                          {diag.ai_code && <span style={{ fontSize: '0.7rem', background: 'rgba(96,165,250,0.1)', color: '#60a5fa', border: '1px solid rgba(96,165,250,0.3)', borderRadius: '4px', padding: '2px 8px' }}>AI suggests: {diag.ai_code}</span>}
                        </div>
                      <div style={{ fontSize: '0.85rem', color: '#94a3b8', fontStyle: 'italic', marginBottom: '16px', borderLeft: '2px solid #334155', paddingLeft: '12px' }}>
                        "{diag.quote}"
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <div style={{ fontSize: '0.85rem', color: '#cbd5e1', fontWeight: 600 }}>Top Database Matches:</div>
                        {diag.suggestions.map((sug: any, j: number) => (
                          <div key={j} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: 'rgba(255,255,255,0.03)', borderRadius: '6px' }}>
                            <div>
                              <strong style={{ color: '#fff' }}>{sug.code}</strong> - {sug.short_description}
                            </div>
                            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                                  {sug.source === 'ai' ? (
                                    <span style={{ display: 'inline-flex', alignItems: 'center', fontSize: '0.7rem', background: 'rgba(139, 92, 246, 0.2)', color: '#a78bfa', border: '1px solid rgba(139, 92, 246, 0.4)', borderRadius: '4px', padding: '2px 6px', fontWeight: 700 }}>
                                      <Icon.Cpu size={10} style={{ marginRight: '4px' }} /> AI Coded
                                    </span>
                                  ) : (
                                  <span style={{ fontSize: '0.7rem', color: '#64748b' }}>Sim: {(sug.similarity * 100).toFixed(1)}%</span>
                                )}
                                {sug.billable ? (
                                  <span className="ca-badge" style={{background: 'rgba(34,197,94,0.2)', color: '#4ade80'}}>Billable</span>
                                ) : (
                                  <span className="ca-badge" style={{background: 'rgba(239,68,68,0.2)', color: '#f87171'}}>Parent (Need Child)</span>
                                )}
                                <button type="button" onClick={() => handleCopyCode(sug.code)} style={{ padding: '4px 8px', background: copiedCode === sug.code ? 'rgba(34,197,94,0.2)' : 'rgba(255,255,255,0.1)', border: copiedCode === sug.code ? '1px solid #4ade80' : '1px solid rgba(255,255,255,0.2)', borderRadius: '4px', color: copiedCode === sug.code ? '#4ade80' : '#cbd5e1', fontSize: '0.75rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', transition: 'all 0.2s' }}>
                                  {copiedCode === sug.code ? <><Icon.Check size={12}/> Copied</> : <><Icon.Copy size={12}/> Copy</>}
                                </button>
                              </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              
              {autoResults.procedures?.length > 0 && (
                <div className="ca-card">
                  <h3 style={{ fontSize: '1.2rem', marginBottom: '16px', color: '#fff' }}>CPT Procedures</h3>
                  {autoResults.procedures.map((proc: any, i: number) => (
                    <div key={i} style={{ padding: '16px', background: 'rgba(0,0,0,0.2)', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.05)', marginBottom: '16px' }}>
                      <div style={{ fontWeight: 'bold', color: '#3b82f6', marginBottom: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span>Concept: {proc.concept}</span>
                          {proc.ai_code && <span style={{ fontSize: '0.7rem', background: 'rgba(59,130,246)', color: '#3b82f6', border: '1px solid rgba(59,130,246)', borderRadius: '4px', padding: '2px 8px' }}>AI suggests: {proc.ai_code}</span>}
                        </div>
                      <div style={{ fontSize: '0.85rem', color: '#94a3b8', fontStyle: 'italic', marginBottom: '16px', borderLeft: '2px solid #334155', paddingLeft: '12px' }}>
                        "{proc.quote}"
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <div style={{ fontSize: '0.85rem', color: '#cbd5e1', fontWeight: 600 }}>Top Database Matches:</div>
                        {proc.suggestions.map((sug: any, j: number) => (
                            <div key={j} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', background: 'rgba(255,255,255,0.03)', borderRadius: '6px' }}>
                                <div>
                                  <strong style={{ color: '#fff' }}>{sug.code}</strong> - {sug.short_description}
                                </div>
                                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                                  {sug.source === 'ai' ? (
                                    <span style={{ display: 'inline-flex', alignItems: 'center', fontSize: '0.7rem', background: 'rgba(139, 92, 246, 0.2)', color: '#a78bfa', border: '1px solid rgba(139, 92, 246, 0.4)', borderRadius: '4px', padding: '2px 6px', fontWeight: 700 }}>
                                      <Icon.Cpu size={10} style={{ marginRight: '4px' }} /> AI Coded
                                    </span>
                                  ) : (
                                    <span style={{ fontSize: '0.7rem', color: '#64748b' }}>Sim: {(sug.similarity * 100).toFixed(1)}%</span>
                                  )}
                                  <button type="button" onClick={() => handleCopyCode(sug.code)} style={{ padding: '4px 8px', background: copiedCode === sug.code ? 'rgba(34,197,94,0.2)' : 'rgba(255,255,255,0.1)', border: copiedCode === sug.code ? '1px solid #4ade80' : '1px solid rgba(255,255,255,0.2)', borderRadius: '4px', color: copiedCode === sug.code ? '#4ade80' : '#cbd5e1', fontSize: '0.75rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', transition: 'all 0.2s' }}>
                                    {copiedCode === sug.code ? <><Icon.Check size={12}/> Copied</> : <><Icon.Copy size={12}/> Copy</>}
                                  </button>
                                </div>
                              </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                  
                  {/* Generic NCCI Edit Warning if multiple procedures exist */}
                  {autoResults.procedures.length > 1 && (
                    <div style={{ marginTop: '16px', display: 'flex', alignItems: 'flex-start', gap: '8px', background: 'rgba(234,179,8,0.1)', border: '1px solid rgba(234,179,8,0.3)', padding: '12px 16px', borderRadius: '6px', fontSize: '0.85rem', color: '#fef08a' }}>
                      <Icon.AlertTriangle size={16} style={{ flexShrink: 0, marginTop: '2px', color: '#eab308' }} />
                      <div>
                        <strong>Multiple Procedures Detected:</strong> The AI has extracted multiple CPT codes. Please use the <strong>NCCI Edit Checker</strong> tab to verify that these codes are not bundled together before submitting your claim.
                      </div>
                    </div>
                  )}

                  {autoMedNecWarnings.map((warning: any, i: number) => (
                    <div key={i} style={{ marginTop: '16px', display: 'flex', alignItems: 'flex-start', gap: '8px', background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.3)', padding: '12px 16px', borderRadius: '6px', fontSize: '0.85rem', color: '#fca5a5' }}>
                      <Icon.Shield size={16} style={{ flexShrink: 0, marginTop: '2px', color: '#ef4444' }} />
                      <div>
                        <strong>Medical Necessity Risk (CPT {warning.cpt}):</strong> {warning.message}
                      </div>
                    </div>
                  ))}

                  <div style={{ marginTop: '24px', display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid #1e293b', paddingTop: '20px' }}>
                    <button 
                      onClick={handleSendToClaim}
                      className="btn btn-primary ca-btn" 
                      style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
                    >
                      <Icon.Send size={16} /> Send to Claim Form
                    </button>
                  </div>
                </div>
              )}
              
            </div>
          )}
        </div>
      )}

      {activeTab === 'mednec' && (
        <div className="ca-tab-content">
          <div className="ca-ncci-box glass-card">
            <h2>Medical Necessity (LCD/NCD) Checker</h2>
            <p className="ca-ncci-subtitle">Enter a CPT procedure code to find its Medicare-approved ICD-10 diagnosis codes.</p>
            
            <form onSubmit={handleMedNecSearch} className="ca-ncci-form" style={{ maxWidth: '500px' }}>
              <div className="ca-input-wrapper">
                <Icon.Search size={20} className="ca-search-icon" />
                <input 
                  type="text" 
                  placeholder="Enter CPT Code (e.g., 82306)" 
                  value={medNecQuery}
                  onChange={(e) => setMedNecQuery(e.target.value.toUpperCase())}
                  className="ca-input"
                />
              </div>
              <button type="submit" className={`btn btn-primary ca-btn ${isMedNecLoading ? 'loading' : ''}`} disabled={isMedNecLoading || !medNecQuery.trim()}>
                {isMedNecLoading ? <><Icon.Loader size={16} className="spinning" style={{marginRight: 8}} /> Checking...</> : 'Check Coverage'}
              </button>
            </form>

            {medNecResults && medNecResults.length > 0 && (
              <div className="ca-ncci-result" style={{ background: 'rgba(16, 185, 129, 0.1)', border: '1px solid rgba(16,185,129,0.3)', marginTop: '24px' }}>
                <div className="ca-ncci-result-header" style={{ color: '#10b981', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
                  <Icon.CheckCircle size={24} />
                  <div style={{ flex: 1 }}>
                    <h3 style={{ margin: '0 0 4px 0', fontSize: '1.1rem' }}>{medNecResults.length} Approved Diagnoses Found for CPT {medNecSearchedCode}</h3>
                    <p style={{ margin: 0, fontSize: '0.9rem', color: '#94a3b8' }}>These ICD-10 codes satisfy Medicare NCD/LCD medical necessity requirements for this procedure.</p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary ca-btn"
                    onClick={() => handleQuickAddToClaim({ cpt: medNecSearchedCode })}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.85rem', padding: '8px 14px' }}
                  >
                    <Icon.Send size={15} /> Add {medNecSearchedCode} to Claim →
                  </button>
                </div>

                <div style={{ marginBottom: '16px', position: 'relative' }}>
                  <Icon.Search size={16} style={{ position: 'absolute', left: '12px', top: '10px', color: '#94a3b8' }} />
                  <input
                    type="text"
                    placeholder="Filter ICD-10 codes (e.g. E11, R10, M54)..."
                    value={medNecFilter}
                    onChange={(e) => {
                      setMedNecFilter(e.target.value);
                      setMedNecVisibleCount(120);
                    }}
                    className="ca-input"
                    style={{ paddingLeft: '36px', width: '100%' }}
                  />
                </div>

                {(() => {
                  const filtered = medNecResults.filter(icd => icd.toLowerCase().includes(medNecFilter.toLowerCase()));
                  const freePreviewCount = 3;
                  const visible = showProPreviewGate ? filtered.slice(0, freePreviewCount) : filtered.slice(0, medNecVisibleCount);
                  const lockedCount = showProPreviewGate ? Math.max(0, filtered.length - freePreviewCount) : 0;
                  return (
                    <>
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', maxHeight: '400px', overflowY: 'auto', paddingRight: '8px' }}>
                        {visible.map(icd => (
                          <button
                            key={icd}
                            type="button"
                            title="Click to view ICD-10 description in Dictionary"
                            onClick={() => {
                              setDictQuery(icd);
                              setActiveTab('dictionary');
                              window.history.pushState(null, '', `?tab=dictionary&q=${icd}`);
                              setTimeout(() => handleDictSearch(undefined, icd), 30);
                            }}
                            style={{ background: 'rgba(15,23,42,0.8)', padding: '6px 12px', borderRadius: '4px', border: '1px solid rgba(255,255,255,0.1)', color: '#f8fafc', fontSize: '0.9rem', fontFamily: 'monospace', cursor: 'pointer' }}
                          >
                            {icd}
                          </button>
                        ))}
                        {filtered.length === 0 && (
                          <div style={{ color: '#94a3b8', padding: '12px 0', fontStyle: 'italic' }}>
                            No diagnosis codes match "{medNecFilter}"
                          </div>
                        )}
                      </div>
                      {lockedCount > 0 && (
                        <div style={{ position: 'relative', marginTop: '14px', borderRadius: '10px', overflow: 'hidden', minHeight: '132px' }}>
                          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', padding: '12px', filter: 'blur(4.5px)', pointerEvents: 'none', userSelect: 'none', opacity: 0.5 }} aria-hidden="true">
                            {filtered.slice(freePreviewCount, freePreviewCount + 24).map((icd) => (
                              <span key={icd} style={{ background: 'rgba(15,23,42,0.85)', padding: '6px 12px', borderRadius: '4px', border: '1px solid rgba(255,255,255,0.1)', color: '#f8fafc', fontSize: '0.9rem', fontFamily: 'monospace' }}>
                                {icd}
                              </span>
                            ))}
                          </div>
                          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '16px', textAlign: 'center', background: 'rgba(2, 6, 23, 0.76)', border: '1px solid rgba(251, 191, 36, 0.45)', borderRadius: '10px' }}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#fff', fontSize: '0.94rem', fontWeight: 800 }}>
                              <Icon.Lock size={15} color="#fbbf24" /> +{lockedCount} More Medicare LCD-Covered ICD-10 Codes for CPT {medNecSearchedCode}
                            </div>
                            <p style={{ margin: 0, fontSize: '0.8rem', color: '#cbd5e1', maxWidth: '420px' }}>
                              Unlock the complete list of {filtered.length} Medicare-approved diagnosis codes, instant filtering &amp; unlimited lookups.
                            </p>
                            <button
                              type="button"
                              onClick={() => openProFeatureGate('mednec_full_lcd_list', `all ${filtered.length} Medicare LCD-covered ICD-10 codes for CPT ${medNecSearchedCode}`)}
                              style={{ marginTop: '2px', background: 'linear-gradient(90deg, #f59e0b 0%, #ea580c 100%)', color: '#fff', border: 'none', borderRadius: '8px', padding: '8px 18px', fontSize: '0.84rem', fontWeight: 800, cursor: 'pointer', boxShadow: '0 6px 20px rgba(245, 158, 11, 0.35)' }}
                            >
                              Unlock All {filtered.length} ICD-10 Codes with Pro →
                            </button>
                          </div>
                        </div>
                      )}
                      {!showProPreviewGate && filtered.length > medNecVisibleCount && (
                        <div style={{ marginTop: '14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: '#94a3b8', fontSize: '0.85rem' }}>
                          <span>Showing {visible.length} of {filtered.length} approved ICD-10 codes (click any code for description)</span>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => setMedNecVisibleCount(c => c + 200)}
                            style={{ padding: '6px 14px', fontSize: '0.82rem' }}
                          >
                            Show More (+200)
                          </button>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            )}
            {medNecNcdRules.length > 0 && (
              <div className="ca-ncci-result" style={{ background: 'rgba(16, 185, 129, 0.1)', border: '1px solid rgba(16, 185, 129, 0.38)', marginTop: '24px' }}>
                <div className="ca-ncci-result-header" style={{ color: '#10b981', marginBottom: '14px', flexWrap: 'wrap', gap: '12px' }}>
                  <Icon.Shield size={24} />
                  <div style={{ flex: 1 }}>
                    <h3 style={{ margin: '0 0 4px 0', fontSize: '1.1rem', color: '#fff' }}>
                      Official CMS National Coverage (NCD) &amp; Preventive Rules — {medNecSearchedCode}
                    </h3>
                    <p style={{ margin: 0, fontSize: '0.88rem', color: '#a7f3d0' }}>
                      Policy Reference: <strong>{medNecNcdRules[0].ncd_reference || 'CMS National Coverage Policy'}</strong>
                      {medNecNcdRules[0].frequency_period ? ` • Frequency: ${medNecNcdRules[0].frequency_period}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary ca-btn"
                    onClick={() => handleQuickAddToClaim({ cpt: medNecSearchedCode, icd: medNecNcdRules[0].icd10_code })}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem', padding: '8px 14px' }}
                  >
                    <Icon.Send size={14} /> Add {medNecSearchedCode} + {medNecNcdRules[0].icd10_code} to Claim →
                  </button>
                </div>

                {medNecNcdRules[0].modifier_requirements && medNecNcdRules[0].modifier_requirements.length > 0 && (
                  <div style={{ marginBottom: '14px', padding: '10px 12px', borderRadius: '8px', background: 'rgba(245, 158, 11, 0.12)', border: '1px solid rgba(245, 158, 11, 0.35)', fontSize: '0.86rem', color: '#fde68a' }}>
                    <strong>Modifier &amp; Billing Rule:</strong> {medNecNcdRules[0].modifier_requirements.join(' • ')}
                  </div>
                )}

                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {medNecNcdRules.map((rule, idx) => (
                    <div key={idx} style={{ padding: '12px 14px', borderRadius: '8px', background: 'rgba(15, 23, 42, 0.78)', border: '1px solid rgba(255,255,255,0.1)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                      <div style={{ flex: 1, minWidth: '220px' }}>
                        <div style={{ fontSize: '0.95rem', fontWeight: 700, color: '#fff' }}>
                          <span style={{ color: '#34d399', fontFamily: 'monospace' }}>{rule.icd10_code}</span> — {rule.icd10_description}
                        </div>
                        {rule.necessity_rationale && (
                          <div style={{ fontSize: '0.83rem', color: '#94a3b8', marginTop: '4px' }}>{rule.necessity_rationale}</div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleQuickAddToClaim({ cpt: medNecSearchedCode, icd: rule.icd10_code })}
                        style={{ padding: '6px 12px', borderRadius: '6px', border: '1px solid rgba(16, 185, 129, 0.45)', background: 'rgba(16, 185, 129, 0.16)', color: '#a7f3d0', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}
                      >
                        + Add {rule.icd10_code} to Box 21
                      </button>
                    </div>
                  ))}
                </div>

                {medNecNcdRules[0].required_documentation && medNecNcdRules[0].required_documentation.length > 0 && (
                  <div style={{ marginTop: '14px', fontSize: '0.84rem', color: '#cbd5e1' }}>
                    <strong>Audit Documentation Checklist:</strong>{' '}
                    {medNecNcdRules[0].required_documentation.join(' • ')}
                  </div>
                )}
              </div>
            )}

            {medNecResults && medNecResults.length === 0 && medNecNcdRules.length === 0 && (
              <div className="ca-ncci-result" style={{ background: 'rgba(245, 158, 11, 0.1)', border: '1px solid rgba(245, 158, 11, 0.3)', marginTop: '24px' }}>
                <div className="ca-ncci-result-header" style={{ color: '#f59e0b' }}>
                  <Icon.Info size={24} />
                  <div>
                    <h3 style={{ margin: '0 0 4px 0', fontSize: '1.1rem' }}>No specific LCD/NCD rules found</h3>
                    <p style={{ margin: 0, fontSize: '0.9rem', color: '#94a3b8' }}>We couldn&apos;t find a strict national coverage list for {medNecSearchedCode}. Standard medical necessity documentation rules apply.</p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'npi' && (
        <div className="ca-tab-content">
          <div className="ca-ncci-box glass-card">
            <h2>Verify Provider NPI & Credentials</h2>
            <p className="ca-ncci-subtitle">Enter a 10-digit National Provider Identifier to check the official NPPES registry.</p>
            
            <form onSubmit={handleNpiSearch} className="ca-form" style={{ marginTop: '24px' }}>
              <div className="ca-input-group" style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                <input
                  type="text"
                  placeholder="e.g. 1234567890"
                  className="ca-input"
                  value={npiQuery}
                  onChange={e => setNpiQuery(e.target.value)}
                  style={{ flex: 1, padding: '12px 16px', fontSize: '1.1rem' }}
                />
                <button type="submit" className={`btn btn-primary ca-btn ${isNpiLoading ? 'loading' : ''}`} disabled={isNpiLoading}>
                  {isNpiLoading ? <><Icon.Loader size={16} className="spinning" style={{marginRight: 8}} /> Searching...</> : 'Search NPI'}
                </button>
              </div>
            </form>

            {npiError && <div className="ca-error" style={{marginTop: '16px'}}><Icon.AlertCircle size={16} /> {npiError}</div>}

            {npiResult && (
              <div className="ncci-result-body" style={{ marginTop: '24px', background: 'rgba(139, 92, 246, 0.1)', border: '1px solid rgba(139, 92, 246, 0.3)', padding: '20px', borderRadius: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
                  <Icon.CheckCircle size={32} color="#8b5cf6" />
                  <div>
                    <h3 style={{ margin: 0, color: '#8b5cf6', fontSize: '1.2rem' }}>
                      {npiResult.type === 'individual' 
                        ? `${npiResult.firstName} ${npiResult.lastName}`
                        : npiResult.organizationName}
                    </h3>
                    <div style={{ color: '#94a3b8', fontSize: '0.9rem' }}>NPI: <strong>{npiResult.number}</strong></div>
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', color: '#cbd5e1' }}>
                  <div><strong>Taxonomy:</strong> {npiResult.primaryTaxonomy || 'Not available'}</div>
                  <div><strong>Type:</strong> {npiResult.type === 'individual' ? 'Individual / Sole Proprietor' : 'Organization'}</div>
                </div>
                <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginTop: '16px', paddingTop: '16px', borderTop: '1px solid rgba(139, 92, 246, 0.25)' }}>
                  <button
                    type="button"
                    className="btn btn-primary ca-btn"
                    onClick={() => handleSendNpiToClaim('referring')}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.86rem' }}
                  >
                    <Icon.Send size={15} /> Populate Box 17 / 17b (Referring Provider) →
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary ca-btn"
                    onClick={() => handleSendNpiToClaim('billing')}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.86rem' }}
                  >
                    <Icon.Send size={15} /> Populate Box 33 / 33a (Billing Provider) →
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <UpgradeModal
        isOpen={gateModal.open}
        onClose={() => setGateModal((prev) => ({ ...prev, open: false }))}
        mode={gateModal.mode}
        featureLabel={gateModal.featureLabel}
        returnPath="/app/coding-assistant"
      />
    </div>
  );
}
