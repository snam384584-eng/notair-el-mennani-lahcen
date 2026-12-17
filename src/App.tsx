import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User as FirebaseUser,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { auth, db, googleProvider } from './firebase';
import {
  exchangeSessionCookie,
  fetchOfficeSettings,
  logoutSessionCookie,
} from './lib/apiClient';
import { handleFirestoreError, OperationType } from './lib/firestoreErrors';
import {
  deleteChecklistDoc,
  deletePartyDoc,
  hydrateWorkspaceFromFirestore,
  mapUiStageToBackend,
  syncChecklistDoc,
  syncComplianceItemDoc,
  syncDeedDraftVersionDoc,
  syncDossierFinancialEntry,
  syncDossierRoot,
  syncOperatingAccountingEntry,
  syncPartyDoc,
  syncTimelineEventDoc,
} from './lib/firestoreSync';
import {
  DEFAULT_OFFICE_SETTINGS,
  INITIAL_DOSSIERS,
  INITIAL_OFFICE_OPERATING_ENTRIES,
  JUSTICE_COMPLIANCE_CHECKLIST,
  RegulatoryChecklistItem,
  TODAY_APPOINTMENTS,
} from './data/mockDossiers';
import {
  ClientAppointment,
  ContractType,
  DeedDraftVersion,
  DocumentStatus,
  Dossier,
  DossierStage,
  ElectronicSignatureRecord,
  ExtractedVisualAsset,
  FinancialEntry,
  InstitutionalWindowTab,
  OcrExtractionPayload,
  OfficeOperatingEntry,
  OfficeSettings,
  OfficialStampRecord,
  Party,
  RegulatoryTracker,
  UrgentAlert,
  UserRole,
} from './types/notary';
import { ActiveNav, Sidebar } from './components/Sidebar';
import { TopHeader } from './components/TopHeader';
import { DashboardView } from './components/DashboardView';
import { DossiersTableView } from './components/DossiersTableView';
import { DossierDetailView } from './components/DossierDetailView';
import { NewDossierModal } from './components/NewDossierModal';
import { ClientPortalView } from './components/ClientPortalView';
import { GovernanceView, StaffRbacRole } from './components/GovernanceView';
import { ComplianceHubView } from './components/ComplianceHubView';
import { AccountingView } from './components/AccountingView';
import { StudioView } from './components/StudioView';
import { CopilotWidget } from './components/CopilotWidget';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { I18nProvider, useI18n } from './i18n/I18nContext';

// Mapping helpers centralized in ./lib/firestoreSync

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function nowStampLabel(): string {
  return new Date().toISOString().slice(0, 16).replace('T', ' ');
}

