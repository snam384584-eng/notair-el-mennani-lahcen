import { auth } from '../firebase';
import { OfficeSettings } from '../types/notary';

async function getBearerHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  const currentUser = auth.currentUser;
  if (currentUser) {
    const token = await currentUser.getIdToken();
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export async function apiRequest<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const authHeaders = await getBearerHeaders();
  const isFormData = options.body instanceof FormData;
  const headers: Record<string, string> = {
    ...authHeaders,
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...((options.headers as Record<string, string>) || {}),
  };

  const res = await fetch(url, {
    ...options,
    credentials: 'include',
    headers,
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `Request failed (${res.status})`);
  }

  return (await res.json()) as T;
}

export async function exchangeSessionCookie(idToken: string) {
  return apiRequest<{
    user: {
      uid: string;
      email: string;
      fullName: string;
      role: 'NOTARY' | 'CLERC' | 'ACCOUNTANT' | 'ADMIN';
    };
  }>('/api/auth/session', {
    method: 'POST',
    body: JSON.stringify({ idToken }),
  });
}

export async function logoutSessionCookie() {
  return apiRequest<{ ok: boolean }>('/api/auth/logout', {
    method: 'POST',
  });
}

export async function uploadProtectedDocument(dossierId: string, file: File) {
  const formData = new FormData();
  formData.append('dossierId', dossierId);
  formData.append('file', file);
  return apiRequest<{
    filePath: string;
    fileName: string;
    mimeType: string;
    signedUrl: string;
  }>('/api/documents/upload', {
    method: 'POST',
    body: formData,
  });
}

export async function triggerDatabaseBackup() {
  return apiRequest<{
    backup: {
      fileName: string;
      sha256: string;
      createdAt: string;
      sizeBytes: number;
    };
  }>('/api/admin/backup', { method: 'POST' });
}

export interface BackupMetadataItem {
  fileName: string;
  sizeBytes: number;
  createdAt: string;
  sha256: string;
}

export async function fetchBackupsList() {
  return apiRequest<{
    backups: BackupMetadataItem[];
  }>('/api/admin/backups');
}

export async function restoreBackupApi(fileName: string) {
  return apiRequest<{
    restored: boolean;
    fileName: string;
    exportedAt?: string;
    restoredAt?: string;
    counts?: Record<string, number>;
    restoredCounts?: { dossiers: number };
    officeSettings?: OfficeSettings;
  }>('/api/admin/backup/restore', {
    method: 'POST',
    body: JSON.stringify({ fileName, confirmRestore: true }),
  });
}

export async function fetchOfficeSettings() {
  return apiRequest<{ officeSettings: OfficeSettings }>('/api/office-settings');
}

