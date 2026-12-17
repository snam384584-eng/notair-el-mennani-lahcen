import crypto from 'crypto';
import type { DeedDraftResponse, OcrExtractionResult } from './geminiService.ts';

export interface StructuredOcrEntityPayload {
  fullName: string;
  cinNumber: string;
  titreFoncierNumber: string;
  cadastreJurisdiction: string;
  propertyLocation: string;
  addressFromBack?: string;
  city?: string;
  birthDate?: string;
  parentNames?: string;
  dates: {
    documentDate: string;
    idIssueOrExpiryDate: string;
  };
  amounts: {
    declaredAmountMad: string;
    propertyAreaSqm: string;
  };
  documentCategory: string;
  summary: string;
  overallConfidencePercent: number;
  mergedPartyCandidate?: OcrExtractionResult['mergedPartyCandidate'];
  detectedSignatures?: OcrExtractionResult['detectedSignatures'];
  detectedStamps?: OcrExtractionResult['detectedStamps'];
  fieldConfidences: OcrExtractionResult['fieldConfidences'];
  sourceHints: OcrExtractionResult['sourceHints'];
  warnings: string[];
}

export interface StagedOcrExtraction {
  extractionId: string;
  documentId: string;
  dossierId: string | null;
  fileName: string;
  fileHash: string;
  filePath?: string;
  mimeType: string;
  extraction: OcrExtractionResult;
  ocrExtractedJson: StructuredOcrEntityPayload;
  ocrConfidence: number;
  approvalStatus: 'PENDING_REVIEW' | 'VALIDATED_BY_NOTARY' | 'REJECTED';
  requiresHumanConfirmation: true;
  status: 'STAGED_PENDING_REVIEW' | 'CONFIRMED';
  createdAt: string;
  confirmedBy?: string;
  verifiedById?: string;
  confirmedAt?: string;
  ocrVerifiedAt?: string;
  confirmedFields?: Record<string, string>;
  appliedTargets?: {
    dossierId: string;
    applyToDossier: boolean;
    applyToParty: boolean;
    notes?: string;
  };
}

export interface DeedVersionRecord {
  versionId: string;
  versionNumber: number;
  versionLabel: string;
  approvalStatus: DeedApprovalStatus;
  title: string;
  preamble: string;
  clauses: DeedDraftResponse['clauses'];
  renderedContent: string;
  missingItems: DeedDraftResponse['missingItems'];
  notaryReviewChecklist: string[];
  createdBy: string;
  createdAt: string;
  changeNote?: string;
  note?: string;
}

export type DeedApprovalStatus =
  | 'DRAFT'
  | 'PENDING_REVIEW'
  | 'VALIDATED_BY_NOTARY'
  | 'REJECTED';

export interface DeedDraftRecord {
  draftId: string;
  dossierId: string;
  contractType: string;
  language: 'FR' | 'AR' | 'BILINGUAL';
  status: DeedApprovalStatus;
  approvalStatus: DeedApprovalStatus;
  currentVersion: number;
  validationNotes?: string;
  validatorId: string | null;
  approvedBy: string | null;
  validatedAt: string | null;
  approvedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  versions: DeedVersionRecord[];
}

const stagedOcrMap = new Map<string, StagedOcrExtraction>();
const stagedByDocumentId = new Map<string, StagedOcrExtraction>();
const documentFileRegistry = new Map<
  string,
  { relativePath: string; fileName: string; mimeType: string }
>();
const deedDraftsStore = new Map<string, DeedDraftRecord>();

export function registerUploadedDocumentFile(
  documentId: string,
  meta: { relativePath: string; fileName: string; mimeType: string }
) {
  documentFileRegistry.set(documentId, meta);
}

export function getRegisteredDocumentFile(documentId: string) {
  return documentFileRegistry.get(documentId);
}

function computeOcrConfidenceScore(extraction: OcrExtractionResult): number {
  if (typeof extraction.overallConfidencePercent === 'number') {
    return Number((extraction.overallConfidencePercent / 100).toFixed(3));
  }
  if (!extraction.fieldConfidences.length) return 0.75;
  const mapScore = (level: 'High' | 'Medium' | 'Low') =>
    level === 'High' ? 0.95 : level === 'Medium' ? 0.78 : 0.52;
  const total = extraction.fieldConfidences.reduce(
    (sum, fc) => sum + mapScore(fc.confidence),
    0
  );
  return Number((total / extraction.fieldConfidences.length).toFixed(3));
}

