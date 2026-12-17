import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from './firestoreErrors';
import {
  ChecklistDocument,
  ContractType,
  DeedDraftVersion,
  DocumentStatus,
  Dossier,
  DossierStage,
  FinancialEntry,
  OfficeOperatingEntry,
  Party,
  PaymentMethod,
  RegulatoryTracker,
} from '../types/notary';
import {
  getChecklistTemplate,
  getWorkflowTemplate,
  RegulatoryChecklistItem,
} from '../data/mockDossiers';

export function mapUiContractToBackend(contractType: ContractType): string {
  switch (contractType) {
    case 'Real Estate Sale':
      return 'REAL_ESTATE_SALE';
    case 'Mortgage':
      return 'MORTGAGE';
    case 'Power of Attorney':
      return 'POWER_OF_ATTORNEY';
    case 'Company Formation':
      return 'COMPANY_FORMATION';
  }
}

export function mapBackendContractToUi(contractType: string): ContractType {
  switch (contractType) {
    case 'MORTGAGE':
      return 'Mortgage';
    case 'POWER_OF_ATTORNEY':
      return 'Power of Attorney';
    case 'COMPANY_FORMATION':
      return 'Company Formation';
    default:
      return 'Real Estate Sale';
  }
}

export function mapUiStageToBackend(stage: DossierStage, isArchived?: boolean): string {
  if (isArchived) return 'ARCHIVED';
  switch (stage) {
    case 'Missing Docs':
      return 'MISSING_DOCS';
    case 'Drafting':
      return 'DRAFTING';
    case 'Ready to Sign':
      return 'READY_TO_SIGN';
    case 'Registration / ANCFCC':
      return 'REGISTRATION';
    case 'Completed':
      return 'COMPLETED';
  }
}

export function mapBackendStageToUi(
  status: string,
  preArchiveStage?: string
): DossierStage {
  const target = status === 'ARCHIVED' && preArchiveStage ? preArchiveStage : status;
  switch (target) {
    case 'DRAFTING':
    case 'Drafting':
      return 'Drafting';
    case 'READY_TO_SIGN':
    case 'Ready to Sign':
      return 'Ready to Sign';
    case 'REGISTRATION':
    case 'Registration / ANCFCC':
      return 'Registration / ANCFCC';
    case 'COMPLETED':
    case 'Completed':
      return 'Completed';
    default:
      return 'Missing Docs';
  }
}

function mapPartyRoleToBackend(role: Party['role']): string {
  switch (role) {
    case 'Seller':
      return 'SELLER';
    case 'Buyer':
      return 'BUYER';
    case 'Borrower':
      return 'BORROWER';
    case 'Lender Bank':
      return 'LENDER_BANK';
    case 'Principal':
      return 'PRINCIPAL';
    case 'Agent':
      return 'AGENT';
    case 'Managing Partner':
      return 'MANAGING_PARTNER';
    case 'Shareholder':
      return 'SHAREHOLDER';
  }
}

function mapBackendPartyRoleToUi(role: string): Party['role'] {
  switch (role) {
    case 'SELLER':
      return 'Seller';
    case 'BUYER':
      return 'Buyer';
    case 'BORROWER':
      return 'Borrower';
    case 'LENDER_BANK':
      return 'Lender Bank';
    case 'PRINCIPAL':
      return 'Principal';
    case 'AGENT':
      return 'Agent';
    case 'MANAGING_PARTNER':
      return 'Managing Partner';
    case 'SHAREHOLDER':
      return 'Shareholder';
    default:
      return 'Buyer';
  }
}

function mapDocStatusToBackend(status: DocumentStatus): string {
  switch (status) {
    case 'Verified':
      return 'VERIFIED';
    case 'Received':
      return 'UPLOADED';
    case 'Expiring Soon':
      return 'EXPIRING_SOON';
    case 'Missing':
      return 'PENDING';
  }
}

function mapBackendDocStatusToUi(status: string): DocumentStatus {
  switch (status) {
    case 'VERIFIED':
      return 'Verified';
    case 'UPLOADED':
      return 'Received';
    case 'EXPIRING_SOON':
      return 'Expiring Soon';
    default:
      return 'Missing';
  }
}