export async function saveOfficeSettings(settings: OfficeSettings) {
  return apiRequest<{ officeSettings: OfficeSettings }>('/api/office-settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  });
}

export async function runOcrExtraction(
  fileOrSides: File | { frontFile: File; backFile?: File },
  dossierId?: string
) {
  const formData = new FormData();
  if (dossierId) {
    formData.append('dossierId', dossierId);
  }
  if (fileOrSides instanceof File) {
    formData.append('file', fileOrSides);
  } else {
    formData.append('frontFile', fileOrSides.frontFile);
    if (fileOrSides.backFile) {
      formData.append('backFile', fileOrSides.backFile);
    }
  }
  return apiRequest<{
    extractionId: string;
    fileHash: string;
    requiresHumanConfirmation: boolean;
    status: string;
    extraction: import('../types/notary').OcrExtractionPayload;
    aiDisclaimer: string;
  }>('/api/ai/ocr', {
    method: 'POST',
    body: formData,
  });
}

export async function confirmOcrExtractionApi(
  extractionId: string,
  params: {
    dossierId: string;
    correctedFields: Record<string, string>;
    markOfficial: boolean;
  }
) {
  return apiRequest<{ confirmed: boolean }>(
    `/api/ai/ocr/${encodeURIComponent(extractionId)}/confirm`,
    {
      method: 'POST',
      body: JSON.stringify(params),
    }
  );
}

export async function requestDeedDraft(params: {
  contractType: string;
  languageMode: 'Bilingual FR/AR' | 'Français' | 'العربية';
  dossierContext: Record<string, unknown>;
  customInstructions?: string;
}) {
  return apiRequest<{
    draftId: string;
    draft: {
      title: string;
      preamble: string;
      clauses: import('../types/notary').DeedClause[];
      missingItems: import('../types/notary').DeedMissingItem[];
      notaryReviewChecklist: string[];
    };
    aiDisclaimer: string;
  }>('/api/ai/draft-deed', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function saveDeedDraftVersionApi(
  draftId: string,
  params: {
    title: string;
    preamble: string;
    clauses: import('../types/notary').DeedClause[];
    missingItems?: import('../types/notary').DeedMissingItem[];
    notaryReviewChecklist?: string[];
    note?: string;
  }
) {
  return apiRequest<{ draftRecord: Record<string, unknown> }>(
    `/api/deed-drafts/${encodeURIComponent(draftId)}/versions`,
    {
      method: 'POST',
      body: JSON.stringify(params),
    }
  );
}

export async function updateDeedDraftStatusApi(
  draftId: string,
  status: 'DRAFT' | 'UNDER_REVIEW' | 'APPROVED_BY_NOTARY'
) {
  return apiRequest<{ draftRecord: Record<string, unknown> }>(
    `/api/deed-drafts/${encodeURIComponent(draftId)}/status`,
    {
      method: 'POST',
      body: JSON.stringify({ status }),
    }
  );
}

export async function sendCopilotChat(params: {
  mode: 'STAFF' | 'CLIENT_SAFE';
  message: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  contextSummary: Record<string, unknown>;
  conversationId?: string;
  dossierId?: string;
}) {
  return apiRequest<{
    reply: string;
    mode: 'STAFF' | 'CLIENT_SAFE';
    conversationId: string;
    messageId: string;
    citedDossierIds: string[];
    citedDocumentIds: string[];
  }>('/api/ai/chat', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function submitCopilotFeedback(
  conversationId: string,
  messageId: string,
  rating: 'UP' | 'DOWN'
) {
  return apiRequest<{ message: Record<string, unknown> }>(
    `/api/ai/conversations/${encodeURIComponent(conversationId)}/feedback`,
    {
      method: 'POST',
      body: JSON.stringify({ messageId, rating }),
    }
  );
}

export async function fetchSegregatedLedger(dossierId?: string) {
  const qs = dossierId ? `?dossierId=${encodeURIComponent(dossierId)}` : '';
  return apiRequest<{
    accounts: Array<Record<string, unknown>>;
    entries: Array<Record<string, unknown>>;
    summary: Record<string, unknown>;
  }>(`/api/accounting/ledger${qs}`);
}

export async function fetchInstitutionalFilings(filters?: {
  dossierId?: string;
  institution?: 'ANCFCC' | 'DGI_SIMPL' | 'TGR' | 'JUSTICE_COMPLIANCE' | 'OTHER';
}) {
  const params = new URLSearchParams();
  if (filters?.dossierId) params.set('dossierId', filters.dossierId);
  if (filters?.institution) params.set('institution', filters.institution);
  const qs = params.toString() ? `?${params.toString()}` : '';
  return apiRequest<{
    filings: Array<Record<string, unknown>>;
    summary: Record<string, unknown>;
  }>(`/api/institutional-filings${qs}`);
}

export async function createInstitutionalFilingApi(payload: {
  dossierId: string;
  dossierTitle?: string;
  titreFoncierNumber?: string;
  cadastreJurisdiction?: string;
  institution: 'ANCFCC' | 'DGI_SIMPL' | 'TGR' | 'JUSTICE_COMPLIANCE' | 'OTHER';
  procedureType:
    | 'CERTIFICAT_PROPRIETE'
    | 'PLAN_CADASTRAL'
    | 'REQUISITION_INSCRIPTION'
    | 'FISCAL_ATTESTATION_TH_TSC'
    | 'ENREGISTREMENT'
    | 'TGR_QUITTANCE'
    | 'JUSTICE_INSPECTION_CHECK'
    | 'OTHER';
  externalReference?: string;
  submissionDate?: string;
  issuedDate?: string;
  expectedResponseAt?: string;
  recencyWarningDays?: number;
  status?: string;
  notes?: string;
}) {
  return apiRequest<{ filing: Record<string, unknown> }>('/api/institutional-filings', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateInstitutionalFilingApi(
  filingId: string,
  patch: Record<string, unknown>
) {
  return apiRequest<{ filing: Record<string, unknown> }>(
    `/api/institutional-filings/${encodeURIComponent(filingId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }
  );
}

export async function fetchAutomatedAlerts() {
  return apiRequest<{
    alerts: Array<Record<string, unknown>>;
    evaluatedAt: string;
  }>('/api/alerts');
}

export async function fetchDossierAccountingStatement(dossierId: string) {
  return apiRequest<{ statement: Record<string, unknown> }>(
    `/api/accounting/dossier/${encodeURIComponent(dossierId)}/statement`
  );
}