export function toStructuredOcrEntityPayload(
  extraction: OcrExtractionResult
): StructuredOcrEntityPayload {
  return {
    fullName: extraction.fullName,
    cinNumber: extraction.cinOrRc,
    titreFoncierNumber: extraction.titreFoncier,
    cadastreJurisdiction: extraction.conservationFonciere,
    propertyLocation: extraction.propertyAddress,
    ...(extraction.addressFromBack ? { addressFromBack: extraction.addressFromBack } : {}),
    ...(extraction.city ? { city: extraction.city } : {}),
    ...(extraction.birthDate ? { birthDate: extraction.birthDate } : {}),
    ...(extraction.parentNames ? { parentNames: extraction.parentNames } : {}),
    dates: {
      documentDate: extraction.documentDate,
      idIssueOrExpiryDate: extraction.idIssueOrExpiryDate,
    },
    amounts: {
      declaredAmountMad: extraction.amountMad,
      propertyAreaSqm: extraction.propertyAreaSqm,
    },
    documentCategory: extraction.documentCategory,
    summary: extraction.summary,
    overallConfidencePercent: extraction.overallConfidencePercent,
    ...(extraction.mergedPartyCandidate
      ? { mergedPartyCandidate: extraction.mergedPartyCandidate }
      : {}),
    ...(extraction.detectedSignatures?.length
      ? { detectedSignatures: extraction.detectedSignatures }
      : {}),
    ...(extraction.detectedStamps?.length
      ? { detectedStamps: extraction.detectedStamps }
      : {}),
    fieldConfidences: extraction.fieldConfidences,
    sourceHints: extraction.sourceHints,
    warnings: extraction.warnings,
  };
}

export function stageOcrExtraction(input: {
  dossierId?: string | null;
  documentId?: string;
  fileName: string;
  fileHash: string;
  filePath?: string;
  mimeType: string;
  extraction: OcrExtractionResult;
}): StagedOcrExtraction {
  const extractionId = `ocr-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const documentId =
    input.documentId?.trim() ||
    `doc-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;

  if (input.filePath) {
    registerUploadedDocumentFile(documentId, {
      relativePath: input.filePath,
      fileName: input.fileName,
      mimeType: input.mimeType,
    });
  }

  const staged: StagedOcrExtraction = {
    extractionId,
    documentId,
    dossierId: input.dossierId || null,
    fileName: input.fileName,
    fileHash: input.fileHash,
    filePath: input.filePath,
    mimeType: input.mimeType,
    extraction: input.extraction,
    ocrExtractedJson: toStructuredOcrEntityPayload(input.extraction),
    ocrConfidence: computeOcrConfidenceScore(input.extraction),
    approvalStatus: 'PENDING_REVIEW',
    requiresHumanConfirmation: true,
    status: 'STAGED_PENDING_REVIEW',
    createdAt: new Date().toISOString(),
  };

  stagedOcrMap.set(extractionId, staged);
  stagedByDocumentId.set(documentId, staged);
  return staged;
}

export function getStagedOcrExtraction(idOrDocumentId: string): StagedOcrExtraction | undefined {
  return stagedOcrMap.get(idOrDocumentId) || stagedByDocumentId.get(idOrDocumentId);
}

export function confirmOcrExtraction(input: {
  extractionId: string;
  dossierId: string;
  correctedFields: Record<string, string>;
  markOfficial: boolean;
  confirmedBy: string;
  applyToDossier?: boolean;
  applyToParty?: boolean;
  notes?: string;
}): StagedOcrExtraction {
  const staged = getStagedOcrExtraction(input.extractionId);
  if (!staged) {
    throw new Error('Staged OCR extraction not found or expired.');
  }

  const now = new Date().toISOString();
  staged.status = 'CONFIRMED';
  staged.approvalStatus = input.markOfficial ? 'VALIDATED_BY_NOTARY' : 'PENDING_REVIEW';
  staged.dossierId = input.dossierId;
  staged.confirmedBy = input.confirmedBy;
  staged.verifiedById = input.confirmedBy;
  staged.confirmedAt = now;
  staged.ocrVerifiedAt = now;
  staged.confirmedFields = { ...input.correctedFields };
  staged.appliedTargets = {
    dossierId: input.dossierId,
    applyToDossier: input.applyToDossier ?? true,
    applyToParty: input.applyToParty ?? true,
    notes: input.notes,
  };
  return staged;
}