export default function App() {
  const initialParams = new URLSearchParams(window.location.search);
  const portalParam = initialParams.get('portal');

  const [dossiers, setDossiers] = useState<Dossier[]>(INITIAL_DOSSIERS);
  const [appointments, setAppointments] =
    useState<ClientAppointment[]>(TODAY_APPOINTMENTS);

  const [activeNav, setActiveNav] = useState<ActiveNav>(
    portalParam ? 'client-portal' : 'dashboard'
  );
  const [selectedDossierId, setSelectedDossierId] = useState<string | null>(
    null
  );
  const [portalToken, setPortalToken] = useState<string>(
    portalParam || INITIAL_DOSSIERS[0].clientToken
  );

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [userRole, setUserRole] = useState<UserRole>('Notaire');

  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [authUser, setAuthUser] = useState<{
    uid: string;
    fullName: string;
    email: string;
    role: StaffRbacRole;
  } | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [globalQuery, setGlobalQuery] = useState('');
  const [stageFilter, setStageFilter] = useState<DossierStage | 'All'>('All');
  const [contractFilter, setContractFilter] = useState<ContractType | 'All'>(
    'All'
  );
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [officeSettings, setOfficeSettings] = useState<OfficeSettings>(
    DEFAULT_OFFICE_SETTINGS
  );
  const [operatingEntries, setOperatingEntries] = useState<
    OfficeOperatingEntry[]
  >(INITIAL_OFFICE_OPERATING_ENTRIES);
  const [complianceItems, setComplianceItems] = useState<
    RegulatoryChecklistItem[]
  >(JUSTICE_COMPLIANCE_CHECKLIST);
  const [draftVersions, setDraftVersions] = useState<DeedDraftVersion[]>([]);
  const [studioTargetDossierId, setStudioTargetDossierId] = useState<
    string | null
  >(null);
  const [studioInitialTab, setStudioInitialTab] = useState<'ocr' | 'drafting'>(
    'ocr'
  );
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [institutionalTab, setInstitutionalTab] =
    useState<InstitutionalWindowTab>('ancfcc');
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [accountingAddTrigger, setAccountingAddTrigger] = useState(0);

  // Global Cmd+K / Ctrl+K shortcut for Command Palette
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Hydrate office settings from public API on mount
  useEffect(() => {
    fetchOfficeSettings()
      .then((data) => {
        if (data?.officeSettings) {
          setOfficeSettings(data.officeSettings);
        }
      })
      .catch(() => {
        // Default office profile remains active
      });
  }, []);

  const reloadWorkspace = useCallback(async () => {
    try {
      const data = await fetchOfficeSettings().catch(() => null);
      if (data?.officeSettings) {
        setOfficeSettings(data.officeSettings);
      }
      const officeSnap = await getDoc(doc(db, 'office_settings', 'default')).catch(
        () => null
      );
      if (officeSnap && officeSnap.exists()) {
        const d = officeSnap.data() as Partial<OfficeSettings> & {
          complianceConfigJson?: string;
        };
        let parsedCompliance = d.complianceConfig;
        if (!parsedCompliance && typeof d.complianceConfigJson === 'string') {
          try {
            parsedCompliance = JSON.parse(d.complianceConfigJson);
          } catch {
            // Ignore malformed compliance JSON
          }
        }
        if (d.notaryName && d.city && d.phone && d.mapsUrl) {
          setOfficeSettings((prev) => ({
            ...prev,
            notaryName: d.notaryName!,
            city: d.city!,
            phone: d.phone!,
            mapsUrl: d.mapsUrl!,
            address: d.address ?? prev.address,
            workingHours: d.workingHours ?? prev.workingHours,
            jurisdictionNote: d.jurisdictionNote ?? prev.jurisdictionNote,
            defaultLanguage: d.defaultLanguage ?? prev.defaultLanguage,
            complianceConfig: parsedCompliance ?? prev.complianceConfig,
          }));
        }
      }

      const hydrated = await hydrateWorkspaceFromFirestore(
        INITIAL_DOSSIERS,
        INITIAL_OFFICE_OPERATING_ENTRIES,
        JUSTICE_COMPLIANCE_CHECKLIST
      );
      setDossiers(hydrated.dossiers);
      setOperatingEntries(hydrated.operatingEntries);
      setComplianceItems(hydrated.complianceItems);
      if (hydrated.draftVersions.length > 0) {
        setDraftVersions(hydrated.draftVersions);
      }
    } catch (err) {
      console.error('Workspace hydration warning:', err);
    }
  }, []);

  // Subscribe to Firebase Auth & exchange ID token for HTTP-only JWT cookie
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setAuthUser(null);
        return;
      }
      try {
        const idToken = await user.getIdToken();
        const session = await exchangeSessionCookie(idToken);
        setAuthUser({
          uid: session.user.uid,
          fullName: session.user.fullName,
          email: session.user.email,
          role: session.user.role,
        });
        setAuthError(null);
        setUserRole(
          session.user.role === 'CLERC'
            ? 'Clerc'
            : session.user.role === 'ACCOUNTANT'
            ? 'Accountant'
            : 'Notaire'
        );

        await reloadWorkspace();
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Session initialization failed.';
        setAuthError(message);
        console.error('Session initialization error:', err);
      }
    });
    return unsubscribe;
  }, [reloadWorkspace]);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Google Sign-In failed.';
      setAuthError(message);
      console.error('Google Sign-In failed:', err);
    }
  };

  const handleSignOut = async () => {
    setAuthError(null);
    try {
      await logoutSessionCookie();
      await signOut(auth);
      setAuthUser(null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Sign-Out error.';
      setAuthError(message);
      console.error('Sign-Out error:', err);
    }
  };

  const writeAuditEvent = async (
    action: string,
    entityType: string,
    entityId: string
  ) => {
    if (!firebaseUser) return;
    try {
      await addDoc(collection(db, 'audit_logs'), {
        userId: firebaseUser.uid,
        userEmail: firebaseUser.email || '',
        action,
        entityType,
        entityId,
        ipAddress: 'client-session',
        timestamp: serverTimestamp(),
      }).catch((err) =>
        handleFirestoreError(err, OperationType.CREATE, 'audit_logs')
      );
    } catch {
      // Logged inside handleFirestoreError
    }
  };

  const syncPortalProjection = async (dossier: Dossier) => {
    if (!firebaseUser) return;
    try {
      const token = await firebaseUser.getIdToken();
      await fetch('/api/portal/sync', {
        method: 'POST',
        credentials: 'include',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          dossierId: dossier.id,
          referenceCode: dossier.id,
          title: dossier.title,
          contractType: dossier.contractType,
          status: mapUiStageToBackend(dossier.stage),
          titreFoncierNumber: dossier.propertyTitle?.titreFoncier,
          conservationFonciere: dossier.propertyTitle?.conservation,
          clientTrackingToken: dossier.clientToken,
          timeline: dossier.workflow
            .filter((w) => w.completed)
            .map((w) => ({
              id: w.id,
              actionTitle: w.label,
              description: w.description,
              createdAt: w.completedAt || dossier.updatedAt,
            })),
          pendingDocuments: dossier.checklist
            .filter(
              (c) =>
                c.requiredFrom === 'Client' &&
                (c.status === 'Missing' || c.status === 'Expiring Soon')
            )
            .map((c) => ({
              id: c.id,
              documentName: c.title,
              status: 'PENDING',
            })),
          receivedDocuments: dossier.checklist
            .filter(
              (c) =>
                c.requiredFrom === 'Client' &&
                (c.status === 'Verified' || c.status === 'Received')
            )
            .map((c) => ({
              id: c.id,
              documentName: c.title,
              status: c.status.toUpperCase(),
            })),
          nextAppointment: dossier.nextAppointment
            ? {
                title: dossier.nextAppointment.purpose,
                scheduledAt: `${dossier.nextAppointment.date} ${dossier.nextAppointment.time}`,
                room: dossier.nextAppointment.location,
                confirmedByClient: dossier.nextAppointment.confirmedByClient,
              }
            : undefined,
        }),
      });
    } catch {
      // Non-blocking sync
    }
  };

  const selectedDossier =
    dossiers.find((d) => d.id === selectedDossierId) || null;

  const effectiveRole: StaffRbacRole = authUser ? authUser.role : 'CLERC';

  const canEditFinancial =
    Boolean(authUser) &&
    (effectiveRole === 'NOTARY' ||
      effectiveRole === 'ADMIN' ||
      effectiveRole === 'ACCOUNTANT');

  const activeDossiersCount = dossiers.filter(
    (d) => d.stage !== 'Completed' && !d.isArchived
  ).length;

  const canArchiveDossier =
    Boolean(authUser) &&
    (effectiveRole === 'NOTARY' || effectiveRole === 'ADMIN');

  const dynamicAlerts = useMemo<UrgentAlert[]>(() => {
    const nowMs = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    const maxCertAgeDays =
      officeSettings.complianceConfig?.propertyCertMaxAgeDays ?? 30;
    const generated: UrgentAlert[] = [];
    const seenIds = new Set<string>();

    const pushAlert = (alert: UrgentAlert) => {
      if (seenIds.has(alert.id)) return;
      seenIds.add(alert.id);
      generated.push(alert);
    };

    for (const d of dossiers) {
      if (d.stage === 'Completed' || d.isArchived) continue;

      let dossierHasAlert = false;

      for (const item of d.checklist) {
        if (item.status === 'Expiring Soon' || item.expiresAt) {
          const expMs = item.expiresAt ? Date.parse(item.expiresAt) : NaN;
          const daysLeft = Number.isFinite(expMs)
            ? Math.ceil((expMs - nowMs) / dayMs)
            : 4;
          if (item.status === 'Expiring Soon' || daysLeft <= 14) {
            dossierHasAlert = true;
            pushAlert({
              id: `exp-${d.id}-${item.id}`,
              dossierId: d.id,
              severity: daysLeft <= 5 ? 'critical' : 'warning',
              title: `${item.title} — ${d.id}`,
              detail:
                item.notes ||
                (item.expiresAt
                  ? `Échéance le ${item.expiresAt}. Renouvellement requis avant signature.`
                  : 'Document arrivant à expiration.'),
              dueLabel: item.expiresAt
                ? daysLeft <= 0
                  ? 'Expiré'
                  : `${daysLeft}j restants`
                : 'Expirant',
            });
          }
        }

        const isPropCert = item.title.toLowerCase().includes('propri');
        const issuedDateStr =
          d.regulatory?.certificatProprieteIssuedAt || item.uploadedAt;
        if (isPropCert && issuedDateStr) {
          const issuedMs = Date.parse(issuedDateStr);
          if (Number.isFinite(issuedMs)) {
            const ageDays = Math.floor((nowMs - issuedMs) / dayMs);
            if (ageDays > maxCertAgeDays) {
              dossierHasAlert = true;
              pushAlert({
                id: `cert-age-${d.id}-${item.id}`,
                dossierId: d.id,
                severity: ageDays > maxCertAgeDays + 15 ? 'critical' : 'warning',
                title: `Certificat de propriété > ${maxCertAgeDays}j (${d.id})`,
                detail: `Délivré le ${issuedDateStr} (${ageDays} jours). Renouvellement ANCFCC / Mohafadati recommandé.`,
                dueLabel: `${ageDays}j d'ancienneté`,
              });
            }
          }
        }
      }

      for (const step of d.workflow) {
        if (step.completed) continue;
        if (step.blockerTag || step.slaWarning) {
          dossierHasAlert = true;
          pushAlert({
            id: `wf-${d.id}-${step.id}`,
            dossierId: d.id,
            severity: step.blockerTag ? 'critical' : 'warning',
            title: `${step.label} — ${d.id}`,
            detail: step.blockerTag || step.slaWarning || step.description,
            dueLabel: step.blockerTag ? 'Bloqué' : 'Alerte SLA',
          });
        }
      }

      const missingClientDocs = d.checklist.filter(
        (c) => c.requiredFrom === 'Client' && c.status === 'Missing'
      );
      if (!dossierHasAlert && missingClientDocs.length > 0) {
        pushAlert({
          id: `missing-${d.id}`,
          dossierId: d.id,
          severity: 'warning',
          title: `${missingClientDocs.length} pièce(s) client manquante(s) — ${d.id}`,
          detail: missingClientDocs.map((m) => m.title).join(' · '),
          dueLabel: 'Pièces requises',
        });
      }
    }

    return generated.sort((a, b) =>
      a.severity === b.severity ? 0 : a.severity === 'critical' ? -1 : 1
    );
  }, [dossiers, officeSettings.complianceConfig?.propertyCertMaxAgeDays]);

  const handleSelectDossier = (dossierId: string) => {
    setSelectedDossierId(dossierId);
    setActiveNav('dossiers');
    writeAuditEvent('VIEW_DOSSIER', 'DOSSIER', dossierId);
  };

  const handleFilterFromDashboard = (stage: DossierStage | 'All') => {
    setStageFilter(stage);
    setSelectedDossierId(null);
    setActiveNav('dossiers');
  };

  const handleOpenClientPortal = (token: string) => {
    const match = dossiers.find((d) => d.clientToken === token);
    if (match) {
      syncPortalProjection(match);
    }
    setPortalToken(token);
    setActiveNav('client-portal');
  };

  const handleCreateDossier = async (newDossier: Dossier) => {
    setDossiers((prev) => [newDossier, ...prev]);
    setSelectedDossierId(newDossier.id);
    setActiveNav('dossiers');

    if (firebaseUser) {
      try {
        await syncDossierRoot(firebaseUser.uid, newDossier, true);
        await Promise.all([
          ...newDossier.parties.map((p) =>
            syncPartyDoc(firebaseUser.uid, newDossier.id, p)
          ),
          ...newDossier.checklist.map((docItem) =>
            syncChecklistDoc(firebaseUser.uid, newDossier.id, docItem)
          ),
          syncTimelineEventDoc(
            firebaseUser.uid,
            newDossier.id,
            `evt-create-${Date.now()}`,
            'Dossier Opened',
            `${newDossier.title} (${newDossier.contractType})`,
            true
          ),
        ]);
        await writeAuditEvent('CREATE_DOSSIER', 'DOSSIER', newDossier.id);
        await syncPortalProjection(newDossier);
      } catch {
        // Error surfaced cleanly inside firestoreSync
      }
    }
  };

  const handleUpdateStage = async (dossierId: string, stage: DossierStage) => {
    const stamp = nowStampLabel();
    const target = dossiers.find((d) => d.id === dossierId);
    const updatedDossier = target
      ? { ...target, stage, updatedAt: stamp }
      : null;

    setDossiers((prev) =>
      prev.map((d) =>
        d.id === dossierId ? { ...d, stage, updatedAt: stamp } : d
      )
    );
    if (firebaseUser && updatedDossier) {
      try {
        await syncDossierRoot(firebaseUser.uid, updatedDossier);
        await syncTimelineEventDoc(
          firebaseUser.uid,
          dossierId,
          `evt-stage-${Date.now()}`,
          `Stage -> ${stage}`,
          `Pipeline updated to ${stage}`,
          true
        );
        await writeAuditEvent('UPDATE_STAGE', 'DOSSIER', dossierId);
        await syncPortalProjection(updatedDossier);
      } catch {
        // Handled
      }
    }
  };

  const handleArchiveDossier = async (dossierId: string) => {
    if (!canArchiveDossier) return;
    const stamp = nowStampLabel();
    const target = dossiers.find((d) => d.id === dossierId);
    const updatedDossier = target
      ? {
          ...target,
          isArchived: true,
          preArchiveStage: target.preArchiveStage || target.stage,
          updatedAt: stamp,
        }
      : null;

    setDossiers((prev) =>
      prev.map((d) =>
        d.id === dossierId
          ? {
              ...d,
              isArchived: true,
              preArchiveStage: d.preArchiveStage || d.stage,
              updatedAt: stamp,
            }
          : d
      )
    );
    if (selectedDossierId === dossierId) {
      setSelectedDossierId(null);
    }
    if (firebaseUser && updatedDossier) {
      try {
        await syncDossierRoot(firebaseUser.uid, updatedDossier);
        await writeAuditEvent('ARCHIVE_DOSSIER', 'DOSSIER', dossierId);
      } catch {
        // Handled
      }
    }
  };

  const handleRestoreDossier = async (dossierId: string) => {
    if (!canArchiveDossier) return;
    const stamp = nowStampLabel();
    const target = dossiers.find((d) => d.id === dossierId);
    const restoredStage = target?.preArchiveStage || target?.stage || 'Drafting';
    const updatedDossier = target
      ? {
          ...target,
          isArchived: false,
          stage: restoredStage,
          preArchiveStage: undefined,
          updatedAt: stamp,
        }
      : null;

    setDossiers((prev) =>
      prev.map((d) =>
        d.id === dossierId
          ? {
              ...d,
              isArchived: false,
              stage: d.preArchiveStage || d.stage,
              preArchiveStage: undefined,
              updatedAt: stamp,
            }
          : d
      )
    );
    if (firebaseUser && updatedDossier) {
      try {
        await syncDossierRoot(firebaseUser.uid, updatedDossier);
        await writeAuditEvent('RESTORE_DOSSIER', 'DOSSIER', dossierId);
        await syncPortalProjection(updatedDossier);
      } catch {
        // Handled
      }
    }
  };

  const handleUpdateDossierDetails = async (
    dossierId: string,
    updates: Partial<Dossier>
  ) => {
    const stamp = nowStampLabel();
    const target = dossiers.find((d) => d.id === dossierId);
    const updatedDossier = target
      ? { ...target, ...updates, updatedAt: stamp }
      : null;

    setDossiers((prev) =>
      prev.map((d) =>
        d.id === dossierId ? { ...d, ...updates, updatedAt: stamp } : d
      )
    );

    if (firebaseUser && updatedDossier) {
      try {
        await syncDossierRoot(firebaseUser.uid, updatedDossier);
        await syncPortalProjection(updatedDossier);
      } catch {
        // Handled
      }
    }
    writeAuditEvent('UPDATE_DOSSIER_DETAILS', 'DOSSIER', dossierId);
  };

  const handleUpdateDocStatus = (
    dossierId: string,
    docId: string,
    status: DocumentStatus,
    fileName?: string,
    extra?: { signedUrl?: string; mimeType?: string }
  ) => {
    const stamp = nowStampLabel();
    const today = todayIsoDate();
    let updatedItemForSync: Dossier['checklist'][number] | null = null;
    setDossiers((prev) =>
      prev.map((d) => {
        if (d.id !== dossierId) return d;
        const nextChecklist = d.checklist.map((item) => {
          if (item.id !== docId) return item;
          const nextItem = {
            ...item,
            status,
            fileName: fileName ?? item.fileName,
            uploadedAt: fileName ? today : item.uploadedAt,
            signedUrl: extra?.signedUrl ?? item.signedUrl,
            mimeType: extra?.mimeType ?? item.mimeType,
          };
          updatedItemForSync = nextItem;
          return nextItem;
        });
        return {
          ...d,
          updatedAt: stamp,
          checklist: nextChecklist,
        };
      })
    );
    if (firebaseUser && updatedItemForSync) {
      syncChecklistDoc(firebaseUser.uid, dossierId, updatedItemForSync).catch(
        () => {}
      );
    }
    writeAuditEvent(`DOC_${status.toUpperCase()}`, 'DOCUMENT', docId);
  };

  const handleDeleteChecklistDoc = (dossierId: string, docId: string) => {
    const stamp = nowStampLabel();
    setDossiers((prev) =>
      prev.map((d) =>
        d.id === dossierId
          ? {
              ...d,
              updatedAt: stamp,
              checklist: d.checklist.filter((item) => item.id !== docId),
            }
          : d
      )
    );
    if (firebaseUser) {
      deleteChecklistDoc(dossierId, docId).catch(() => {});
    }
    writeAuditEvent('DELETE_DOCUMENT', 'DOCUMENT', docId);
  };

  const handleUpdateDocVisualMeta = (
    dossierId: string,
    docId: string,
    signatures: ElectronicSignatureRecord[],
    stamps: OfficialStampRecord[]
  ) => {
    const stamp = nowStampLabel();
    let updatedItemForSync: Dossier['checklist'][number] | null = null;
    setDossiers((prev) =>
      prev.map((d) => {
        if (d.id !== dossierId) return d;
        const nextChecklist = d.checklist.map((item) => {
          if (item.id !== docId) return item;
          const nextItem = {
            ...item,
            signatures,
            stamps,
          };
          updatedItemForSync = nextItem;
          return nextItem;
        });
        return {
          ...d,
          updatedAt: stamp,
          checklist: nextChecklist,
        };
      })
    );
    if (firebaseUser && updatedItemForSync) {
      syncChecklistDoc(firebaseUser.uid, dossierId, updatedItemForSync).catch(
        () => {}
      );
    }
    writeAuditEvent('SIGN_OR_STAMP_DOCUMENT', 'DOCUMENT', docId);
  };

  const handleToggleWorkflowStep = (dossierId: string, stepId: string) => {
    const stamp = nowStampLabel();
    const actorName =
      authUser?.fullName ||
      (userRole === 'Notaire'
        ? officeSettings.notaryName
        : userRole === 'Accountant'
        ? 'Karima Bennani (Accountant)'
        : 'Salma Idrissi (Clerc)');
    let completedStepTitle = '';
    setDossiers((prev) =>
      prev.map((d) => {
        if (d.id !== dossierId) return d;
        return {
          ...d,
          updatedAt: stamp,
          workflow: d.workflow.map((step) => {
            if (step.id !== stepId) return step;
            const nextCompleted = !step.completed;
            if (nextCompleted) {
              completedStepTitle = step.label;
            }
            return {
              ...step,
              completed: nextCompleted,
              completedAt: nextCompleted ? stamp : undefined,
              actor: nextCompleted ? actorName : undefined,
            };
          }),
        };
      })
    );
    if (firebaseUser && completedStepTitle) {
      syncTimelineEventDoc(
        firebaseUser.uid,
        dossierId,
        `wf-${stepId}-${Date.now()}`,
        completedStepTitle,
        `Completed by ${actorName}`,
        true
      ).catch(() => {});
    }
    writeAuditEvent('TOGGLE_WORKFLOW_STEP', 'DOSSIER', dossierId);
  };

  const handleAddNote = (dossierId: string, content: string) => {
    const stamp = nowStampLabel();
    const noteId = `note-${Date.now()}`;
    setDossiers((prev) =>
      prev.map((d) => {
        if (d.id !== dossierId) return d;
        return {
          ...d,
          internalNotes: [
            ...d.internalNotes,
            {
              id: noteId,
              author: authUser
                ? authUser.fullName
                : userRole === 'Notaire'
                ? officeSettings.notaryName
                : userRole === 'Accountant'
                ? 'Karima Bennani'
                : 'Salma Idrissi',
              authorRole: userRole,
              createdAt: stamp,
              content,
            },
          ],
        };
      })
    );
    if (firebaseUser) {
      syncTimelineEventDoc(
        firebaseUser.uid,
        dossierId,
        noteId,
        'Internal Note',
        content,
        false
      ).catch(() => {});
    }
  };

  const handleAddParty = (dossierId: string, party: Party) => {
    setDossiers((prev) =>
      prev.map((d) =>
        d.id === dossierId ? { ...d, parties: [...d.parties, party] } : d
      )
    );
    if (firebaseUser) {
      syncPartyDoc(firebaseUser.uid, dossierId, party).catch(() => {});
    }
    writeAuditEvent('ADD_PARTY', 'PARTY', party.id);
  };

  const handleUpdateParty = (dossierId: string, party: Party) => {
    const stamp = nowStampLabel();
    setDossiers((prev) =>
      prev.map((d) =>
        d.id === dossierId
          ? {
              ...d,
              updatedAt: stamp,
              parties: d.parties.map((p) => (p.id === party.id ? party : p)),
            }
          : d
      )
    );
    if (firebaseUser) {
      syncPartyDoc(firebaseUser.uid, dossierId, party).catch(() => {});
    }
    writeAuditEvent('UPDATE_PARTY', 'PARTY', party.id);
  };

  const handleDeleteParty = (dossierId: string, partyId: string) => {
    const stamp = nowStampLabel();
    setDossiers((prev) =>
      prev.map((d) =>
        d.id === dossierId
          ? {
              ...d,
              updatedAt: stamp,
              parties: d.parties.filter((p) => p.id !== partyId),
            }
          : d
      )
    );
    if (firebaseUser) {
      deletePartyDoc(dossierId, partyId).catch(() => {});
    }
    writeAuditEvent('DELETE_PARTY', 'PARTY', partyId);
  };

  const handleAddLedgerEntry = (dossierId: string, entry: FinancialEntry) => {
    if (!canEditFinancial) return;
    setDossiers((prev) =>
      prev.map((d) =>
        d.id === dossierId ? { ...d, ledger: [...d.ledger, entry] } : d
      )
    );
    if (firebaseUser) {
      syncDossierFinancialEntry(firebaseUser.uid, dossierId, entry).catch(
        () => {}
      );
    }
    writeAuditEvent('ADD_FINANCIAL_ENTRY', 'FINANCIAL_ENTRY', entry.id);
  };

  const handleReverseDossierLedgerEntry = (
    dossierId: string,
    entryId: string,
    reason: string
  ) => {
    const cleanReason = reason.trim();
    if (!canEditFinancial || !cleanReason) return;
    const today = todayIsoDate();
    const revId = `led-rev-${Date.now()}`;
    let updatedOrigForSync: FinancialEntry | null = null;
    let contraForSync: FinancialEntry | null = null;
    setDossiers((prev) =>
      prev.map((d) => {
        if (d.id !== dossierId) return d;
        const orig = d.ledger.find((e) => e.id === entryId);
        if (
          !orig ||
          orig.isReversed ||
          orig.status === 'Reversed' ||
          Boolean(orig.reversalOfEntryId)
        ) {
          return d;
        }
        const contraEntry: FinancialEntry = {
          id: revId,
          date: today,
          label: `Contre-passation: ${orig.label}`,
          category: orig.category,
          type: orig.type === 'credit' ? 'debit' : 'credit',
          amountMad: orig.amountMad,
          reference: `REV-${orig.reference}`,
          status: 'Settled',
          fundScope: orig.fundScope,
          paymentMethod: orig.paymentMethod,
          receiptNumber: orig.receiptNumber,
          tvaRate: orig.tvaRate,
          reversalOfEntryId: orig.id,
          correctionReason: cleanReason,
        };
        const updatedOrig: FinancialEntry = {
          ...orig,
          status: 'Reversed',
          isReversed: true,
          reversedByEntryId: revId,
          correctionReason: cleanReason,
        };
        updatedOrigForSync = updatedOrig;
        contraForSync = contraEntry;
        return {
          ...d,
          updatedAt: nowStampLabel(),
          ledger: [
            ...d.ledger.map((e) => (e.id === entryId ? updatedOrig : e)),
            contraEntry,
          ],
        };
      })
    );
    if (firebaseUser && updatedOrigForSync && contraForSync) {
      syncDossierFinancialEntry(firebaseUser.uid, dossierId, updatedOrigForSync).catch(
        () => {}
      );
      syncDossierFinancialEntry(firebaseUser.uid, dossierId, contraForSync).catch(
        () => {}
      );
    }
    writeAuditEvent('REVERSE_FINANCIAL_ENTRY', 'FINANCIAL_ENTRY', entryId);
  };

  const handleClientUploadDoc = (
    dossierId: string,
    docId: string,
    fileName: string
  ) => {
    handleUpdateDocStatus(dossierId, docId, 'Received', fileName);
  };

  const handleConfirmAppointment = (dossierId: string) => {
    const target = dossiers.find((d) => d.id === dossierId);
    const updatedDossier =
      target && target.nextAppointment
        ? {
            ...target,
            nextAppointment: {
              ...target.nextAppointment,
              confirmedByClient: true,
            },
          }
        : null;
    setDossiers((prev) =>
      prev.map((d) =>
        d.id === dossierId && d.nextAppointment
          ? {
              ...d,
              nextAppointment: {
                ...d.nextAppointment,
                confirmedByClient: true,
              },
            }
          : d
      )
    );
    setAppointments((prev) =>
      prev.map((apt) =>
        apt.dossierId === dossierId
          ? { ...apt, confirmedByClient: true, status: 'Confirmed' }
          : apt
      )
    );
    if (firebaseUser && updatedDossier) {
      syncDossierRoot(firebaseUser.uid, updatedDossier).catch(() => {});
    }
  };

  const handleUpdateRegulatory = (
    dossierId: string,
    regulatory: RegulatoryTracker
  ) => {
    const stamp = nowStampLabel();
    const target = dossiers.find((d) => d.id === dossierId);
    const updatedDossier = target
      ? { ...target, regulatory, updatedAt: stamp }
      : null;
    setDossiers((prev) =>
      prev.map((d) =>
        d.id === dossierId ? { ...d, regulatory, updatedAt: stamp } : d
      )
    );
    if (firebaseUser && updatedDossier) {
      syncDossierRoot(firebaseUser.uid, updatedDossier).catch(() => {});
    }
    writeAuditEvent('UPDATE_REGULATORY', 'DOSSIER', dossierId);
  };

  const handleAddOperatingEntry = (entry: OfficeOperatingEntry) => {
    if (!canEditFinancial) return;
    setOperatingEntries((prev) => [entry, ...prev]);
    if (firebaseUser) {
      syncOperatingAccountingEntry(firebaseUser.uid, entry).catch(() => {});
    }
    writeAuditEvent('ADD_OFFICE_OPERATING_ENTRY', 'ACCOUNTING', entry.id);
  };

  const handleReverseOperatingEntry = (entryId: string, reason: string) => {
    const cleanReason = reason.trim();
    if (!canEditFinancial || !cleanReason) return;
    const today = todayIsoDate();
    const revId = `op-rev-${Date.now()}`;
    let updatedOrigForSync: OfficeOperatingEntry | null = null;
    let contraForSync: OfficeOperatingEntry | null = null;
    setOperatingEntries((prev) => {
      const orig = prev.find((e) => e.id === entryId);
      if (
        !orig ||
        orig.isReversed ||
        orig.status === 'Reversed' ||
        Boolean(orig.reversalOfEntryId)
      ) {
        return prev;
      }
      const contraEntry: OfficeOperatingEntry = {
        id: revId,
        date: today,
        dossierId: orig.dossierId,
        label: `Contre-passation: ${orig.label}`,
        category: orig.category,
        type: orig.type === 'revenue' ? 'expense' : 'revenue',
        amountMad: orig.amountMad,
        tvaAmountMad: orig.tvaAmountMad,
        paymentMethod: orig.paymentMethod,
        invoiceRef: `REV-${orig.invoiceRef}`,
        status: 'Settled',
        taxNote: cleanReason,
        reversalOfEntryId: orig.id,
        correctionReason: cleanReason,
      };
      const updatedOrig: OfficeOperatingEntry = {
        ...orig,
        status: 'Reversed',
        isReversed: true,
        reversedByEntryId: revId,
        correctionReason: cleanReason,
      };
      updatedOrigForSync = updatedOrig;
      contraForSync = contraEntry;
      return [
        contraEntry,
        ...prev.map((e) => (e.id === entryId ? updatedOrig : e)),
      ];
    });
    if (firebaseUser && updatedOrigForSync && contraForSync) {
      syncOperatingAccountingEntry(firebaseUser.uid, updatedOrigForSync).catch(
        () => {}
      );
      syncOperatingAccountingEntry(firebaseUser.uid, contraForSync).catch(
        () => {}
      );
    }
    writeAuditEvent('REVERSE_OFFICE_OPERATING_ENTRY', 'ACCOUNTING', entryId);
  };

  const handleApplyOcrToDossier = (
    dossierId: string,
    extraction: OcrExtractionPayload,
    fileName: string,
    markOfficial: boolean
  ) => {
    let updatedRootForSync: Dossier | null = null;
    let syncedParty: Party | null = null;
    let syncedDoc: Dossier['checklist'][number] | null = null;

    setDossiers((prev) =>
      prev.map((d) => {
        if (d.id !== dossierId) return d;

        let updatedParties = [...d.parties];
        const candidateName =
          extraction.mergedPartyCandidate?.fullName || extraction.fullName;
        const candidateCin =
          extraction.mergedPartyCandidate?.cinOrRc || extraction.cinOrRc;
        if (candidateName.trim()) {
          const existingIdx = updatedParties.findIndex(
            (p) =>
              (candidateCin &&
                p.cinOrRc.toLowerCase() === candidateCin.toLowerCase()) ||
              p.fullName.toLowerCase() === candidateName.toLowerCase()
          );
          if (existingIdx >= 0 && candidateCin) {
            updatedParties[existingIdx] = {
              ...updatedParties[existingIdx],
              cinOrRc: candidateCin,
              city: extraction.city || updatedParties[existingIdx].city,
            };
            syncedParty = updatedParties[existingIdx];
          } else if (existingIdx < 0) {
            const newParty: Party = {
              id: `p-ocr-${Date.now()}`,
              role: d.contractType === 'Mortgage' ? 'Borrower' : 'Buyer',
              fullName: candidateName.trim(),
              cinOrRc: candidateCin.trim() || 'OCR-PENDING',
              phone: '+212 6',
              email: 'contact@etude-notariale.ma',
              city: extraction.city || officeSettings.city,
            };
            updatedParties.push(newParty);
            syncedParty = newParty;
          }
        }

        const parsedArea = Number(
          extraction.propertyAreaSqm.replace(/[^\d.]/g, '')
        );
        const parsedAmount = Number(extraction.amountMad.replace(/[^\d.]/g, ''));

        const updatedPropertyTitle =
          d.propertyTitle || extraction.titreFoncier
            ? {
                titreFoncier:
                  extraction.titreFoncier.trim() ||
                  d.propertyTitle?.titreFoncier ||
                  '',
                conservation:
                  extraction.conservationFonciere.trim() ||
                  d.propertyTitle?.conservation ||
                  officeSettings.city,
                address:
                  extraction.propertyAddress.trim() ||
                  d.propertyTitle?.address ||
                  '',
                surfaceSqm:
                  parsedArea > 0
                    ? parsedArea
                    : d.propertyTitle?.surfaceSqm || 0,
                declaredValueMad:
                  parsedAmount > 0
                    ? parsedAmount
                    : d.propertyTitle?.declaredValueMad || 0,
              }
            : undefined;

        const sourceType: 'OFFICIAL_VERIFIED' | 'AI_EXTRACTED' = markOfficial
          ? 'OFFICIAL_VERIFIED'
          : 'AI_EXTRACTED';

        const catLower = extraction.documentCategory.toLowerCase();
        const matchedIdx = d.checklist.findIndex((c) => {
          const t = c.title.toLowerCase();
          if (catLower.includes('cin') || catLower.includes('id')) {
            return t.includes('cin') || c.category === 'Identity';
          }
          if (
            catLower.includes('propri') ||
            catLower.includes('titre') ||
            catLower.includes('ancfcc')
          ) {
            return t.includes('propriété') || c.category === 'Property & Registry';
          }
          if (catLower.includes('quitus') || catLower.includes('fisc')) {
            return c.category === 'Tax & Fiscal';
          }
          return false;
        });

        const extractedAssets: ExtractedVisualAsset[] = [
          ...(extraction.detectedSignatures || []).map((sig, idx) => ({
            id: `sig-ocr-${Date.now()}-${idx}`,
            kind: 'signature' as const,
            label: sig.label,
            pageOrSide: sig.pageOrSide,
            confidencePercent: sig.confidencePercent,
            boundingBox: sig.boundingBox,
            croppedDataUrl: sig.croppedDataUrl,
          })),
          ...(extraction.detectedStamps || []).map((st, idx) => ({
            id: `stp-ocr-${Date.now()}-${idx}`,
            kind: 'stamp' as const,
            label: st.label,
            pageOrSide: st.pageOrSide,
            confidencePercent: st.confidencePercent,
            boundingBox: st.boundingBox,
            textInStamp: st.textInStamp,
            croppedDataUrl: st.croppedDataUrl,
          })),
        ];

        const today = todayIsoDate();
        const updatedChecklist = [...d.checklist];
        if (matchedIdx >= 0) {
          updatedChecklist[matchedIdx] = {
            ...updatedChecklist[matchedIdx],
            fileName,
            uploadedAt: today,
            status: markOfficial ? 'Verified' : 'Received',
            sourceType,
            notes: extraction.summary || updatedChecklist[matchedIdx].notes,
            ...(extractedAssets.length > 0 ? { extractedAssets } : {}),
          };
          syncedDoc = updatedChecklist[matchedIdx];
        } else {
          const newDocItem: Dossier['checklist'][number] = {
            id: `chk-ocr-${Date.now()}`,
            title: `${extraction.documentCategory || 'Scanned Document'} (OCR)`,
            category: 'Property & Registry',
            requiredFrom: 'Client',
            status: markOfficial ? 'Verified' : 'Received',
            fileName,
            uploadedAt: today,
            sourceType,
            notes: extraction.summary,
            ...(extractedAssets.length > 0 ? { extractedAssets } : {}),
          };
          updatedChecklist.push(newDocItem);
          syncedDoc = newDocItem;
        }

        const nextDossier: Dossier = {
          ...d,
          updatedAt: nowStampLabel(),
          parties: updatedParties,
          propertyTitle: updatedPropertyTitle,
          checklist: updatedChecklist,
        };
        updatedRootForSync = nextDossier;
        return nextDossier;
      })
    );

    if (firebaseUser) {
      if (updatedRootForSync) {
        syncDossierRoot(firebaseUser.uid, updatedRootForSync).catch(() => {});
      }
      if (syncedParty) {
        syncPartyDoc(firebaseUser.uid, dossierId, syncedParty).catch(() => {});
      }
      if (syncedDoc) {
        syncChecklistDoc(firebaseUser.uid, dossierId, syncedDoc).catch(() => {});
      }
    }
    writeAuditEvent('OCR_APPLY_TO_DOSSIER', 'DOSSIER', dossierId);
  };

  const handleSaveDraftVersion = (draft: DeedDraftVersion) => {
    setDraftVersions((prev) => {
      const exists = prev.some((v) => v.versionId === draft.versionId);
      if (exists) {
        return prev.map((v) => (v.versionId === draft.versionId ? draft : v));
      }
      return [draft, ...prev];
    });
    if (firebaseUser) {
      syncDeedDraftVersionDoc(firebaseUser.uid, draft).catch(() => {});
    }
    writeAuditEvent('SAVE_DEED_DRAFT_VERSION', 'DOSSIER', draft.dossierId);
  };

  const handleToggleValidateDraft = (versionId: string) => {
    if (!canArchiveDossier) return;
    let updatedDraft: DeedDraftVersion | null = null;
    setDraftVersions((prev) =>
      prev.map((v) => {
        if (v.versionId !== versionId) return v;
        const nextDraft: DeedDraftVersion = {
          ...v,
          validationStatus:
            v.validationStatus === 'NOTARY_VALIDATED'
              ? 'AI_DRAFT_PENDING_REVIEW'
              : 'NOTARY_VALIDATED',
          validatedBy:
            v.validationStatus === 'NOTARY_VALIDATED'
              ? undefined
              : officeSettings.notaryName,
        };
        updatedDraft = nextDraft;
        return nextDraft;
      })
    );
    if (firebaseUser && updatedDraft) {
      syncDeedDraftVersionDoc(firebaseUser.uid, updatedDraft).catch(() => {});
    }
    writeAuditEvent('VALIDATE_DEED_DRAFT', 'DRAFT_VERSION', versionId);
  };

  const handleToggleComplianceItem = (itemId: string) => {
    if (!canArchiveDossier) return;
    let updatedItem: RegulatoryChecklistItem | null = null;
    setComplianceItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        const next: RegulatoryChecklistItem = {
          ...item,
          status: item.status === 'Compliant' ? 'Action Required' : 'Compliant',
          verifiedBy:
            item.status === 'Action Required'
              ? `${officeSettings.notaryName} (Verified)`
              : 'Pending Notary Review',
        };
        updatedItem = next;
        return next;
      })
    );
    if (firebaseUser && updatedItem) {
      syncComplianceItemDoc(firebaseUser.uid, updatedItem).catch(() => {});
    }
    writeAuditEvent('TOGGLE_COMPLIANCE_ITEM', 'COMPLIANCE', itemId);
  };

  const handleOpenStudio = (dossierId: string | null, tab: 'ocr' | 'drafting') => {
    setStudioTargetDossierId(dossierId);
    setStudioInitialTab(tab);
    setActiveNav('studio');
  };

  const handleOpenInstitutionalTab = (tab: InstitutionalWindowTab) => {
    setInstitutionalTab(tab);
    setActiveNav('compliance');
  };

  const handleOpenRecordAccounting = () => {
    setActiveNav('accounting');
    setAccountingAddTrigger((prev) => prev + 1);
  };

  return (
    <I18nProvider
      userId={authUser?.uid}
      officeDefaultLanguage={officeSettings.defaultLanguage}
    >
      <LocalizedShell
        activeNav={activeNav}
        setActiveNav={setActiveNav}
        selectedDossier={selectedDossier}
        setSelectedDossierId={setSelectedDossierId}
        portalToken={portalToken}
        setPortalToken={setPortalToken}
        dossiers={dossiers}
        appointments={appointments}
        sidebarCollapsed={sidebarCollapsed}
        setSidebarCollapsed={setSidebarCollapsed}
        mobileMenuOpen={mobileMenuOpen}
        setMobileMenuOpen={setMobileMenuOpen}
        userRole={userRole}
        setUserRole={setUserRole}
        authUser={authUser}
        authError={authError}
        onDismissAuthError={() => setAuthError(null)}
        dynamicAlerts={dynamicAlerts}
        globalQuery={globalQuery}
        setGlobalQuery={setGlobalQuery}
        stageFilter={stageFilter}
        setStageFilter={setStageFilter}
        contractFilter={contractFilter}
        setContractFilter={setContractFilter}
        newModalOpen={newModalOpen}
        setNewModalOpen={setNewModalOpen}
        officeSettings={officeSettings}
        setOfficeSettings={setOfficeSettings}
        operatingEntries={operatingEntries}
        complianceItems={complianceItems}
        draftVersions={draftVersions}
        studioTargetDossierId={studioTargetDossierId}
        studioInitialTab={studioInitialTab}
        commandPaletteOpen={commandPaletteOpen}
        setCommandPaletteOpen={setCommandPaletteOpen}
        institutionalTab={institutionalTab}
        copilotOpen={copilotOpen}
        setCopilotOpen={setCopilotOpen}
        accountingAddTrigger={accountingAddTrigger}
        effectiveRole={effectiveRole}
        canEditFinancial={canEditFinancial}
        canArchiveDossier={canArchiveDossier}
        activeDossiersCount={activeDossiersCount}
        handleSelectDossier={handleSelectDossier}
        handleFilterFromDashboard={handleFilterFromDashboard}
        handleOpenClientPortal={handleOpenClientPortal}
        handleCreateDossier={handleCreateDossier}
        handleUpdateStage={handleUpdateStage}
        handleArchiveDossier={handleArchiveDossier}
        handleRestoreDossier={handleRestoreDossier}
        handleUpdateDossierDetails={handleUpdateDossierDetails}
        handleUpdateDocStatus={handleUpdateDocStatus}
        handleDeleteChecklistDoc={handleDeleteChecklistDoc}
        handleUpdateDocVisualMeta={handleUpdateDocVisualMeta}
        handleToggleWorkflowStep={handleToggleWorkflowStep}
        handleAddNote={handleAddNote}
        handleAddParty={handleAddParty}
        handleUpdateParty={handleUpdateParty}
        handleDeleteParty={handleDeleteParty}
        handleAddLedgerEntry={handleAddLedgerEntry}
        handleReverseDossierLedgerEntry={handleReverseDossierLedgerEntry}
        handleClientUploadDoc={handleClientUploadDoc}
        handleConfirmAppointment={handleConfirmAppointment}
        handleUpdateRegulatory={handleUpdateRegulatory}
        handleAddOperatingEntry={handleAddOperatingEntry}
        handleReverseOperatingEntry={handleReverseOperatingEntry}
        handleApplyOcrToDossier={handleApplyOcrToDossier}
        handleSaveDraftVersion={handleSaveDraftVersion}
        handleToggleValidateDraft={handleToggleValidateDraft}
        handleToggleComplianceItem={handleToggleComplianceItem}
        handleOpenStudio={handleOpenStudio}
        handleOpenInstitutionalTab={handleOpenInstitutionalTab}
        handleOpenRecordAccounting={handleOpenRecordAccounting}
        handleSignIn={handleSignIn}
        handleSignOut={handleSignOut}
        reloadWorkspace={reloadWorkspace}
      />
    </I18nProvider>
  );
}

