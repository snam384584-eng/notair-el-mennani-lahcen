export type ContractType =
  | 'Real Estate Sale'
  | 'Mortgage'
  | 'Power of Attorney'
  | 'Company Formation';

export type DossierStage =
  | 'Missing Docs'
  | 'Drafting'
  | 'Ready to Sign'
  | 'Registration / ANCFCC'
  | 'Completed';

export type UserRole = 'Notaire' | 'Clerc' | 'Accountant';

export type DocumentStatus = 'Verified' | 'Received' | 'Expiring Soon' | 'Missing';

export type PaymentMethod =
  | 'Virement Bancaire'
  | 'Chèque Certifié'
  | 'Espèces'
  | 'Prélèvement'
  | 'Carte / En ligne';

export type InstitutionalWindowTab = 'ancfcc' | 'dgi' | 'tgr' | 'justice';

export interface Party {
  id: string;
  role:
    | 'Seller'
    | 'Buyer'
    | 'Borrower'
    | 'Lender Bank'
    | 'Principal'
    | 'Agent'
    | 'Managing Partner'
    | 'Shareholder';
  fullName: string;
  cinOrRc: string;
  iceNumber?: string;
  phone: string;
  email: string;
  city: string;
}

export interface ExtractedVisualAsset {
  id: string;
  kind: 'signature' | 'stamp';
  label: string;
  pageOrSide: 'front' | 'back' | 'single';
  confidencePercent: number;
  boundingBox?: [number, number, number, number];
  croppedDataUrl?: string;
  textInStamp?: string;
}

export interface ElectronicSignatureRecord {
  id: string;
  signerName: string;
  signerRole: string;
  dataUrl: string;
  signedAt: string;
  sha256Hash: string;
}

export interface OfficialStampRecord {
  id: string;
  stampType: 'NOTARY_OFFICIAL' | 'CERTIFIED_COPY' | 'REGISTERED_MINUTE' | 'CUSTOM_UPLOAD';
  label: string;
  customImageUrl?: string;
  appliedAt: string;
  appliedBy: string;
}

export interface ChecklistDocument {
  id: string;
  title: string;
  category: 'Identity' | 'Property & Registry' | 'Tax & Fiscal' | 'Corporate' | 'Banking';
  requiredFrom: 'Client' | 'Office / Administration';
  status: DocumentStatus;
  fileName?: string;
  uploadedAt?: string;
  expiresAt?: string;
  notes?: string;
  sourceType?: 'OFFICIAL_VERIFIED' | 'AI_EXTRACTED';
  signedUrl?: string;
  originalSignedUrl?: string;
  mimeType?: string;
  extractedAssets?: ExtractedVisualAsset[];
  signatures?: ElectronicSignatureRecord[];
  stamps?: OfficialStampRecord[];
}

export interface WorkflowStep {
  id: string;
  label: string;
  description: string;
  completed: boolean;
  completedAt?: string;
  actor?: string;
  ownerRole?: 'Notaire' | 'Clerc' | 'Client' | 'ANCFCC / DGI' | 'Bank';
  slaWarning?: string;
  blockerTag?: string;
}

export interface InternalNote {
  id: string;
  author: string;
  authorRole: UserRole;
  createdAt: string;
  content: string;
}

export interface FinancialEntry {
  id: string;
  date: string;
  label: string;
  category:
    | 'Client Deposit'
    | 'Registration Duty (DGI)'
    | 'Land Registry (ANCFCC)'
    | 'TGR / Paiements Tiers'
    | 'Stamp & Timber'
    | 'Notary Fees (Honoraires)';
  type: 'credit' | 'debit';
  amountMad: number;
  reference: string;
  status: 'Settled' | 'Pending' | 'Scheduled' | 'Reversed';
  fundScope?: 'CLIENT_FUNDS' | 'OFFICE_FEES';
  paymentMethod?: PaymentMethod;
  receiptNumber?: string;
  tvaRate?: number;
  isReversed?: boolean;
  reversalOfEntryId?: string;
  reversedByEntryId?: string;
  correctionReason?: string;
}

export interface OfficeOperatingEntry {
  id: string;
  date: string;
  dossierId?: string;
  label: string;
  category:
    | 'Honoraires Notariaux'
    | 'Loyer & Charges Étude'
    | 'Fournitures & Télécoms'
    | 'Salaires & CNSS'
    | 'TVA & Impôts Cabinet';
  type: 'revenue' | 'expense';
  amountMad: number;
  tvaAmountMad: number;
  paymentMethod: PaymentMethod;
  invoiceRef: string;
  status: 'Settled' | 'Pending' | 'Reversed';
  taxNote?: string;
  isReversed?: boolean;
  reversalOfEntryId?: string;
  reversedByEntryId?: string;
  correctionReason?: string;
}