export function detectMissingDossierInfo(
  contractType: string,
  dossierContext: Record<string, unknown>
): Array<{ severity: 'critical' | 'warning'; field: string; recommendation: string }> {
  const findings: Array<{
    severity: 'critical' | 'warning';
    field: string;
    recommendation: string;
  }> = [];

  const parties = Array.isArray(dossierContext.parties)
    ? (dossierContext.parties as Array<Record<string, unknown>>)
    : [];

  if (parties.length === 0) {
    findings.push({
      severity: 'critical',
      field: 'Comparution des Parties',
      recommendation: 'Ajouter les parties comparantes (CIN/RC, adresse et état civil) avant lecture.',
    });
  } else {
    const missingCinParties = parties.filter(
      (p) => !String(p.cinOrRc || p.cinNumber || '').trim()
    );
    if (missingCinParties.length > 0) {
      findings.push({
        severity: 'critical',
        field: 'Identifiants CIN / RC manquants',
        recommendation: `Vérifier et saisir la pièce d'identité de ${missingCinParties
          .map((p) => String(p.fullName || p.role || 'partie'))
          .join(', ')}.`,
      });
    }
  }

  const normalizedType = contractType.toLowerCase();
  const propertyTitle = dossierContext.propertyTitle as Record<string, unknown> | undefined;
  const corporateInfo = dossierContext.corporateInfo as Record<string, unknown> | undefined;
  const directTf = String(dossierContext.titreFoncierNumber || '').trim();

  if (normalizedType.includes('sale') || normalizedType.includes('mortgage')) {
    if (!directTf && (!propertyTitle || !String(propertyTitle.titreFoncier || '').trim())) {
      findings.push({
        severity: 'critical',
        field: 'Numéro de Titre Foncier (ANCFCC)',
        recommendation:
          'Joindre le Certificat de Propriété récent et renseigner le numéro de Titre Foncier.',
      });
    }
    if (
      normalizedType.includes('sale') &&
      (!propertyTitle || !Number(propertyTitle.declaredValueMad || 0))
    ) {
      findings.push({
        severity: 'warning',
        field: 'Prix de Cession / Valeur Déclarée',
        recommendation:
          'Confirmer le montant exact du prix de vente et les modalités de règlement (Art. 61 CGI).',
      });
    }
  }

  if (normalizedType.includes('company')) {
    if (!corporateInfo || !String(corporateInfo.certificatNegatif || '').trim()) {
      findings.push({
        severity: 'critical',
        field: 'Certificat Négatif OMPIC',
        recommendation: 'Renseigner la référence du Certificat Négatif OMPIC et la domiciliation.',
      });
    }
  }

  const missingDocs = Array.isArray(dossierContext.missingDocuments)
    ? (dossierContext.missingDocuments as string[])
    : [];
  if (missingDocs.length > 0) {
    findings.push({
      severity: 'warning',
      field: `Pièces obligatoires en attente (${missingDocs.length})`,
      recommendation: missingDocs.slice(0, 3).join(' · '),
    });
  }

  return findings;
}

function renderDeedText(
  title: string,
  preamble: string,
  clauses: DeedDraftResponse['clauses']
): string {
  return [
    title,
    '',
    preamble,
    '',
    ...clauses.flatMap((c) => [
      `## ${c.title}`,
      c.frenchText ? `[FR] ${c.frenchText}` : '',
      c.arabicText ? `[AR] ${c.arabicText}` : '',
      '',
    ]),
  ]
    .filter((line) => line !== undefined)
    .join('\n');
}

