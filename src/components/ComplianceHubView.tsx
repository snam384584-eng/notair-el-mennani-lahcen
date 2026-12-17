import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpenCheck,
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  FileCheck2,
  Landmark,
  MapPin,
  Phone,
  Scale,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  JUSTICE_COMPLIANCE_CHECKLIST,
  RegulatoryChecklistItem,
} from '../data/mockDossiers';
import { useI18n } from '../i18n/I18nContext';
import {
  Dossier,
  InstitutionalWindowTab,
  OfficeSettings,
  RegulatoryTracker,
} from '../types/notary';

interface ComplianceHubViewProps {
  dossiers: Dossier[];
  officeSettings: OfficeSettings;
  canValidateRecords: boolean;
  initialWindow?: InstitutionalWindowTab;
  complianceItems?: RegulatoryChecklistItem[];
  onToggleComplianceItem?: (id: string) => void;
  onSelectDossier: (dossierId: string) => void;
  onUpdateRegulatory: (dossierId: string, regulatory: RegulatoryTracker) => void;
}

function getSafeMapsUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Fallback
  }
  return 'https://maps.app.goo.gl/Hn9Zd4aydtBGcYjG9';
}

const DEFAULT_REGULATORY: RegulatoryTracker = {
  dgiStatus: 'Pending Filing',
  dgiFicheRenseignements: 'Pending',
  dgiTerritorialTaxThTsc: 'Pending',
  ancfccStatus: 'Pending Deposit',
  planCadastralStatus: 'Not Requested',
  tgrChannel: 'Portail TGR',
  tgrStatus: 'Not Issued',
  minuteArchivalStatus: 'Pending Signature',
  bankMilestone: 'Not Applicable',
  notaryValidated: false,
  inspectionReady: false,
};

function getCertificatFreshness(
  issuedAt: string | undefined,
  maxAgeDays: number,
  t: (k: string, params?: Record<string, string | number>) => string,
  formatNumber: (v: number) => string
): {
  label: string;
  isFresh: boolean;
  hasDate: boolean;
} {
  if (!issuedAt) {
    return {
      label: t('compliance.ancfcc.notRequested'),
      isFresh: false,
      hasDate: false,
    };
  }
  const parsed = new Date(`${issuedAt}T00:00:00Z`).getTime();
  if (Number.isNaN(parsed)) {
    return { label: issuedAt, isFresh: false, hasDate: false };
  }
  const days = Math.max(0, Math.floor((Date.now() - parsed) / 86400000));
  if (days <= maxAgeDays) {
    return {
      label: t('compliance.ancfcc.freshBadge', {
        days: formatNumber(days),
        remaining: formatNumber(maxAgeDays - days),
      }),
      isFresh: true,
      hasDate: true,
    };
  }
  return {
    label: t('compliance.ancfcc.refreshBadge', { days: formatNumber(days) }),
    isFresh: false,
    hasDate: true,
  };
}

