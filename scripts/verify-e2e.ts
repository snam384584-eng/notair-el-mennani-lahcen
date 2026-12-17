import assert from 'node:assert/strict';
import { ar } from '../src/i18n/locales/ar.ts';
import { fr } from '../src/i18n/locales/fr.ts';
import { en } from '../src/i18n/locales/en.ts';
import { sanitizeCsvCell } from '../src/lib/csv.ts';
import { OFFICE_IDENTITY } from '../src/config/officeIdentity.ts';
import {
  DEFAULT_OFFICE_SETTINGS,
  INITIAL_DOSSIERS,
  computeLedgerSummary,
} from '../src/data/mockDossiers.ts';
import { INITIAL_OFFICE_PROFILE } from '../server/officeSettings.ts';
import {
  calculateDossierBalance,
  createAccountingEntry,
  reverseAccountingEntry,
} from '../server/accountingEngine.ts';
import {
  addDeedVersionRecord,
  confirmOcrExtraction,
  createDeedDraftRecord,
  stageOcrExtraction,
  updateDeedDraftStatus,
} from '../server/deedService.ts';
import { sanitizeAiContextForRole } from '../server/aiSecurity.ts';
import { evaluateAutomatedAlerts } from '../server/alertsEngine.ts';
import { authorizeDossierAccess } from '../server/dossierAccess.ts';

function collectKeys(obj: Record<string, unknown>, prefix = ''): Map<string, string> {
  const keys = new Map<string, string>();
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const [ck, cv] of collectKeys(v as Record<string, unknown>, path)) {
        keys.set(ck, cv);
      }
    } else {
      keys.set(path, String(v ?? ''));
    }
  }
  return keys;
}

console.log('1. Verifying i18n deep key parity across ar, fr, en...');
const enKeys = collectKeys(en as unknown as Record<string, unknown>);
const frKeys = collectKeys(fr as unknown as Record<string, unknown>);
const arKeys = collectKeys(ar as unknown as Record<string, unknown>);

for (const [k, v] of enKeys) {
  assert.ok(v.trim().length > 0, `Empty en value at key: ${k}`);
  assert.ok(frKeys.has(k), `Missing fr key: ${k}`);
  assert.ok((frKeys.get(k) || '').trim().length > 0, `Empty fr value at key: ${k}`);
  assert.ok(arKeys.has(k), `Missing ar key: ${k}`);
  assert.ok((arKeys.get(k) || '').trim().length > 0, `Empty ar value at key: ${k}`);
}
for (const k of frKeys.keys()) {
  assert.ok(enKeys.has(k), `Extra fr key not in en: ${k}`);
}
for (const k of arKeys.keys()) {
  assert.ok(enKeys.has(k), `Extra ar key not in en: ${k}`);
}
console.log(`   -> ${enKeys.size} keys verified across EN / FR / AR.`);

console.log('2. Verifying segregated accounting reversals & CSV formula neutralization...');
const testDossierId = 'DOS-2026-0412';
const beforeBalance = calculateDossierBalance(testDossierId);
const created = createAccountingEntry({
  category: 'CLIENT_PROVISION',
  dossierId: testDossierId,
  direction: 'IN',
  description: 'Provision test E2E',
  amountMad: 25000,
  paymentMethod: 'BANK_TRANSFER',
  referenceCode: 'E2E-PROV-01',
  createdById: 'test-accountant',
});
const afterCreate = calculateDossierBalance(testDossierId);
assert.equal(afterCreate.clientProvisionsMad, beforeBalance.clientProvisionsMad + 25000);

const { original, reversal } = reverseAccountingEntry(
  created.id,
  'Erreur de saisie montant test E2E',
  'test-notary'
);
assert.equal(original.status, 'REVERSED');
assert.equal(reversal.reversalOfEntryId, original.id);
assert.equal(reversal.direction, 'OUT');
assert.equal(reversal.amountMad, 25000);

const afterReversal = calculateDossierBalance(testDossierId);
assert.equal(afterReversal.clientProvisionsMad, beforeBalance.clientProvisionsMad);
assert.equal(afterReversal.netClientEscrowMad, beforeBalance.netClientEscrowMad);

assert.throws(
  () => reverseAccountingEntry(created.id, 'Double reversal attempt', 'test-notary'),
  /already been reversed/i
);