export function createDeedDraftRecord(input: {
  dossierId: string;
  contractType: string;
  languageMode: 'Bilingual FR/AR' | 'Français' | 'العربية' | 'FR' | 'AR';
  draft: DeedDraftResponse;
  initialStatus?: 'DRAFT' | 'PENDING_REVIEW';
  createdBy: string;
}): DeedDraftRecord {
  const draftId = `draft-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  const language: DeedDraftRecord['language'] =
    input.languageMode === 'Français' || input.languageMode === 'FR'
      ? 'FR'
      : input.languageMode === 'العربية' || input.languageMode === 'AR'
      ? 'AR'
      : 'BILINGUAL';

  const initialStatus: DeedApprovalStatus = input.initialStatus || 'DRAFT';
  const now = new Date().toISOString();
  const renderedContent = renderDeedText(
    input.draft.title,
    input.draft.preamble,
    input.draft.clauses
  );

  const initialVersion: DeedVersionRecord = {
    versionId: `ver-${Date.now()}-1`,
    versionNumber: 1,
    versionLabel: 'v1.0',
    approvalStatus: initialStatus,
    title: input.draft.title,
    preamble: input.draft.preamble,
    clauses: input.draft.clauses,
    renderedContent,
    missingItems: input.draft.missingItems,
    notaryReviewChecklist: input.draft.notaryReviewChecklist,
    createdBy: input.createdBy,
    createdAt: now,
    changeNote: 'Initial AI-assisted draft (requires Notary validation)',
    note: 'Initial AI-assisted draft (requires Notary validation)',
  };

  const record: DeedDraftRecord = {
    draftId,
    dossierId: input.dossierId,
    contractType: input.contractType,
    language,
    status: initialStatus,
    approvalStatus: initialStatus,
    currentVersion: 1,
    validatorId: null,
    approvedBy: null,
    validatedAt: null,
    approvedAt: null,
    createdBy: input.createdBy,
    createdAt: now,
    updatedAt: now,
    versions: [initialVersion],
  };

  deedDraftsStore.set(draftId, record);
  return record;
}

export function listDossierDeedDrafts(dossierId: string): DeedDraftRecord[] {
  return Array.from(deedDraftsStore.values())
    .filter((d) => d.dossierId === dossierId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getDeedDraftRecord(draftId: string): DeedDraftRecord | undefined {
  return deedDraftsStore.get(draftId);
}

export function addDeedVersionRecord(input: {
  draftId: string;
  title?: string;
  preamble?: string;
  clauses?: DeedDraftResponse['clauses'];
  renderedContent?: string;
  missingItems?: DeedDraftResponse['missingItems'];
  notaryReviewChecklist?: string[];
  approvalStatus?: 'DRAFT' | 'PENDING_REVIEW';
  createdBy: string;
  note?: string;
}): DeedDraftRecord {
  const record = deedDraftsStore.get(input.draftId);
  if (!record) {
    throw new Error('Deed draft not found.');
  }
  if (record.status === 'VALIDATED_BY_NOTARY') {
    throw new Error('Validated deed drafts are locked. Create a new revision draft to modify.');
  }

  const nextNum = record.versions.length + 1;
  const now = new Date().toISOString();
  const latest = record.versions[0];
  const resolvedTitle = input.title || latest?.title || `${record.contractType} — Revision`;
  const resolvedPreamble = input.preamble ?? latest?.preamble ?? '';
  const resolvedClauses =
    input.clauses && input.clauses.length > 0 ? input.clauses : latest?.clauses || [];
  const renderedContent =
    input.renderedContent ||
    renderDeedText(resolvedTitle, resolvedPreamble, resolvedClauses);

  const nextStatus: DeedApprovalStatus = input.approvalStatus || record.approvalStatus;

  const version: DeedVersionRecord = {
    versionId: `ver-${Date.now()}-${nextNum}`,
    versionNumber: nextNum,
    versionLabel: `v1.${nextNum - 1}`,
    approvalStatus: nextStatus,
    title: resolvedTitle,
    preamble: resolvedPreamble,
    clauses: resolvedClauses,
    renderedContent,
    missingItems: input.missingItems || latest?.missingItems || [],
    notaryReviewChecklist:
      input.notaryReviewChecklist || latest?.notaryReviewChecklist || [],
    createdBy: input.createdBy,
    createdAt: now,
    changeNote: input.note,
    note: input.note,
  };

  record.versions.unshift(version);
  record.currentVersion = nextNum;
  record.status = nextStatus;
  record.approvalStatus = nextStatus;
  record.updatedAt = now;
  return record;
}

export function normalizeDeedApprovalStatus(raw: string): DeedApprovalStatus | null {
  switch (raw) {
    case 'DRAFT':
      return 'DRAFT';
    case 'PENDING_REVIEW':
    case 'UNDER_REVIEW':
      return 'PENDING_REVIEW';
    case 'VALIDATED_BY_NOTARY':
    case 'APPROVED_BY_NOTARY':
      return 'VALIDATED_BY_NOTARY';
    case 'REJECTED':
      return 'REJECTED';
    default:
      return null;
  }
}

export function updateDeedDraftStatus(input: {
  draftId: string;
  status: DeedApprovalStatus;
  actorUid: string;
  validationNotes?: string;
}): DeedDraftRecord {
  const record = deedDraftsStore.get(input.draftId);
  if (!record) {
    throw new Error('Deed draft not found.');
  }

  const now = new Date().toISOString();
  record.status = input.status;
  record.approvalStatus = input.status;
  record.updatedAt = now;
  if (input.validationNotes) {
    record.validationNotes = input.validationNotes;
  }
  if (input.status === 'VALIDATED_BY_NOTARY') {
    record.validatorId = input.actorUid;
    record.approvedBy = input.actorUid;
    record.validatedAt = now;
    record.approvedAt = now;
  }
  return record;
}
