import crypto from 'crypto';

export type InstitutionType =
  | 'ANCFCC'
  | 'DGI_SIMPL'
  | 'TGR'
  | 'JUSTICE_COMPLIANCE'
  | 'OTHER';

export type InstitutionalProcedureType =
  | 'CERTIFICAT_PROPRIETE'
  | 'PLAN_CADASTRAL'
  | 'REQUISITION_INSCRIPTION'
  | 'FISCAL_ATTESTATION_TH_TSC'
  | 'ENREGISTREMENT'
  | 'TGR_QUITTANCE'
  | 'JUSTICE_INSPECTION_CHECK'
  | 'OTHER';

export type FilingStatus =
  | 'PENDING_PREP'
  | 'SUBMITTED'
  | 'IN_PROCESSING'
  | 'ACTION_REQUIRED'
  | 'COMPLETED'
  | 'REJECTED';

export interface InstitutionalFilingRecord {
  id: string;
  dossierId: string;
  dossierTitle: string;
  titreFoncierNumber?: string;
  cadastreJurisdiction?: string;
  institution: InstitutionType;
  procedureType: InstitutionalProcedureType;
  externalReference: string;
  officialPortalUrl: string;
  submissionDate?: string;
  issuedDate?: string;
  expectedResponseAt?: string;
  completedAt?: string;
  status: FilingStatus;
  recencyWarningDays: number;
  notes?: string;
  createdById: string;
  createdAt: string;
  updatedAt: string;
}

export interface EnrichedInstitutionalFiling extends InstitutionalFilingRecord {
  isOlderThan30Days: boolean;
  certificateAgeDays: number | null;
  isOverdue: boolean;
}

const DEFAULT_PORTAL_URLS: Record<InstitutionType, string> = {
  ANCFCC: 'https://www.ancfcc.gov.ma',
  DGI_SIMPL: 'https://www.tax.gov.ma',
  TGR: 'https://www.tgr.gov.ma',
  JUSTICE_COMPLIANCE: 'https://www.justice.gov.ma',
  OTHER: 'https://www.service-public.ma',
};

