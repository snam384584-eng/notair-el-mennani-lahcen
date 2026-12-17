import { DragEvent, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarCheck,
  Check,
  CheckCircle2,
  ExternalLink,
  FileUp,
  MapPin,
  Phone,
  Scale,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';
import { Dossier, DossierStage, OfficeSettings } from '../types/notary';
import { useI18n } from '../i18n/I18nContext';
import { CopilotWidget } from './CopilotWidget';
import { LanguageSwitcher } from './LanguageSwitcher';

interface ClientPortalViewProps {
  dossiers: Dossier[];
  activeToken: string;
  officeSettings: OfficeSettings;
  isAuthenticatedStaff?: boolean;
  canReturnToOffice?: boolean;
  onSelectToken: (token: string) => void;
  onClientUploadDoc: (dossierId: string, docId: string, fileName: string) => void;
  onConfirmAppointment: (dossierId: string) => void;
  onExitPortal: () => void;
}

interface ServerPortalPayload {
  dossierId: string;
  referenceCode: string;
  title: string;
  contractType: string;
  status: string;
  titreFoncierNumber?: string;
  conservationFonciere?: string;
  clientTrackingToken: string;
  pendingDocuments: Array<{ id: string; documentName: string; status: string }>;
  receivedDocuments: Array<{ id: string; documentName: string; status: string }>;
  nextAppointment?: {
    title: string;
    scheduledAt: string;
    room: string;
    confirmedByClient?: boolean;
  } | null;
}

function mapServerStatusToUiStage(status: string): DossierStage {
  switch (status) {
    case 'DRAFTING':
      return 'Drafting';
    case 'READY_TO_SIGN':
      return 'Ready to Sign';
    case 'REGISTRATION':
      return 'Registration / ANCFCC';
    case 'COMPLETED':
    case 'ARCHIVED':
      return 'Completed';
    default:
      return 'Missing Docs';
  }
}

function mapServerContractToUi(contractType: string): Dossier['contractType'] {
  if (
    contractType === 'Real Estate Sale' ||
    contractType === 'Mortgage' ||
    contractType === 'Power of Attorney' ||
    contractType === 'Company Formation'
  ) {
    return contractType;
  }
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

function getSafeMapsUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Fallback below
  }
  return 'https://maps.app.goo.gl/Hn9Zd4aydtBGcYjG9';
}

function getMilestoneIndex(stage: DossierStage): number {
  switch (stage) {
    case 'Missing Docs':
      return 0;
    case 'Drafting':
      return 1;
    case 'Ready to Sign':
      return 2;
    case 'Registration / ANCFCC':
      return 3;
    case 'Completed':
      return 4;
  }
}