interface LocalizedShellProps {
  activeNav: ActiveNav;
  setActiveNav: (nav: ActiveNav) => void;
  selectedDossier: Dossier | null;
  setSelectedDossierId: (id: string | null) => void;
  portalToken: string;
  setPortalToken: (token: string) => void;
  dossiers: Dossier[];
  appointments: ClientAppointment[];
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (fn: (c: boolean) => boolean) => void;
  mobileMenuOpen: boolean;
  setMobileMenuOpen: (open: boolean) => void;
  userRole: UserRole;
  setUserRole: (role: UserRole) => void;
  authUser: {
    uid: string;
    fullName: string;
    email: string;
    role: StaffRbacRole;
  } | null;
  authError: string | null;
  onDismissAuthError: () => void;
  dynamicAlerts: UrgentAlert[];
  globalQuery: string;
  setGlobalQuery: (q: string) => void;
  stageFilter: DossierStage | 'All';
  setStageFilter: (s: DossierStage | 'All') => void;
  contractFilter: ContractType | 'All';
  setContractFilter: (c: ContractType | 'All') => void;
  newModalOpen: boolean;
  setNewModalOpen: (open: boolean) => void;
  officeSettings: OfficeSettings;
  setOfficeSettings: (s: OfficeSettings) => void;
  operatingEntries: OfficeOperatingEntry[];
  complianceItems: RegulatoryChecklistItem[];
  draftVersions: DeedDraftVersion[];
  studioTargetDossierId: string | null;
  studioInitialTab: 'ocr' | 'drafting';
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  institutionalTab: InstitutionalWindowTab;
  copilotOpen: boolean;
  setCopilotOpen: (open: boolean) => void;
  accountingAddTrigger: number;
  effectiveRole: StaffRbacRole;
  canEditFinancial: boolean;
  canArchiveDossier: boolean;
  activeDossiersCount: number;
  handleSelectDossier: (id: string) => void;
  handleFilterFromDashboard: (stage: DossierStage | 'All') => void;
  handleOpenClientPortal: (token: string) => void;
  handleCreateDossier: (d: Dossier) => void;
  handleUpdateStage: (id: string, stage: DossierStage) => void;
  handleArchiveDossier: (id: string) => void;
  handleRestoreDossier: (id: string) => void;
  handleUpdateDossierDetails: (id: string, updates: Partial<Dossier>) => void;
  handleUpdateDocStatus: (
    dossierId: string,
    docId: string,
    status: DocumentStatus,
    fileName?: string,
    extra?: { signedUrl?: string; mimeType?: string }
  ) => void;
  handleDeleteChecklistDoc: (dossierId: string, docId: string) => void;
  handleUpdateDocVisualMeta: (
    dossierId: string,
    docId: string,
    signatures: ElectronicSignatureRecord[],
    stamps: OfficialStampRecord[]
  ) => void;
  handleToggleWorkflowStep: (dossierId: string, stepId: string) => void;
  handleAddNote: (dossierId: string, content: string) => void;
  handleAddParty: (dossierId: string, party: Party) => void;
  handleUpdateParty: (dossierId: string, party: Party) => void;
  handleDeleteParty: (dossierId: string, partyId: string) => void;
  handleAddLedgerEntry: (dossierId: string, entry: FinancialEntry) => void;
  handleReverseDossierLedgerEntry: (dossierId: string, entryId: string, reason: string) => void;
  handleClientUploadDoc: (dossierId: string, docId: string, fileName: string) => void;
  handleConfirmAppointment: (dossierId: string) => void;
  handleUpdateRegulatory: (dossierId: string, reg: RegulatoryTracker) => void;
  handleAddOperatingEntry: (entry: OfficeOperatingEntry) => void;
  handleReverseOperatingEntry: (entryId: string, reason: string) => void;
  handleApplyOcrToDossier: (
    dossierId: string,
    extraction: OcrExtractionPayload,
    fileName: string,
    markOfficial: boolean
  ) => void;
  handleSaveDraftVersion: (draft: DeedDraftVersion) => void;
  handleToggleValidateDraft: (versionId: string) => void;
  handleToggleComplianceItem: (itemId: string) => void;
  handleOpenStudio: (dossierId: string | null, tab: 'ocr' | 'drafting') => void;
  handleOpenInstitutionalTab: (tab: InstitutionalWindowTab) => void;
  handleOpenRecordAccounting: () => void;
  handleSignIn: () => void;
  handleSignOut: () => void;
  reloadWorkspace: () => Promise<void>;
}

