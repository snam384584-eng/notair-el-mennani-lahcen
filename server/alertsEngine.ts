import type { InstitutionalFilingRecord } from './institutionalTracker.ts';

export interface AlertCandidate {
  id: string;
  dossierId: string;
  referenceCode: string;
  severity: 'critical' | 'warning';
  category:
    | 'EXPIRING_DOCUMENT'
    | 'AGING_PROPERTY_CERT'
    | 'STUCK_STAGE'
    | 'UPCOMING_APPOINTMENT'
    | 'PROCEDURE_OVERDUE'
    | 'INSTITUTIONAL_FILING'
    | 'COMPLIANCE_DUE';
  title: string;
  detail: string;
  dueLabel: string;
}

export interface ProcedureStepRecord {
  id: string;
  dossierId: string;
  stepType: 'DGI' | 'ANCFCC' | 'TGR' | 'BANK' | 'OFFICE';
  title: string;
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'BLOCKED';
  referenceNumber?: string;
  dueDate?: string;
  blockerReason?: string;
  alertFlag: boolean;
  updatedAt: string;
}

export interface ComplianceItemRecord {
  id: string;
  dossierId: string | null;
  framework: 'LOI_32_09' | 'LBC_FT' | 'DGI_FISCAL' | 'ANCFCC' | 'INSPECTION';
  title: string;
  status: 'COMPLIANT' | 'PENDING_REVIEW' | 'ACTION_REQUIRED';
  dueDate?: string;
  notes?: string;
  verifiedBy?: string;
  updatedAt: string;
}

export interface AlertInputDossier {
  id: string;
  referenceCode: string;
  title: string;
  status: string;
  updatedAt: string;
  slaDueAt?: string;
  documents?: Array<{
    id: string;
    documentName: string;
    status: string;
    issuedAt?: string;
    expiresAt?: string;
  }>;
  appointments?: Array<{
    id: string;
    title: string;
    scheduledAt: string;
    status: string;
    confirmedByClient: boolean;
  }>;
}

const procedureStepsStore: ProcedureStepRecord[] = [
  {
    id: 'proc-0412-1',
    dossierId: 'DOS-2026-0412',
    stepType: 'DGI',
    title: 'Liquidation & Paiement Droits Enregistrement (4%)',
    status: 'IN_PROGRESS',
    referenceNumber: 'DGI-PRE-2026-412',
    dueDate: '2026-12-16',
    alertFlag: true,
    updatedAt: '2026-12-12T08:00:00Z',
  },
  {
    id: 'proc-0412-2',
    dossierId: 'DOS-2026-0412',
    stepType: 'ANCFCC',
    title: 'Dépôt Conservation Foncière & Transfert TF 45892/C',
    status: 'PENDING',
    dueDate: '2026-12-20',
    alertFlag: false,
    updatedAt: '2026-12-12T08:00:00Z',
  },
  {
    id: 'proc-0419-1',
    dossierId: 'DOS-2026-0419',
    stepType: 'BANK',
    title: 'Validation Offre Prêt & Délégation Assurance (BOA)',
    status: 'BLOCKED',
    dueDate: '2026-12-11',
    blockerReason: 'En attente CIN emprunteur et délégation assurance incendie/vie',
    alertFlag: true,
    updatedAt: '2026-12-10T10:00:00Z',
  },
  {
    id: 'proc-0398-1',
    dossierId: 'DOS-2026-0398',
    stepType: 'OFFICE',
    title: 'Rédaction Statuts SARL & Dépôt CRI / RC',
    status: 'IN_PROGRESS',
    referenceNumber: 'OMPIC-2026-3321',
    dueDate: '2026-12-18',
    alertFlag: false,
    updatedAt: '2026-12-11T15:00:00Z',
  },
];

