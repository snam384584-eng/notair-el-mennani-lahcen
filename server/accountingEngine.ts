import crypto from 'crypto';
import type { OfficeProfile } from './officeSettings.ts';

export type LedgerCategory =
  | 'CLIENT_PROVISION'
  | 'DISBURSEMENT_ANCFCC_DGI_TGR'
  | 'OFFICE_HONORAIRES'
  | 'OFFICE_EXPENSE';

export type AccountScope =
  | LedgerCategory
  | 'CLIENT_FUNDS_PROVISION'
  | 'DISBURSEMENT_TAX_REGISTRY';

export type EntryDirection = 'IN' | 'OUT';

export type PaymentMethodCode =
  | 'CASH'
  | 'CHECK'
  | 'BANK_TRANSFER'
  | 'CARD_OR_ONLINE'
  | 'OTHER';

export type EntryStatus = 'RECORDED' | 'RECONCILED' | 'REVERSED';

export interface AccountingAccount {
  id: string;
  code: string;
  name: string;
  category: LedgerCategory;
  isClientEscrow: boolean;
}

export interface AccountingEntryRecord {
  id: string;
  accountId: string;
  category: LedgerCategory;
  accountScope: LedgerCategory;
  dossierId: string | null;
  entryType: string;
  direction: EntryDirection;
  label: string;
  description: string;
  amountMad: number;
  currency: string;
  tvaRate: number;
  tvaAmountMad: number;
  paymentMethod: PaymentMethodCode;
  referenceCode: string;
  referenceNumber: string;
  entryDate: string;
  status: EntryStatus;
  isReconciled: boolean;
  reconciledAt: string | null;
  reversalOfEntryId: string | null;
  correctionReason?: string;
  createdById: string;
  createdAt: string;
}

export interface DossierBalanceSummary {
  dossierId: string;
  entryCount: number;
  clientProvisionsMad: number;
  disbursementsMad: number;
  netClientEscrowMad: number;
  officeHonorairesMad: number;
  netBalanceAfterFeesMad: number;
}

export interface AccountingFilterOptions {
  accountScope?: LedgerCategory;
  category?: LedgerCategory;
  dossierId?: string;
  direction?: EntryDirection;
  status?: EntryStatus;
  fromDate?: string;
  toDate?: string;
}

export interface ReconciliationSnapshot {
  id: string;
  periodLabel: string;
  category: LedgerCategory | 'ALL';
  dossierId: string | null;
  totalInMad: number;
  totalOutMad: number;
  netBalanceMad: number;
  statementReference: string;
  status: 'DRAFT' | 'RECONCILED' | 'LOCKED';
  reconciledBy: string;
  createdAt: string;
}

export const ACCOUNTING_ACCOUNTS: AccountingAccount[] = [
  {
    id: 'acc-client-prov',
    code: '4421-CDG',
    name: 'Fonds Clients & Provisions Séquestre (CDG)',
    category: 'CLIENT_PROVISION',
    isClientEscrow: true,
  },
  {
    id: 'acc-disb-tax',
    code: '4457-DGI',
    name: 'Débours Fiscaux & Tiers (ANCFCC / DGI / TGR)',
    category: 'DISBURSEMENT_ANCFCC_DGI_TGR',
    isClientEscrow: true,
  },
  {
    id: 'acc-office-hon',
    code: '7124-HON',
    name: 'Honoraires Notariaux Étude (TVA 10%)',
    category: 'OFFICE_HONORAIRES',
    isClientEscrow: false,
  },
  {
    id: 'acc-office-exp',
    code: '6131-CAB',
    name: 'Charges & Fonctionnement Cabinet',
    category: 'OFFICE_EXPENSE',
    isClientEscrow: false,
  },
];

export function normalizeLedgerCategory(raw: string): LedgerCategory | null {
  switch (raw) {
    case 'CLIENT_PROVISION':
    case 'CLIENT_FUNDS_PROVISION':
      return 'CLIENT_PROVISION';
    case 'DISBURSEMENT_ANCFCC_DGI_TGR':
    case 'DISBURSEMENT_TAX_REGISTRY':
      return 'DISBURSEMENT_ANCFCC_DGI_TGR';
    case 'OFFICE_HONORAIRES':
      return 'OFFICE_HONORAIRES';
    case 'OFFICE_EXPENSE':
      return 'OFFICE_EXPENSE';
    default:
      return null;
  }
}