const institutionalFilingsStore: InstitutionalFilingRecord[] = [
  {
    id: 'inst-0412-ancfcc',
    dossierId: 'DOS-2026-0412',
    dossierTitle: 'Villa Anfa — Cession Immobilière',
    titreFoncierNumber: 'TF 45892/C',
    cadastreJurisdiction: 'Conservation Foncière Casablanca — Anfa',
    institution: 'ANCFCC',
    procedureType: 'CERTIFICAT_PROPRIETE',
    externalReference: 'MOH-ANFA-2026-8812',
    officialPortalUrl: 'https://www.ancfcc.gov.ma',
    submissionDate: '2026-12-01',
    issuedDate: '2026-12-03',
    expectedResponseAt: '2026-12-12',
    completedAt: '2026-12-03',
    status: 'COMPLETED',
    recencyWarningDays: 30,
    notes: 'Certificat de propriété récent (< 10 jours) et Plan Cadastral vérifiés via Mohafadati.',
    createdById: 'system-seed',
    createdAt: '2026-12-01T09:00:00Z',
    updatedAt: '2026-12-10T14:30:00Z',
  },
  {
    id: 'inst-0412-dgi',
    dossierId: 'DOS-2026-0412',
    dossierTitle: 'Villa Anfa — Cession Immobilière',
    titreFoncierNumber: 'TF 45892/C',
    cadastreJurisdiction: 'DGI — Direction Régionale Casablanca',
    institution: 'DGI_SIMPL',
    procedureType: 'ENREGISTREMENT',
    externalReference: 'SIMPL-ENRG-2026-0412',
    officialPortalUrl: 'https://www.tax.gov.ma',
    submissionDate: '2026-12-10',
    expectedResponseAt: '2026-12-16',
    status: 'IN_PROCESSING',
    recencyWarningDays: 30,
    notes: 'Attestation TH/TSC acquise (<48h). Liquidation des droits 4% prête dès signature.',
    createdById: 'system-seed',
    createdAt: '2026-12-10T10:00:00Z',
    updatedAt: '2026-12-12T08:00:00Z',
  },
  {
    id: 'inst-0412-tgr',
    dossierId: 'DOS-2026-0412',
    dossierTitle: 'Villa Anfa — Cession Immobilière',
    institution: 'TGR',
    procedureType: 'TGR_QUITTANCE',
    externalReference: 'TGR-AVIS-2026-7741',
    officialPortalUrl: 'https://www.tgr.gov.ma',
    submissionDate: '2026-12-11',
    expectedResponseAt: '2026-12-15',
    status: 'SUBMITTED',
    recencyWarningDays: 30,
    notes: 'Avis de règlement généré — paiement en attente de quittance après signature.',
    createdById: 'system-seed',
    createdAt: '2026-12-11T11:20:00Z',
    updatedAt: '2026-12-12T08:00:00Z',
  },
  {
    id: 'inst-0425-ancfcc',
    dossierId: 'DOS-2026-0425',
    dossierTitle: 'Terrain Industriel Aït Melloul — Promesse & Vente',
    titreFoncierNumber: 'TF 18940/64',
    cadastreJurisdiction: 'Conservation Foncière Inezgane — Aït Melloul',
    institution: 'ANCFCC',
    procedureType: 'CERTIFICAT_PROPRIETE',
    externalReference: 'CERT-INZ-2026-1894',
    officialPortalUrl: 'https://www.ancfcc.gov.ma',
    submissionDate: '2026-11-05',
    issuedDate: '2026-11-06',
    expectedResponseAt: '2026-11-08',
    status: 'ACTION_REQUIRED',
    recencyWarningDays: 30,
    notes: 'Certificat de propriété délivré le 06/11/2026 (> 30 jours). Renouvellement ANCFCC requis avant signature.',
    createdById: 'system-seed',
    createdAt: '2026-11-05T09:15:00Z',
    updatedAt: '2026-12-11T16:00:00Z',
  },
  {
    id: 'inst-0419-dgi',
    dossierId: 'DOS-2026-0419',
    dossierTitle: 'Appartement Racine — Vente & Prêt Hypothécaire',
    titreFoncierNumber: 'TF 71204/I',
    cadastreJurisdiction: 'Conservation Foncière Inezgane — Aït Melloul',
    institution: 'DGI_SIMPL',
    procedureType: 'FISCAL_ATTESTATION_TH_TSC',
    externalReference: 'SIMPL-FR-2026-0419',
    officialPortalUrl: 'https://www.tax.gov.ma',
    submissionDate: '2026-12-07',
    expectedResponseAt: '2026-12-10',
    status: 'ACTION_REQUIRED',
    recencyWarningDays: 30,
    notes: 'Fiche de renseignements / Quitus TH-TSC en attente de régularisation.',
    createdById: 'system-seed',
    createdAt: '2026-12-07T09:30:00Z',
    updatedAt: '2026-12-11T17:00:00Z',
  },
  {
    id: 'inst-0407-ancfcc',
    dossierId: 'DOS-2026-0407',
    dossierTitle: 'Immeuble Commercial Dcheira — Inscription Hypothèque',
    titreFoncierNumber: 'TF 90312/64',
    cadastreJurisdiction: 'Conservation Foncière Inezgane — Aït Melloul',
    institution: 'ANCFCC',
    procedureType: 'REQUISITION_INSCRIPTION',
    externalReference: 'REQ-INZ-2026-9031',
    officialPortalUrl: 'https://www.ancfcc.gov.ma',
    submissionDate: '2026-12-02',
    expectedResponseAt: '2026-12-11',
    status: 'IN_PROCESSING',
    recencyWarningDays: 30,
    notes: 'Dépôt réquisition d’inscription — contrôle du Conservateur en cours.',
    createdById: 'system-seed',
    createdAt: '2026-12-02T10:00:00Z',
    updatedAt: '2026-12-11T11:00:00Z',
  },
  {
    id: 'inst-0398-justice',
    dossierId: 'DOS-2026-0398',
    dossierTitle: 'Souss MedTech SARL — Constitution de Société',
    institution: 'JUSTICE_COMPLIANCE',
    procedureType: 'JUSTICE_INSPECTION_CHECK',
    externalReference: 'L32-09-LBC-2026-0398',
    officialPortalUrl: 'https://www.justice.gov.ma',
    submissionDate: '2026-12-08',
    expectedResponseAt: '2026-12-15',
    completedAt: '2026-12-10',
    status: 'COMPLETED',
    recencyWarningDays: 30,
    notes: 'Vérification Bénéficiaires Effectifs (Loi 43-05) & Répertoire Loi 32-09 validée.',
    createdById: 'system-seed',
    createdAt: '2026-12-08T12:00:00Z',
    updatedAt: '2026-12-10T15:00:00Z',
  },
];