const complianceItemsStore: ComplianceItemRecord[] = [
  {
    id: 'comp-1',
    dossierId: 'DOS-2026-0412',
    framework: 'DGI_FISCAL',
    title: 'Quitus Fiscal & Taxe Habitation vérifiés avant signature (Art. 139 CGI)',
    status: 'PENDING_REVIEW',
    dueDate: '2026-12-16',
    notes: 'Expiration le 16/12/2026 — signature planifiée le 12/12/2026.',
    updatedAt: '2026-12-12T08:00:00Z',
  },
  {
    id: 'comp-2',
    dossierId: 'DOS-2026-0419',
    framework: 'LBC_FT',
    title: 'Vigilance LBC-FT (Loi 43-05) — Origine des fonds & Bénéficiaire Effectif',
    status: 'ACTION_REQUIRED',
    dueDate: '2026-12-13',
    notes: 'Justificatif identité emprunteur requis avant rédaction définitive.',
    updatedAt: '2026-12-11T12:00:00Z',
  },
  {
    id: 'comp-3',
    dossierId: null,
    framework: 'INSPECTION',
    title: 'Contrôle Registre Répertoire & Comptabilité Séquestre CDG (T4 2026)',
    status: 'COMPLIANT',
    dueDate: '2026-12-31',
    notes: 'Répertoire coté et paraphé conforme aux inspections du Parquet.',
    verifiedBy: 'المناني لحسن / El mennani lahcen',
    updatedAt: '2026-12-10T16:00:00Z',
  },
];

export function listProcedureSteps(dossierId?: string): ProcedureStepRecord[] {
  return dossierId
    ? procedureStepsStore.filter((s) => s.dossierId === dossierId)
    : [...procedureStepsStore];
}

export function updateProcedureStep(
  dossierId: string,
  stepId: string,
  patch: Partial<Pick<ProcedureStepRecord, 'status' | 'referenceNumber' | 'dueDate' | 'blockerReason' | 'alertFlag'>>
): ProcedureStepRecord {
  const step = procedureStepsStore.find(
    (s) => s.dossierId === dossierId && s.id === stepId
  );
  if (!step) {
    throw new Error('Procedure step not found.');
  }
  if (patch.status) step.status = patch.status;
  if (patch.referenceNumber !== undefined) step.referenceNumber = patch.referenceNumber;
  if (patch.dueDate !== undefined) step.dueDate = patch.dueDate;
  if (patch.blockerReason !== undefined) step.blockerReason = patch.blockerReason;
  if (typeof patch.alertFlag === 'boolean') step.alertFlag = patch.alertFlag;
  step.updatedAt = new Date().toISOString();
  return step;
}

export function listComplianceItems(dossierId?: string): ComplianceItemRecord[] {
  return dossierId
    ? complianceItemsStore.filter((c) => c.dossierId === dossierId || c.dossierId === null)
    : [...complianceItemsStore];
}

export function updateComplianceItem(
  itemId: string,
  patch: Partial<Pick<ComplianceItemRecord, 'status' | 'notes' | 'dueDate' | 'verifiedBy'>>
): ComplianceItemRecord {
  const item = complianceItemsStore.find((c) => c.id === itemId);
  if (!item) {
    throw new Error('Compliance item not found.');
  }
  if (patch.status) item.status = patch.status;
  if (patch.notes !== undefined) item.notes = patch.notes;
  if (patch.dueDate !== undefined) item.dueDate = patch.dueDate;
  if (patch.verifiedBy !== undefined) item.verifiedBy = patch.verifiedBy;
  item.updatedAt = new Date().toISOString();
  return item;
}