export function normalizePaymentMethod(raw: unknown): PaymentMethodCode {
  switch (raw) {
    case 'CASH':
      return 'CASH';
    case 'CHECK':
    case 'CERTIFIED_CHEQUE':
      return 'CHECK';
    case 'BANK_TRANSFER':
      return 'BANK_TRANSFER';
    case 'CARD_OR_ONLINE':
    case 'CARD_ONLINE':
      return 'CARD_OR_ONLINE';
    case 'DIRECT_DEBIT':
    case 'OTHER':
      return 'OTHER';
    default:
      return 'BANK_TRANSFER';
  }
}

export function normalizeDirection(
  raw: unknown,
  fallbackCategory: LedgerCategory
): EntryDirection {
  if (raw === 'IN' || raw === 'CREDIT') return 'IN';
  if (raw === 'OUT' || raw === 'DEBIT') return 'OUT';
  return fallbackCategory === 'CLIENT_PROVISION' ||
    fallbackCategory === 'OFFICE_HONORAIRES'
    ? 'IN'
    : 'OUT';
}

const entriesStore: AccountingEntryRecord[] = [
  {
    id: 'l-1',
    accountId: 'acc-client-prov',
    category: 'CLIENT_PROVISION',
    accountScope: 'CLIENT_PROVISION',
    dossierId: 'DOS-2026-0412',
    entryType: 'DEPOSIT',
    direction: 'IN',
    label: 'Acompte & Provision sur Frais (Acquéreur)',
    description: 'Acompte & Provision sur Frais (Acquéreur)',
    amountMad: 620000,
    currency: 'MAD',
    tvaRate: 0,
    tvaAmountMad: 0,
    paymentMethod: 'BANK_TRANSFER',
    referenceCode: 'VIR-BMCE-90124',
    referenceNumber: 'VIR-BMCE-90124',
    entryDate: '2026-11-21',
    status: 'RECONCILED',
    isReconciled: true,
    reconciledAt: '2026-11-30T17:00:00Z',
    reversalOfEntryId: null,
    createdById: 'system-seed',
    createdAt: '2026-11-21T09:00:00Z',
  },
  {
    id: 'l-2',
    accountId: 'acc-disb-tax',
    category: 'DISBURSEMENT_ANCFCC_DGI_TGR',
    accountScope: 'DISBURSEMENT_ANCFCC_DGI_TGR',
    dossierId: 'DOS-2026-0412',
    entryType: 'REGISTRATION_TAX',
    direction: 'OUT',
    label: "Droits d'Enregistrement DGI (4% Immobilier)",
    description: "Droits d'Enregistrement DGI (4% Immobilier)",
    amountMad: 336000,
    currency: 'MAD',
    tvaRate: 0,
    tvaAmountMad: 0,
    paymentMethod: 'BANK_TRANSFER',
    referenceCode: 'PROV-DGI-0412',
    referenceNumber: 'PROV-DGI-0412',
    entryDate: '2026-12-12',
    status: 'RECORDED',
    isReconciled: false,
    reconciledAt: null,
    reversalOfEntryId: null,
    createdById: 'system-seed',
    createdAt: '2026-12-12T08:00:00Z',
  },
  {
    id: 'l-3',
    accountId: 'acc-disb-tax',
    category: 'DISBURSEMENT_ANCFCC_DGI_TGR',
    accountScope: 'DISBURSEMENT_ANCFCC_DGI_TGR',
    dossierId: 'DOS-2026-0412',
    entryType: 'LAND_REGISTRY_FEE',
    direction: 'OUT',
    label: 'Droits de Conservation Foncière ANCFCC (1.5% + fixe)',
    description: 'Droits de Conservation Foncière ANCFCC (1.5% + fixe)',
    amountMad: 126100,
    currency: 'MAD',
    tvaRate: 0,
    tvaAmountMad: 0,
    paymentMethod: 'CARD_OR_ONLINE',
    referenceCode: 'PROV-ANCFCC-0412',
    referenceNumber: 'PROV-ANCFCC-0412',
    entryDate: '2026-12-12',
    status: 'RECORDED',
    isReconciled: false,
    reconciledAt: null,
    reversalOfEntryId: null,
    createdById: 'system-seed',
    createdAt: '2026-12-12T08:05:00Z',
  },
  {
    id: 'l-4',
    accountId: 'acc-office-hon',
    category: 'OFFICE_HONORAIRES',
    accountScope: 'OFFICE_HONORAIRES',
    dossierId: 'DOS-2026-0412',
    entryType: 'NOTARY_FEE',
    direction: 'IN',
    label: 'Honoraires Notariaux & TVA 10%',
    description: 'Honoraires Notariaux & TVA 10%',
    amountMad: 88000,
    currency: 'MAD',
    tvaRate: 10,
    tvaAmountMad: 8000,
    paymentMethod: 'BANK_TRANSFER',
    referenceCode: 'HON-2026-0412',
    referenceNumber: 'HON-2026-0412',
    entryDate: '2026-12-12',
    status: 'RECORDED',
    isReconciled: false,
    reconciledAt: null,
    reversalOfEntryId: null,
    createdById: 'system-seed',
    createdAt: '2026-12-12T08:10:00Z',
  },
  {
    id: 'l-5',
    accountId: 'acc-disb-tax',
    category: 'DISBURSEMENT_ANCFCC_DGI_TGR',
    accountScope: 'DISBURSEMENT_ANCFCC_DGI_TGR',
    dossierId: 'DOS-2026-0412',
    entryType: 'TGR_QUITTANCE',
    direction: 'OUT',
    label: 'Règlement TGR — Quittance Taxe & Timbres Fiscaux',
    description: 'Règlement TGR — Quittance Taxe & Timbres Fiscaux',
    amountMad: 3400,
    currency: 'MAD',
    tvaRate: 0,
    tvaAmountMad: 0,
    paymentMethod: 'CARD_OR_ONLINE',
    referenceCode: 'TGR-Q-2026-0412',
    referenceNumber: 'TGR-Q-2026-0412',
    entryDate: '2026-12-12',
    status: 'RECORDED',
    isReconciled: false,
    reconciledAt: null,
    reversalOfEntryId: null,
    createdById: 'system-seed',
    createdAt: '2026-12-12T08:12:00Z',
  },
  {
    id: 'op-1',
    accountId: 'acc-office-exp',
    category: 'OFFICE_EXPENSE',
    accountScope: 'OFFICE_EXPENSE',
    dossierId: null,
    entryType: 'OFFICE_RENT',
    direction: 'OUT',
    label: 'Loyer Étude Notariale Inezgane — Décembre 2026',
    description: 'Loyer Étude Notariale Inezgane — Décembre 2026',
    amountMad: 12000,
    currency: 'MAD',
    tvaRate: 0,
    tvaAmountMad: 0,
    paymentMethod: 'BANK_TRANSFER',
    referenceCode: 'FAC-LOY-2026-12',
    referenceNumber: 'FAC-LOY-2026-12',
    entryDate: '2026-12-01',
    status: 'RECONCILED',
    isReconciled: true,
    reconciledAt: '2026-12-05T09:00:00Z',
    reversalOfEntryId: null,
    createdById: 'system-seed',
    createdAt: '2026-12-01T09:00:00Z',
  },
  {
    id: 'op-2',
    accountId: 'acc-office-exp',
    category: 'OFFICE_EXPENSE',
    accountScope: 'OFFICE_EXPENSE',
    dossierId: null,
    entryType: 'SUPPLIES_TELECOM',
    direction: 'OUT',
    label: 'Fournitures Minute, Fibre & Archival Sécurisé',
    description: 'Fournitures Minute, Fibre & Archival Sécurisé',
    amountMad: 3600,
    currency: 'MAD',
    tvaRate: 20,
    tvaAmountMad: 600,
    paymentMethod: 'OTHER',
    referenceCode: 'FAC-TEL-2026-12',
    referenceNumber: 'FAC-TEL-2026-12',
    entryDate: '2026-12-04',
    status: 'RECONCILED',
    isReconciled: true,
    reconciledAt: '2026-12-05T09:00:00Z',
    reversalOfEntryId: null,
    createdById: 'system-seed',
    createdAt: '2026-12-04T11:00:00Z',
  },
];

