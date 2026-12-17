import { FormEvent, useState } from 'react';
import {
  AlertTriangle,
  ArchiveRestore,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  Landmark,
  Link2,
  Lock,
  Pencil,
  Printer,
  RotateCcw,
  ScanLine,
  Send,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { DOSSIER_STAGES } from '../data/mockDossiers';
import { useI18n } from '../i18n/I18nContext';
import {
  ChecklistDocument,
  DocumentStatus,
  Dossier,
  DossierStage,
  ElectronicSignatureRecord,
  FinancialEntry,
  InstitutionalWindowTab,
  OfficeSettings,
  OfficialStampRecord,
  Party,
  UserRole,
} from '../types/notary';
import { uploadProtectedDocument } from '../lib/apiClient';
import { DocumentPreviewModal } from './DocumentPreviewModal';
import { FinancialLedgerTab } from './FinancialLedgerTab';
import { DocStatusText, StageText } from './StageIndicator';

interface DossierDetailViewProps {
  dossier: Dossier;
  userRole: UserRole;
  officeSettings: OfficeSettings;
  canEditFinancial: boolean;
  canArchiveDossier: boolean;
  onBack: () => void;
  onUpdateStage: (dossierId: string, stage: DossierStage) => void;
  onUpdateDossierDetails?: (dossierId: string, updates: Partial<Dossier>) => void;
  onUpdateDocStatus: (
    dossierId: string,
    docId: string,
    status: DocumentStatus,
    fileName?: string,
    extra?: { signedUrl?: string; mimeType?: string }
  ) => void;
  onDeleteChecklistDoc?: (dossierId: string, docId: string) => void;
  onUpdateDocSignaturesAndStamps?: (
    docId: string,
    signatures: ElectronicSignatureRecord[],
    stamps: OfficialStampRecord[]
  ) => void;
  onToggleWorkflowStep: (dossierId: string, stepId: string) => void;
  onAddNote: (dossierId: string, content: string) => void;
  onAddParty: (dossierId: string, party: Party) => void;
  onUpdateParty?: (dossierId: string, party: Party) => void;
  onDeleteParty?: (dossierId: string, partyId: string) => void;
  onAddLedgerEntry: (dossierId: string, entry: FinancialEntry) => void;
  onReverseLedgerEntry?: (dossierId: string, entryId: string, reason: string) => void;
  onOpenClientPortal: (token: string) => void;
  onArchiveDossier?: (dossierId: string) => void;
  onRestoreDossier?: (dossierId: string) => void;
  onOpenStudio?: (dossierId: string, tab: 'ocr' | 'drafting') => void;
  onOpenInstitutionalTab?: (tab: InstitutionalWindowTab) => void;
}

export function DossierDetailView({
  dossier,
  userRole,
  officeSettings,
  canEditFinancial,
  canArchiveDossier,
  onBack,
  onUpdateStage,
  onUpdateDossierDetails,
  onUpdateDocStatus,
  onDeleteChecklistDoc,
  onUpdateDocSignaturesAndStamps,
  onToggleWorkflowStep,
  onAddNote,
  onAddParty,
  onUpdateParty,
  onDeleteParty,
  onAddLedgerEntry,
  onReverseLedgerEntry,
  onOpenClientPortal,
  onArchiveDossier,
  onRestoreDossier,
  onOpenStudio,
  onOpenInstitutionalTab,
}: DossierDetailViewProps) {
  const {
    t,
    formatMad,
    formatNumber,
    formatDate,
    translateStage,
    translateContractType,
    translateDocStatus,
    translateDocCategory,
    translateRequiredFrom,
    translatePartyRole,
  } = useI18n();

  const [activeTab, setActiveTab] = useState<'overview' | 'financial'>(
    'overview'
  );
  const [previewDoc, setPreviewDoc] = useState<ChecklistDocument | null>(null);
  const [noteInput, setNoteInput] = useState('');
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Quick Add Party state
  const [addingParty, setAddingParty] = useState(false);
  const [newPartyName, setNewPartyName] = useState('');
  const [newPartyCin, setNewPartyCin] = useState('');
  const [newPartyIce, setNewPartyIce] = useState('');
  const [newPartyRole, setNewPartyRole] = useState<Party['role']>('Buyer');
  const [newPartyPhone, setNewPartyPhone] = useState('+212 6');

  // Edit / Delete Party state
  const [editingPartyId, setEditingPartyId] = useState<string | null>(null);
  const [editPartyDraft, setEditPartyDraft] = useState<Party | null>(null);
  const [confirmDeletePartyId, setConfirmDeletePartyId] = useState<string | null>(null);

  // Delete Checklist Doc confirm state
  const [confirmDeleteDocId, setConfirmDeleteDocId] = useState<string | null>(null);

  // Edit Dossier Modal state
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editTitle, setEditTitle] = useState(dossier.title);
  const [editClerc, setEditClerc] = useState(dossier.assignedClerc);
  const [editTf, setEditTf] = useState(dossier.propertyTitle?.titreFoncier || '');
  const [editConservation, setEditConservation] = useState(
    dossier.propertyTitle?.conservation || ''
  );
  const [editSurface, setEditSurface] = useState(
    String(dossier.propertyTitle?.surfaceSqm || '')
  );
  const [editDeclaredValue, setEditDeclaredValue] = useState(
    String(dossier.propertyTitle?.declaredValueMad || '')
  );
  const [editPropAddress, setEditPropAddress] = useState(
    dossier.propertyTitle?.address || ''
  );
  const [editCompanyName, setEditCompanyName] = useState(
    dossier.corporateInfo?.companyName || ''
  );
  const [editLegalForm, setEditLegalForm] = useState(
    dossier.corporateInfo?.legalForm || ''
  );
  const [editCapitalMad, setEditCapitalMad] = useState(
    String(dossier.corporateInfo?.capitalMad || '')
  );
  const [editCertNegatif, setEditCertNegatif] = useState(
    dossier.corporateInfo?.certificatNegatif || ''
  );
  const [editCorpCity, setEditCorpCity] = useState(
    dossier.corporateInfo?.city || ''
  );
  const [editAptDate, setEditAptDate] = useState(
    dossier.nextAppointment?.date || ''
  );
  const [editAptTime, setEditAptTime] = useState(
    dossier.nextAppointment?.time || ''
  );
  const [editAptLocation, setEditAptLocation] = useState(
    dossier.nextAppointment?.location || ''
  );
  const [editAptPurpose, setEditAptPurpose] = useState(
    dossier.nextAppointment?.purpose || ''
  );

  const openEditDossierModal = () => {
    setEditTitle(dossier.title);
    setEditClerc(dossier.assignedClerc);
    setEditTf(dossier.propertyTitle?.titreFoncier || '');
    setEditConservation(dossier.propertyTitle?.conservation || '');
    setEditSurface(String(dossier.propertyTitle?.surfaceSqm || ''));
    setEditDeclaredValue(String(dossier.propertyTitle?.declaredValueMad || ''));
    setEditPropAddress(dossier.propertyTitle?.address || '');
    setEditCompanyName(dossier.corporateInfo?.companyName || '');
    setEditLegalForm(dossier.corporateInfo?.legalForm || '');
    setEditCapitalMad(String(dossier.corporateInfo?.capitalMad || ''));
    setEditCertNegatif(dossier.corporateInfo?.certificatNegatif || '');
    setEditCorpCity(dossier.corporateInfo?.city || '');
    setEditAptDate(dossier.nextAppointment?.date || '');
    setEditAptTime(dossier.nextAppointment?.time || '');
    setEditAptLocation(dossier.nextAppointment?.location || '');
    setEditAptPurpose(dossier.nextAppointment?.purpose || '');
    setEditModalOpen(true);
  };

  const handleSaveDossierEdits = (e: FormEvent) => {
    e.preventDefault();
    if (!onUpdateDossierDetails || !editTitle.trim()) return;

    const updates: Partial<Dossier> = {
      title: editTitle.trim(),
      assignedClerc: editClerc.trim() || dossier.assignedClerc,
    };

    if (dossier.propertyTitle || editTf.trim() || editPropAddress.trim()) {
      updates.propertyTitle = {
        titreFoncier: editTf.trim(),
        conservation: editConservation.trim() || officeSettings.city,
        address: editPropAddress.trim(),
        surfaceSqm: Math.max(0, Number(editSurface) || 0),
        declaredValueMad: Math.max(0, Number(editDeclaredValue) || 0),
      };
    }

    if (dossier.corporateInfo || editCompanyName.trim()) {
      updates.corporateInfo = {
        companyName: editCompanyName.trim(),
        legalForm: editLegalForm.trim() || 'SARL',
        capitalMad: Math.max(0, Number(editCapitalMad) || 0),
        certificatNegatif: editCertNegatif.trim(),
        city: editCorpCity.trim() || officeSettings.city,
      };
    }

    if (editAptDate.trim() || dossier.nextAppointment) {
      updates.nextAppointment = {
        date: editAptDate.trim() || dossier.nextAppointment?.date || '',
        time: editAptTime.trim() || dossier.nextAppointment?.time || '10:00',
        location:
          editAptLocation.trim() ||
          dossier.nextAppointment?.location ||
          officeSettings.city,
        purpose: editAptPurpose.trim() || dossier.nextAppointment?.purpose || '',
        confirmedByClient: Boolean(dossier.nextAppointment?.confirmedByClient),
      };
    }

    onUpdateDossierDetails(dossier.id, updates);
    setEditModalOpen(false);
  };

  const activePreviewDoc = previewDoc
    ? dossier.checklist.find((c) => c.id === previewDoc.id) || previewDoc
    : null;

  const missingDocs = dossier.checklist.filter((c) => c.status === 'Missing');
  const expiringDocs = dossier.checklist.filter(
    (c) => c.status === 'Expiring Soon'
  );

  const trackingUrl = `${window.location.origin}/?portal=${dossier.clientToken}`;

  const localizedUserRole =
    userRole === 'Notaire'
      ? t('roles.notary')
      : userRole === 'Accountant'
      ? t('roles.accountant')
      : t('roles.clerc');

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(trackingUrl);
    } catch {
      // Clipboard fallback ignored cleanly
    }
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const handleNoteSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!noteInput.trim()) return;
    onAddNote(dossier.id, noteInput.trim());
    setNoteInput('');
  };

  const handleAddPartySubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!newPartyName.trim()) return;
    onAddParty(dossier.id, {
      id: `p-${Date.now()}`,
      role: newPartyRole,
      fullName: newPartyName.trim(),
      cinOrRc: newPartyCin.trim() || 'A000000',
      iceNumber: newPartyIce.trim() || undefined,
      phone: newPartyPhone.trim(),
      email: 'party@etude-notariale.ma',
      city: officeSettings.city,
    });
    setNewPartyName('');
    setNewPartyCin('');
    setNewPartyIce('');
    setAddingParty(false);
  };

  const handleFileUploadForDoc = async (docId: string, file?: File) => {
    setUploadError(null);
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (!ext || !['pdf', 'jpg', 'jpeg', 'png'].includes(ext)) {
      setUploadError(t('dossiers.detail.invalidFileError'));
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setUploadError(t('dossiers.detail.fileTooLargeError'));
      return;
    }
    try {
      const uploaded = await uploadProtectedDocument(dossier.id, file);
      onUpdateDocStatus(dossier.id, docId, 'Received', uploaded.fileName || file.name, {
        signedUrl: uploaded.signedUrl,
        mimeType: uploaded.mimeType,
      });
    } catch (err) {
      if (err instanceof TypeError && !navigator.onLine) {
        onUpdateDocStatus(dossier.id, docId, 'Received', file.name);
        return;
      }
      const msg = err instanceof Error ? err.message : '';
      setUploadError(msg || t('dossiers.detail.invalidFileError'));
    }
  };

  const readyDocsCount = dossier.checklist.filter(
    (c) => c.status === 'Verified' || c.status === 'Received'
  ).length;

  return (
    <div className="space-y-5">
      {/* Archived Dossier Banner */}
      {dossier.isArchived && (
        <div className="px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-[#B45309] font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{t('dossiers.detail.archivedNotice')}</span>
          </div>
          {canArchiveDossier && onRestoreDossier && (
            <button
              type="button"
              onClick={() => onRestoreDossier(dossier.id)}
              className="h-8 px-3 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t('dossiers.detail.restoreDossier')}</span>
            </button>
          )}
        </div>
      )}

      {/* Top Dossier Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <button
                onClick={onBack}
                className="inline-flex items-center gap-1 text-[#475569] hover:text-[#0F172A] font-medium transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
                <span>{t('dossiers.detail.backToDossiers')}</span>
              </button>
              <span className="text-slate-300">/</span>
              <span
                dir="ltr"
                className="font-mono-tabular font-semibold text-[#0F172A] inline-block"
              >
                {dossier.id}
              </span>
              <span className="text-slate-300">·</span>
              <span className="text-[#475569]">
                {translateContractType(dossier.contractType)}
              </span>
              <span className="text-slate-300">·</span>
              <span className="text-[#475569]">
                {t('dossiers.detail.clercLabel')}: {dossier.assignedClerc}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-xl font-semibold tracking-tight text-[#0F172A]">
                {dossier.title}
              </h1>
              <StageText stage={dossier.stage} />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <select
              value={dossier.stage}
              onChange={(e) =>
                onUpdateStage(dossier.id, e.target.value as DossierStage)
              }
              aria-label={t('dossiers.detail.stagePrefix')}
              className="h-9 px-3 text-xs font-medium bg-[#F8FAFC] border border-slate-200 rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0F172A]"
            >
              {DOSSIER_STAGES.map((st) => (
                <option key={st} value={st}>
                  {t('dossiers.detail.stagePrefix')}: {translateStage(st)}
                </option>
              ))}
            </select>

            {onUpdateDossierDetails && (
              <button
                type="button"
                onClick={openEditDossierModal}
                className="h-9 px-3 border border-slate-200 hover:border-[#0F172A] text-xs font-medium text-[#0F172A] rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5 text-[#475569]" />
                <span>{t('dossiers.detail.editDossierBtn')}</span>
              </button>
            )}

            {onOpenStudio && (
              <>
                <button
                  onClick={() => onOpenStudio(dossier.id, 'ocr')}
                  className="h-9 px-3 border border-slate-200 hover:border-[#0F172A] text-xs font-medium text-[#0F172A] rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <ScanLine className="w-3.5 h-3.5 text-[#B45309]" />
                  <span>{t('dossiers.detail.scanOcr')}</span>
                </button>
                <button
                  onClick={() => onOpenStudio(dossier.id, 'drafting')}
                  className="h-9 px-3 border border-slate-200 hover:border-[#0F172A] text-xs font-medium text-[#0F172A] rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-[#B45309]" />
                  <span>{t('dossiers.detail.draftDeed')}</span>
                </button>
              </>
            )}

            {canArchiveDossier &&
              (dossier.isArchived ? (
                onRestoreDossier && (
                  <button
                    type="button"
                    onClick={() => onRestoreDossier(dossier.id)}
                    className="h-9 px-3 border border-emerald-300 bg-emerald-50 text-xs font-semibold text-emerald-800 hover:border-emerald-600 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <ArchiveRestore className="w-3.5 h-3.5" />
                    <span>{t('dossiers.detail.restoreDossier')}</span>
                  </button>
                )
              ) : (
                onArchiveDossier && (
                  <button
                    type="button"
                    onClick={() => onArchiveDossier(dossier.id)}
                    className="h-9 px-3 border border-slate-200 hover:border-red-600 text-xs font-medium text-[#475569] hover:text-red-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {t('dossiers.detail.archiveFile')}
                  </button>
                )
              ))}

            <button
              onClick={() => setLinkModalOpen(true)}
              className="h-9 px-3.5 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5 text-amber-400" />
              <span>{t('dossiers.detail.generateClientLink')}</span>
            </button>
          </div>
        </div>

        {/* Workspace Tabs */}
        <div className="mt-5 pt-3 border-t border-slate-100 flex items-center gap-6">
          <button
            onClick={() => setActiveTab('overview')}
            className={`pb-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'overview'
                ? 'border-[#0F172A] text-[#0F172A]'
                : 'border-transparent text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            {t('dossiers.detail.tabOverview')}
          </button>
          <button
            onClick={() => setActiveTab('financial')}
            className={`pb-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'financial'
                ? 'border-[#0F172A] text-[#0F172A]'
                : 'border-transparent text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            {t('dossiers.detail.tabFinancial', {
              count: formatNumber(dossier.ledger.length),
            })}
          </button>
        </div>
      </div>

      {/* Tab Content */}
      {activeTab === 'financial' ? (
        <FinancialLedgerTab
          dossier={dossier}
          officeSettings={officeSettings}
          canEditFinancial={canEditFinancial}
          onAddEntry={(entry) => onAddLedgerEntry(dossier.id, entry)}
          onReverseEntry={
            onReverseLedgerEntry
              ? (entryId, reason) => onReverseLedgerEntry(dossier.id, entryId, reason)
              : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* LEFT COLUMN: Metadata, Land Title, Involved Parties */}
          <div className="xl:col-span-4 space-y-5">
            {/* Property / Corporate Metadata */}
            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#0F172A]">
                  {dossier.propertyTitle
                    ? t('dossiers.detail.landTitleHeading')
                    : dossier.corporateInfo
                    ? t('dossiers.detail.corporateHeading')
                    : t('dossiers.detail.mandateHeading')}
                </h2>
                <Landmark className="w-4 h-4 text-slate-400" />
              </div>

              {dossier.propertyTitle ? (
                <dl className="grid grid-cols-2 gap-y-3 gap-x-4 text-xs">
                  <div>
                    <dt className="text-[#475569]">{t('dossiers.detail.titreFoncier')}</dt>
                    <dd className="font-mono-tabular font-semibold text-[#0F172A] mt-0.5">
                      <span dir="ltr" className="inline-block">
                        {dossier.propertyTitle.titreFoncier}
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#475569]">{t('dossiers.detail.conservation')}</dt>
                    <dd className="font-medium text-[#0F172A] mt-0.5">
                      {dossier.propertyTitle.conservation}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#475569]">{t('dossiers.detail.surfaceArea')}</dt>
                    <dd className="font-mono-tabular text-[#0F172A] mt-0.5">
                      <span dir="ltr" className="inline-block">
                        {formatNumber(dossier.propertyTitle.surfaceSqm)} m²
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#475569]">{t('dossiers.detail.declaredValue')}</dt>
                    <dd className="font-mono-tabular font-semibold text-[#0F172A] mt-0.5">
                      <span dir="ltr" className="inline-block">
                        {formatMad(dossier.propertyTitle.declaredValueMad)}
                      </span>
                    </dd>
                  </div>
                  <div className="col-span-2 pt-2 border-t border-slate-100">
                    <dt className="text-[#475569]">{t('dossiers.detail.propertyLocation')}</dt>
                    <dd className="text-[#0F172A] mt-0.5 leading-relaxed">
                      {dossier.propertyTitle.address}
                    </dd>
                  </div>
                </dl>
              ) : dossier.corporateInfo ? (
                <dl className="grid grid-cols-2 gap-y-3 gap-x-4 text-xs">
                  <div className="col-span-2">
                    <dt className="text-[#475569]">{t('dossiers.detail.companyName')}</dt>
                    <dd className="font-semibold text-[#0F172A] mt-0.5">
                      {dossier.corporateInfo.companyName}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#475569]">{t('dossiers.detail.legalForm')}</dt>
                    <dd className="font-medium text-[#0F172A] mt-0.5">
                      {dossier.corporateInfo.legalForm}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#475569]">{t('dossiers.detail.certificatNegatif')}</dt>
                    <dd className="font-mono-tabular font-semibold text-[#0F172A] mt-0.5">
                      <span dir="ltr" className="inline-block">
                        {dossier.corporateInfo.certificatNegatif}
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#475569]">{t('dossiers.detail.shareCapital')}</dt>
                    <dd className="font-mono-tabular font-semibold text-[#0F172A] mt-0.5">
                      <span dir="ltr" className="inline-block">
                        {formatMad(dossier.corporateInfo.capitalMad)}
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#475569]">{t('dossiers.detail.jurisdiction')}</dt>
                    <dd className="text-[#0F172A] mt-0.5">
                      {dossier.corporateInfo.city}
                    </dd>
                  </div>
                </dl>
              ) : (
                <dl className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <dt className="text-[#475569]">{t('dossiers.detail.actType')}</dt>
                    <dd className="font-medium text-[#0F172A] mt-0.5">
                      {translateContractType(dossier.contractType)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#475569]">{t('dossiers.detail.openedOn')}</dt>
                    <dd className="font-mono-tabular text-[#0F172A] mt-0.5">
                      <span dir="ltr" className="inline-block">
                        {formatDate(dossier.createdAt)}
                      </span>
                    </dd>
                  </div>
                </dl>
              )}
            </section>

            {/* Involved Parties */}
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#0F172A]">
                  {t('dossiers.detail.involvedParties', {
                    count: formatNumber(dossier.parties.length),
                  })}
                </h2>
                <button
                  onClick={() => setAddingParty((prev) => !prev)}
                  className="text-xs font-medium text-[#0F172A] hover:text-[#B45309] inline-flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{t('dossiers.detail.addParty')}</span>
                </button>
              </div>

              {addingParty && (
                <form
                  onSubmit={handleAddPartySubmit}
                  className="p-4 bg-[#F8FAFC] border-b border-slate-200 space-y-2.5"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={newPartyRole}
                      onChange={(e) =>
                        setNewPartyRole(e.target.value as Party['role'])
                      }
                      className="h-8 px-2 text-xs bg-white border border-slate-200 rounded-md"
                    >
                      <option value="Seller">{translatePartyRole('Seller')}</option>
                      <option value="Buyer">{translatePartyRole('Buyer')}</option>
                      <option value="Borrower">{translatePartyRole('Borrower')}</option>
                      <option value="Agent">{translatePartyRole('Agent')}</option>
                      <option value="Shareholder">{translatePartyRole('Shareholder')}</option>
                    </select>
                    <input
                      type="text"
                      dir="ltr"
                      value={newPartyCin}
                      onChange={(e) => setNewPartyCin(e.target.value)}
                      placeholder={t('dossiers.detail.cinRcPlaceholder')}
                      className="h-8 px-2.5 text-xs font-mono-tabular bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                  <input
                    type="text"
                    required
                    value={newPartyName}
                    onChange={(e) => setNewPartyName(e.target.value)}
                    placeholder={t('dossiers.detail.fullLegalNamePlaceholder')}
                    className="w-full h-8 px-2.5 text-xs bg-white border border-slate-200 rounded-md"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      dir="ltr"
                      value={newPartyIce}
                      onChange={(e) => setNewPartyIce(e.target.value)}
                      placeholder={t('dossiers.detail.icePlaceholder')}
                      className="h-8 px-2.5 text-xs font-mono-tabular bg-white border border-slate-200 rounded-md"
                    />
                    <input
                      type="text"
                      dir="ltr"
                      value={newPartyPhone}
                      onChange={(e) => setNewPartyPhone(e.target.value)}
                      placeholder={t('dossiers.detail.phonePlaceholder')}
                      className="h-8 px-2.5 text-xs font-mono-tabular bg-white border border-slate-200 rounded-md"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="h-8 px-3 bg-[#0F172A] text-white text-xs font-semibold rounded-md cursor-pointer"
                    >
                      {t('dossiers.detail.saveParty')}
                    </button>
                  </div>
                </form>
              )}

              <div className="divide-y divide-slate-100">
                {dossier.parties.map((party) => {
                  const isEditingThis =
                    editingPartyId === party.id && editPartyDraft !== null;
                  return (
                    <div key={party.id} className="p-4 space-y-2">
                      {isEditingThis && editPartyDraft ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (!onUpdateParty || !editPartyDraft.fullName.trim()) return;
                            onUpdateParty(dossier.id, {
                              ...editPartyDraft,
                              fullName: editPartyDraft.fullName.trim(),
                              cinOrRc: editPartyDraft.cinOrRc.trim() || party.cinOrRc,
                              iceNumber: editPartyDraft.iceNumber?.trim() || undefined,
                            });
                            setEditingPartyId(null);
                            setEditPartyDraft(null);
                          }}
                          className="space-y-2 bg-[#F8FAFC] p-3 rounded-lg border border-slate-200"
                        >
                          <div className="grid grid-cols-2 gap-2">
                            <select
                              value={editPartyDraft.role}
                              onChange={(e) =>
                                setEditPartyDraft({
                                  ...editPartyDraft,
                                  role: e.target.value as Party['role'],
                                })
                              }
                              className="h-8 px-2 text-xs bg-white border border-slate-200 rounded-md"
                            >
                              <option value="Seller">{translatePartyRole('Seller')}</option>
                              <option value="Buyer">{translatePartyRole('Buyer')}</option>
                              <option value="Borrower">{translatePartyRole('Borrower')}</option>
                              <option value="Lender Bank">{translatePartyRole('Lender Bank')}</option>
                              <option value="Principal">{translatePartyRole('Principal')}</option>
                              <option value="Agent">{translatePartyRole('Agent')}</option>
                              <option value="Managing Partner">{translatePartyRole('Managing Partner')}</option>
                              <option value="Shareholder">{translatePartyRole('Shareholder')}</option>
                            </select>
                            <input
                              type="text"
                              dir="ltr"
                              value={editPartyDraft.cinOrRc}
                              onChange={(e) =>
                                setEditPartyDraft({
                                  ...editPartyDraft,
                                  cinOrRc: e.target.value,
                                })
                              }
                              placeholder={t('dossiers.detail.cinRcPlaceholder')}
                              className="h-8 px-2 text-xs font-mono-tabular bg-white border border-slate-200 rounded-md"
                            />
                          </div>
                          <input
                            type="text"
                            required
                            value={editPartyDraft.fullName}
                            onChange={(e) =>
                              setEditPartyDraft({
                                ...editPartyDraft,
                                fullName: e.target.value,
                              })
                            }
                            className="w-full h-8 px-2 text-xs bg-white border border-slate-200 rounded-md"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="text"
                              dir="ltr"
                              value={editPartyDraft.iceNumber || ''}
                              onChange={(e) =>
                                setEditPartyDraft({
                                  ...editPartyDraft,
                                  iceNumber: e.target.value,
                                })
                              }
                              placeholder={t('dossiers.detail.icePlaceholder')}
                              className="h-8 px-2 text-xs font-mono-tabular bg-white border border-slate-200 rounded-md"
                            />
                            <input
                              type="text"
                              dir="ltr"
                              value={editPartyDraft.phone}
                              onChange={(e) =>
                                setEditPartyDraft({
                                  ...editPartyDraft,
                                  phone: e.target.value,
                                })
                              }
                              placeholder={t('dossiers.detail.phonePlaceholder')}
                              className="h-8 px-2 text-xs font-mono-tabular bg-white border border-slate-200 rounded-md"
                            />
                          </div>
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPartyId(null);
                                setEditPartyDraft(null);
                              }}
                              className="h-7 px-2.5 text-[11px] font-medium text-[#475569] border border-slate-200 rounded-md bg-white cursor-pointer"
                            >
                              {t('common.cancel')}
                            </button>
                            <button
                              type="submit"
                              className="h-7 px-2.5 text-[11px] font-semibold text-white bg-[#0F172A] rounded-md cursor-pointer"
                            >
                              {t('dossiers.detail.savePartyChanges')}
                            </button>
                          </div>
                        </form>
                      ) : (
                        <>
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-[#B45309]">
                              {translatePartyRole(party.role)}
                            </span>
                            <div className="flex items-center gap-2">
                              <span className="font-mono-tabular text-[#475569]">
                                {t('dossiers.detail.cinRcPlaceholder')}:{' '}
                                <span dir="ltr" className="inline-block">
                                  {party.cinOrRc}
                                </span>
                              </span>
                              {onUpdateParty && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingPartyId(party.id);
                                    setEditPartyDraft({ ...party });
                                    setConfirmDeletePartyId(null);
                                  }}
                                  aria-label={t('dossiers.detail.editPartyBtn')}
                                  className="p-1 text-slate-400 hover:text-[#0F172A] cursor-pointer"
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                              )}
                              {onDeleteParty && dossier.parties.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeletePartyId(party.id)}
                                  aria-label={t('dossiers.detail.deletePartyBtn')}
                                  className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                          <p className="text-sm font-semibold text-[#0F172A]">
                            {party.fullName}
                          </p>
                          <p className="text-xs text-[#475569] font-mono-tabular">
                            <span dir="ltr" className="inline-block">
                              {party.phone}
                            </span>{' '}
                            ·{' '}
                            <span dir="ltr" className="inline-block">
                              {party.email}
                            </span>
                            {party.iceNumber ? (
                              <span dir="ltr" className="inline-block">
                                {' '}· ICE {party.iceNumber}
                              </span>
                            ) : (
                              ''
                            )}
                          </p>
                          {confirmDeletePartyId === party.id && onDeleteParty && (
                            <div className="mt-2 p-2 bg-red-50 border border-red-200 rounded-md flex items-center justify-between gap-2 text-[11px]">
                              <span className="text-red-800 font-medium">
                                {t('dossiers.detail.confirmDeleteParty')}
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeletePartyId(null)}
                                  className="px-2 py-0.5 bg-white border border-slate-200 rounded text-[#475569] cursor-pointer"
                                >
                                  {t('common.cancel')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteParty(dossier.id, party.id);
                                    setConfirmDeletePartyId(null);
                                  }}
                                  className="px-2 py-0.5 bg-red-700 text-white font-semibold rounded cursor-pointer"
                                >
                                  {t('dossiers.detail.deletePartyBtn')}
                                </button>
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* CENTER COLUMN: Interactive Smart Document Checklist */}
          <div className="xl:col-span-5 space-y-4">
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-[#0F172A]">
                    {t('dossiers.detail.smartChecklist')}
                  </h2>
                  <p className="text-xs text-[#475569] mt-0.5">
                    {t('dossiers.detail.autoConfiguredFor', {
                      type: translateContractType(dossier.contractType),
                    })}
                  </p>
                </div>
                <span className="text-xs font-mono-tabular font-semibold text-[#0F172A] shrink-0">
                  {formatNumber(readyDocsCount)}/{formatNumber(dossier.checklist.length)}{' '}
                  {t('dossiers.detail.readySuffix')}
                </span>
              </div>

              {/* Upload Validation Alert */}
              {uploadError && (
                <div className="px-5 py-2.5 bg-red-50 border-b border-red-200 text-xs font-medium text-red-800 flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{uploadError}</span>
                </div>
              )}

              {/* Missing / Expiring Doc Alert */}
              {(missingDocs.length > 0 || expiringDocs.length > 0) && (
                <div className="px-5 py-3 bg-amber-50/70 border-b border-amber-200/80 flex items-start gap-2.5 text-xs">
                  <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                  <div className="text-[#0F172A]">
                    {missingDocs.length > 0 && (
                      <p className="font-medium">
                        {missingDocs.length === 1
                          ? t('dossiers.detail.missingDocsAlertSingular')
                          : t('dossiers.detail.missingDocsAlertPlural', {
                              count: formatNumber(missingDocs.length),
                            })}
                      </p>
                    )}
                    {expiringDocs.length > 0 && (
                      <p className="text-[#B45309] mt-0.5">
                        {t('dossiers.detail.expiringDocsAlert', {
                          count: formatNumber(expiringDocs.length),
                        })}
                      </p>
                    )}
                  </div>
                </div>
              )}

              <div className="divide-y divide-slate-100">
                {dossier.checklist.map((doc) => (
                  <div
                    key={doc.id}
                    className="p-4 hover:bg-[#F8FAFC] transition-colors space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#0F172A]">
                          {doc.title}
                        </p>
                        <p className="text-xs text-[#475569] mt-0.5">
                          {translateDocCategory(doc.category)} ·{' '}
                          {translateRequiredFrom(doc.requiredFrom)}
                          {doc.expiresAt ? (
                            <>
                              {' '}·{' '}
                              <span dir="ltr" className="inline-block">
                                {formatDate(doc.expiresAt)}
                              </span>
                            </>
                          ) : null}
                          {doc.sourceType === 'AI_EXTRACTED' && (
                            <span className="text-[#B45309] font-semibold">
                              {' '}· {t('dossiers.detail.aiExtractedTag')}
                            </span>
                          )}
                          {doc.sourceType === 'OFFICIAL_VERIFIED' && (
                            <span className="text-emerald-700 font-semibold">
                              {' '}· {t('dossiers.detail.officialVerifiedTag')}
                            </span>
                          )}
                        </p>
                      </div>
                      <DocStatusText status={doc.status} />
                    </div>

                    {doc.notes && (
                      <p className="text-xs text-[#B45309]">{doc.notes}</p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span
                        dir={doc.fileName ? 'ltr' : undefined}
                        className="text-[11px] font-mono-tabular text-[#475569] truncate max-w-[220px]"
                      >
                        {doc.fileName || t('dossiers.detail.noFileUploaded')}
                      </span>

                      <div className="flex items-center gap-2">
                        <label className="px-2.5 py-1 text-xs font-medium text-[#0F172A] bg-white border border-slate-200 rounded-md hover:border-[#0F172A] inline-flex items-center gap-1 cursor-pointer transition-colors">
                          <Upload className="w-3 h-3" />
                          <span>
                            {doc.fileName
                              ? t('dossiers.detail.replaceFile')
                              : t('dossiers.detail.uploadFile')}
                          </span>
                          <input
                            type="file"
                            className="hidden"
                            onChange={(e) =>
                              handleFileUploadForDoc(doc.id, e.target.files?.[0])
                            }
                          />
                        </label>

                        {doc.fileName && (
                          <button
                            onClick={() => setPreviewDoc(doc)}
                            className="px-2.5 py-1 text-xs font-medium text-[#0F172A] bg-white border border-slate-200 rounded-md hover:border-[#0F172A] inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Eye className="w-3 h-3" />
                            <span>{t('dossiers.detail.previewFile')}</span>
                          </button>
                        )}

                        <select
                          value={doc.status}
                          onChange={(e) =>
                            onUpdateDocStatus(
                              dossier.id,
                              doc.id,
                              e.target.value as DocumentStatus
                            )
                          }
                          aria-label={doc.title}
                          className="h-7 px-2 text-[11px] font-medium bg-white border border-slate-200 rounded-md text-[#0F172A] focus:outline-none focus:border-[#0F172A]"
                        >
                          <option value="Verified">{translateDocStatus('Verified')}</option>
                          <option value="Received">{translateDocStatus('Received')}</option>
                          <option value="Expiring Soon">{translateDocStatus('Expiring Soon')}</option>
                          <option value="Missing">{translateDocStatus('Missing')}</option>
                        </select>

                        {onDeleteChecklistDoc && (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteDocId(doc.id)}
                            aria-label={t('dossiers.detail.deleteDocBtn')}
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {confirmDeleteDocId === doc.id && onDeleteChecklistDoc && (
                      <div className="p-2 bg-red-50 border border-red-200 rounded-md flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-red-800 font-medium">
                          {t('dossiers.detail.confirmDeleteDoc')}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteDocId(null)}
                            className="px-2 py-0.5 bg-white border border-slate-200 rounded text-[#475569] cursor-pointer"
                          >
                            {t('common.cancel')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteChecklistDoc(dossier.id, doc.id);
                              setConfirmDeleteDocId(null);
                            }}
                            className="px-2 py-0.5 bg-red-700 text-white font-semibold rounded cursor-pointer"
                          >
                            {t('dossiers.detail.deleteDocBtn')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* RIGHT COLUMN: Workflow Timeline, Internal Team Notes, Client Link */}
          <div className="xl:col-span-3 space-y-5">
            {/* Step-by-Step Procedures & SLA Timeline */}
            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[#0F172A]">
                  {t('dossiers.detail.proceduresPipeline')}
                </h2>
                <span className="text-[11px] font-mono-tabular text-[#475569]">
                  {formatNumber(dossier.workflow.filter((w) => w.completed).length)}/
                  {formatNumber(dossier.workflow.length)}
                </span>
              </div>

              {dossier.regulatory && (
                <div className="p-3 bg-[#F8FAFC] border border-slate-200 rounded-lg space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="text-[#475569]">{t('dossiers.detail.dgiTaxSimpl')}</span>
                    <button
                      type="button"
                      onClick={() => onOpenInstitutionalTab?.('dgi')}
                      className="font-semibold text-[#0F172A] hover:text-[#B45309] cursor-pointer"
                    >
                      {dossier.regulatory.dgiStatus}
                    </button>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#475569]">{t('dossiers.detail.ancfccLabel')}</span>
                    <button
                      type="button"
                      onClick={() => onOpenInstitutionalTab?.('ancfcc')}
                      className="font-semibold text-[#0F172A] hover:text-[#B45309] cursor-pointer"
                    >
                      {dossier.regulatory.ancfccStatus}
                    </button>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#475569]">{t('dossiers.detail.tgrPayment')}</span>
                    <button
                      type="button"
                      onClick={() => onOpenInstitutionalTab?.('tgr')}
                      className="font-semibold text-[#0F172A] hover:text-[#B45309] cursor-pointer"
                    >
                      {dossier.regulatory.tgrStatus || t('compliance.tgr.statuses.notIssued')}
                    </button>
                  </div>
                  <div className="flex items-center justify-between pt-1 border-t border-slate-200/70">
                    <span className="text-[#475569]">{t('dossiers.detail.recordStatus')}</span>
                    <span
                      className={`font-semibold inline-flex items-center gap-1 ${
                        dossier.regulatory.notaryValidated
                          ? 'text-emerald-700'
                          : 'text-[#B45309]'
                      }`}
                    >
                      <ShieldCheck className="w-3 h-3" />
                      <span>
                        {dossier.regulatory.notaryValidated
                          ? t('dossiers.detail.notaryValidated')
                          : t('dossiers.detail.needsReview')}
                      </span>
                    </span>
                  </div>
                </div>
              )}

              <div className="space-y-4">
                {dossier.workflow.map((step, idx) => (
                  <div key={step.id} className="flex items-start gap-3">
                    <button
                      onClick={() => onToggleWorkflowStep(dossier.id, step.id)}
                      aria-label={step.label}
                      className={`mt-0.5 w-5 h-5 rounded-full flex items-center justify-center border shrink-0 transition-colors cursor-pointer ${
                        step.completed
                          ? 'bg-[#0F172A] border-[#0F172A] text-white'
                          : 'bg-white border-slate-300 text-transparent hover:border-[#0F172A]'
                      }`}
                    >
                      <Check className="w-3 h-3" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-xs font-semibold ${
                          step.completed ? 'text-[#0F172A]' : 'text-[#475569]'
                        }`}
                      >
                        {formatNumber(idx + 1)}. {step.label}
                      </p>
                      <p className="text-[11px] text-[#475569] mt-0.5 leading-relaxed">
                        {step.description}
                      </p>
                      {step.ownerRole && (
                        <p className="text-[11px] text-[#475569] mt-0.5">
                          {t('dossiers.detail.ownerLabel')}:{' '}
                          <span className="font-medium text-[#0F172A]">{step.ownerRole}</span>
                        </p>
                      )}
                      {!step.completed && step.blockerTag && (
                        <p className="text-[11px] font-semibold text-red-700 mt-0.5">
                          {t('dossiers.detail.blockerLabel')}: {step.blockerTag}
                        </p>
                      )}
                      {!step.completed && step.slaWarning && (
                        <p className="text-[11px] font-medium text-[#B45309] mt-0.5">
                          {t('dossiers.detail.slaLabel')}: {step.slaWarning}
                        </p>
                      )}
                      {step.completed && step.completedAt && (
                        <p className="text-[11px] font-mono-tabular text-slate-400 mt-1">
                          <span dir="ltr" className="inline-block">
                            {step.completedAt}
                          </span>
                          {step.actor ? ` · ${step.actor}` : ''}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Internal Team Notes (Strictly Private) */}
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#475569]" />
                  <h2 className="text-sm font-semibold text-[#0F172A]">
                    {t('dossiers.detail.internalNotes')}
                  </h2>
                </div>
                <span className="text-[11px] text-[#475569]">
                  {t('dossiers.detail.officeOnly')}
                </span>
              </div>

              <div className="p-4 space-y-3 max-h-60 overflow-y-auto">
                {dossier.internalNotes.map((note) => (
                  <div
                    key={note.id}
                    className="p-3 bg-[#F8FAFC] border border-slate-200/80 rounded-lg space-y-1"
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-[#0F172A]">
                        {note.author} ({note.authorRole})
                      </span>
                      <span
                        dir="ltr"
                        className="font-mono-tabular text-[#475569] inline-block"
                      >
                        {note.createdAt}
                      </span>
                    </div>
                    <p className="text-xs text-[#475569] leading-relaxed">
                      {note.content}
                    </p>
                  </div>
                ))}
              </div>

              <form
                onSubmit={handleNoteSubmit}
                className="p-3 border-t border-slate-200 flex items-center gap-2"
              >
                <input
                  type="text"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder={t('dossiers.detail.addNotePlaceholder', {
                    role: localizedUserRole,
                  })}
                  className="flex-1 h-8 px-2.5 text-xs bg-[#F8FAFC] border border-slate-200 rounded-md focus:outline-none focus:bg-white focus:border-[#0F172A]"
                />
                <button
                  type="submit"
                  className="h-8 px-2.5 bg-[#0F172A] hover:bg-slate-800 text-white rounded-md inline-flex items-center justify-center cursor-pointer"
                  aria-label={t('copilot.sendAria')}
                >
                  <Send className="w-3.5 h-3.5 rtl:-scale-x-100" />
                </button>
              </form>
            </section>

            {/* Client Tracking Portal Quick Card */}
            <section className="bg-[#0F172A] text-white rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-300">
                  {t('dossiers.detail.clientTokenHeading')}
                </span>
                <FileCheck2 className="w-4 h-4 text-amber-400" />
              </div>
              <p
                dir="ltr"
                className="text-sm font-mono-tabular font-semibold tracking-wide inline-block"
              >
                {dossier.clientToken}
              </p>
              <p className="text-xs text-slate-300 leading-relaxed">
                {t('dossiers.detail.clientTokenDesc')}
              </p>
              <div className="flex items-center gap-2 pt-1">
                <button
                  onClick={() => onOpenClientPortal(dossier.clientToken)}
                  className="flex-1 h-9 px-3 bg-white text-[#0F172A] hover:bg-slate-100 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5 rtl:-scale-x-100" />
                  <span>{t('dossiers.detail.openPortal')}</span>
                </button>
                <button
                  onClick={() => setLinkModalOpen(true)}
                  className="h-9 px-3 bg-slate-800 hover:bg-slate-700 text-white text-xs font-medium rounded-lg transition-colors cursor-pointer"
                >
                  {t('dossiers.detail.share')}
                </button>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Document Preview Modal */}
      <DocumentPreviewModal
        doc={activePreviewDoc}
        dossier={dossier}
        officeSettings={officeSettings}
        onClose={() => setPreviewDoc(null)}
        onVerify={(docId) =>
          onUpdateDocStatus(dossier.id, docId, 'Verified')
        }
        onUpdateDocSignaturesAndStamps={onUpdateDocSignaturesAndStamps}
      />

      {/* Edit Dossier Details Modal */}
      {editModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/45 backdrop-blur-xs">
          <form
            onSubmit={handleSaveDossierEdits}
            className="bg-white border border-slate-200 rounded-xl w-full max-w-xl overflow-hidden shadow-xl max-h-[90vh] flex flex-col"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <h3 className="text-sm font-semibold text-[#0F172A]">
                {t('dossiers.detail.editModalTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                className="p-1 text-slate-400 hover:text-[#0F172A]"
                aria-label={t('common.close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-[#0F172A] mb-1">
                    {t('dossiers.detail.dossierTitleLabel')}
                  </label>
                  <input
                    type="text"
                    required
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-[#0F172A] mb-1">
                    {t('dossiers.detail.assignedClercLabel')}
                  </label>
                  <input
                    type="text"
                    value={editClerc}
                    onChange={(e) => setEditClerc(e.target.value)}
                    className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              {(dossier.propertyTitle ||
                dossier.contractType === 'Real Estate Sale' ||
                dossier.contractType === 'Mortgage') && (
                <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-[#0F172A] mb-1">
                      {t('dossiers.detail.titreFoncier')}
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={editTf}
                      onChange={(e) => setEditTf(e.target.value)}
                      className="w-full h-9 px-3 font-mono-tabular bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#0F172A] mb-1">
                      {t('dossiers.detail.conservation')}
                    </label>
                    <input
                      type="text"
                      value={editConservation}
                      onChange={(e) => setEditConservation(e.target.value)}
                      className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#0F172A] mb-1">
                      {t('dossiers.detail.surfaceArea')}
                    </label>
                    <input
                      type="number"
                      min="0"
                      dir="ltr"
                      value={editSurface}
                      onChange={(e) => setEditSurface(e.target.value)}
                      className="w-full h-9 px-3 font-mono-tabular bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#0F172A] mb-1">
                      {t('dossiers.detail.declaredValue')}
                    </label>
                    <input
                      type="number"
                      min="0"
                      dir="ltr"
                      value={editDeclaredValue}
                      onChange={(e) => setEditDeclaredValue(e.target.value)}
                      className="w-full h-9 px-3 font-mono-tabular bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-[#0F172A] mb-1">
                      {t('dossiers.detail.propertyLocation')}
                    </label>
                    <input
                      type="text"
                      value={editPropAddress}
                      onChange={(e) => setEditPropAddress(e.target.value)}
                      className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>
              )}

              {(dossier.corporateInfo ||
                dossier.contractType === 'Company Formation') && (
                <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block font-semibold text-[#0F172A] mb-1">
                      {t('dossiers.detail.companyName')}
                    </label>
                    <input
                      type="text"
                      value={editCompanyName}
                      onChange={(e) => setEditCompanyName(e.target.value)}
                      className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#0F172A] mb-1">
                      {t('dossiers.detail.legalForm')}
                    </label>
                    <input
                      type="text"
                      value={editLegalForm}
                      onChange={(e) => setEditLegalForm(e.target.value)}
                      className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#0F172A] mb-1">
                      {t('dossiers.detail.shareCapital')}
                    </label>
                    <input
                      type="number"
                      min="0"
                      dir="ltr"
                      value={editCapitalMad}
                      onChange={(e) => setEditCapitalMad(e.target.value)}
                      className="w-full h-9 px-3 font-mono-tabular bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#0F172A] mb-1">
                      {t('dossiers.detail.certificatNegatif')}
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={editCertNegatif}
                      onChange={(e) => setEditCertNegatif(e.target.value)}
                      className="w-full h-9 px-3 font-mono-tabular bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#0F172A] mb-1">
                      {t('dossiers.detail.jurisdiction')}
                    </label>
                    <input
                      type="text"
                      value={editCorpCity}
                      onChange={(e) => setEditCorpCity(e.target.value)}
                      className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">
                    {t('dossiers.detail.appointmentDateLabel')}
                  </label>
                  <input
                    type="date"
                    dir="ltr"
                    value={editAptDate}
                    onChange={(e) => setEditAptDate(e.target.value)}
                    className="w-full h-9 px-3 font-mono-tabular bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">
                    {t('dossiers.detail.appointmentTimeLabel')}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={editAptTime}
                    onChange={(e) => setEditAptTime(e.target.value)}
                    placeholder="10:30"
                    className="w-full h-9 px-3 font-mono-tabular bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">
                    {t('dossiers.detail.appointmentRoomLabel')}
                  </label>
                  <input
                    type="text"
                    value={editAptLocation}
                    onChange={(e) => setEditAptLocation(e.target.value)}
                    className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#0F172A] mb-1">
                    {t('dossiers.detail.appointmentPurposeLabel')}
                  </label>
                  <input
                    type="text"
                    value={editAptPurpose}
                    onChange={(e) => setEditAptPurpose(e.target.value)}
                    className="w-full h-9 px-3 bg-white border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-[#F8FAFC] border-t border-slate-200 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                className="px-3.5 py-2 text-xs font-medium text-[#475569] border border-slate-200 rounded-lg cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0F172A] hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                {t('dossiers.detail.saveDossierChanges')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Generate Client Tracking Link Modal */}
      {linkModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/45 backdrop-blur-xs">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#0F172A]">
                {t('dossiers.detail.linkModalTitle')}
              </h3>
              <button
                onClick={() => setLinkModalOpen(false)}
                className="p-1 text-slate-400 hover:text-[#0F172A]"
                aria-label={t('common.close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-[#475569] leading-relaxed">
                {t('dossiers.detail.linkModalDescPrefix')}{' '}
                <span className="font-semibold text-[#0F172A]">
                  {dossier.parties.map((p) => p.fullName).join(' & ')}
                </span>
                {t('dossiers.detail.linkModalDescSuffix')}
              </p>

              <div className="p-3 bg-[#F8FAFC] border border-slate-200 rounded-lg space-y-1">
                <p className="text-[11px] font-medium text-[#475569]">
                  {t('dossiers.detail.accessTokenLabel')}{' '}
                  <span
                    dir="ltr"
                    className="font-mono-tabular text-[#0F172A] inline-block"
                  >
                    {dossier.clientToken}
                  </span>
                </p>
                <p
                  dir="ltr"
                  className="text-xs font-mono-tabular text-[#0F172A] break-all text-start"
                >
                  {trackingUrl}
                </p>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  onClick={handleCopyLink}
                  className="flex-1 h-9 px-3 border border-slate-200 hover:border-[#0F172A] text-xs font-semibold text-[#0F172A] rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  {copiedLink ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                      <span>{t('dossiers.detail.copied')}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>{t('dossiers.detail.copyLink')}</span>
                    </>
                  )}
                </button>
                <button
                  onClick={() => {
                    setLinkModalOpen(false);
                    onOpenClientPortal(dossier.clientToken);
                  }}
                  className="flex-1 h-9 px-3 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5 rtl:-scale-x-100" />
                  <span>{t('dossiers.detail.previewPortal')}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