function mapPaymentMethodToBackend(method?: PaymentMethod): string {
  switch (method) {
    case 'Chèque Certifié':
      return 'CHEQUE_CERTIFIE';
    case 'Espèces':
      return 'ESPECES';
    case 'Prélèvement':
      return 'PRELEVEMENT';
    default:
      return 'VIREMENT_BANCAIRE';
  }
}

function mapBackendPaymentMethodToUi(method?: string): PaymentMethod {
  switch (method) {
    case 'CHEQUE_CERTIFIE':
      return 'Chèque Certifié';
    case 'ESPECES':
      return 'Espèces';
    case 'PRELEVEMENT':
      return 'Prélèvement';
    default:
      return 'Virement Bancaire';
  }
}

function toIsoDate(val: unknown): string {
  if (typeof val === 'string') return val.slice(0, 10);
  if (val && typeof (val as { toDate?: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString().slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

function toSafeJson(val: unknown, maxLen: number): string | undefined {
  if (!val) return undefined;
  const raw = JSON.stringify(val);
  return raw.length <= maxLen ? raw : raw.slice(0, maxLen);
}

export async function syncDossierRoot(
  uid: string,
  dossier: Dossier,
  isCreate = false
): Promise<void> {
  const docRef = doc(db, 'dossiers', dossier.id);
  const existing = isCreate ? null : await getDoc(docRef).catch(() => null);
  const payload: Record<string, unknown> = {
    referenceCode: dossier.id.toUpperCase().replace(/[^A-Z0-9-]/g, '-'),
    title: dossier.title.slice(0, 200),
    contractType: mapUiContractToBackend(dossier.contractType),
    titreFoncierNumber: (dossier.propertyTitle?.titreFoncier || '').slice(0, 64),
    propertyLocation: (dossier.propertyTitle?.address || '').slice(0, 250),
    conservationFonciere: (dossier.propertyTitle?.conservation || '').slice(0, 120),
    surfaceSqm: Number(dossier.propertyTitle?.surfaceSqm || 0),
    declaredValueMad: Number(
      dossier.propertyTitle?.declaredValueMad || dossier.corporateInfo?.capitalMad || 0
    ),
    status: mapUiStageToBackend(dossier.stage, dossier.isArchived),
    isArchived: Boolean(dossier.isArchived),
    ...(dossier.preArchiveStage ? { preArchiveStage: dossier.preArchiveStage } : {}),
    assignedClercId: uid,
    assignedClercName: (dossier.assignedClerc || 'Maître الموثق').slice(0, 120),
    ownerUid: existing?.exists() ? existing.data().ownerUid || uid : uid,
    clientTrackingToken: dossier.clientToken,
    ...(dossier.corporateInfo
      ? { corporateInfoJson: toSafeJson(dossier.corporateInfo, 2000) }
      : {}),
    ...(dossier.regulatory ? { regulatoryJson: toSafeJson(dossier.regulatory, 4000) } : {}),
    ...(dossier.nextAppointment
      ? { nextAppointmentJson: toSafeJson(dossier.nextAppointment, 1000) }
      : {}),
    deletedAt: dossier.isArchived ? new Date().toISOString() : null,
    createdAt: existing?.exists() ? existing.data().createdAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  await setDoc(docRef, payload).catch((err) => {
    handleFirestoreError(
      err,
      existing?.exists() ? OperationType.UPDATE : OperationType.CREATE,
      `dossiers/${dossier.id}`
    );
  });
}

export async function syncPartyDoc(
  uid: string,
  dossierId: string,
  party: Party
): Promise<void> {
  const safeId = party.id.replace(/[^a-zA-Z0-9_-]/g, '_');
  const ref = doc(db, 'dossiers', dossierId, 'parties', safeId);
  const existing = await getDoc(ref).catch(() => null);
  const masked =
    party.cinOrRc.length > 4
      ? `${party.cinOrRc.slice(0, 2)}****${party.cinOrRc.slice(-2)}`
      : '****';
  await setDoc(ref, {
    dossierId,
    clientId: safeId,
    partyRole: mapPartyRoleToBackend(party.role),
    fullName: party.fullName.slice(0, 160),
    cinMasked: masked,
    cinOrRc: party.cinOrRc.slice(0, 64),
    ...(party.iceNumber ? { iceNumber: party.iceNumber.slice(0, 64) } : {}),
    phone: (party.phone || '').slice(0, 40),
    email: (party.email || '').slice(0, 180),
    city: (party.city || '').slice(0, 120),
    ownerUid: existing?.exists() ? existing.data().ownerUid || uid : uid,
    createdAt: existing?.exists() ? existing.data().createdAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  }).catch((err) => {
    handleFirestoreError(
      err,
      existing?.exists() ? OperationType.UPDATE : OperationType.CREATE,
      `dossiers/${dossierId}/parties/${safeId}`
    );
  });
}

export async function deletePartyDoc(dossierId: string, partyId: string): Promise<void> {
  const safeId = partyId.replace(/[^a-zA-Z0-9_-]/g, '_');
  await deleteDoc(doc(db, 'dossiers', dossierId, 'parties', safeId)).catch((err) => {
    handleFirestoreError(err, OperationType.DELETE, `dossiers/${dossierId}/parties/${safeId}`);
  });
}

export async function syncChecklistDoc(
  uid: string,
  dossierId: string,
  item: ChecklistDocument
): Promise<void> {
  const safeId = item.id.replace(/[^a-zA-Z0-9_-]/g, '_');
  const ref = doc(db, 'dossiers', dossierId, 'documents', safeId);
  const existing = await getDoc(ref).catch(() => null);
  await setDoc(ref, {
    dossierId,
    documentName: item.title.slice(0, 200),
    category: item.category.slice(0, 80),
    requiredFrom: item.requiredFrom === 'Client' ? 'CLIENT' : 'OFFICE',
    isMandatory: true,
    status: mapDocStatusToBackend(item.status),
    sourceType: item.sourceType || 'MANUAL',
    ...(item.fileName ? { fileName: item.fileName.slice(0, 200) } : {}),
    ...(item.uploadedAt ? { uploadedAt: item.uploadedAt.slice(0, 40) } : {}),
    ...(item.expiresAt ? { expiryDate: item.expiresAt.slice(0, 40) } : {}),
    ...(item.signedUrl ? { signedUrl: item.signedUrl.slice(0, 600) } : {}),
    ...(item.originalSignedUrl
      ? { originalFilePath: item.originalSignedUrl.slice(0, 300) }
      : {}),
    ...(item.mimeType ? { mimeType: item.mimeType.slice(0, 80) } : {}),
    ...(item.notes ? { notes: item.notes.slice(0, 1000) } : {}),
    ...(item.extractedAssets && item.extractedAssets.length > 0
      ? {
          extractedAssetsJson: toSafeJson(
            item.extractedAssets.map(({ croppedDataUrl: _c, ...rest }) => {
              void _c;
              return rest;
            }),
            8000
          ),
        }
      : {}),
    ownerUid: existing?.exists() ? existing.data().ownerUid || uid : uid,
    createdAt: existing?.exists() ? existing.data().createdAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  }).catch((err) => {
    handleFirestoreError(
      err,
      existing?.exists() ? OperationType.UPDATE : OperationType.CREATE,
      `dossiers/${dossierId}/documents/${safeId}`
    );
  });
}

export async function deleteChecklistDoc(dossierId: string, docId: string): Promise<void> {
  const safeId = docId.replace(/[^a-zA-Z0-9_-]/g, '_');
  await deleteDoc(doc(db, 'dossiers', dossierId, 'documents', safeId)).catch((err) => {
    handleFirestoreError(err, OperationType.DELETE, `dossiers/${dossierId}/documents/${safeId}`);
  });
}

export async function syncTimelineEventDoc(
  uid: string,
  dossierId: string,
  eventId: string,
  actionTitle: string,
  description: string,
  visibleToClient: boolean
): Promise<void> {
  const safeId = eventId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const ref = doc(db, 'dossiers', dossierId, 'timeline', safeId);
  await setDoc(ref, {
    dossierId,
    actionTitle: actionTitle.slice(0, 160),
    description: description.slice(0, 1000),
    visibleToClient,
    createdBy: uid,
    createdAt: serverTimestamp(),
  }).catch((err) => {
    handleFirestoreError(err, OperationType.CREATE, `dossiers/${dossierId}/timeline/${safeId}`);
  });
}

export async function syncDossierFinancialEntry(
  uid: string,
  dossierId: string,
  entry: FinancialEntry
): Promise<void> {
  const safeId = entry.id.replace(/[^a-zA-Z0-9_-]/g, '_');
  const ref = doc(db, 'dossiers', dossierId, 'financial_entries', safeId);
  const existing = await getDoc(ref).catch(() => null);
  const accountScope =
    entry.category === 'Notary Fees (Honoraires)'
      ? 'OFFICE_HONORAIRES'
      : entry.category === 'Client Deposit'
      ? 'CLIENT_FUNDS_PROVISION'
      : 'DISBURSEMENT_TAX_REGISTRY';
  const entryType = entry.reversalOfEntryId
    ? 'REVERSAL'
    : entry.category === 'Client Deposit'
    ? 'DEPOSIT'
    : entry.category === 'Notary Fees (Honoraires)'
    ? 'NOTARY_FEE'
    : entry.category === 'Land Registry (ANCFCC)'
    ? 'LAND_REGISTRY_FEE'
    : 'REGISTRATION_TAX';

  await setDoc(ref, {
    dossierId,
    accountScope,
    entryType,
    direction: entry.type === 'credit' ? 'CREDIT' : 'DEBIT',
    label: entry.label.slice(0, 240),
    amount: Number(entry.amountMad || 0),
    paymentMethod: mapPaymentMethodToBackend(entry.paymentMethod),
    referenceNumber: (entry.reference || '').slice(0, 80),
    entryDate: (entry.date || new Date().toISOString().slice(0, 10)).slice(0, 40),
    isReconciled: entry.status === 'Settled',
    ...(entry.reversalOfEntryId
      ? { reversesEntryId: entry.reversalOfEntryId.replace(/[^a-zA-Z0-9_-]/g, '_') }
      : {}),
    status:
      entry.status === 'Reversed' || entry.isReversed
        ? 'REVERSED'
        : entry.status === 'Settled'
        ? 'PAID'
        : 'PENDING',
    ...(entry.correctionReason
      ? { referenceNoteMasked: entry.correctionReason.slice(0, 120) }
      : {}),
    createdBy: existing?.exists() ? existing.data().createdBy || uid : uid,
    createdAt: existing?.exists() ? existing.data().createdAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  }).catch((err) => {
    handleFirestoreError(
      err,
      existing?.exists() ? OperationType.UPDATE : OperationType.CREATE,
      `dossiers/${dossierId}/financial_entries/${safeId}`
    );
  });
}

export async function syncOperatingAccountingEntry(
  uid: string,
  entry: OfficeOperatingEntry
): Promise<void> {
  const safeId = entry.id.replace(/[^a-zA-Z0-9_-]/g, '_');
  const ref = doc(db, 'accounting_entries', safeId);
  const existing = await getDoc(ref).catch(() => null);
  await setDoc(ref, {
    ...(entry.dossierId ? { dossierId: entry.dossierId } : {}),
    accountScope: entry.type === 'revenue' ? 'OFFICE_HONORAIRES' : 'OFFICE_EXPENSE',
    entryType: entry.reversalOfEntryId
      ? 'REVERSAL'
      : entry.type === 'revenue'
      ? 'NOTARY_FEE'
      : 'EXPENSE',
    direction: entry.type === 'revenue' ? 'CREDIT' : 'DEBIT',
    label: entry.label.slice(0, 240),
    amount: Number(entry.amountMad || 0),
    tvaAmount: Number(entry.tvaAmountMad || 0),
    paymentMethod: mapPaymentMethodToBackend(entry.paymentMethod),
    referenceNumber: (entry.invoiceRef || '').slice(0, 80),
    entryDate: (entry.date || new Date().toISOString().slice(0, 10)).slice(0, 40),
    isReconciled: entry.status === 'Settled',
    ...(entry.reversalOfEntryId
      ? { reversesEntryId: entry.reversalOfEntryId.replace(/[^a-zA-Z0-9_-]/g, '_') }
      : {}),
    status:
      entry.status === 'Reversed' || entry.isReversed
        ? 'REVERSED'
        : entry.status === 'Settled'
        ? 'PAID'
        : 'PENDING',
    ...(entry.correctionReason || entry.taxNote
      ? { referenceNoteMasked: (entry.correctionReason || entry.taxNote || '').slice(0, 120) }
      : {}),
    createdBy: existing?.exists() ? existing.data().createdBy || uid : uid,
    createdAt: existing?.exists() ? existing.data().createdAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  }).catch((err) => {
    handleFirestoreError(
      err,
      existing?.exists() ? OperationType.UPDATE : OperationType.CREATE,
      `accounting_entries/${safeId}`
    );
  });
}

export async function syncComplianceItemDoc(
  uid: string,
  item: RegulatoryChecklistItem
): Promise<void> {
  const safeId = item.id.replace(/[^a-zA-Z0-9_-]/g, '_');
  const ref = doc(db, 'compliance_items', safeId);
  const existing = await getDoc(ref).catch(() => null);
  await setDoc(ref, {
    authority: item.authority.slice(0, 120),
    referenceCode: item.referenceCode.slice(0, 80),
    title: item.title.slice(0, 200),
    requirement: item.requirement.slice(0, 600),
    status: item.status === 'Compliant' ? 'COMPLIANT' : 'ACTION_REQUIRED',
    alertFlag: item.status !== 'Compliant',
    verifiedBy: uid,
    createdAt: existing?.exists() ? existing.data().createdAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  }).catch((err) => {
    handleFirestoreError(
      err,
      existing?.exists() ? OperationType.UPDATE : OperationType.CREATE,
      `compliance_items/${safeId}`
    );
  });
}

export async function syncDeedDraftVersionDoc(
  uid: string,
  draft: DeedDraftVersion
): Promise<void> {
  const safeId = draft.versionId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const ref = doc(db, 'dossiers', draft.dossierId, 'deed_drafts', safeId);
  const existing = await getDoc(ref).catch(() => null);
  await setDoc(ref, {
    dossierId: draft.dossierId,
    contractType: mapUiContractToBackend(draft.contractType),
    language:
      draft.languageMode === 'Français'
        ? 'FR'
        : draft.languageMode === 'العربية'
        ? 'AR'
        : 'BILINGUAL',
    title: draft.title.slice(0, 240),
    structuredClausesJson: toSafeJson(draft.clauses, 20000),
    renderedContent: (draft.preamble || '').slice(0, 30000),
    validationWarningsJson: toSafeJson(draft.missingItems, 6000),
    ...(draft.signatures && draft.signatures.length > 0
      ? { signaturesJson: toSafeJson(draft.signatures, 16000) }
      : {}),
    ...(draft.stamps && draft.stamps.length > 0
      ? { stampsJson: toSafeJson(draft.stamps, 8000) }
      : {}),
    status:
      draft.validationStatus === 'NOTARY_VALIDATED'
        ? 'APPROVED_BY_NOTARY'
        : 'UNDER_REVIEW',
    currentVersion: 1,
    ...(draft.validationStatus === 'NOTARY_VALIDATED' ? { approvedBy: uid } : {}),
    createdBy: existing?.exists() ? existing.data().createdBy || uid : uid,
    createdAt: existing?.exists() ? existing.data().createdAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  }).catch((err) => {
    handleFirestoreError(
      err,
      existing?.exists() ? OperationType.UPDATE : OperationType.CREATE,
      `dossiers/${draft.dossierId}/deed_drafts/${safeId}`
    );
  });
}

export async function hydrateWorkspaceFromFirestore(
  initialDossiers: Dossier[],
  initialOperating: OfficeOperatingEntry[],
  initialCompliance: RegulatoryChecklistItem[]
): Promise<{
  dossiers: Dossier[];
  operatingEntries: OfficeOperatingEntry[];
  complianceItems: RegulatoryChecklistItem[];
  draftVersions: DeedDraftVersion[];
}> {
  const initialMap = new Map(initialDossiers.map((d) => [d.id, d]));

  const dossierSnap = await getDocs(query(collection(db, 'dossiers'), limit(50))).catch(
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'dossiers');
      return null;
    }
  );

  const hydratedDossiers = new Map<string, Dossier>(initialMap);
  const hydratedDrafts: DeedDraftVersion[] = [];

  if (dossierSnap && dossierSnap.docs.length > 0) {
    await Promise.all(
      dossierSnap.docs.map(async (dSnap) => {
        const raw = dSnap.data();
        const dossierId = dSnap.id;
        const base = initialMap.get(dossierId);
        const contractType = mapBackendContractToUi(String(raw.contractType || ''));
        const isArchived = Boolean(raw.isArchived) || raw.status === 'ARCHIVED';
        const stage = mapBackendStageToUi(
          String(raw.status || 'MISSING_DOCS'),
          typeof raw.preArchiveStage === 'string' ? raw.preArchiveStage : undefined
        );

        let corporateInfo = base?.corporateInfo;
        if (typeof raw.corporateInfoJson === 'string') {
          try {
            corporateInfo = JSON.parse(raw.corporateInfoJson);
          } catch {
            // ignore
          }
        }
        let regulatory: RegulatoryTracker | undefined = base?.regulatory;
        if (typeof raw.regulatoryJson === 'string') {
          try {
            regulatory = JSON.parse(raw.regulatoryJson);
          } catch {
            // ignore
          }
        }
        let nextAppointment = base?.nextAppointment;
        if (typeof raw.nextAppointmentJson === 'string') {
          try {
            nextAppointment = JSON.parse(raw.nextAppointmentJson);
          } catch {
            // ignore
          }
        }

        const [partiesSnap, docsSnap, finSnap, draftsSnap] = await Promise.all([
          getDocs(query(collection(db, 'dossiers', dossierId, 'parties'), limit(30))).catch(
            () => null
          ),
          getDocs(query(collection(db, 'dossiers', dossierId, 'documents'), limit(50))).catch(
            () => null
          ),
          getDocs(
            query(collection(db, 'dossiers', dossierId, 'financial_entries'), limit(60))
          ).catch(() => null),
          getDocs(
            query(collection(db, 'dossiers', dossierId, 'deed_drafts'), limit(20))
          ).catch(() => null),
        ]);

        const parties: Party[] =
          partiesSnap && !partiesSnap.empty
            ? partiesSnap.docs.map((p) => {
                const pd = p.data();
                return {
                  id: p.id,
                  role: mapBackendPartyRoleToUi(String(pd.partyRole || '')),
                  fullName: String(pd.fullName || ''),
                  cinOrRc: String(pd.cinOrRc || pd.cinMasked || ''),
                  iceNumber: typeof pd.iceNumber === 'string' ? pd.iceNumber : undefined,
                  phone: String(pd.phone || '+212 6'),
                  email: String(pd.email || ''),
                  city: String(pd.city || ''),
                };
              })
            : base?.parties || [];

        const checklist: ChecklistDocument[] =
          docsSnap && !docsSnap.empty
            ? docsSnap.docs.map((c) => {
                const cd = c.data();
                return {
                  id: c.id,
                  title: String(cd.documentName || c.id),
                  category: (cd.category as ChecklistDocument['category']) || 'Identity',
                  requiredFrom:
                    cd.requiredFrom === 'OFFICE' ? 'Office / Administration' : 'Client',
                  status: mapBackendDocStatusToUi(String(cd.status || 'PENDING')),
                  fileName: typeof cd.fileName === 'string' ? cd.fileName : undefined,
                  uploadedAt: typeof cd.uploadedAt === 'string' ? cd.uploadedAt : undefined,
                  expiresAt: typeof cd.expiryDate === 'string' ? cd.expiryDate : undefined,
                  notes: typeof cd.notes === 'string' ? cd.notes : undefined,
                  sourceType:
                    cd.sourceType === 'OFFICIAL_VERIFIED' || cd.sourceType === 'AI_EXTRACTED'
                      ? cd.sourceType
                      : undefined,
                  signedUrl: typeof cd.signedUrl === 'string' ? cd.signedUrl : undefined,
                  mimeType: typeof cd.mimeType === 'string' ? cd.mimeType : undefined,
                };
              })
            : base?.checklist || getChecklistTemplate(contractType);

        const ledger: FinancialEntry[] =
          finSnap && !finSnap.empty
            ? finSnap.docs.map((f) => {
                const fd = f.data();
                return {
                  id: f.id,
                  date: String(fd.entryDate || toIsoDate(fd.createdAt)),
                  label: String(fd.label || ''),
                  category:
                    fd.accountScope === 'OFFICE_HONORAIRES'
                      ? 'Notary Fees (Honoraires)'
                      : fd.accountScope === 'CLIENT_FUNDS_PROVISION'
                      ? 'Client Deposit'
                      : 'Registration Duty (DGI)',
                  type: fd.direction === 'CREDIT' ? 'credit' : 'debit',
                  amountMad: Number(fd.amount || 0),
                  reference: String(fd.referenceNumber || ''),
                  status:
                    fd.status === 'REVERSED'
                      ? 'Reversed'
                      : fd.status === 'PAID'
                      ? 'Settled'
                      : 'Pending',
                  isReversed: fd.status === 'REVERSED',
                  reversalOfEntryId:
                    typeof fd.reversesEntryId === 'string' ? fd.reversesEntryId : undefined,
                  correctionReason:
                    typeof fd.referenceNoteMasked === 'string'
                      ? fd.referenceNoteMasked
                      : undefined,
                  paymentMethod: mapBackendPaymentMethodToUi(
                    typeof fd.paymentMethod === 'string' ? fd.paymentMethod : undefined
                  ),
                };
              })
            : base?.ledger || [];

        if (draftsSnap && !draftsSnap.empty) {
          draftsSnap.docs.forEach((dr) => {
            const drd = dr.data();
            let parsedClauses = [];
            let parsedMissing = [];
            let parsedSignatures = undefined;
            let parsedStamps = undefined;
            try {
              if (typeof drd.structuredClausesJson === 'string') {
                parsedClauses = JSON.parse(drd.structuredClausesJson);
              }
              if (typeof drd.validationWarningsJson === 'string') {
                parsedMissing = JSON.parse(drd.validationWarningsJson);
              }
              if (typeof drd.signaturesJson === 'string') {
                parsedSignatures = JSON.parse(drd.signaturesJson);
              }
              if (typeof drd.stampsJson === 'string') {
                parsedStamps = JSON.parse(drd.stampsJson);
              }
            } catch {
              // ignore malformed JSON
            }
            hydratedDrafts.push({
              versionId: dr.id,
              versionLabel: `v1.${hydratedDrafts.length}`,
              dossierId,
              contractType: mapBackendContractToUi(String(drd.contractType || '')),
              languageMode:
                drd.language === 'FR'
                  ? 'Français'
                  : drd.language === 'AR'
                  ? 'العربية'
                  : 'Bilingual FR/AR',
              title: String(drd.title || ''),
              preamble: String(drd.renderedContent || ''),
              clauses: parsedClauses,
              missingItems: parsedMissing,
              notaryReviewChecklist: [],
              createdAt: toIsoDate(drd.createdAt),
              validationStatus:
                drd.status === 'APPROVED_BY_NOTARY'
                  ? 'NOTARY_VALIDATED'
                  : 'AI_DRAFT_PENDING_REVIEW',
              ...(parsedSignatures ? { signatures: parsedSignatures } : {}),
              ...(parsedStamps ? { stamps: parsedStamps } : {}),
            });
          });
        }

        const propertyTitle =
          raw.titreFoncierNumber || base?.propertyTitle
            ? {
                titreFoncier: String(
                  raw.titreFoncierNumber || base?.propertyTitle?.titreFoncier || ''
                ),
                conservation: String(
                  raw.conservationFonciere || base?.propertyTitle?.conservation || ''
                ),
                address: String(raw.propertyLocation || base?.propertyTitle?.address || ''),
                surfaceSqm: Number(raw.surfaceSqm ?? base?.propertyTitle?.surfaceSqm ?? 0),
                declaredValueMad: Number(
                  raw.declaredValueMad ?? base?.propertyTitle?.declaredValueMad ?? 0
                ),
              }
            : undefined;

        hydratedDossiers.set(dossierId, {
          id: dossierId,
          title: String(raw.title || base?.title || dossierId),
          contractType,
          stage,
          isArchived,
          preArchiveStage:
            typeof raw.preArchiveStage === 'string'
              ? (raw.preArchiveStage as DossierStage)
              : base?.preArchiveStage,
          assignedClerc: String(
            raw.assignedClercName || base?.assignedClerc || 'Salma Idrissi'
          ),
          createdAt: base?.createdAt || toIsoDate(raw.createdAt),
          updatedAt: toIsoDate(raw.updatedAt),
          clientToken: String(
            raw.clientTrackingToken || base?.clientToken || `TRK-${dossierId}`
          ),
          propertyTitle,
          corporateInfo,
          regulatory,
          parties,
          checklist,
          workflow: base?.workflow || getWorkflowTemplate(),
          internalNotes: base?.internalNotes || [],
          ledger,
          nextAppointment,
        });
      })
    );
  }

  // Hydrate operating entries
  const opSnap = await getDocs(query(collection(db, 'accounting_entries'), limit(100))).catch(
    () => null
  );
  const opMap = new Map(initialOperating.map((o) => [o.id, o]));
  if (opSnap && !opSnap.empty) {
    opSnap.docs.forEach((o) => {
      const od = o.data();
      opMap.set(o.id, {
        id: o.id,
        date: String(od.entryDate || toIsoDate(od.createdAt)),
        dossierId: typeof od.dossierId === 'string' ? od.dossierId : undefined,
        label: String(od.label || ''),
        category:
          od.accountScope === 'OFFICE_HONORAIRES'
            ? 'Honoraires Notariaux'
            : 'Loyer & Charges Étude',
        type: od.direction === 'CREDIT' ? 'revenue' : 'expense',
        amountMad: Number(od.amount || 0),
        tvaAmountMad: Number(od.tvaAmount || 0),
        paymentMethod: mapBackendPaymentMethodToUi(
          typeof od.paymentMethod === 'string' ? od.paymentMethod : undefined
        ),
        invoiceRef: String(od.referenceNumber || ''),
        status:
          od.status === 'REVERSED'
            ? 'Reversed'
            : od.status === 'PAID'
            ? 'Settled'
            : 'Pending',
        isReversed: od.status === 'REVERSED',
        reversalOfEntryId:
          typeof od.reversesEntryId === 'string' ? od.reversesEntryId : undefined,
        correctionReason:
          typeof od.referenceNoteMasked === 'string' ? od.referenceNoteMasked : undefined,
      });
    });
  }

  // Hydrate compliance checklist items
  const compSnap = await getDocs(query(collection(db, 'compliance_items'), limit(50))).catch(
    () => null
  );
  const compMap = new Map(initialCompliance.map((c) => [c.id, c]));
  if (compSnap && !compSnap.empty) {
    compSnap.docs.forEach((c) => {
      const cd = c.data();
      const rawAuth = String(cd.authority || '');
      const validAuth: 'Ministère de la Justice' | 'DGI (Impôts)' | 'ANCFCC' | 'CNDP / LBC-FT' =
        rawAuth === 'Ministère de la Justice' ||
        rawAuth === 'DGI (Impôts)' ||
        rawAuth === 'ANCFCC' ||
        rawAuth === 'CNDP / LBC-FT'
          ? rawAuth
          : 'Ministère de la Justice';
      compMap.set(c.id, {
        id: c.id,
        authority: validAuth,
        referenceCode: String(cd.referenceCode || ''),
        title: String(cd.title || ''),
        requirement: String(cd.requirement || ''),
        status: cd.status === 'COMPLIANT' ? 'Compliant' : 'Action Required',
        verifiedBy: typeof cd.verifiedBy === 'string' ? cd.verifiedBy : 'Notaire',
      });
    });
  }

  return {
    dossiers: Array.from(hydratedDossiers.values()),
    operatingEntries: Array.from(opMap.values()),
    complianceItems: Array.from(compMap.values()),
    draftVersions: hydratedDrafts,
  };
}