const reconciliationsStore: ReconciliationSnapshot[] = [];

function resolveAccountId(category: LedgerCategory): string {
  return ACCOUNTING_ACCOUNTS.find((a) => a.category === category)?.id || 'acc-client-prov';
}

function sanitizeSpreadsheetFormula(value: string): string {
  return /^[=+\-@]/.test(value) ? `'${value}` : value;
}

function escapeCsvCell(value: string): string {
  const safe = sanitizeSpreadsheetFormula(value);
  return `"${safe.replace(/"/g, '""')}"`;
}

function escapeXmlCell(value: string): string {
  const safe = sanitizeSpreadsheetFormula(value);
  return safe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function filterAccountingEntries(filters?: AccountingFilterOptions): AccountingEntryRecord[] {
  const targetCategory = filters?.category || filters?.accountScope;
  return entriesStore.filter((e) => {
    if (targetCategory && e.category !== targetCategory) return false;
    if (filters?.dossierId && e.dossierId !== filters.dossierId) return false;
    if (filters?.direction && e.direction !== filters.direction) return false;
    if (filters?.status && e.status !== filters.status) return false;
    if (filters?.fromDate && e.entryDate < filters.fromDate) return false;
    if (filters?.toDate && e.entryDate > filters.toDate) return false;
    return true;
  });
}

export function computeDossierBalanceFromList(
  dossierId: string,
  entries: AccountingEntryRecord[]
): DossierBalanceSummary {
  const relevant = entries.filter((e) => e.dossierId === dossierId);

  const clientProvisionsMad = relevant
    .filter((e) => e.category === 'CLIENT_PROVISION')
    .reduce((sum, e) => sum + (e.direction === 'IN' ? e.amountMad : -e.amountMad), 0);

  const disbursementsMad = relevant
    .filter((e) => e.category === 'DISBURSEMENT_ANCFCC_DGI_TGR')
    .reduce((sum, e) => sum + (e.direction === 'OUT' ? e.amountMad : -e.amountMad), 0);

  const officeHonorairesMad = relevant
    .filter((e) => e.category === 'OFFICE_HONORAIRES')
    .reduce((sum, e) => sum + (e.direction === 'IN' ? e.amountMad : -e.amountMad), 0);

  const netClientEscrowMad = Number((clientProvisionsMad - disbursementsMad).toFixed(2));
  const netBalanceAfterFeesMad = Number(
    (clientProvisionsMad - disbursementsMad - officeHonorairesMad).toFixed(2)
  );

  return {
    dossierId,
    entryCount: relevant.length,
    clientProvisionsMad: Number(clientProvisionsMad.toFixed(2)),
    disbursementsMad: Number(disbursementsMad.toFixed(2)),
    netClientEscrowMad,
    officeHonorairesMad: Number(officeHonorairesMad.toFixed(2)),
    netBalanceAfterFeesMad,
  };
}

export function computeSegregatedSummaryFromList(entries: AccountingEntryRecord[]) {
  const clientProvisionsMad = entries
    .filter((e) => e.category === 'CLIENT_PROVISION')
    .reduce((sum, e) => sum + (e.direction === 'IN' ? e.amountMad : -e.amountMad), 0);

  const clientDisbursementsMad = entries
    .filter((e) => e.category === 'DISBURSEMENT_ANCFCC_DGI_TGR')
    .reduce((sum, e) => sum + (e.direction === 'OUT' ? e.amountMad : -e.amountMad), 0);

  const officeHonorairesMad = entries
    .filter((e) => e.category === 'OFFICE_HONORAIRES')
    .reduce((sum, e) => sum + (e.direction === 'IN' ? e.amountMad : -e.amountMad), 0);

  const officeExpensesMad = entries
    .filter((e) => e.category === 'OFFICE_EXPENSE')
    .reduce((sum, e) => sum + (e.direction === 'OUT' ? e.amountMad : -e.amountMad), 0);

  const tvaCollectedMad = entries
    .filter((e) => e.category === 'OFFICE_HONORAIRES')
    .reduce((sum, e) => sum + (e.direction === 'IN' ? e.tvaAmountMad : -e.tvaAmountMad), 0);

  const tvaDeductibleMad = entries
    .filter((e) => e.category === 'OFFICE_EXPENSE')
    .reduce((sum, e) => sum + (e.direction === 'OUT' ? e.tvaAmountMad : -e.tvaAmountMad), 0);

  return {
    clientFunds: {
      totalProvisionsMad: Number(clientProvisionsMad.toFixed(2)),
      totalDisbursementsMad: Number(clientDisbursementsMad.toFixed(2)),
      netEscrowBalanceMad: Number((clientProvisionsMad - clientDisbursementsMad).toFixed(2)),
    },
    officeOperations: {
      totalHonorairesMad: Number(officeHonorairesMad.toFixed(2)),
      totalExpensesMad: Number(officeExpensesMad.toFixed(2)),
      netOperatingResultMad: Number((officeHonorairesMad - officeExpensesMad).toFixed(2)),
      tvaCollectedMad: Number(tvaCollectedMad.toFixed(2)),
      tvaDeductibleMad: Number(tvaDeductibleMad.toFixed(2)),
      netTvaPayableMad: Number(Math.max(0, tvaCollectedMad - tvaDeductibleMad).toFixed(2)),
    },
  };
}

export function computeDossierBalancesMap(
  entries: AccountingEntryRecord[]
): Record<string, DossierBalanceSummary> {
  const dossierIds = Array.from(
    new Set(entries.map((e) => e.dossierId).filter((id): id is string => Boolean(id)))
  );
  const result: Record<string, DossierBalanceSummary> = {};
  for (const id of dossierIds) {
    result[id] = computeDossierBalanceFromList(id, entries);
  }
  return result;
}

export function listAccountingLedger(filters?: AccountingFilterOptions) {
  const filtered = filterAccountingEntries(filters);

  return {
    accounts: ACCOUNTING_ACCOUNTS,
    entries: filtered,
    summary: computeSegregatedSummaryFromList(filtered),
    dossierBalances: computeDossierBalancesMap(filtered),
    reconciliations: reconciliationsStore,
  };
}

export function calculateDossierBalance(dossierId: string): DossierBalanceSummary {
  return computeDossierBalanceFromList(dossierId, entriesStore);
}

export function calculateSegregatedSummary() {
  return computeSegregatedSummaryFromList(entriesStore);
}

export function createAccountingEntry(input: {
  category: LedgerCategory;
  dossierId?: string | null;
  entryType?: string;
  direction?: EntryDirection;
  description: string;
  amountMad: number;
  currency?: string;
  tvaRate?: number;
  paymentMethod?: PaymentMethodCode;
  referenceCode?: string;
  entryDate?: string;
  status?: 'RECORDED' | 'RECONCILED';
  createdById: string;
}): AccountingEntryRecord {
  const direction = normalizeDirection(input.direction, input.category);

  const tvaRate =
    typeof input.tvaRate === 'number' && input.tvaRate >= 0 && input.tvaRate <= 30
      ? input.tvaRate
      : input.category === 'OFFICE_HONORAIRES'
      ? 10
      : 0;
  const amountMad = Number(input.amountMad.toFixed(2));
  const tvaAmountMad =
    tvaRate > 0 ? Number(((amountMad * tvaRate) / (100 + tvaRate)).toFixed(2)) : 0;

  const ref =
    input.referenceCode?.trim().slice(0, 80) ||
    `REF-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const cleanDescription = input.description.trim().slice(0, 240);
  const status: EntryStatus = input.status === 'RECONCILED' ? 'RECONCILED' : 'RECORDED';

  const entry: AccountingEntryRecord = {
    id: `acc-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    accountId: resolveAccountId(input.category),
    category: input.category,
    accountScope: input.category,
    dossierId: input.dossierId ? input.dossierId.trim() : null,
    entryType: (input.entryType || 'GENERAL').trim().slice(0, 60),
    direction,
    label: cleanDescription,
    description: cleanDescription,
    amountMad,
    currency: (input.currency || 'MAD').toUpperCase().slice(0, 8),
    tvaRate,
    tvaAmountMad,
    paymentMethod: input.paymentMethod || 'BANK_TRANSFER',
    referenceCode: ref,
    referenceNumber: ref,
    entryDate: input.entryDate?.slice(0, 20) || new Date().toISOString().slice(0, 10),
    status,
    isReconciled: status === 'RECONCILED',
    reconciledAt: status === 'RECONCILED' ? new Date().toISOString() : null,
    reversalOfEntryId: null,
    createdById: input.createdById,
    createdAt: new Date().toISOString(),
  };

  entriesStore.unshift(entry);
  return entry;
}