export function evaluateAutomatedAlerts(
  dossiers: AlertInputDossier[],
  options?: {
    referenceNow?: Date;
    institutionalFilings?: InstitutionalFilingRecord[];
    propertyCertMaxAgeDays?: number;
  }
): AlertCandidate[] {
  const referenceNow = options?.referenceNow ?? new Date();
  const defaultPropertyCertMaxAgeDays = options?.propertyCertMaxAgeDays ?? 30;
  const institutionalFilings = options?.institutionalFilings ?? [];

  const alerts: AlertCandidate[] = [];
  const seenIds = new Set<string>();
  const pushAlert = (alert: AlertCandidate) => {
    if (seenIds.has(alert.id)) return;
    seenIds.add(alert.id);
    alerts.push(alert);
  };

  const nowMs = referenceNow.getTime();
  const dayMs = 24 * 60 * 60 * 1000;

  for (const d of dossiers) {
    if (d.status === 'COMPLETED' || d.status === 'ARCHIVED') continue;

    // 1. Stuck in status > 7 days
    const updatedMs = Date.parse(d.updatedAt);
    if (Number.isFinite(updatedMs)) {
      const daysStuck = Math.floor((nowMs - updatedMs) / dayMs);
      if (daysStuck >= 7) {
        pushAlert({
          id: `stuck-${d.id}`,
          dossierId: d.id,
          referenceCode: d.referenceCode,
          severity: daysStuck >= 14 ? 'critical' : 'warning',
          category: 'STUCK_STAGE',
          title: `Dossier inactif en ${d.status} (${daysStuck} jours)`,
          detail: `${d.referenceCode} (${d.title}) n’a enregistré aucun avancement depuis ${daysStuck} jours.`,
          dueLabel: `${daysStuck}j bloqué`,
        });
      }
    }

    // 1b. Dossier SLA Deadline check
    if (d.slaDueAt) {
      const slaMs = Date.parse(d.slaDueAt);
      if (Number.isFinite(slaMs)) {
        const daysLeft = Math.ceil((slaMs - nowMs) / dayMs);
        if (daysLeft <= 3) {
          pushAlert({
            id: `sla-${d.id}`,
            dossierId: d.id,
            referenceCode: d.referenceCode,
            severity: daysLeft <= 0 ? 'critical' : 'warning',
            category: 'PROCEDURE_OVERDUE',
            title:
              daysLeft <= 0
                ? `Délai SLA dépassé : ${d.referenceCode}`
                : `Échéance SLA dans ${daysLeft}j : ${d.referenceCode}`,
            detail: `${d.title} — Échéance cible ${d.slaDueAt}.`,
            dueLabel: daysLeft <= 0 ? 'SLA Dépassé' : `Éch. ${d.slaDueAt}`,
          });
        }
      }
    }

    // 2. Expiring IDs or Tax Certificates within 14 days
    for (const doc of d.documents || []) {
      if (doc.expiresAt) {
        const expMs = Date.parse(doc.expiresAt);
        if (Number.isFinite(expMs)) {
          const daysLeft = Math.ceil((expMs - nowMs) / dayMs);
          if (daysLeft <= 14) {
            pushAlert({
              id: `exp-${d.id}-${doc.id}`,
              dossierId: d.id,
              referenceCode: d.referenceCode,
              severity: daysLeft <= 5 ? 'critical' : 'warning',
              category: 'EXPIRING_DOCUMENT',
              title:
                daysLeft <= 0
                  ? `Document expiré : ${doc.documentName}`
                  : `Expiration dans ${daysLeft}j : ${doc.documentName}`,
              detail: `${d.referenceCode} (${d.title}) — Date d’expiration ${doc.expiresAt}.`,
              dueLabel: daysLeft <= 0 ? 'Expiré' : `Éch. ${doc.expiresAt}`,
            });
          }
        }
      }

      // 2b. Aging Property Certificate (> 30 days since issuance)
      if (doc.issuedAt && doc.documentName.toLowerCase().includes('propri')) {
        const issueMs = Date.parse(doc.issuedAt);
        if (Number.isFinite(issueMs)) {
          const ageDays = Math.floor((nowMs - issueMs) / dayMs);
          if (ageDays > defaultPropertyCertMaxAgeDays) {
            pushAlert({
              id: `cert-age-${d.id}-${doc.id}`,
              dossierId: d.id,
              referenceCode: d.referenceCode,
              severity: ageDays > defaultPropertyCertMaxAgeDays + 15 ? 'critical' : 'warning',
              category: 'AGING_PROPERTY_CERT',
              title: `Certificat de propriété > ${defaultPropertyCertMaxAgeDays} jours (${ageDays}j)`,
              detail: `${d.referenceCode} — Délivré le ${doc.issuedAt}. Demander un certificat actualisé (Mohafadati / ANCFCC) avant signature.`,
              dueLabel: `${ageDays}j d’ancienneté`,
            });
          }
        }
      }
    }

    // 3. Upcoming Appointments within 48 hours
    for (const apt of d.appointments || []) {
      if (apt.status !== 'SCHEDULED') continue;
      const aptMs = Date.parse(apt.scheduledAt);
      if (!Number.isFinite(aptMs)) continue;
      const hoursAway = (aptMs - nowMs) / (60 * 60 * 1000);
      if (hoursAway >= -2 && hoursAway <= 48) {
        pushAlert({
          id: `apt-${d.id}-${apt.id}`,
          dossierId: d.id,
          referenceCode: d.referenceCode,
          severity: apt.confirmedByClient ? 'warning' : 'critical',
          category: 'UPCOMING_APPOINTMENT',
          title: apt.confirmedByClient
            ? `Signature proche : ${apt.title}`
            : `RDV non confirmé : ${apt.title}`,
          detail: `${d.referenceCode} — Prévu le ${apt.scheduledAt}.`,
          dueLabel: apt.confirmedByClient ? 'Confirmé' : 'À confirmer',
        });
      }
    }
  }

  // 4. Procedure steps blocked or overdue
  for (const step of procedureStepsStore) {
    if (step.status === 'COMPLETED') continue;
    const dueMs = step.dueDate ? Date.parse(step.dueDate) : NaN;
    const isOverdue = Number.isFinite(dueMs) && dueMs <= nowMs;
    if (step.status === 'BLOCKED' || isOverdue) {
      pushAlert({
        id: `proc-alert-${step.id}`,
        dossierId: step.dossierId,
        referenceCode: step.dossierId,
        severity: step.status === 'BLOCKED' || isOverdue ? 'critical' : 'warning',
        category: 'PROCEDURE_OVERDUE',
        title: `${step.stepType} : ${step.title}`,
        detail: step.blockerReason || `Échéance procédure ${step.dueDate || 'imminente'}.`,
        dueLabel: step.status === 'BLOCKED' ? 'Bloqué' : `Éch. ${step.dueDate}`,
      });
    }
  }

  // 5. Institutional filings overdue, action-required, or aging Certificat de Propriété
  for (const filing of institutionalFilings) {
    const thresholdDays = filing.recencyWarningDays || defaultPropertyCertMaxAgeDays;
    if (filing.procedureType === 'CERTIFICAT_PROPRIETE' && filing.issuedDate) {
      const issueMs = Date.parse(filing.issuedDate);
      if (Number.isFinite(issueMs)) {
        const ageDays = Math.floor((nowMs - issueMs) / dayMs);
        if (ageDays > thresholdDays) {
          pushAlert({
            id: `inst-cert-age-${filing.id}`,
            dossierId: filing.dossierId,
            referenceCode: filing.dossierId,
            severity: 'warning',
            category: 'AGING_PROPERTY_CERT',
            title: `ANCFCC : Certificat de propriété > ${thresholdDays}j (${filing.titreFoncierNumber || filing.dossierId})`,
            detail: `Émis le ${filing.issuedDate} (${ageDays} jours). Renouvellement recommandé sur Mohafadati avant signature.`,
            dueLabel: `${ageDays}j > ${thresholdDays}j`,
          });
        }
      }
    }

    if (filing.status === 'COMPLETED') continue;
    const expMs = filing.expectedResponseAt ? Date.parse(filing.expectedResponseAt) : NaN;
    const isOverdue = Number.isFinite(expMs) && expMs <= nowMs;
    if (filing.status === 'ACTION_REQUIRED' || filing.status === 'REJECTED' || isOverdue) {
      pushAlert({
        id: `inst-alert-${filing.id}`,
        dossierId: filing.dossierId,
        referenceCode: filing.dossierId,
        severity:
          filing.status === 'REJECTED' || filing.status === 'ACTION_REQUIRED' || isOverdue
            ? 'critical'
            : 'warning',
        category: 'INSTITUTIONAL_FILING',
        title: `${filing.institution} (${filing.externalReference}) — ${filing.procedureType.replace(/_/g, ' ')}`,
        detail:
          filing.notes ||
          `Dossier ${filing.dossierId} — Réponse attendue le ${filing.expectedResponseAt || 'dès que possible'}.`,
        dueLabel: isOverdue ? `Retard ${filing.expectedResponseAt}` : 'Action requise',
      });
    }
  }

  // 6. Compliance items requiring action or due within 7 days
  for (const item of complianceItemsStore) {
    if (item.status === 'COMPLIANT') continue;
    const dueMs = item.dueDate ? Date.parse(item.dueDate) : NaN;
    const daysLeft = Number.isFinite(dueMs) ? Math.ceil((dueMs - nowMs) / dayMs) : 99;
    if (item.status === 'ACTION_REQUIRED' || daysLeft <= 7) {
      pushAlert({
        id: `comp-alert-${item.id}`,
        dossierId: item.dossierId || 'OFFICE',
        referenceCode: item.dossierId || 'ÉTUDE',
        severity: item.status === 'ACTION_REQUIRED' || daysLeft <= 2 ? 'critical' : 'warning',
        category: 'COMPLIANCE_DUE',
        title: `${item.framework} : ${item.title}`,
        detail: item.notes || 'Vérification réglementaire requise.',
        dueLabel: item.dueDate ? `Éch. ${item.dueDate}` : 'Action requise',
      });
    }
  }

  return alerts;
}