// Client ledger reversal neutrality check
const baseDossier = INITIAL_DOSSIERS[0];
const baseSummary = computeLedgerSummary(baseDossier);
const clientWithReversal = {
  ...baseDossier,
  ledger: [
    ...baseDossier.ledger,
    {
      id: 'led-orig-e2e',
      date: '2026-12-13',
      label: 'Test Deposit',
      category: 'Client Deposit' as const,
      type: 'credit' as const,
      amountMad: 15000,
      reference: 'TEST-15K',
      status: 'Reversed' as const,
      isReversed: true,
      reversedByEntryId: 'led-rev-e2e',
      correctionReason: 'E2E reversal',
    },
    {
      id: 'led-rev-e2e',
      date: '2026-12-13',
      label: 'Contre-passation: Test Deposit',
      category: 'Client Deposit' as const,
      type: 'debit' as const,
      amountMad: 15000,
      reference: 'REV-TEST-15K',
      status: 'Settled' as const,
      reversalOfEntryId: 'led-orig-e2e',
      correctionReason: 'E2E reversal',
    },
  ],
};
const reversedClientSummary = computeLedgerSummary(clientWithReversal);
assert.equal(reversedClientSummary.deposits, baseSummary.deposits);
assert.equal(reversedClientSummary.totalCharges, baseSummary.totalCharges);
assert.equal(reversedClientSummary.balanceDue, baseSummary.balanceDue);

assert.equal(sanitizeCsvCell('=SUM(A1:A2)'), '"\'=SUM(A1:A2)"');
assert.equal(sanitizeCsvCell('+1+1'), '"\'+1+1"');
assert.equal(sanitizeCsvCell('-cmd|calc'), '"\'-cmd|calc"');
assert.equal(sanitizeCsvCell('@SUM(1,2)'), '"\'@SUM(1,2)"');
assert.equal(sanitizeCsvCell('\tDROP'), '"\'\tDROP"');
assert.equal(sanitizeCsvCell(1250.5), '1250.5');

console.log('3. Verifying OCR staging, deed draft validation lock, and role AI sanitization...');
const staged = stageOcrExtraction({
  dossierId: 'DOS-2026-0412',
  fileName: 'certificat_tf_45892.pdf',
  fileHash: 'sha256-test',
  mimeType: 'application/pdf',
  extraction: {
    documentCategory: 'Certificat de Propriété',
    fullName: 'Karim Tazi',
    cinOrRc: 'BH339102',
    idIssueOrExpiryDate: '2026-11-01',
    titreFoncier: '45892/C',
    conservationFonciere: 'Inzegane-Ait Melloul',
    propertyAreaSqm: '420',
    propertyAddress: 'Quartier Administratif, Inzegane',
    amountMad: '2800000',
    documentDate: '2026-11-01',
    summary: 'Certificat ANCFCC valide.',
    overallConfidencePercent: 98,
    fieldConfidences: [
      { field: 'titreFoncier', value: '45892/C', confidence: 'High', confidencePercent: 98 },
    ],
    sourceHints: [{ field: 'titreFoncier', regionHint: 'Header' }],
    detectedSignatures: [],
    detectedStamps: [],
    warnings: [],
  },
});
assert.equal(staged.approvalStatus, 'PENDING_REVIEW');
assert.equal(staged.status, 'STAGED_PENDING_REVIEW');

const confirmed = confirmOcrExtraction({
  extractionId: staged.extractionId,
  dossierId: 'DOS-2026-0412',
  correctedFields: { titreFoncier: '45892/C' },
  markOfficial: true,
  confirmedBy: 'notary-uid',
});
assert.equal(confirmed.status, 'CONFIRMED');
assert.equal(confirmed.approvalStatus, 'VALIDATED_BY_NOTARY');

const draft = createDeedDraftRecord({
  dossierId: 'DOS-2026-0412',
  contractType: 'Real Estate Sale',
  languageMode: 'Bilingual FR/AR',
  draft: {
    title: 'Acte de Vente — TF 45892/C',
    preamble: "Par-devant Maître المناني لحسن, Notaire à انزكان.",
    clauses: [
      {
        id: 'c-1',
        title: 'Objet de la vente',
        frenchText: 'Vente de la propriété objet du TF 45892/C.',
        arabicText: 'بيع العقار موضوع الرسم العقاري 45892/C.',
      },
    ],
    missingItems: [],
    notaryReviewChecklist: ['Vérifier CIN parties'],
  },
  createdBy: 'clerc-uid',
});
const v2 = addDeedVersionRecord({
  draftId: draft.draftId,
  title: 'Acte de Vente — TF 45892/C (Révisé)',
  createdBy: 'notary-uid',
  note: 'Ajout mention prix',
});
assert.equal(v2.currentVersion, 2);