export function reverseAccountingEntry(
  entryId: string,
  correctionReason: string,
  actorUid: string
): { original: AccountingEntryRecord; reversal: AccountingEntryRecord } {
  const original = entriesStore.find((e) => e.id === entryId);
  if (!original) {
    throw new Error('Accounting entry not found.');
  }
  if (original.status === 'REVERSED' || original.reversalOfEntryId) {
    throw new Error('Historical entry has already been reversed or is itself a reversal.');
  }

  original.status = 'REVERSED';
  original.correctionReason = correctionReason.trim().slice(0, 240);

  const revRef = `REV-${original.referenceCode}`;
  const revDesc = `Contre-passation (${original.referenceCode}): ${correctionReason.trim().slice(0, 140)}`;
  const now = new Date().toISOString();

  const reversal: AccountingEntryRecord = {
    id: `rev-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    accountId: original.accountId,
    category: original.category,
    accountScope: original.category,
    dossierId: original.dossierId,
    entryType: `REVERSAL_${original.entryType}`,
    direction: original.direction === 'IN' ? 'OUT' : 'IN',
    label: revDesc,
    description: revDesc,
    amountMad: original.amountMad,
    currency: original.currency,
    tvaRate: original.tvaRate,
    tvaAmountMad: original.tvaAmountMad,
    paymentMethod: original.paymentMethod,
    referenceCode: revRef,
    referenceNumber: revRef,
    entryDate: now.slice(0, 10),
    status: 'RECONCILED',
    isReconciled: true,
    reconciledAt: now,
    reversalOfEntryId: original.id,
    correctionReason: correctionReason.trim().slice(0, 240),
    createdById: actorUid,
    createdAt: now,
  };

  entriesStore.unshift(reversal);
  return { original, reversal };
}

export function createReconciliationSnapshot(input: {
  periodLabel: string;
  category?: LedgerCategory | 'ALL';
  dossierId?: string | null;
  statementReference: string;
  reconciledBy: string;
}): ReconciliationSnapshot {
  const scoped = entriesStore.filter((e) => {
    if (input.category && input.category !== 'ALL' && e.category !== input.category) {
      return false;
    }
    if (input.dossierId && e.dossierId !== input.dossierId) {
      return false;
    }
    return true;
  });

  const totalInMad = scoped
    .filter((e) => e.direction === 'IN')
    .reduce((sum, e) => sum + e.amountMad, 0);
  const totalOutMad = scoped
    .filter((e) => e.direction === 'OUT')
    .reduce((sum, e) => sum + e.amountMad, 0);

  const now = new Date().toISOString();
  for (const entry of scoped) {
    if (entry.status === 'RECORDED') {
      entry.status = 'RECONCILED';
      entry.isReconciled = true;
      entry.reconciledAt = now;
    }
  }

  const snapshot: ReconciliationSnapshot = {
    id: `rec-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    periodLabel: input.periodLabel.trim().slice(0, 80),
    category: input.category || 'ALL',
    dossierId: input.dossierId || null,
    totalInMad: Number(totalInMad.toFixed(2)),
    totalOutMad: Number(totalOutMad.toFixed(2)),
    netBalanceMad: Number((totalInMad - totalOutMad).toFixed(2)),
    statementReference: input.statementReference.trim().slice(0, 100),
    status: 'RECONCILED',
    reconciledBy: input.reconciledBy,
    createdAt: now,
  };

  reconciliationsStore.unshift(snapshot);
  return snapshot;
}