function LocalizedShell(props: LocalizedShellProps) {
  const { t, dir } = useI18n();
  const {
    activeNav,
    setActiveNav,
    selectedDossier,
    setSelectedDossierId,
    portalToken,
    setPortalToken,
    dossiers,
    appointments,
    sidebarCollapsed,
    setSidebarCollapsed,
    mobileMenuOpen,
    setMobileMenuOpen,
    userRole,
    setUserRole,
    authUser,
    authError,
    onDismissAuthError,
    dynamicAlerts,
    globalQuery,
    setGlobalQuery,
    stageFilter,
    setStageFilter,
    contractFilter,
    setContractFilter,
    newModalOpen,
    setNewModalOpen,
    officeSettings,
    setOfficeSettings,
    operatingEntries,
    complianceItems,
    draftVersions,
    studioTargetDossierId,
    studioInitialTab,
    commandPaletteOpen,
    setCommandPaletteOpen,
    institutionalTab,
    copilotOpen,
    setCopilotOpen,
    accountingAddTrigger,
    effectiveRole,
    canEditFinancial,
    canArchiveDossier,
    activeDossiersCount,
    handleSelectDossier,
    handleFilterFromDashboard,
    handleOpenClientPortal,
    handleCreateDossier,
    handleUpdateStage,
    handleArchiveDossier,
    handleRestoreDossier,
    handleUpdateDossierDetails,
    handleUpdateDocStatus,
    handleDeleteChecklistDoc,
    handleUpdateDocVisualMeta,
    handleToggleWorkflowStep,
    handleAddNote,
    handleAddParty,
    handleUpdateParty,
    handleDeleteParty,
    handleAddLedgerEntry,
    handleReverseDossierLedgerEntry,
    handleClientUploadDoc,
    handleConfirmAppointment,
    handleUpdateRegulatory,
    handleAddOperatingEntry,
    handleReverseOperatingEntry,
    handleApplyOcrToDossier,
    handleSaveDraftVersion,
    handleToggleValidateDraft,
    handleToggleComplianceItem,
    handleOpenStudio,
    handleOpenInstitutionalTab,
    handleOpenRecordAccounting,
    handleSignIn,
    handleSignOut,
    reloadWorkspace,
  } = props;

  if (activeNav === 'client-portal') {
    const isDirectPublicPortalUrl = Boolean(
      new URLSearchParams(window.location.search).get('portal')
    );
    return (
      <div dir={dir}>
        <ClientPortalView
          dossiers={dossiers}
          activeToken={portalToken}
          officeSettings={officeSettings}
          isAuthenticatedStaff={Boolean(authUser)}
          canReturnToOffice={!isDirectPublicPortalUrl || Boolean(authUser)}
          onSelectToken={setPortalToken}
          onClientUploadDoc={handleClientUploadDoc}
          onConfirmAppointment={handleConfirmAppointment}
          onExitPortal={() =>
            setActiveNav(selectedDossier ? 'dossiers' : 'dashboard')
          }
        />
      </div>
    );
  }

  const brandRoot = t('meta.brandTitle');
  const breadcrumb =
    activeNav === 'dashboard'
      ? [brandRoot, t('nav.dashboard')]
      : activeNav === 'compliance'
      ? [brandRoot, t('nav.compliance')]
      : activeNav === 'accounting'
      ? [brandRoot, t('nav.accounting')]
      : activeNav === 'studio'
      ? [brandRoot, t('nav.studio')]
      : activeNav === 'governance'
      ? [brandRoot, t('nav.governance')]
      : selectedDossier
      ? [brandRoot, t('nav.dossiers'), selectedDossier.id]
      : [brandRoot, t('nav.dossiers')];

  return (
    <div dir={dir} className="min-h-screen flex bg-[#F8FAFC] text-[#0F172A]">
      <Sidebar
        activeNav={activeNav}
        onSelectNav={(nav) => {
          setActiveNav(nav);
          if (nav !== 'dossiers') {
            setSelectedDossierId(null);
          }
        }}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        activeCount={activeDossiersCount}
        officeSettings={officeSettings}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopHeader
          breadcrumb={breadcrumb}
          globalQuery={globalQuery}
          onGlobalQueryChange={setGlobalQuery}
          dossiers={dossiers}
          onSelectDossier={handleSelectDossier}
          userRole={userRole}
          onToggleRole={setUserRole}
          onOpenNewDossier={() => setNewModalOpen(true)}
          onOpenCommandPalette={() => setCommandPaletteOpen(true)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          authUser={authUser}
          onSignIn={handleSignIn}
          onSignOut={handleSignOut}
          officeSettings={officeSettings}
        />

        {authError && (
          <div className="mx-4 sm:mx-6 lg:mx-8 mt-4 px-4 py-2.5 bg-red-50 border border-red-200 rounded-lg text-xs font-medium text-red-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{authError}</span>
            </div>
            <button
              type="button"
              onClick={onDismissAuthError}
              className="p-1 text-red-600 hover:text-red-900 cursor-pointer"
              aria-label={t('common.close')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {activeNav === 'dashboard' ? (
            <DashboardView
              dossiers={dossiers}
              alerts={dynamicAlerts}
              appointments={appointments}
              userRole={userRole}
              officeSettings={officeSettings}
              canEditFinancial={canEditFinancial}
              onSelectDossier={handleSelectDossier}
              onFilterByStage={handleFilterFromDashboard}
              onOpenNewDossier={() => setNewModalOpen(true)}
              onOpenStudio={(tab) => handleOpenStudio(dossiers[0]?.id || null, tab)}
              onOpenRecordAccounting={handleOpenRecordAccounting}
              onOpenCopilot={() => setCopilotOpen(true)}
              onOpenInstitutionalTab={handleOpenInstitutionalTab}
            />
          ) : activeNav === 'compliance' ? (
            <ComplianceHubView
              dossiers={dossiers.filter((d) => !d.isArchived)}
              officeSettings={officeSettings}
              canValidateRecords={canArchiveDossier}
              initialWindow={institutionalTab}
              complianceItems={complianceItems}
              onToggleComplianceItem={handleToggleComplianceItem}
              onSelectDossier={handleSelectDossier}
              onUpdateRegulatory={handleUpdateRegulatory}
            />
          ) : activeNav === 'accounting' ? (
            <AccountingView
              dossiers={dossiers}
              operatingEntries={operatingEntries}
              officeSettings={officeSettings}
              canEditFinancial={canEditFinancial}
              addFormTrigger={accountingAddTrigger}
              onSelectDossier={handleSelectDossier}
              onAddDossierLedgerEntry={handleAddLedgerEntry}
              onAddOperatingEntry={handleAddOperatingEntry}
              onReverseDossierLedgerEntry={handleReverseDossierLedgerEntry}
              onReverseOperatingEntry={handleReverseOperatingEntry}
            />
          ) : activeNav === 'studio' ? (
            <StudioView
              dossiers={dossiers.filter((d) => !d.isArchived)}
              initialDossierId={studioTargetDossierId}
              initialTab={studioInitialTab}
              officeSettings={officeSettings}
              canValidateRecords={canArchiveDossier}
              draftVersions={draftVersions}
              onApplyOcrToDossier={handleApplyOcrToDossier}
              onSaveDraftVersion={handleSaveDraftVersion}
              onToggleValidateDraft={handleToggleValidateDraft}
              onSelectDossier={handleSelectDossier}
            />
          ) : activeNav === 'governance' ? (
            <GovernanceView
              isAuthenticated={Boolean(authUser)}
              currentRole={effectiveRole}
              officeSettings={officeSettings}
              onUpdateOfficeSettings={setOfficeSettings}
              onSignIn={handleSignIn}
              onRestoreComplete={reloadWorkspace}
            />
          ) : selectedDossier ? (
            <DossierDetailView
              dossier={selectedDossier}
              userRole={userRole}
              officeSettings={officeSettings}
              canEditFinancial={canEditFinancial}
              canArchiveDossier={canArchiveDossier}
              onBack={() => setSelectedDossierId(null)}
              onUpdateStage={handleUpdateStage}
              onUpdateDossierDetails={handleUpdateDossierDetails}
              onUpdateDocStatus={handleUpdateDocStatus}
              onDeleteChecklistDoc={handleDeleteChecklistDoc}
              onUpdateDocSignaturesAndStamps={(docId, sigs, stps) =>
                handleUpdateDocVisualMeta(selectedDossier.id, docId, sigs, stps)
              }
              onToggleWorkflowStep={handleToggleWorkflowStep}
              onAddNote={handleAddNote}
              onAddParty={handleAddParty}
              onUpdateParty={handleUpdateParty}
              onDeleteParty={handleDeleteParty}
              onAddLedgerEntry={handleAddLedgerEntry}
              onReverseLedgerEntry={handleReverseDossierLedgerEntry}
              onOpenClientPortal={handleOpenClientPortal}
              onArchiveDossier={handleArchiveDossier}
              onRestoreDossier={handleRestoreDossier}
              onOpenStudio={handleOpenStudio}
              onOpenInstitutionalTab={handleOpenInstitutionalTab}
            />
          ) : (
            <DossiersTableView
              dossiers={dossiers}
              stageFilter={stageFilter}
              onStageFilterChange={setStageFilter}
              contractFilter={contractFilter}
              onContractFilterChange={setContractFilter}
              searchQuery={globalQuery}
              onSearchQueryChange={setGlobalQuery}
              canArchiveDossier={canArchiveDossier}
              onRestoreDossier={handleRestoreDossier}
              onSelectDossier={handleSelectDossier}
              onOpenNewDossier={() => setNewModalOpen(true)}
            />
          )}
        </main>
      </div>

      <NewDossierModal
        open={newModalOpen}
        existingIds={dossiers.map((d) => d.id)}
        officeSettings={officeSettings}
        onClose={() => setNewModalOpen(false)}
        onCreateDossier={handleCreateDossier}
      />

      <CommandPaletteModal
        open={commandPaletteOpen}
        dossiers={dossiers}
        onClose={() => setCommandPaletteOpen(false)}
        onSelectDossier={handleSelectDossier}
        onNavigate={(nav) => {
          setActiveNav(nav);
          if (nav !== 'dossiers') {
            setSelectedDossierId(null);
          }
        }}
        onOpenInstitutionalTab={handleOpenInstitutionalTab}
        onOpenNewDossier={() => setNewModalOpen(true)}
        onOpenStudio={handleOpenStudio}
        onOpenCopilot={() => setCopilotOpen(true)}
      />

      <CopilotWidget
        userRole={userRole}
        officeSettings={officeSettings}
        dossiers={dossiers}
        selectedDossier={selectedDossier}
        operatingEntries={operatingEntries}
        controlledOpen={copilotOpen}
        onControlledOpenChange={setCopilotOpen}
      />
    </div>
  );
}
