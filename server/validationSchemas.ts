import { z } from 'zod';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const optionalIsoDate = z
  .string()
  .trim()
  .regex(isoDateRegex, 'Expected ISO date YYYY-MM-DD')
  .optional();

// ---------------------------------------------------------------------------
// 1. ACCOUNTING VALIDATION SCHEMAS
// ---------------------------------------------------------------------------
export const ledgerCategoryInputSchema = z.enum([
  'CLIENT_PROVISION',
  'DISBURSEMENT_ANCFCC_DGI_TGR',
  'OFFICE_HONORAIRES',
  'OFFICE_EXPENSE',
  // Legacy aliases accepted seamlessly
  'CLIENT_FUNDS_PROVISION',
  'DISBURSEMENT_TAX_REGISTRY',
]);

export const entryDirectionInputSchema = z.enum(['IN', 'OUT', 'CREDIT', 'DEBIT']);

export const entryStatusInputSchema = z.enum([
  'RECORDED',
  'RECONCILED',
  'REVERSED',
]);

export const paymentMethodInputSchema = z.enum([
  'CASH',
  'CHECK',
  'BANK_TRANSFER',
  'CARD_OR_ONLINE',
  'OTHER',
  // Legacy aliases accepted seamlessly
  'CERTIFIED_CHEQUE',
  'DIRECT_DEBIT',
  'CARD_ONLINE',
]);

export const accountingQuerySchema = z.object({
  dossierId: z.string().trim().min(1).max(80).optional(),
  category: ledgerCategoryInputSchema.optional(),
  accountScope: ledgerCategoryInputSchema.optional(),
  direction: entryDirectionInputSchema.optional(),
  status: entryStatusInputSchema.optional(),
  fromDate: optionalIsoDate,
  toDate: optionalIsoDate,
});

export const createAccountingEntrySchema = z
  .object({
    dossierId: z.string().trim().min(1).max(80).nullable().optional(),
    category: ledgerCategoryInputSchema.optional(),
    accountScope: ledgerCategoryInputSchema.optional(),
    entryType: z.string().trim().min(1).max(60).optional(),
    direction: entryDirectionInputSchema.optional(),
    amount: z.coerce.number().positive().max(1_000_000_000).optional(),
    amountMad: z.coerce.number().positive().max(1_000_000_000).optional(),
    currency: z.string().trim().min(3).max(8).default('MAD'),
    tvaRate: z.coerce.number().min(0).max(30).optional(),
    paymentMethod: paymentMethodInputSchema.optional(),
    referenceCode: z.string().trim().min(1).max(80).optional(),
    referenceNumber: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().min(2).max(240).optional(),
    label: z.string().trim().min(2).max(240).optional(),
    entryDate: optionalIsoDate,
    status: z.enum(['RECORDED', 'RECONCILED']).optional(),
  })
  .refine((v) => Boolean(v.category || v.accountScope), {
    message: 'category (or accountScope) is required',
  })
  .refine((v) => Boolean(v.amount ?? v.amountMad), {
    message: 'A positive amount (or amountMad) is required',
  })
  .refine((v) => Boolean((v.description || v.label || '').trim().length >= 2), {
    message: 'description (or label) of at least 2 characters is required',
  });

export const reverseAccountingEntrySchema = z
  .object({
    correctionReason: z.string().trim().min(3).max(240).optional(),
    reason: z.string().trim().min(3).max(240).optional(),
  })
  .refine(
    (v) => Boolean((v.correctionReason || v.reason || '').trim().length >= 3),
    {
      message: 'A non-empty correctionReason (at least 3 characters) is required.',
    }
  );

export const accountingExportQuerySchema = z.object({
  format: z.enum(['csv', 'json']).default('json'),
  dossierId: z.string().trim().min(1).max(80).optional(),
  fromDate: optionalIsoDate,
  toDate: optionalIsoDate,
});

// ---------------------------------------------------------------------------
// 2. SMART OCR & DEED DRAFTING VALIDATION SCHEMAS
// ---------------------------------------------------------------------------
export const ocrExtractBodySchema = z.object({
  dossierId: z.string().trim().min(1).max(80).optional(),
  documentId: z.string().trim().min(1).max(80).optional(),
  documentName: z.string().trim().min(1).max(200).optional(),
});

export const ocrConfirmSchema = z.object({
  dossierId: z.string().trim().min(1).max(80),
  extractionId: z.string().trim().min(1).max(120).optional(),
  correctedFields: z.record(z.string(), z.string().max(1000)).default({}),
  applyToDossier: z.boolean().default(true),
  applyToParty: z.boolean().default(true),
  markOfficial: z.boolean().default(false),
  notes: z.string().trim().max(500).optional(),
});

export const generateDraftSchema = z.object({
  dossierId: z.string().trim().min(1).max(80),
  title: z.string().trim().min(2).max(240).optional(),
  contractType: z.string().trim().min(2).max(80),
  language: z.enum(['FR', 'AR']).default('FR'),
  initialStatus: z.enum(['DRAFT', 'PENDING_REVIEW']).default('DRAFT'),
  dossierContext: z.record(z.string(), z.unknown()).optional(),
  customInstructions: z.string().trim().max(1000).optional(),
});