export function generateAccountingCsv(
  office: OfficeProfile,
  filters?: AccountingFilterOptions
): string {
  const entries = filterAccountingEntries(filters);
  const headerLines = [
    escapeCsvCell(`Étude Notariale — ${office.notaryName}`),
    `${escapeCsvCell(`Ville: ${office.city}`)},${escapeCsvCell(`Tél: ${office.phone}`)}`,
    escapeCsvCell('Export Journal Comptable — Séparation Stricte Fonds Clients / Cabinet'),
    '',
    [
      'ID',
      'Date',
      'Category',
      'Dossier ID',
      'Direction',
      'Description',
      'Reference',
      'Payment Method',
      'Amount (MAD)',
      'TVA (MAD)',
      'Status',
      'Reconciled',
      'Reversal Of Entry',
    ].join(','),
  ];

  const rows = entries.map((e) =>
    [
      escapeCsvCell(e.id),
      escapeCsvCell(e.entryDate),
      escapeCsvCell(e.category),
      escapeCsvCell(e.dossierId || 'CABINET'),
      escapeCsvCell(e.direction),
      escapeCsvCell(e.description),
      escapeCsvCell(e.referenceCode),
      escapeCsvCell(e.paymentMethod),
      e.amountMad.toFixed(2),
      e.tvaAmountMad.toFixed(2),
      escapeCsvCell(e.status),
      e.isReconciled ? 'YES' : 'NO',
      escapeCsvCell(e.reversalOfEntryId || ''),
    ].join(',')
  );

  return '\uFEFF' + [...headerLines, ...rows].join('\n');
}