export function ComplianceHubView({
  dossiers,
  officeSettings,
  canValidateRecords,
  initialWindow = 'ancfcc',
  complianceItems: externalChecklistItems,
  onToggleComplianceItem,
  onSelectDossier,
  onUpdateRegulatory,
}: ComplianceHubViewProps) {
  const { t, formatNumber, formatDate } = useI18n();
  const [activeWindow, setActiveWindow] =
    useState<InstitutionalWindowTab>(initialWindow);
  const [authorityFilter, setAuthorityFilter] = useState<string>('All');
  const [localChecklistItems, setLocalChecklistItems] = useState<RegulatoryChecklistItem[]>(
    JUSTICE_COMPLIANCE_CHECKLIST
  );

  const checklistItems = externalChecklistItems ?? localChecklistItems;

  useEffect(() => {
    setActiveWindow(initialWindow);
  }, [initialWindow]);

  const safeMapsUrl = getSafeMapsUrl(officeSettings.mapsUrl);
  const cleanPhoneHref = `tel:${officeSettings.phone.replace(/[^\d+]/g, '')}`;

  const validatedCount = dossiers.filter(
    (d) => d.regulatory?.notaryValidated
  ).length;
  const aiExtractedDocsCount = dossiers.reduce(
    (acc, d) =>
      acc + d.checklist.filter((c) => c.sourceType === 'AI_EXTRACTED').length,
    0
  );

  const maxCertAgeDays =
    officeSettings.complianceConfig?.propertyCertMaxAgeDays ?? 30;

  // Window KPI counts
  const ancfccFreshCertCount = dossiers.filter(
    (d) =>
      getCertificatFreshness(
        d.regulatory?.certificatProprieteIssuedAt,
        maxCertAgeDays,
        t,
        formatNumber
      ).isFresh
  ).length;
  const ancfccInezganeCount = dossiers.filter((d) =>
    (
      d.regulatory?.cadastreJurisdiction ||
      d.propertyTitle?.conservation ||
      ''
    )
      .toLowerCase()
      .includes('inezgane') ||
    (
      d.regulatory?.cadastreJurisdiction ||
      d.propertyTitle?.conservation ||
      ''
    ).includes('انزكان')
  ).length;
  const ancfccVerifiedCount = dossiers.filter(
    (d) => d.regulatory?.ancfccAuthenticityVerified
  ).length;

  const dgiIssued48hCount = dossiers.filter(
    (d) => d.regulatory?.dgiFicheRenseignements === 'Issued (<48h)'
  ).length;
  const dgiDelayedCount = dossiers.filter(
    (d) => d.regulatory?.dgiFicheRenseignements === 'Delayed (>48h)'
  ).length;
  const dgiThClearedCount = dossiers.filter(
    (d) => d.regulatory?.dgiTerritorialTaxThTsc === 'Cleared'
  ).length;

  const tgrAvisCount = dossiers.filter(
    (d) => d.regulatory?.tgrStatus === 'Avis Émis'
  ).length;
  const tgrPaidCount = dossiers.filter(
    (d) => d.regulatory?.tgrStatus === 'Paid / Quittance'
  ).length;

  const filteredChecklist =
    authorityFilter === 'All'
      ? checklistItems
      : checklistItems.filter((item) => item.authority === authorityFilter);

  const toggleChecklistStatus = (id: string) => {
    if (onToggleComplianceItem) {
      onToggleComplianceItem(id);
      return;
    }
    setLocalChecklistItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              status: item.status === 'Compliant' ? 'Action Required' : 'Compliant',
              verifiedBy:
                item.status === 'Action Required'
                  ? `${officeSettings.notaryName} (Verified)`
                  : 'Pending Notary Review',
            }
          : item
      )
    );
  };

  const windowTabs: Array<{
    id: InstitutionalWindowTab;
    label: string;
    icon: typeof Landmark;
  }> = [
    { id: 'ancfcc', label: t('compliance.tabs.ancfcc'), icon: Landmark },
    { id: 'dgi', label: t('compliance.tabs.dgi'), icon: Building2 },
    { id: 'tgr', label: t('compliance.tabs.tgr'), icon: CreditCard },
    { id: 'justice', label: t('compliance.tabs.justice'), icon: Scale },
  ];

  return (
    <div className="space-y-6">
      {/* Header & Office Regulatory Identity Banner */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-[#475569]">
            <Scale className="w-4 h-4 text-[#B45309] shrink-0" />
            <span>{t('compliance.topAuthorities')}</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#0F172A]">
            {t('compliance.title')}
          </h1>
          <p className="text-sm text-[#475569]">
            {t('compliance.subtitle', {
              notaryName: officeSettings.notaryName,
              city: officeSettings.city,
            })}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <a
            href={cleanPhoneHref}
            dir="ltr"
            className="h-9 px-3.5 bg-[#F8FAFC] border border-slate-200 hover:border-[#0F172A] text-xs font-semibold text-[#0F172A] rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Phone className="w-3.5 h-3.5 text-[#B45309]" />
            <span className="font-mono-tabular">{officeSettings.phone}</span>
          </a>
          <a
            href={safeMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="h-9 px-3.5 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <MapPin className="w-3.5 h-3.5 text-amber-400" />
            <span>
              {t('compliance.officeLocation', { city: officeSettings.city })}
            </span>
            <ExternalLink className="w-3 h-3 text-slate-300" />
          </a>
        </div>
      </div>

      {/* Trust Boundary Legend */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-[#0F172A]">
              {t('compliance.legendOfficial', {
                validated: formatNumber(validatedCount),
                total: formatNumber(dossiers.length),
              })}
            </p>
            <p className="text-xs text-[#475569] leading-relaxed">
              {t('compliance.legendOfficialDesc')}
            </p>
          </div>
        </div>

        <div className="bg-amber-50/70 border border-amber-200/80 rounded-xl p-4 flex items-start gap-3">
          <Sparkles className="w-5 h-5 text-[#B45309] shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-[#0F172A]">
              {t('compliance.legendAiDrafts')}
            </p>
            <p className="text-xs text-[#475569] leading-relaxed">
              {aiExtractedDocsCount > 0
                ? t('compliance.legendAiDraftsPending', {
                    count: formatNumber(aiExtractedDocsCount),
                  })
                : t('compliance.legendAiDraftsDefault')}
            </p>
          </div>
        </div>

        <div className="bg-[#F8FAFC] border border-slate-200 rounded-xl p-4 flex items-start gap-3">
          <ExternalLink className="w-5 h-5 text-[#0F172A] shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-[#0F172A]">
              {t('compliance.legendExternal')}
            </p>
            <p className="text-xs text-[#475569] leading-relaxed">
              {t('compliance.legendExternalDesc')}
            </p>
          </div>
        </div>
      </div>

      {/* Dedicated 4-Window Institutional Switcher */}
      <div className="bg-white border border-slate-200 rounded-xl p-1.5 flex items-center gap-1.5 overflow-x-auto">
        {windowTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeWindow === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveWindow(tab.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? 'bg-[#0F172A] text-white'
                  : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
              }`}
            >
              <Icon
                className={`w-3.5 h-3.5 ${
                  isActive ? 'text-amber-400' : 'text-slate-400'
                }`}
              />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* WINDOW 1: ANCFCC */}
      {activeWindow === 'ancfcc' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">
                {t('compliance.ancfcc.title')}
              </h2>
              <p className="text-xs text-[#475569] mt-1">
                {t('compliance.ancfcc.subtitle')}
              </p>
            </div>
            <a
              href="https://www.ancfcc.gov.ma"
              target="_blank"
              rel="noopener noreferrer"
              className="h-9 px-4 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <span>{t('compliance.ancfcc.portalBtn')}</span>
              <ExternalLink className="w-3.5 h-3.5 text-amber-400" />
            </a>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-[#475569]">
                {t('compliance.ancfcc.kpiFreshTitle')}
              </p>
              <p className="text-2xl font-semibold font-mono-tabular text-emerald-700 mt-2">
                {formatNumber(ancfccFreshCertCount)}
              </p>
              <p className="text-[11px] text-[#475569] mt-1">
                {t('compliance.ancfcc.kpiFreshSub')}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-[#475569]">
                {t('compliance.ancfcc.kpiJurisdictionTitle')}
              </p>
              <p className="text-2xl font-semibold font-mono-tabular text-[#0F172A] mt-2">
                {formatNumber(ancfccInezganeCount)}
              </p>
              <p className="text-[11px] text-[#475569] mt-1">
                {t('compliance.ancfcc.kpiJurisdictionSub')}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-[#475569]">
                {t('compliance.ancfcc.kpiVerifiedTitle')}
              </p>
              <p
                dir="ltr"
                className="text-2xl font-semibold font-mono-tabular text-[#0F172A] mt-2 inline-block"
              >
                {formatNumber(ancfccVerifiedCount)}/{formatNumber(dossiers.length)}
              </p>
              <p className="text-[11px] text-[#475569] mt-1">
                {t('compliance.ancfcc.kpiVerifiedSub')}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-[#475569]">
                {t('compliance.ancfcc.kpiPlanTitle')}
              </p>
              <p className="text-2xl font-semibold font-mono-tabular text-[#B45309] mt-2">
                {formatNumber(
                  dossiers.filter(
                    (d) => d.regulatory?.planCadastralStatus === 'Verified'
                  ).length
                )}
              </p>
              <p className="text-[11px] text-[#475569] mt-1">
                {t('compliance.ancfcc.kpiPlanSub')}
              </p>
            </div>
          </div>

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-start border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold text-[#475569]">
                    <th className="py-3 px-5">{t('compliance.ancfcc.colDossierTf')}</th>
                    <th className="py-3 px-4">
                      {t('compliance.ancfcc.colJurisdiction')}
                    </th>
                    <th className="py-3 px-4">{t('compliance.ancfcc.colCert30d')}</th>
                    <th className="py-3 px-4">{t('compliance.ancfcc.colPlan')}</th>
                    <th className="py-3 px-4">{t('compliance.ancfcc.colMohafadati')}</th>
                    <th className="py-3 px-5 text-end">
                      {t('compliance.ancfcc.colAuthenticity')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {dossiers.map((dossier) => {
                    const reg = { ...DEFAULT_REGULATORY, ...dossier.regulatory };
                    const freshness = getCertificatFreshness(
                      reg.certificatProprieteIssuedAt,
                      maxCertAgeDays,
                      t,
                      formatNumber
                    );
                    return (
                      <tr key={dossier.id} className="hover:bg-[#F8FAFC]">
                        <td className="py-3.5 px-5">
                          <button
                            type="button"
                            dir="ltr"
                            onClick={() => onSelectDossier(dossier.id)}
                            className="font-mono-tabular font-semibold text-[#0F172A] hover:text-[#B45309] cursor-pointer"
                          >
                            {dossier.id}
                          </button>
                          <p className="font-medium text-[#0F172A] mt-0.5 truncate max-w-[200px]">
                            <span dir="ltr" className="inline-block">
                              {dossier.propertyTitle?.titreFoncier ||
                                reg.requisitionNumber ||
                                t('compliance.ancfcc.noTf')}
                            </span>
                          </p>
                          {reg.requisitionNumber && (
                            <p
                              dir="ltr"
                              className="text-[11px] font-mono-tabular text-[#475569]"
                            >
                              {reg.requisitionNumber}
                            </p>
                          )}
                        </td>

                        <td className="py-3.5 px-4">
                          <p className="font-medium text-[#0F172A]">
                            {reg.cadastreJurisdiction ||
                              dossier.propertyTitle?.conservation ||
                              'INEZGANE AIT MELLOUL'}
                          </p>
                          <p className="text-[11px] text-[#475569] truncate max-w-[160px]">
                            {dossier.title}
                          </p>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {freshness.hasDate ? (
                            <div>
                              <p className="font-mono-tabular text-[#0F172A]">
                                {t('compliance.ancfcc.issuedPrefix')}{' '}
                                <span dir="ltr" className="inline-block">
                                  {reg.certificatProprieteIssuedAt
                                    ? formatDate(reg.certificatProprieteIssuedAt)
                                    : ''}
                                </span>
                              </p>
                              <p
                                className={`text-[11px] font-semibold mt-0.5 ${
                                  freshness.isFresh
                                    ? 'text-emerald-700'
                                    : 'text-[#B45309]'
                                }`}
                              >
                                {freshness.label}
                              </p>
                            </div>
                          ) : (
                            <span className="text-[#475569]">
                              {t('compliance.ancfcc.notRequested')}
                            </span>
                          )}
                        </td>

                        <td className="py-3.5 px-4">
                          <select
                            value={reg.planCadastralStatus || 'Not Requested'}
                            aria-label={`${t('compliance.ancfcc.colPlan')} ${dossier.id}`}
                            onChange={(e) =>
                              onUpdateRegulatory(dossier.id, {
                                ...reg,
                                planCadastralStatus: e.target
                                  .value as RegulatoryTracker['planCadastralStatus'],
                              })
                            }
                            className="h-8 px-2 text-xs bg-white border border-slate-200 rounded-md text-[#0F172A]"
                          >
                            <option value="Not Requested">
                              {t('compliance.ancfcc.notRequested')}
                            </option>
                            <option value="Ordered">
                              {t('compliance.ancfcc.ordered')}
                            </option>
                            <option value="Verified">
                              {t('compliance.ancfcc.verified')}
                            </option>
                          </select>
                        </td>

                        <td className="py-3.5 px-4 space-y-1">
                          <select
                            value={reg.ancfccStatus}
                            aria-label={`${t('compliance.ancfcc.colMohafadati')} ${dossier.id}`}
                            onChange={(e) =>
                              onUpdateRegulatory(dossier.id, {
                                ...reg,
                                ancfccStatus: e.target
                                  .value as RegulatoryTracker['ancfccStatus'],
                              })
                            }
                            className="h-8 px-2 text-xs bg-white border border-slate-200 rounded-md text-[#0F172A]"
                          >
                            <option value="Pending Deposit">
                              {t('compliance.ancfcc.statuses.pendingDeposit')}
                            </option>
                            <option value="En cours de vérification">
                              {t('compliance.ancfcc.statuses.verifying')}
                            </option>
                            <option value="Bon pour Paiement">
                              {t('compliance.ancfcc.statuses.bonPourPaiement')}
                            </option>
                            <option value="Inscrit / Duplicata Émis">
                              {t('compliance.ancfcc.statuses.inscribed')}
                            </option>
                          </select>
                          <p
                            dir="ltr"
                            className="text-[11px] font-mono-tabular text-[#475569]"
                          >
                            {reg.mohafadatiRef || reg.ancfccDepositRef || '—'}
                          </p>
                        </td>

                        <td className="py-3.5 px-5 text-end whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateRegulatory(dossier.id, {
                                ...reg,
                                ancfccAuthenticityVerified:
                                  !reg.ancfccAuthenticityVerified,
                              })
                            }
                            className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border cursor-pointer ${
                              reg.ancfccAuthenticityVerified
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : 'bg-[#F8FAFC] border-slate-200 text-[#475569]'
                            }`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>
                              {reg.ancfccAuthenticityVerified
                                ? t('compliance.ancfcc.authentic')
                                : t('compliance.ancfcc.verifyQr')}
                            </span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* WINDOW 2: DGI (SIMPL) */}
      {activeWindow === 'dgi' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">
                {t('compliance.dgi.title')}
              </h2>
              <p className="text-xs text-[#475569] mt-1">
                {t('compliance.dgi.subtitle')}
              </p>
            </div>
            <a
              href="https://www.tax.gov.ma"
              target="_blank"
              rel="noopener noreferrer"
              className="h-9 px-4 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <span>{t('compliance.dgi.portalBtn')}</span>
              <ExternalLink className="w-3.5 h-3.5 text-amber-400" />
            </a>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-[#475569]">
                {t('compliance.dgi.kpiIssued48h')}
              </p>
              <p className="text-2xl font-semibold font-mono-tabular text-emerald-700 mt-2">
                {formatNumber(dgiIssued48hCount)}
              </p>
              <p className="text-[11px] text-[#475569] mt-1">
                {t('compliance.dgi.kpiIssued48hSub')}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-[#475569]">
                {t('compliance.dgi.kpiDelayed')}
              </p>
              <p className="text-2xl font-semibold font-mono-tabular text-[#B45309] mt-2">
                {formatNumber(dgiDelayedCount)}
              </p>
              <p className="text-[11px] text-[#475569] mt-1">
                {t('compliance.dgi.kpiDelayedSub')}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-[#475569]">
                {t('compliance.dgi.kpiThCleared')}
              </p>
              <p
                dir="ltr"
                className="text-2xl font-semibold font-mono-tabular text-[#0F172A] mt-2 inline-block"
              >
                {formatNumber(dgiThClearedCount)}/{formatNumber(dossiers.length)}
              </p>
              <p className="text-[11px] text-[#475569] mt-1">
                {t('compliance.dgi.kpiThClearedSub')}
              </p>
            </div>
          </div>

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-start border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold text-[#475569]">
                    <th className="py-3 px-5">
                      {t('compliance.dgi.colDossierSimpl')}
                    </th>
                    <th className="py-3 px-4">{t('compliance.dgi.colFiche48h')}</th>
                    <th className="py-3 px-4">{t('compliance.dgi.colThTsc')}</th>
                    <th className="py-3 px-4">
                      {t('compliance.dgi.colRegistration')}
                    </th>
                    <th className="py-3 px-5 text-end">
                      {t('compliance.dgi.colQuittance')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {dossiers.map((dossier) => {
                    const reg = { ...DEFAULT_REGULATORY, ...dossier.regulatory };
                    return (
                      <tr key={dossier.id} className="hover:bg-[#F8FAFC]">
                        <td className="py-3.5 px-5">
                          <button
                            type="button"
                            dir="ltr"
                            onClick={() => onSelectDossier(dossier.id)}
                            className="font-mono-tabular font-semibold text-[#0F172A] hover:text-[#B45309] cursor-pointer"
                          >
                            {dossier.id}
                          </button>
                          <p className="text-[#0F172A] font-medium mt-0.5 truncate max-w-[200px]">
                            {dossier.title}
                          </p>
                          <p
                            dir="ltr"
                            className="text-[11px] font-mono-tabular text-[#475569]"
                          >
                            {reg.dgiSimplRef || 'SIMPL-PENDING'}
                          </p>
                        </td>

                        <td className="py-3.5 px-4 space-y-1">
                          <select
                            value={reg.dgiFicheRenseignements || 'Pending'}
                            aria-label={`${t('compliance.dgi.colFiche48h')} ${dossier.id}`}
                            onChange={(e) =>
                              onUpdateRegulatory(dossier.id, {
                                ...reg,
                                dgiFicheRenseignements: e.target
                                  .value as RegulatoryTracker['dgiFicheRenseignements'],
                              })
                            }
                            className="h-8 px-2 text-xs bg-white border border-slate-200 rounded-md text-[#0F172A]"
                          >
                            <option value="Pending">
                              {t('compliance.dgi.ficheStatuses.pending')}
                            </option>
                            <option value="Submitted">
                              {t('compliance.dgi.ficheStatuses.submitted')}
                            </option>
                            <option value="Issued (<48h)">
                              {t('compliance.dgi.ficheStatuses.issued48h')}
                            </option>
                            <option value="Delayed (>48h)">
                              {t('compliance.dgi.ficheStatuses.delayed48h')}
                            </option>
                          </select>
                          {reg.dgiRequestedAt && (
                            <p className="text-[11px] font-mono-tabular text-[#475569] inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              <span dir="ltr" className="inline-block">
                                {formatDate(reg.dgiRequestedAt)}
                              </span>
                            </p>
                          )}
                        </td>

                        <td className="py-3.5 px-4">
                          <select
                            value={reg.dgiTerritorialTaxThTsc || 'Pending'}
                            aria-label={`${t('compliance.dgi.colThTsc')} ${dossier.id}`}
                            onChange={(e) =>
                              onUpdateRegulatory(dossier.id, {
                                ...reg,
                                dgiTerritorialTaxThTsc: e.target
                                  .value as RegulatoryTracker['dgiTerritorialTaxThTsc'],
                              })
                            }
                            className="h-8 px-2 text-xs bg-white border border-slate-200 rounded-md text-[#0F172A]"
                          >
                            <option value="Pending">
                              {t('compliance.dgi.thTscStatuses.pending')}
                            </option>
                            <option value="Cleared">
                              {t('compliance.dgi.thTscStatuses.cleared')}
                            </option>
                            <option value="Exemption Filed">
                              {t('compliance.dgi.thTscStatuses.exemption')}
                            </option>
                          </select>
                        </td>

                        <td className="py-3.5 px-4">
                          <select
                            value={reg.dgiStatus}
                            aria-label={`${t('compliance.dgi.colRegistration')} ${dossier.id}`}
                            onChange={(e) =>
                              onUpdateRegulatory(dossier.id, {
                                ...reg,
                                dgiStatus: e.target
                                  .value as RegulatoryTracker['dgiStatus'],
                              })
                            }
                            className="h-8 px-2 text-xs bg-white border border-slate-200 rounded-md text-[#0F172A]"
                          >
                            <option value="Pending Filing">
                              {t('compliance.dgi.regStatuses.pendingFiling')}
                            </option>
                            <option value="Submitted">
                              {t('compliance.dgi.regStatuses.submitted')}
                            </option>
                            <option value="Bon pour Paiement">
                              {t('compliance.dgi.regStatuses.bonPourPaiement')}
                            </option>
                            <option value="Settled (Quittance)">
                              {t('compliance.dgi.regStatuses.settled')}
                            </option>
                          </select>
                        </td>

                        <td className="py-3.5 px-5 text-end font-mono-tabular text-[#0F172A] whitespace-nowrap">
                          {reg.dgiReference ? (
                            <span dir="ltr" className="inline-block">
                              {reg.dgiReference}
                            </span>
                          ) : (
                            t('compliance.dgi.awaitingBpp')
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* WINDOW 3: TGR */}
      {activeWindow === 'tgr' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">
                {t('compliance.tgr.title')}
              </h2>
              <p className="text-xs text-[#475569] mt-1">
                {t('compliance.tgr.subtitle')}
              </p>
            </div>
            <a
              href="https://www.tgr.gov.ma"
              target="_blank"
              rel="noopener noreferrer"
              className="h-9 px-4 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <span>{t('compliance.tgr.portalBtn')}</span>
              <ExternalLink className="w-3.5 h-3.5 text-amber-400" />
            </a>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-[#475569]">
                {t('compliance.tgr.kpiAvis')}
              </p>
              <p className="text-2xl font-semibold font-mono-tabular text-[#B45309] mt-2">
                {formatNumber(tgrAvisCount)}
              </p>
              <p className="text-[11px] text-[#475569] mt-1">
                {t('compliance.tgr.kpiAvisSub')}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-[#475569]">
                {t('compliance.tgr.kpiPaid')}
              </p>
              <p className="text-2xl font-semibold font-mono-tabular text-emerald-700 mt-2">
                {formatNumber(tgrPaidCount)}
              </p>
              <p className="text-[11px] text-[#475569] mt-1">
                {t('compliance.tgr.kpiPaidSub')}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-medium text-[#475569]">
                {t('compliance.tgr.kpiChannels')}
              </p>
              <p className="text-sm font-semibold text-[#0F172A] mt-2">
                {t('compliance.tgr.channels.portail')} ·{' '}
                {t('compliance.tgr.channels.ebanking')} ·{' '}
                {t('compliance.tgr.channels.card')}
              </p>
              <p className="text-[11px] text-[#475569] mt-1">
                {t('compliance.tgr.kpiChannelsSub')}
              </p>
            </div>
          </div>

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-start border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold text-[#475569]">
                    <th className="py-3 px-5">{t('compliance.tgr.colDossier')}</th>
                    <th className="py-3 px-4">{t('compliance.tgr.colPaymentRef')}</th>
                    <th className="py-3 px-4">{t('compliance.tgr.colMethod')}</th>
                    <th className="py-3 px-4">{t('compliance.tgr.colStatus')}</th>
                    <th className="py-3 px-5 text-end">
                      {t('compliance.tgr.colQuittance')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {dossiers.map((dossier) => {
                    const reg = { ...DEFAULT_REGULATORY, ...dossier.regulatory };
                    return (
                      <tr key={dossier.id} className="hover:bg-[#F8FAFC]">
                        <td className="py-3.5 px-5">
                          <button
                            type="button"
                            dir="ltr"
                            onClick={() => onSelectDossier(dossier.id)}
                            className="font-mono-tabular font-semibold text-[#0F172A] hover:text-[#B45309] cursor-pointer"
                          >
                            {dossier.id}
                          </button>
                          <p className="font-medium text-[#0F172A] mt-0.5 truncate max-w-[210px]">
                            {dossier.title}
                          </p>
                        </td>

                        <td className="py-3.5 px-4 font-mono-tabular font-semibold text-[#0F172A]">
                          {reg.tgrPaymentRef ? (
                            <span dir="ltr" className="inline-block">
                              {reg.tgrPaymentRef}
                            </span>
                          ) : (
                            t('compliance.tgr.pendingAvis')
                          )}
                        </td>

                        <td className="py-3.5 px-4">
                          <select
                            value={reg.tgrChannel || 'Portail TGR'}
                            aria-label={`${t('compliance.tgr.colMethod')} ${dossier.id}`}
                            onChange={(e) =>
                              onUpdateRegulatory(dossier.id, {
                                ...reg,
                                tgrChannel: e.target
                                  .value as RegulatoryTracker['tgrChannel'],
                              })
                            }
                            className="h-8 px-2 text-xs bg-white border border-slate-200 rounded-md text-[#0F172A]"
                          >
                            <option value="Portail TGR">
                              {t('compliance.tgr.channels.portail')}
                            </option>
                            <option value="E-Banking">
                              {t('compliance.tgr.channels.ebanking')}
                            </option>
                            <option value="Carte / En ligne">
                              {t('compliance.tgr.channels.card')}
                            </option>
                            <option value="Agence Bancaire">
                              {t('compliance.tgr.channels.bankBranch')}
                            </option>
                            <option value="Perception">
                              {t('compliance.tgr.channels.perception')}
                            </option>
                          </select>
                        </td>

                        <td className="py-3.5 px-4">
                          <select
                            value={reg.tgrStatus || 'Not Issued'}
                            aria-label={`${t('compliance.tgr.colStatus')} ${dossier.id}`}
                            onChange={(e) =>
                              onUpdateRegulatory(dossier.id, {
                                ...reg,
                                tgrStatus: e.target
                                  .value as RegulatoryTracker['tgrStatus'],
                              })
                            }
                            className="h-8 px-2 text-xs bg-white border border-slate-200 rounded-md text-[#0F172A]"
                          >
                            <option value="Not Issued">
                              {t('compliance.tgr.statuses.notIssued')}
                            </option>
                            <option value="Avis Émis">
                              {t('compliance.tgr.statuses.avisIssued')}
                            </option>
                            <option value="Paid / Quittance">
                              {t('compliance.tgr.statuses.paid')}
                            </option>
                          </select>
                        </td>

                        <td className="py-3.5 px-5 text-end font-mono-tabular text-[#0F172A] whitespace-nowrap">
                          <span dir="ltr" className="inline-block">
                            {reg.tgrQuittanceRef || '—'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* WINDOW 4: MINISTRY OF JUSTICE & NOTARY COMPLIANCE */}
      {activeWindow === 'justice' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-[#0F172A]">
                {t('compliance.justice.title')}
              </h2>
              <p className="text-xs text-[#475569] mt-1">
                {t('compliance.justice.subtitle')}
              </p>
            </div>
            <a
              href="https://www.justice.gov.ma"
              target="_blank"
              rel="noopener noreferrer"
              className="h-9 px-4 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <span>{t('compliance.justice.portalBtn')}</span>
              <ExternalLink className="w-3.5 h-3.5 text-amber-400" />
            </a>
          </div>

          {/* Explicit Non-Adjudication Disclaimer */}
          <div className="p-4 bg-[#F8FAFC] border border-slate-200 rounded-xl flex items-start gap-3 text-xs">
            <BookOpenCheck className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
            <div className="text-[#475569] leading-relaxed">
              <span className="font-semibold text-[#0F172A]">
                {t('compliance.justice.disclaimerTitle')}
              </span>{' '}
              {t('compliance.justice.disclaimerBody', {
                notaryName: officeSettings.notaryName,
                city: officeSettings.city,
              })}
            </div>
          </div>

          {/* Répertoire & Minute Archival Tracker */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-[#0F172A]">
                  {t('compliance.justice.repertoireHeading')}
                </h3>
                <p className="text-xs text-[#475569] mt-0.5">
                  {t('compliance.justice.repertoireSub', {
                    notaryName: officeSettings.notaryName,
                  })}
                </p>
              </div>
              <span className="text-xs font-mono-tabular text-[#475569]">
                {t('compliance.justice.validatedCount', {
                  validated: formatNumber(validatedCount),
                  total: formatNumber(dossiers.length),
                })}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-start border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold text-[#475569]">
                    <th className="py-2.5 px-5">
                      {t('compliance.justice.colDossier')}
                    </th>
                    <th className="py-2.5 px-4">
                      {t('compliance.justice.colRepertoireNo')}
                    </th>
                    <th className="py-2.5 px-4">
                      {t('compliance.justice.colMinuteVault')}
                    </th>
                    <th className="py-2.5 px-5 text-end">
                      {t('compliance.justice.colNotaryValidation')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {dossiers.map((dossier) => {
                    const reg = { ...DEFAULT_REGULATORY, ...dossier.regulatory };
                    return (
                      <tr key={dossier.id} className="hover:bg-[#F8FAFC]">
                        <td className="py-3 px-5">
                          <button
                            type="button"
                            dir="ltr"
                            onClick={() => onSelectDossier(dossier.id)}
                            className="font-mono-tabular font-semibold text-[#0F172A] hover:text-[#B45309] cursor-pointer"
                          >
                            {dossier.id}
                          </button>
                          <p className="text-[#475569] truncate max-w-xs mt-0.5">
                            {dossier.title}
                          </p>
                        </td>
                        <td className="py-3 px-4 font-mono-tabular font-medium text-[#0F172A]">
                          {reg.repertoireNumber ? (
                            <span dir="ltr" className="inline-block">
                              {reg.repertoireNumber}
                            </span>
                          ) : (
                            t('compliance.justice.pendingSigning')
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <select
                            value={reg.minuteArchivalStatus || 'Pending Signature'}
                            aria-label={`${t('compliance.justice.colMinuteVault')} ${dossier.id}`}
                            onChange={(e) =>
                              onUpdateRegulatory(dossier.id, {
                                ...reg,
                                minuteArchivalStatus: e.target
                                  .value as RegulatoryTracker['minuteArchivalStatus'],
                              })
                            }
                            className="h-8 px-2 text-xs bg-white border border-slate-200 rounded-md text-[#0F172A]"
                          >
                            <option value="Pending Signature">
                              {t('compliance.justice.archivalStatuses.pendingSignature')}
                            </option>
                            <option value="Indexed in Répertoire">
                              {t('compliance.justice.archivalStatuses.indexed')}
                            </option>
                            <option value="Archived in Vault">
                              {t('compliance.justice.archivalStatuses.archived')}
                            </option>
                          </select>
                        </td>
                        <td className="py-3 px-5 text-end whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              canValidateRecords &&
                              onUpdateRegulatory(dossier.id, {
                                ...reg,
                                notaryValidated: !reg.notaryValidated,
                                inspectionReady: !reg.notaryValidated
                                  ? true
                                  : reg.inspectionReady,
                              })
                            }
                            disabled={!canValidateRecords}
                            title={
                              canValidateRecords
                                ? t('compliance.justice.toggleTooltip')
                                : t('compliance.justice.switchRoleTooltip')
                            }
                            className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors ${
                              reg.notaryValidated
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                : 'bg-amber-50 border-amber-200 text-[#B45309]'
                            } ${
                              canValidateRecords
                                ? 'cursor-pointer hover:border-[#0F172A]'
                                : 'opacity-75 cursor-not-allowed'
                            }`}
                          >
                            {reg.notaryValidated ? (
                              <>
                                <FileCheck2 className="w-3.5 h-3.5" />
                                <span>
                                  {t('compliance.justice.officialValidated')}
                                </span>
                              </>
                            ) : (
                              <>
                                <AlertTriangle className="w-3.5 h-3.5" />
                                <span>
                                  {t('compliance.justice.needsNotaryReview')}
                                </span>
                              </>
                            )}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* Inspection Readiness Checklists */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[#0F172A]">
                  {t('compliance.justice.checklistHeading')}
                </h3>
                <p className="text-xs text-[#475569] mt-0.5">
                  {t('compliance.justice.checklistSub')}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F8FAFC] border border-slate-200 rounded-lg">
                {[
                  { value: 'All', label: t('common.all') },
                  { value: 'Ministère de la Justice', label: 'Ministère de la Justice' },
                  { value: 'DGI (Impôts)', label: 'DGI (Impôts)' },
                  { value: 'ANCFCC', label: 'ANCFCC' },
                  { value: 'CNDP / LBC-FT', label: 'CNDP / LBC-FT' },
                ].map((auth) => (
                  <button
                    key={auth.value}
                    type="button"
                    onClick={() => setAuthorityFilter(auth.value)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      authorityFilter === auth.value
                        ? 'bg-[#0F172A] text-white'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    {auth.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="divide-y divide-slate-100">
              {filteredChecklist.map((item) => (
                <div
                  key={item.id}
                  className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#F8FAFC] transition-colors"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#475569]">
                      <span className="font-semibold text-[#0F172A]">
                        {item.authority}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span dir="ltr" className="font-mono-tabular inline-block">
                        {item.referenceCode}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{item.verifiedBy}</span>
                    </div>
                    <p className="text-sm font-semibold text-[#0F172A]">
                      {item.title}
                    </p>
                    <p className="text-xs text-[#475569] leading-relaxed">
                      {item.requirement}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => toggleChecklistStatus(item.id)}
                    className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border shrink-0 whitespace-nowrap cursor-pointer transition-colors ${
                      item.status === 'Compliant'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:border-emerald-400'
                        : 'bg-amber-50 border-amber-200 text-[#B45309] hover:border-amber-400'
                    }`}
                  >
                    {item.status === 'Compliant' ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{t('compliance.justice.compliant')}</span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>{t('compliance.justice.actionRequired')}</span>
                      </>
                    )}
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