export const deedClauseSchema = z.object({
  id: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(200),
  frenchText: z.string().max(15000).default(''),
  arabicText: z.string().max(15000).default(''),
});

export const createDraftVersionSchema = z
  .object({
    title: z.string().trim().min(2).max(240).optional(),
    preamble: z.string().max(15000).default(''),
    clauses: z.array(deedClauseSchema).optional(),
    renderedContent: z.string().trim().min(10).max(100000).optional(),
    changeNote: z.string().trim().max(400).optional(),
    approvalStatus: z.enum(['DRAFT', 'PENDING_REVIEW']).optional(),
  })
  .refine((v) => Boolean((v.clauses && v.clauses.length > 0) || v.renderedContent), {
    message: 'Either structured clauses or renderedContent is required.',
  });

export const validateDraftSchema = z.object({
  decision: z.enum(['VALIDATED_BY_NOTARY', 'REJECTED']).default('VALIDATED_BY_NOTARY'),
  validationNotes: z.string().trim().max(500).optional(),
});

// ---------------------------------------------------------------------------
// 3. INSTITUTIONAL FILINGS & AI ASSISTANT VALIDATION SCHEMAS
// ---------------------------------------------------------------------------
export const institutionTypeSchema = z.enum([
  'ANCFCC',
  'DGI_SIMPL',
  'TGR',
  'JUSTICE_COMPLIANCE',
  'OTHER',
]);

export const institutionalProcedureTypeSchema = z.enum([
  'CERTIFICAT_PROPRIETE',
  'PLAN_CADASTRAL',
  'REQUISITION_INSCRIPTION',
  'FISCAL_ATTESTATION_TH_TSC',
  'ENREGISTREMENT',
  'TGR_QUITTANCE',
  'JUSTICE_INSPECTION_CHECK',
  'OTHER',
]);

export const filingStatusSchema = z.enum([
  'PENDING_PREP',
  'SUBMITTED',
  'IN_PROCESSING',
  'ACTION_REQUIRED',
  'COMPLETED',
  'REJECTED',
]);

export const filingsQuerySchema = z.object({
  dossierId: z.string().trim().min(1).max(80).optional(),
  institution: institutionTypeSchema.optional(),
  status: filingStatusSchema.optional(),
});

export const createFilingSchema = z.object({
  dossierId: z.string().trim().min(1).max(80),
  dossierTitle: z.string().trim().max(200).optional(),
  titreFoncierNumber: z.string().trim().max(64).optional(),
  cadastreJurisdiction: z.string().trim().max(120).optional(),
  institution: institutionTypeSchema,
  procedureType: institutionalProcedureTypeSchema,
  externalReference: z.string().trim().max(120).optional(),
  officialPortalUrl: z
    .string()
    .trim()
    .url()
    .refine((u) => u.startsWith('https://'), 'officialPortalUrl must use https://')
    .optional(),
  submissionDate: optionalIsoDate,
  issuedDate: optionalIsoDate,
  expectedResponseAt: optionalIsoDate,
  recencyWarningDays: z.coerce.number().int().min(1).max(365).default(30),
  status: filingStatusSchema.default('PENDING_PREP'),
  notes: z.string().trim().max(500).optional(),
});

export const updateFilingSchema = z.object({
  externalReference: z.string().trim().max(120).optional(),
  submissionDate: optionalIsoDate,
  issuedDate: optionalIsoDate,
  expectedResponseAt: optionalIsoDate,
  completedAt: optionalIsoDate,
  status: filingStatusSchema.optional(),
  recencyWarningDays: z.coerce.number().int().min(1).max(365).optional(),
  notes: z.string().trim().max(500).optional(),
});

export const aiChatSchema = z.object({
  scope: z.enum(['INTERNAL_STAFF', 'CLIENT_PORTAL']).optional(),
  mode: z.enum(['STAFF', 'CLIENT_SAFE']).optional(),
  message: z.string().trim().min(1, 'Message is required.').max(2000),
  clientTrackingToken: z.string().trim().max(120).optional(),
  dossierId: z.string().trim().max(80).optional(),
  conversationId: z.string().trim().max(120).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(2000),
      })
    )
    .max(20)
    .default([]),
  contextSummary: z.record(z.string(), z.unknown()).optional(),
});

export function parseWithZod<T>(
  schema: z.ZodType<T>,
  payload: unknown
):
  | { success: true; data: T }
  | { success: false; error: string; issues: Array<{ path: string; message: string }> } {
  const result = schema.safeParse(payload);
  if (result.success) {
    return { success: true, data: result.data };
  }
  const issues = result.error.issues.map((i) => ({
    path: i.path.join('.') || 'body',
    message: i.message,
  }));
  return {
    success: false,
    error: issues.map((i) => `${i.path}: ${i.message}`).join('; '),
    issues,
  };
}