const validatedDraft = updateDeedDraftStatus({
  draftId: draft.draftId,
  status: 'VALIDATED_BY_NOTARY',
  actorUid: 'notary-uid',
});
assert.equal(validatedDraft.status, 'VALIDATED_BY_NOTARY');
assert.throws(
  () =>
    addDeedVersionRecord({
      draftId: draft.draftId,
      title: 'Attempted edit after notary lock',
      createdBy: 'clerc-uid',
    }),
  /locked/i
);

const clercSanitized = sanitizeAiContextForRole('CLERC', {
  dossierId: 'DOS-2026-0412',
  officeHonoraires: 88000,
  officeExpenses: 12000,
  operatingEntries: [{ amountMad: 5000 }],
  cinEncrypted: 'enc:v1:secret',
});
assert.equal('officeHonoraires' in clercSanitized, false);
assert.equal('officeExpenses' in clercSanitized, false);
assert.equal('operatingEntries' in clercSanitized, false);
assert.equal('cinEncrypted' in clercSanitized, false);

console.log('4. Verifying automated alerts engine (>30d Certificat de Propriété & blockers)...');
const alerts = evaluateAutomatedAlerts(
  [
    {
      id: 'DOS-2026-0375',
      referenceCode: 'DOS-2026-0375',
      title: 'Acquisition Terrain Industriel Ait Melloul',
      status: 'REGISTRATION',
      updatedAt: '2026-12-01T10:00:00Z',
      documents: [
        {
          id: 'doc-prop-0375',
          documentName: 'Certificat de Propriété (ANCFCC)',
          status: 'VERIFIED',
          issuedAt: '2026-10-15',
        },
      ],
    },
  ],
  {
    referenceNow: new Date('2026-12-13T12:00:00Z'),
    propertyCertMaxAgeDays: 30,
  }
);
assert.ok(
  alerts.some((a) => a.category === 'AGING_PROPERTY_CERT' && a.dossierId === 'DOS-2026-0375'),
  'Expected aging property certificate alert on DOS-2026-0375'
);
assert.ok(
  alerts.some((a) => a.category === 'PROCEDURE_OVERDUE'),
  'Expected blocked/overdue procedure alert'
);

console.log('5. Verifying Dossier ACLs cover all 6 seeded INITIAL_DOSSIERS...');
const clercActor = { uid: 'clerc-1', role: 'CLERC' as const };
const accountantActor = { uid: 'acc-1', role: 'ACCOUNTANT' as const };
const notaryActor = { uid: 'notary-1', role: 'NOTARY' as const };

for (const d of INITIAL_DOSSIERS) {
  assert.equal(authorizeDossierAccess(clercActor, d.id, 'READ').allowed, true);
  assert.equal(authorizeDossierAccess(clercActor, d.id, 'DEED_VALIDATE').allowed, false);
  assert.equal(authorizeDossierAccess(notaryActor, d.id, 'DEED_VALIDATE').allowed, true);
  assert.equal(authorizeDossierAccess(accountantActor, d.id, 'ACCOUNTING_READ').allowed, true);
  assert.equal(authorizeDossierAccess(accountantActor, d.id, 'DEED_DRAFT').allowed, false);
}

console.log('6. Verifying OFFICE_IDENTITY consistency across client & server...');
assert.equal(OFFICE_IDENTITY.notaryNameAr, 'المناني لحسن');
assert.equal(OFFICE_IDENTITY.notaryNameLatin, 'El mennani lahcen');
assert.equal(OFFICE_IDENTITY.fullDisplayName, 'المناني لحسن / El mennani lahcen');
assert.equal(DEFAULT_OFFICE_SETTINGS.notaryName, OFFICE_IDENTITY.fullDisplayName);
assert.equal(INITIAL_OFFICE_PROFILE.notaryName, OFFICE_IDENTITY.fullDisplayName);
assert.equal(INITIAL_OFFICE_PROFILE.phone, OFFICE_IDENTITY.phone);

console.log('✅ All E2E functional, i18n, accounting, AI security, and RBAC checks passed.');