export function ClientPortalView({
  dossiers,
  activeToken,
  officeSettings,
  isAuthenticatedStaff = false,
  canReturnToOffice = false,
  onSelectToken,
  onClientUploadDoc,
  onConfirmAppointment,
  onExitPortal,
}: ClientPortalViewProps) {
  const {
    dict,
    t,
    translateContractType,
    translateDocStatus,
    formatDate,
    formatNumber,
  } = useI18n();
  const [draggingDocId, setDraggingDocId] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [portalAccessError, setPortalAccessError] = useState<string | null>(null);
  const [portalOffice, setPortalOffice] = useState<OfficeSettings>(officeSettings);
  const [serverPortal, setServerPortal] = useState<ServerPortalPayload | null>(null);
  const [manualTokenInput, setManualTokenInput] = useState(activeToken);

  useEffect(() => {
    setPortalOffice(officeSettings);
  }, [officeSettings]);

  useEffect(() => {
    setManualTokenInput(activeToken);
  }, [activeToken]);

  useEffect(() => {
    let active = true;
    const cleanToken = activeToken.trim();
    if (!cleanToken) {
      setServerPortal(null);
      setPortalAccessError('Tracking token is required.');
      return;
    }
    setPortalAccessError(null);
    fetch(`/api/portal/${encodeURIComponent(cleanToken)}`)
      .then(async (res) => {
        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as { error?: string };
          if (active && (res.status === 403 || res.status === 404 || res.status === 429)) {
            setServerPortal(null);
            setPortalAccessError(
              errBody.error || 'Tracking link is invalid, expired, or revoked.'
            );
          }
          return null;
        }
        return (await res.json()) as {
          portal?: ServerPortalPayload;
          officeSettings?: OfficeSettings;
        };
      })
      .then((data) => {
        if (!active || !data) return;
        if (data.officeSettings) {
          setPortalOffice(data.officeSettings);
        }
        if (data.portal) {
          setServerPortal(data.portal);
        }
      })
      .catch(() => {
        // Offline/network unavailable falls back to exact token match if permitted
      });
    return () => {
      active = false;
    };
  }, [activeToken]);

  const localMatchedDossier = dossiers.find(
    (d) => d.clientToken === activeToken.trim()
  );

  // Strict portal isolation: NEVER fall back to dossiers[0], and block display if server rejected token
  const dossier: Dossier | null = portalAccessError
    ? null
    : localMatchedDossier ||
      (serverPortal
        ? {
            id: serverPortal.dossierId,
            title: serverPortal.title,
            contractType: mapServerContractToUi(serverPortal.contractType),
            stage: mapServerStatusToUiStage(serverPortal.status),
            assignedClerc: '',
            createdAt: '',
            updatedAt: '',
            clientToken: serverPortal.clientTrackingToken,
            parties: [],
            propertyTitle: serverPortal.titreFoncierNumber
              ? {
                  titreFoncier: serverPortal.titreFoncierNumber,
                  conservation: serverPortal.conservationFonciere || portalOffice.city,
                  address: '',
                  surfaceSqm: 0,
                  declaredValueMad: 0,
                }
              : undefined,
            checklist: [
              ...serverPortal.pendingDocuments.map((doc) => ({
                id: doc.id,
                title: doc.documentName,
                category: 'Identity' as const,
                requiredFrom: 'Client' as const,
                status: 'Missing' as const,
              })),
              ...serverPortal.receivedDocuments.map((doc) => ({
                id: doc.id,
                title: doc.documentName,
                category: 'Identity' as const,
                requiredFrom: 'Client' as const,
                status:
                  doc.status === 'VERIFIED'
                    ? ('Verified' as const)
                    : ('Received' as const),
              })),
            ],
            workflow: [],
            internalNotes: [],
            ledger: [],
            nextAppointment: serverPortal.nextAppointment
              ? {
                  date: serverPortal.nextAppointment.scheduledAt.split(' ')[0] || '',
                  time: serverPortal.nextAppointment.scheduledAt.split(' ')[1] || '',
                  purpose: serverPortal.nextAppointment.title,
                  location: serverPortal.nextAppointment.room,
                  confirmedByClient: Boolean(
                    serverPortal.nextAppointment.confirmedByClient
                  ),
                }
              : undefined,
          }
        : null);

  const safeMapsUrl = getSafeMapsUrl(portalOffice.mapsUrl);
  const cleanPhoneHref = `tel:${portalOffice.phone.replace(/[^\d+]/g, '')}`;

  const currentMilestoneIdx = dossier ? getMilestoneIndex(dossier.stage) : 0;
  const clientPendingDocs = dossier
    ? dossier.checklist.filter(
        (c) =>
          c.requiredFrom === 'Client' &&
          (c.status === 'Missing' || c.status === 'Expiring Soon')
      )
    : [];
  const clientReceivedDocs = dossier
    ? dossier.checklist.filter(
        (c) =>
          c.requiredFrom === 'Client' &&
          (c.status === 'Verified' || c.status === 'Received')
      )
    : [];

  const handleFilePicked = async (docId: string, file?: File) => {
    if (!dossier) return;
    setUploadError(null);
    setUploadNotice(null);
    if (!file) return;

    const ext = file.name.split('.').pop()?.toLowerCase();
    if (!ext || !['pdf', 'jpg', 'jpeg', 'png'].includes(ext)) {
      setUploadError(t('portal.invalidFileError'));
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setUploadError(t('portal.fileTooLargeError'));
      return;
    }

    try {
      const formData = new FormData();
      formData.append('docId', docId);
      formData.append('file', file);
      const res = await fetch(
        `/api/portal/${encodeURIComponent(dossier.clientToken)}/upload`,
        { method: 'POST', body: formData }
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setUploadError(
          err.error || `Upload rejected by server (HTTP ${res.status}).`
        );
        return;
      }
      onClientUploadDoc(dossier.id, docId, file.name);
      setUploadNotice(
        t('portal.uploadSuccess', {
          fileName: file.name,
          notaryName: portalOffice.notaryName,
        })
      );
      setTimeout(() => setUploadNotice(null), 4000);
    } catch (err) {
      if (err instanceof TypeError && !navigator.onLine) {
        onClientUploadDoc(dossier.id, docId, file.name);
        setUploadNotice(
          t('portal.uploadSuccess', {
            fileName: file.name,
            notaryName: portalOffice.notaryName,
          })
        );
        setTimeout(() => setUploadNotice(null), 4000);
        return;
      }
      setUploadError(err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  const handleConfirm = async () => {
    if (!dossier) return;
    setUploadError(null);
    try {
      const res = await fetch(
        `/api/portal/${encodeURIComponent(dossier.clientToken)}/confirm-appointment`,
        {
          method: 'POST',
          headers: { 'X-Requested-With': 'XMLHttpRequest' },
        }
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setUploadError(err.error || 'Could not confirm appointment.');
        return;
      }
    } catch (err) {
      if (!(err instanceof TypeError && !navigator.onLine)) {
        setUploadError('Could not reach portal service.');
        return;
      }
    }
    onConfirmAppointment(dossier.id);
  };

  const handleDrop = (e: DragEvent<HTMLLabelElement>, docId: string) => {
    e.preventDefault();
    setDraggingDocId(null);
    const file = e.dataTransfer.files?.[0];
    handleFilePicked(docId, file);
  };

  const milestones = dict.portal.milestones;

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      {/* Compact Portal Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 sm:px-6 h-14 flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#0F172A] flex items-center justify-center shrink-0">
            <Scale className="w-4 h-4 text-amber-500" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#0F172A] truncate">
              {portalOffice.notaryName} - {portalOffice.city}
            </p>
            <p className="text-[11px] text-[#475569] truncate">
              {t('portal.subtitle')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <LanguageSwitcher compact />

          {isAuthenticatedStaff ? (
            <select
              value={dossier?.clientToken || activeToken}
              onChange={(e) => onSelectToken(e.target.value)}
              aria-label={t('portal.switchTokenAria')}
              dir="ltr"
              className="h-9 px-2.5 text-xs font-mono-tabular bg-[#F8FAFC] border border-slate-200 rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0F172A] max-w-[140px] sm:max-w-none"
            >
              {dossiers.map((d) => (
                <option key={d.id} value={d.clientToken}>
                  {d.clientToken}
                </option>
              ))}
            </select>
          ) : (
            <span
              dir="ltr"
              className="hidden sm:inline-flex items-center px-2.5 h-9 text-xs font-mono-tabular bg-[#F8FAFC] border border-slate-200 rounded-lg text-[#0F172A]"
            >
              {dossier?.clientToken || 'PORTAL'}
            </span>
          )}

          {(isAuthenticatedStaff || canReturnToOffice) && (
            <button
              onClick={onExitPortal}
              className="min-h-[38px] px-3 text-xs font-medium text-[#0F172A] border border-slate-200 rounded-lg hover:bg-[#F8FAFC] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
              <span className="hidden sm:inline">{t('portal.backToOffice')}</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Mobile-First Content */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {portalAccessError && (
          <div className="p-4 bg-red-50 border border-red-200 rounded-2xl text-xs font-medium text-red-800 flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{portalAccessError}</span>
          </div>
        )}

        {!dossier ? (
          <section className="bg-white border border-slate-200 rounded-2xl p-6 max-w-lg mx-auto space-y-4 text-center">
            <ShieldCheck className="w-8 h-8 text-[#B45309] mx-auto" />
            <div className="space-y-1">
              <h1 className="text-base font-semibold text-[#0F172A]">
                {portalOffice.notaryName} — {portalOffice.city}
              </h1>
              <p className="text-xs text-[#475569]">
                {portalAccessError ||
                  'Veuillez saisir un jeton de suivi client valide pour accéder à votre dossier.'}
              </p>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (manualTokenInput.trim()) {
                  onSelectToken(manualTokenInput.trim());
                }
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                dir="ltr"
                value={manualTokenInput}
                onChange={(e) => setManualTokenInput(e.target.value)}
                placeholder="TRK-XXXX-XXXX"
                className="flex-1 h-10 px-3 text-xs font-mono-tabular bg-[#F8FAFC] border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-[#0F172A]"
              />
              <button
                type="submit"
                className="h-10 px-4 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-xl cursor-pointer"
              >
                OK
              </button>
            </form>
            <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
              <a
                href={cleanPhoneHref}
                className="px-3 py-2 bg-[#F8FAFC] border border-slate-200 rounded-lg text-xs font-semibold text-[#0F172A] inline-flex items-center gap-1.5"
              >
                <Phone className="w-3.5 h-3.5 text-[#B45309]" />
                <span dir="ltr" className="font-mono-tabular">
                  {portalOffice.phone}
                </span>
              </a>
              <a
                href={safeMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-2 bg-[#0F172A] text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <MapPin className="w-3.5 h-3.5 text-amber-400" />
                <span>{t('portal.viewMapsBtn')}</span>
              </a>
            </div>
          </section>
        ) : (
          <>
        {/* Matter Summary Banner */}
        <section className="bg-[#0F172A] text-white rounded-2xl p-5 sm:p-7">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0" />
                <span dir="ltr" className="font-mono-tabular">
                  {dossier.clientToken}
                </span>
                <span>·</span>
                <span>{translateContractType(dossier.contractType)}</span>
              </div>
              <h1 className="text-lg sm:text-2xl font-semibold tracking-tight">
                {dossier.title}
              </h1>
              {dossier.propertyTitle && (
                <p className="text-xs sm:text-sm text-slate-300">
                  {t('dossiers.detail.titreFoncier')}{' '}
                  <span
                    dir="ltr"
                    className="inline-block font-mono-tabular text-white font-medium"
                  >
                    {dossier.propertyTitle.titreFoncier}
                  </span>{' '}
                  · {dossier.propertyTitle.conservation}
                </p>
              )}
            </div>

            <div className="sm:text-end shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-800">
              <p className="text-xs text-slate-400">
                {portalOffice.notaryName} - {portalOffice.city}
              </p>
              <p className="text-sm sm:text-base font-semibold text-amber-400 mt-0.5">
                {dossier.stage === 'Completed'
                  ? t('portal.completedArchived')
                  : milestones[Math.min(currentMilestoneIdx, 3)].title}
              </p>
            </div>
          </div>
        </section>

        {/* Office Direct Contact & Directions Bar */}
        <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-0.5">
            <p className="text-xs font-medium text-[#475569]">
              {t('portal.contactDirectionsLabel')}
            </p>
            <p className="text-sm font-semibold text-[#0F172A]">
              {t('portal.officeBrandLine', {
                notaryName: portalOffice.notaryName,
                city: portalOffice.city,
              })}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <a
              href={cleanPhoneHref}
              className="min-h-[48px] px-4 bg-[#F8FAFC] hover:bg-slate-100 border border-slate-200 rounded-xl text-xs font-semibold text-[#0F172A] inline-flex items-center justify-center gap-2 transition-colors"
            >
              <Phone className="w-4 h-4 text-[#B45309] shrink-0" />
              <span dir="ltr" className="font-mono-tabular">
                {t('portal.callBtn', { phone: portalOffice.phone })}
              </span>
            </a>

            <a
              href={safeMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[48px] px-4 bg-[#0F172A] hover:bg-slate-800 text-white rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
            >
              <MapPin className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{t('portal.viewMapsBtn')}</span>
              <ExternalLink className="w-3.5 h-3.5 text-slate-300 shrink-0" />
            </a>
          </div>
        </section>

        {/* Two-Column Responsive Grid on Desktop / Stacked on Mobile */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* High-Level Milestone Progress */}
          <section className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
            <h2 className="text-base font-semibold text-[#0F172A]">
              {t('portal.progressHeading')}
            </h2>
            <p className="text-xs text-[#475569] mt-0.5 mb-5">
              {t('portal.progressSubheading')}
            </p>

            <div className="space-y-5">
              {milestones.map((step, idx) => {
                const isDone = currentMilestoneIdx > idx;
                const isCurrent = currentMilestoneIdx === idx;
                return (
                  <div key={step.title} className="flex items-start gap-3.5">
                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 border text-xs font-semibold ${
                        isDone
                          ? 'bg-emerald-700 border-emerald-700 text-white'
                          : isCurrent
                          ? 'bg-[#0F172A] border-[#0F172A] text-white'
                          : 'bg-[#F8FAFC] border-slate-200 text-[#475569]'
                      }`}
                    >
                      {isDone ? (
                        <Check className="w-4 h-4" />
                      ) : (
                        <span className="font-mono-tabular">
                          {formatNumber(idx + 1)}
                        </span>
                      )}
                    </div>

                    <div className="min-w-0 flex-1 pt-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <p
                          className={`text-sm font-semibold ${
                            isDone || isCurrent
                              ? 'text-[#0F172A]'
                              : 'text-[#475569]'
                          }`}
                        >
                          {step.title}
                        </p>
                        {isDone && (
                          <span className="text-xs font-medium text-emerald-700">
                            {t('portal.milestoneCompleted')}
                          </span>
                        )}
                        {isCurrent && (
                          <span className="text-xs font-medium text-[#B45309]">
                            {t('portal.milestoneInProgress')}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#475569] mt-1 leading-relaxed">
                        {step.subtitle}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Pending Uploads & Appointment Confirmation */}
          <div className="lg:col-span-6 space-y-6">
            {/* Appointment Confirmation */}
            {dossier.nextAppointment && (
              <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-[#0F172A]">
                      {t('portal.appointmentHeading')}
                    </h2>
                    <p className="text-xs text-[#475569] mt-0.5">
                      {dossier.nextAppointment.purpose}
                    </p>
                  </div>
                  <CalendarCheck className="w-5 h-5 text-[#B45309] shrink-0" />
                </div>

                <div className="p-4 bg-[#F8FAFC] border border-slate-200 rounded-xl space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[#475569]">{t('portal.dateTimeLabel')}</span>
                    <span className="font-mono-tabular font-semibold text-[#0F172A]">
                      {formatDate(dossier.nextAppointment.date)} {t('portal.atWord')}{' '}
                      <span dir="ltr" className="inline-block">
                        {dossier.nextAppointment.time}
                      </span>
                    </span>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-[#475569] shrink-0">
                      {t('portal.locationLabel')}
                    </span>
                    <span className="text-end text-[#0F172A] inline-flex items-start gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#475569] shrink-0 mt-0.5" />
                      <span>{dossier.nextAppointment.location}</span>
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 pt-1 border-t border-slate-200/70">
                    <span className="text-[#475569]">
                      {t('portal.officePhoneLabel')}
                    </span>
                    <a
                      href={cleanPhoneHref}
                      dir="ltr"
                      className="font-mono-tabular font-semibold text-[#0F172A] hover:text-[#B45309] inline-flex items-center gap-1"
                    >
                      <Phone className="w-3 h-3" />
                      <span>{portalOffice.phone}</span>
                    </a>
                  </div>
                </div>

                {dossier.nextAppointment.confirmedByClient ? (
                  <div className="min-h-[44px] px-4 py-2.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center justify-center gap-2 text-xs font-semibold text-emerald-800">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{t('portal.attendanceConfirmed')}</span>
                  </div>
                ) : (
                  <button
                    onClick={handleConfirm}
                    className="w-full min-h-[48px] px-4 bg-[#0F172A] hover:bg-slate-800 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer"
                  >
                    {t('portal.confirmAttendance')}
                  </button>
                )}

                <a
                  href={safeMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[44px] px-4 bg-[#F8FAFC] hover:bg-slate-100 border border-slate-200 text-[#0F172A] text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <MapPin className="w-3.5 h-3.5 text-[#B45309]" />
                  <span>{t('portal.viewMapsBtn')}</span>
                  <ExternalLink className="w-3.5 h-3.5 text-[#475569]" />
                </a>
              </section>
            )}

            {/* Client Pending Document Upload Dropzone */}
            <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-[#0F172A]">
                  {t('portal.requestedDocsHeading')}
                </h2>
                <p className="text-xs text-[#475569] mt-0.5">
                  {t('portal.requestedDocsSubheading')}
                </p>
              </div>

              {uploadError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-medium text-red-800 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{uploadError}</span>
                </div>
              )}

              {uploadNotice && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-medium text-emerald-800 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{uploadNotice}</span>
                </div>
              )}

              {clientPendingDocs.length === 0 ? (
                <div className="p-5 bg-[#F8FAFC] border border-slate-200 rounded-xl text-center space-y-1">
                  <CheckCircle2 className="w-6 h-6 text-emerald-700 mx-auto" />
                  <p className="text-sm font-semibold text-[#0F172A]">
                    {t('portal.allReceivedTitle')}
                  </p>
                  <p className="text-xs text-[#475569]">
                    {t('portal.allReceivedSub')}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {clientPendingDocs.map((doc) => (
                    <label
                      key={doc.id}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDraggingDocId(doc.id);
                      }}
                      onDragLeave={() => setDraggingDocId(null)}
                      onDrop={(e) => handleDrop(e, doc.id)}
                      className={`block p-4 rounded-xl border border-dashed transition-colors cursor-pointer ${
                        draggingDocId === doc.id
                          ? 'border-[#0F172A] bg-slate-100'
                          : 'border-slate-300 bg-[#F8FAFC] hover:border-[#0F172A]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1">
                          <p className="text-sm font-semibold text-[#0F172A]">
                            {doc.title}
                          </p>
                          <p className="text-xs text-[#B45309] font-medium">
                            {doc.status === 'Expiring Soon'
                              ? t('portal.updatedCopyRequested')
                              : t('portal.actionRequiredUpload')}
                          </p>
                        </div>
                        <div className="min-w-[44px] min-h-[44px] rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0">
                          <UploadCloud className="w-5 h-5 text-[#0F172A]" />
                        </div>
                      </div>
                      <p className="text-xs text-[#475569] mt-2 inline-flex items-center gap-1.5">
                        <FileUp className="w-3.5 h-3.5" />
                        <span>{t('portal.tapToChoose')}</span>
                      </p>
                      <input
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                        className="hidden"
                        onChange={(e) =>
                          handleFilePicked(doc.id, e.target.files?.[0])
                        }
                      />
                    </label>
                  ))}
                </div>
              )}

              {clientReceivedDocs.length > 0 && (
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <p className="text-xs font-medium text-[#475569]">
                    {t('portal.previouslySubmitted', {
                      count: formatNumber(clientReceivedDocs.length),
                    })}
                  </p>
                  <ul className="space-y-1.5">
                    {clientReceivedDocs.map((doc) => (
                      <li
                        key={doc.id}
                        className="flex items-center justify-between gap-2 text-xs text-[#0F172A]"
                      >
                        <span className="truncate">{doc.title}</span>
                        <span className="text-emerald-700 font-medium shrink-0">
                          {translateDocStatus(doc.status)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          </div>
        </div>
          </>
        )}
      </main>

      {dossier && (
        <CopilotWidget
          modeLocked="CLIENT_SAFE"
          officeSettings={portalOffice}
          portalDossier={{
            clientToken: dossier.clientToken,
            title: dossier.title,
            contractType: dossier.contractType,
            stage: dossier.stage,
            pendingClientDocuments: clientPendingDocs.map(
              (c) => `${c.title} (${c.status})`
            ),
            nextAppointment: dossier.nextAppointment || null,
          }}
        />
      )}
    </div>
  );
}