export function validateSafePortalUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function enrichFilingWithWarnings(
  filing: InstitutionalFilingRecord,
  referenceNow = new Date()
): EnrichedInstitutionalFiling {
  const dayMs = 24 * 60 * 60 * 1000;
  const nowMs = referenceNow.getTime();
  const thresholdDays = filing.recencyWarningDays || 30;

  let certificateAgeDays: number | null = null;
  let isOlderThan30Days = false;

  if (filing.issuedDate) {
    const issuedMs = Date.parse(filing.issuedDate);
    if (Number.isFinite(issuedMs)) {
      certificateAgeDays = Math.max(0, Math.floor((nowMs - issuedMs) / dayMs));
      if (filing.procedureType === 'CERTIFICAT_PROPRIETE') {
        isOlderThan30Days = certificateAgeDays > thresholdDays;
      }
    }
  }

  let isOverdue = false;
  if (filing.status !== 'COMPLETED' && filing.expectedResponseAt) {
    const expMs = Date.parse(filing.expectedResponseAt);
    if (Number.isFinite(expMs) && expMs < nowMs) {
      isOverdue = true;
    }
  }

  return {
    ...filing,
    isOlderThan30Days,
    certificateAgeDays,
    isOverdue,
  };
}

export function listInstitutionalFilings(filters?: {
  dossierId?: string;
  institution?: InstitutionType;
  status?: FilingStatus;
}): EnrichedInstitutionalFiling[] {
  return institutionalFilingsStore
    .filter((item) => {
      if (filters?.dossierId && item.dossierId !== filters.dossierId) return false;
      if (filters?.institution && item.institution !== filters.institution) return false;
      if (filters?.status && item.status !== filters.status) return false;
      return true;
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((f) => enrichFilingWithWarnings(f));
}

export function createInstitutionalFiling(input: {
  dossierId: string;
  dossierTitle?: string;
  titreFoncierNumber?: string;
  cadastreJurisdiction?: string;
  institution: InstitutionType;
  procedureType: InstitutionalProcedureType;
  externalReference?: string;
  officialPortalUrl?: string;
  submissionDate?: string;
  issuedDate?: string;
  expectedResponseAt?: string;
  completedAt?: string;
  status?: FilingStatus;
  recencyWarningDays?: number;
  notes?: string;
  createdById: string;
}): EnrichedInstitutionalFiling {
  const now = new Date().toISOString();
  const safeUrl =
    (input.officialPortalUrl && validateSafePortalUrl(input.officialPortalUrl)) ||
    DEFAULT_PORTAL_URLS[input.institution];

  const recencyWarningDays =
    typeof input.recencyWarningDays === 'number' &&
    Number.isFinite(input.recencyWarningDays) &&
    input.recencyWarningDays >= 1
      ? Math.round(input.recencyWarningDays)
      : 30;

  const record: InstitutionalFilingRecord = {
    id: `inst-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    dossierId: input.dossierId.trim().slice(0, 64),
    dossierTitle: (input.dossierTitle || input.dossierId).trim().slice(0, 200),
    titreFoncierNumber: input.titreFoncierNumber?.trim().slice(0, 64) || undefined,
    cadastreJurisdiction: input.cadastreJurisdiction?.trim().slice(0, 120) || undefined,
    institution: input.institution,
    procedureType: input.procedureType,
    externalReference:
      input.externalReference?.trim().slice(0, 100) ||
      `${input.institution}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    officialPortalUrl: safeUrl,
    submissionDate: input.submissionDate?.trim().slice(0, 30) || undefined,
    issuedDate: input.issuedDate?.trim().slice(0, 30) || undefined,
    expectedResponseAt: input.expectedResponseAt?.trim().slice(0, 30) || undefined,
    completedAt: input.completedAt?.trim().slice(0, 30) || undefined,
    status: input.status || 'PENDING_PREP',
    recencyWarningDays,
    notes: input.notes?.trim().slice(0, 500) || undefined,
    createdById: input.createdById,
    createdAt: now,
    updatedAt: now,
  };

  institutionalFilingsStore.unshift(record);
  return enrichFilingWithWarnings(record);
}

export function updateInstitutionalFiling(
  filingId: string,
  patch: Partial<
    Pick<
      InstitutionalFilingRecord,
      | 'externalReference'
      | 'submissionDate'
      | 'issuedDate'
      | 'expectedResponseAt'
      | 'completedAt'
      | 'status'
      | 'recencyWarningDays'
      | 'notes'
    >
  >
): EnrichedInstitutionalFiling {
  const target = institutionalFilingsStore.find((f) => f.id === filingId);
  if (!target) {
    throw new Error('Institutional filing not found.');
  }

  if (patch.externalReference !== undefined) {
    target.externalReference = patch.externalReference.trim().slice(0, 100);
  }
  if (patch.submissionDate !== undefined) {
    target.submissionDate = patch.submissionDate.trim().slice(0, 30) || undefined;
  }
  if (patch.issuedDate !== undefined) {
    target.issuedDate = patch.issuedDate.trim().slice(0, 30) || undefined;
  }
  if (patch.expectedResponseAt !== undefined) {
    target.expectedResponseAt = patch.expectedResponseAt.trim().slice(0, 30) || undefined;
  }
  if (patch.completedAt !== undefined) {
    target.completedAt = patch.completedAt.trim().slice(0, 30) || undefined;
  }
  if (patch.status) {
    target.status = patch.status;
    if (patch.status === 'COMPLETED' && !target.completedAt) {
      target.completedAt = new Date().toISOString().slice(0, 10);
    }
  }
  if (
    typeof patch.recencyWarningDays === 'number' &&
    Number.isFinite(patch.recencyWarningDays) &&
    patch.recencyWarningDays >= 1
  ) {
    target.recencyWarningDays = Math.round(patch.recencyWarningDays);
  }
  if (patch.notes !== undefined) {
    target.notes = patch.notes.trim().slice(0, 500) || undefined;
  }
  target.updatedAt = new Date().toISOString();
  return enrichFilingWithWarnings(target);
}

export function getInstitutionalSummary() {
  const counts = {
    ANCFCC: { total: 0, actionRequired: 0, completed: 0, olderThan30Days: 0 },
    DGI_SIMPL: { total: 0, actionRequired: 0, completed: 0, olderThan30Days: 0 },
    TGR: { total: 0, actionRequired: 0, completed: 0, olderThan30Days: 0 },
    JUSTICE_COMPLIANCE: { total: 0, actionRequired: 0, completed: 0, olderThan30Days: 0 },
    OTHER: { total: 0, actionRequired: 0, completed: 0, olderThan30Days: 0 },
  };

  for (const f of institutionalFilingsStore) {
    const enriched = enrichFilingWithWarnings(f);
    const bucket = counts[f.institution];
    bucket.total += 1;
    if (f.status === 'ACTION_REQUIRED' || f.status === 'REJECTED') {
      bucket.actionRequired += 1;
    } else if (f.status === 'COMPLETED') {
      bucket.completed += 1;
    }
    if (enriched.isOlderThan30Days) {
      bucket.olderThan30Days += 1;
    }
  }

  return counts;
}