export interface RegulatoryTracker {
  dgiStatus:
    | 'Pending Filing'
    | 'Submitted'
    | 'Bon pour Paiement'
    | 'Settled (Quittance)';
  dgiReference?: string;
  dgiSimplRef?: string;
  dgiFicheRenseignements?: 'Pending' | 'Submitted' | 'Issued (<48h)' | 'Delayed (>48h)';
  dgiTerritorialTaxThTsc?: 'Pending' | 'Cleared' | 'Exemption Filed';
  dgiRequestedAt?: string;
  ancfccStatus:
    | 'Pending Deposit'
    | 'En cours de vérification'
    | 'Bon pour Paiement'
    | 'Inscrit / Duplicata Émis';
  ancfccDepositRef?: string;
  cadastreJurisdiction?: string;
  requisitionNumber?: string;
  certificatProprieteIssuedAt?: string;
  planCadastralStatus?: 'Not Requested' | 'Ordered' | 'Verified';
  mohafadatiRef?: string;
  ancfccAuthenticityVerified?: boolean;
  tgrPaymentRef?: string;
  tgrQuittanceRef?: string;
  tgrChannel?: 'Portail TGR' | 'E-Banking' | 'Agence Bancaire' | 'Carte / En ligne' | 'Perception';
  tgrStatus?: 'Not Issued' | 'Avis Émis' | 'Paid / Quittance';
  repertoireNumber?: string;
  minuteArchivalStatus?: 'Pending Signature' | 'Indexed in Répertoire' | 'Archived in Vault';
  bankMilestone:
    | 'Not Applicable'
    | 'Awaiting Mainlevée / Offer'
    | 'Escrow Verified'
    | 'Disbursed';
  notaryValidated: boolean;
  inspectionReady: boolean;
}

export interface ClientAppointment {
  id: string;
  dossierId: string;
  time: string;
  date: string;
  title: string;
  clientName: string;
  contractType: ContractType;
  room: string;
  confirmedByClient: boolean;
  status: 'Confirmed' | 'Pending Confirmation' | 'Completed';
}

export interface UrgentAlert {
  id: string;
  dossierId: string;
  severity: 'critical' | 'warning';
  title: string;
  detail: string;
  dueLabel: string;
}

export interface Dossier {
  id: string;
  title: string;
  contractType: ContractType;
  stage: DossierStage;
  assignedClerc: string;
  createdAt: string;
  updatedAt: string;
  clientToken: string;
  isArchived?: boolean;
  preArchiveStage?: DossierStage;
  propertyTitle?: {
    titreFoncier: string;
    conservation: string;
    address: string;
    surfaceSqm: number;
    declaredValueMad: number;
  };
  corporateInfo?: {
    companyName: string;
    legalForm: string;
    capitalMad: number;
    certificatNegatif: string;
    city: string;
  };
  regulatory?: RegulatoryTracker;
  parties: Party[];
  checklist: ChecklistDocument[];
  workflow: WorkflowStep[];
  internalNotes: InternalNote[];
  ledger: FinancialEntry[];
  nextAppointment?: {
    date: string;
    time: string;
    location: string;
    purpose: string;
    confirmedByClient: boolean;
  };
}

export interface OfficeSettings {
  notaryName: string;
  city: string;
  phone: string;
  mapsUrl: string;
  defaultLanguage?: 'ar' | 'fr' | 'en';
  address?: string;
  workingHours?: string;
  jurisdictionNote?: string;
  complianceConfig?: {
    dgiDeadlineDays: number;
    quitusWarningDays: number;
    ancfccSlaDays: number;
    propertyCertMaxAgeDays?: number;
    requireNotaryValidation: boolean;
  };
}

export interface OcrExtractionPayload {
  documentCategory: string;
  fullName: string;
  cinOrRc: string;
  idIssueOrExpiryDate: string;
  addressFromBack?: string;
  city?: string;
  birthDate?: string;
  parentNames?: string;
  titreFoncier: string;
  conservationFonciere: string;
  propertyAreaSqm: string;
  propertyAddress: string;
  amountMad: string;
  documentDate: string;
  summary: string;
  overallConfidencePercent?: number;
  mergedPartyCandidate?: {
    fullName: string;
    cinOrRc: string;
    city: string;
    address?: string;
    expiryDate?: string;
    mergedFromSides: boolean;
  };
  detectedSignatures?: Array<{
    label: string;
    pageOrSide: 'front' | 'back' | 'single';
    confidencePercent: number;
    boundingBox: [number, number, number, number];
    croppedDataUrl?: string;
  }>;
  detectedStamps?: Array<{
    label: string;
    pageOrSide: 'front' | 'back' | 'single';
    confidencePercent: number;
    boundingBox: [number, number, number, number];
    textInStamp?: string;
    croppedDataUrl?: string;
  }>;
  fieldConfidences: Array<{
    field: string;
    value: string;
    confidence: 'High' | 'Medium' | 'Low';
    confidencePercent?: number;
  }>;
  sourceHints?: Array<{
    field: string;
    regionHint: string;
  }>;
  warnings: string[];
}

export interface DeedClause {
  id: string;
  title: string;
  frenchText: string;
  arabicText: string;
}

export interface DeedMissingItem {
  severity: 'critical' | 'warning';
  field: string;
  recommendation: string;
}

export interface DeedDraftVersion {
  versionId: string;
  versionLabel: string;
  dossierId: string;
  contractType: ContractType;
  languageMode: 'Bilingual FR/AR' | 'Français' | 'العربية';
  title: string;
  preamble: string;
  clauses: DeedClause[];
  missingItems: DeedMissingItem[];
  notaryReviewChecklist: string[];
  createdAt: string;
  validationStatus: 'AI_DRAFT_PENDING_REVIEW' | 'NOTARY_VALIDATED';
  validatedBy?: string;
  signatures?: ElectronicSignatureRecord[];
  stamps?: OfficialStampRecord[];
}