export function generateAccountingExportPayload(
  office: OfficeProfile,
  filters?: AccountingFilterOptions
) {
  const entries = filterAccountingEntries(filters);
  return {
    exportedAt: new Date().toISOString(),
    officeHeader: {
      notaryName: office.notaryName,
      city: office.city,
      phone: office.phone,
      mapsUrl: office.mapsUrl,
    },
    filters: {
      dossierId: filters?.dossierId || null,
      fromDate: filters?.fromDate || null,
      toDate: filters?.toDate || null,
    },
    summary: computeSegregatedSummaryFromList(entries),
    dossierBalances: computeDossierBalancesMap(entries),
    entries,
  };
}

function buildWorksheetRows(entries: AccountingEntryRecord[]): string {
  const headerCells = [
    'ID',
    'Date',
    'Catégorie',
    'Dossier',
    'Sens',
    'Libellé',
    'Référence',
    'Mode Paiement',
    'Montant (MAD)',
    'TVA (MAD)',
    'Statut',
    'Rapproché',
  ]
    .map(
      (h) =>
        `<Cell ss:StyleID="Header"><Data ss:Type="String">${escapeXmlCell(h)}</Data></Cell>`
    )
    .join('');

  const dataRows = entries
    .map((e) => {
      const strCell = (v: string) =>
        `<Cell><Data ss:Type="String">${escapeXmlCell(v)}</Data></Cell>`;
      const numCell = (n: number) =>
        `<Cell><Data ss:Type="Number">${n.toFixed(2)}</Data></Cell>`;
      return `<Row>${[
        strCell(e.id),
        strCell(e.entryDate),
        strCell(e.category),
        strCell(e.dossierId || 'CABINET'),
        strCell(e.direction),
        strCell(e.description),
        strCell(e.referenceCode),
        strCell(e.paymentMethod),
        numCell(e.amountMad),
        numCell(e.tvaAmountMad),
        strCell(e.status),
        strCell(e.isReconciled ? 'OUI' : 'NON'),
      ].join('')}</Row>`;
    })
    .join('\n');

  return `<Row>${headerCells}</Row>\n${dataRows}`;
}

export function generateAccountingExcelXml(office: OfficeProfile): string {
  const clientEntries = entriesStore.filter(
    (e) =>
      e.category === 'CLIENT_PROVISION' || e.category === 'DISBURSEMENT_ANCFCC_DGI_TGR'
  );
  const cabinetEntries = entriesStore.filter(
    (e) => e.category === 'OFFICE_HONORAIRES' || e.category === 'OFFICE_EXPENSE'
  );
  const summary = calculateSegregatedSummary();

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="Title"><Font ss:Bold="1" ss:Size="13"/></Style>
    <Style ss:ID="Header"><Font ss:Bold="1" ss:Color="#FFFFFF"/><Interior ss:Color="#0F172A" ss:Pattern="Solid"/></Style>
  </Styles>
  <Worksheet ss:Name="1_Fonds_Clients_CDG">
    <Table>
      <Row><Cell ss:StyleID="Title"><Data ss:Type="String">${escapeXmlCell(
        `Étude Notariale ${office.notaryName} (${office.city}) — Fonds Clients & Débours CDG`
      )}</Data></Cell></Row>
      <Row><Cell><Data ss:Type="String">${escapeXmlCell(
        `Tél: ${office.phone} | Export du ${new Date().toISOString().slice(0, 10)}`
      )}</Data></Cell></Row>
      ${buildWorksheetRows(clientEntries)}
    </Table>
  </Worksheet>
  <Worksheet ss:Name="2_Cabinet_Honoraires_TVA">
    <Table>
      <Row><Cell ss:StyleID="Title"><Data ss:Type="String">${escapeXmlCell(
        `Étude Notariale ${office.notaryName} (${office.city}) — Honoraires & Charges Cabinet`
      )}</Data></Cell></Row>
      ${buildWorksheetRows(cabinetEntries)}
    </Table>
  </Worksheet>
  <Worksheet ss:Name="3_Synthese_Fiscale">
    <Table>
      <Row><Cell ss:StyleID="Header"><Data ss:Type="String">Indicateur Ségrégué</Data></Cell><Cell ss:StyleID="Header"><Data ss:Type="String">Montant (MAD)</Data></Cell></Row>
      <Row><Cell><Data ss:Type="String">Total Provisions Clients (CDG)</Data></Cell><Cell><Data ss:Type="Number">${summary.clientFunds.totalProvisionsMad.toFixed(2)}</Data></Cell></Row>
      <Row><Cell><Data ss:Type="String">Total Débours Fiscaux (ANCFCC / DGI / TGR)</Data></Cell><Cell><Data ss:Type="Number">${summary.clientFunds.totalDisbursementsMad.toFixed(2)}</Data></Cell></Row>
      <Row><Cell><Data ss:Type="String">Solde Net Séquestre Client</Data></Cell><Cell><Data ss:Type="Number">${summary.clientFunds.netEscrowBalanceMad.toFixed(2)}</Data></Cell></Row>
      <Row><Cell><Data ss:Type="String">Total Honoraires Étude (TTC)</Data></Cell><Cell><Data ss:Type="Number">${summary.officeOperations.totalHonorairesMad.toFixed(2)}</Data></Cell></Row>
      <Row><Cell><Data ss:Type="String">Total Charges Cabinet</Data></Cell><Cell><Data ss:Type="Number">${summary.officeOperations.totalExpensesMad.toFixed(2)}</Data></Cell></Row>
      <Row><Cell><Data ss:Type="String">Résultat Net Cabinet</Data></Cell><Cell><Data ss:Type="Number">${summary.officeOperations.netOperatingResultMad.toFixed(2)}</Data></Cell></Row>
      <Row><Cell><Data ss:Type="String">TVA Collectée (Honoraires)</Data></Cell><Cell><Data ss:Type="Number">${summary.officeOperations.tvaCollectedMad.toFixed(2)}</Data></Cell></Row>
      <Row><Cell><Data ss:Type="String">TVA Déductible (Charges)</Data></Cell><Cell><Data ss:Type="Number">${summary.officeOperations.tvaDeductibleMad.toFixed(2)}</Data></Cell></Row>
      <Row><Cell><Data ss:Type="String">TVA Nette à Reverser</Data></Cell><Cell><Data ss:Type="Number">${summary.officeOperations.netTvaPayableMad.toFixed(2)}</Data></Cell></Row>
    </Table>
  </Worksheet>
</Workbook>`;
}

export function generateDossierStatementData(dossierId: string, office: OfficeProfile) {
  const entries = entriesStore.filter((e) => e.dossierId === dossierId);
  const balance = calculateDossierBalance(dossierId);

  return {
    statementVersion: '2026.1',
    generatedAt: new Date().toISOString(),
    officeHeader: {
      notaryName: office.notaryName,
      city: office.city,
      phone: office.phone,
      mapsUrl: office.mapsUrl,
      address: office.address,
      jurisdictionNote: office.jurisdictionNote,
    },
    dossierId,
    balance,
    clientFundEntries: entries.filter(
      (e) =>
        e.category === 'CLIENT_PROVISION' || e.category === 'DISBURSEMENT_ANCFCC_DGI_TGR'
    ),
    officeFeeEntries: entries.filter((e) => e.category === 'OFFICE_HONORAIRES'),
  };
}
