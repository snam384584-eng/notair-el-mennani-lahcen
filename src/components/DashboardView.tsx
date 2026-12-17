import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  FileText,
  FileWarning,
  FolderOpen,
  Landmark,
  PenTool,
  Plus,
  Scale,
  ScanLine,
  Sparkles,
  Wallet,
} from 'lucide-react';
import {
  ClientAppointment,
  Dossier,
  DossierStage,
  InstitutionalWindowTab,
  OfficeSettings,
  UrgentAlert,
  UserRole,
} from '../types/notary';
import { useI18n } from '../i18n/I18nContext';
import { StageText } from './StageIndicator';

interface DashboardViewProps {
  dossiers: Dossier[];
  alerts: UrgentAlert[];
  appointments: ClientAppointment[];
  userRole: UserRole;
  officeSettings: OfficeSettings;
  canEditFinancial: boolean;
  onSelectDossier: (dossierId: string) => void;
  onFilterByStage: (stage: DossierStage | 'All') => void;
  onOpenNewDossier: () => void;
  onOpenStudio: (tab: 'ocr' | 'drafting') => void;
  onOpenRecordAccounting: () => void;
  onOpenCopilot: () => void;
  onOpenInstitutionalTab: (tab: InstitutionalWindowTab) => void;
}

export function DashboardView({
  dossiers,
  alerts,
  appointments,
  userRole,
  officeSettings,
  canEditFinancial,
  onSelectDossier,
  onFilterByStage,
  onOpenNewDossier,
  onOpenStudio,
  onOpenRecordAccounting,
  onOpenCopilot,
  onOpenInstitutionalTab,
}: DashboardViewProps) {
  const { t, formatDate, formatNumber, translateContractType } = useI18n();

  const activeDossiers = dossiers.filter((d) => d.stage !== 'Completed').length;
  const pendingSignaturesToday = appointments.filter(
    (a) => a.status !== 'Completed'
  ).length;
  const awaitingClientDocs = dossiers.filter((d) =>
    d.checklist.some((c) => c.requiredFrom === 'Client' && c.status === 'Missing')
  ).length;
  const inAncfcc = dossiers.filter(
    (d) => d.stage === 'Registration / ANCFCC'
  ).length;

  // Institutional breakdown metrics
  const ancfccActive = dossiers.filter(
    (d) =>
      d.regulatory?.ancfccStatus &&
      d.regulatory.ancfccStatus !== 'Pending Deposit'
  ).length;
  const dgiPendingOrBpp = dossiers.filter(
    (d) =>
      d.regulatory?.dgiStatus === 'Bon pour Paiement' ||
      d.regulatory?.dgiStatus === 'Submitted'
  ).length;
  const tgrAwaitingOrPaid = dossiers.filter(
    (d) => d.regulatory?.tgrStatus && d.regulatory.tgrStatus !== 'Not Issued'
  ).length;
  const justiceValidated = dossiers.filter(
    (d) => d.regulatory?.notaryValidated
  ).length;

  const kpis: Array<{
    key: string;
    label: string;
    value: number;
    context: string;
    icon: typeof FolderOpen;
    targetStage: DossierStage | 'All';
    accentTone?: boolean;
  }> = [
    {
      key: 'active',
      label: t('dashboard.kpis.activeDossiers'),
      value: activeDossiers,
      context: t('dashboard.kpis.activeDossiersContext'),
      icon: FolderOpen,
      targetStage: 'All',
    },
    {
      key: 'signatures',
      label: t('dashboard.kpis.pendingSignatures'),
      value: pendingSignaturesToday,
      context: t('dashboard.kpis.pendingSignaturesContext'),
      icon: PenTool,
      targetStage: 'Ready to Sign',
      accentTone: true,
    },
    {
      key: 'awaiting',
      label: t('dashboard.kpis.awaitingDocs'),
      value: awaitingClientDocs,
      context: t('dashboard.kpis.awaitingDocsContext'),
      icon: FileWarning,
      targetStage: 'Missing Docs',
    },
    {
      key: 'ancfcc',
      label: t('dashboard.kpis.registrationAncfcc'),
      value: inAncfcc,
      context: t('dashboard.kpis.registrationAncfccContext'),
      icon: Landmark,
      targetStage: 'Registration / ANCFCC',
    },
  ];

  const roleLabel =
    userRole === 'Notaire'
      ? t('dashboard.roleNotaryDesc', {
          notaryName: officeSettings.notaryName,
          city: officeSettings.city,
        })
      : userRole === 'Accountant'
      ? t('dashboard.roleAccountantDesc')
      : t('dashboard.roleClercDesc');

  return (
    <div className="space-y-6">
      {/* Page Intro + Quick Actions Bar */}
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#0F172A]">
            {t('dashboard.title')}
          </h1>
          <p className="text-sm text-[#475569] mt-1">
            {formatDate(new Date())} · {t('dashboard.signedInAs')}{' '}
            <span className="font-medium text-[#0F172A]">{roleLabel}</span>
          </p>
        </div>

        {/* Working Quick Actions */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenNewDossier}
            className="h-9 px-3.5 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-amber-400" />
            <span>{t('dashboard.quickActions.newDossier')}</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenStudio('ocr')}
            className="h-9 px-3 bg-white border border-slate-200 hover:border-[#0F172A] text-xs font-medium text-[#0F172A] rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ScanLine className="w-3.5 h-3.5 text-[#B45309]" />
            <span>{t('dashboard.quickActions.smartOcr')}</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenStudio('drafting')}
            className="h-9 px-3 bg-white border border-slate-200 hover:border-[#0F172A] text-xs font-medium text-[#0F172A] rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 text-[#B45309]" />
            <span>{t('dashboard.quickActions.draftDeed')}</span>
          </button>
          {canEditFinancial && (
            <button
              type="button"
              onClick={onOpenRecordAccounting}
              className="h-9 px-3 bg-white border border-slate-200 hover:border-[#0F172A] text-xs font-medium text-[#0F172A] rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Wallet className="w-3.5 h-3.5 text-emerald-700" />
              <span>{t('dashboard.quickActions.recordAccounting')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenCopilot}
            className="h-9 px-3 bg-white border border-slate-200 hover:border-[#0F172A] text-xs font-medium text-[#0F172A] rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#B45309]" />
            <span>{t('dashboard.quickActions.openAi')}</span>
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <button
              key={kpi.key}
              onClick={() => onFilterByStage(kpi.targetStage)}
              className="text-start bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors group cursor-pointer"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-[#475569]">
                  {kpi.label}
                </span>
                <Icon
                  className={`w-4 h-4 ${
                    kpi.accentTone ? 'text-[#B45309]' : 'text-slate-400'
                  } group-hover:text-[#0F172A] transition-colors`}
                />
              </div>
              <div className="mt-3 flex items-baseline justify-between gap-2">
                <span className="text-3xl font-semibold tracking-tight text-[#0F172A] tabular-nums">
                  {formatNumber(kpi.value)}
                </span>
                <span className="text-xs font-medium text-[#475569] group-hover:text-[#0F172A] inline-flex items-center gap-0.5">
                  <span>{t('common.open')}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 rtl:-scale-x-100" />
                </span>
              </div>
              <p className="text-xs text-[#475569] mt-2 truncate">{kpi.context}</p>
            </button>
          );
        })}
      </div>

      {/* Institutional Filing Status Breakdown */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">
              {t('dashboard.institutional.heading')}
            </h2>
            <p className="text-xs text-[#475569] mt-0.5">
              {t('dashboard.institutional.subheading')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenInstitutionalTab('ancfcc')}
            className="text-xs font-semibold text-[#0F172A] hover:text-[#B45309] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <span>{t('dashboard.institutional.openCenter')}</span>
            <ArrowUpRight className="w-3.5 h-3.5 rtl:-scale-x-100" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x rtl:sm:divide-x-reverse divide-slate-200">
          <button
            type="button"
            onClick={() => onOpenInstitutionalTab('ancfcc')}
            className="p-4 text-start hover:bg-[#F8FAFC] transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-[#0F172A]">
              <span>{t('dashboard.institutional.ancfccTitle')}</span>
              <Landmark className="w-4 h-4 text-[#B45309]" />
            </div>
            <p className="text-xl font-semibold font-mono-tabular text-[#0F172A] mt-2">
              {t('dashboard.institutional.ancfccCountLabel', {
                count: formatNumber(ancfccActive),
              })}
            </p>
            <p className="text-[11px] text-[#475569] mt-0.5">
              {t('dashboard.institutional.ancfccSub')}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onOpenInstitutionalTab('dgi')}
            className="p-4 text-start hover:bg-[#F8FAFC] transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-[#0F172A]">
              <span>{t('dashboard.institutional.dgiTitle')}</span>
              <Building2 className="w-4 h-4 text-[#0F172A]" />
            </div>
            <p className="text-xl font-semibold font-mono-tabular text-[#0F172A] mt-2">
              {t('dashboard.institutional.dgiCountLabel', {
                count: formatNumber(dgiPendingOrBpp),
              })}
            </p>
            <p className="text-[11px] text-[#475569] mt-0.5">
              {t('dashboard.institutional.dgiSub')}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onOpenInstitutionalTab('tgr')}
            className="p-4 text-start hover:bg-[#F8FAFC] transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-[#0F172A]">
              <span>{t('dashboard.institutional.tgrTitle')}</span>
              <CreditCard className="w-4 h-4 text-emerald-700" />
            </div>
            <p className="text-xl font-semibold font-mono-tabular text-[#0F172A] mt-2">
              {t('dashboard.institutional.tgrCountLabel', {
                count: formatNumber(tgrAwaitingOrPaid),
              })}
            </p>
            <p className="text-[11px] text-[#475569] mt-0.5">
              {t('dashboard.institutional.tgrSub')}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onOpenInstitutionalTab('justice')}
            className="p-4 text-start hover:bg-[#F8FAFC] transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-[#0F172A]">
              <span>{t('dashboard.institutional.justiceTitle')}</span>
              <Scale className="w-4 h-4 text-slate-500" />
            </div>
            <p className="text-xl font-semibold font-mono-tabular text-[#0F172A] mt-2">
              {t('dashboard.institutional.justiceCountLabel', {
                validated: formatNumber(justiceValidated),
                total: formatNumber(dossiers.length),
              })}
            </p>
            <p className="text-[11px] text-[#475569] mt-0.5">
              {t('dashboard.institutional.justiceSub')}
            </p>
          </button>
        </div>
      </section>

      {/* Main Split: Urgent Alerts & Today's Schedule */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Urgent Alerts & Deadlines */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A]">
                {t('dashboard.alerts.heading')}
              </h2>
              <p className="text-xs text-[#475569] mt-0.5">
                {t('dashboard.alerts.subheading')}
              </p>
            </div>
            <span className="text-xs font-mono-tabular font-medium text-[#B45309] shrink-0">
              {t('dashboard.alerts.activeCount', {
                count: formatNumber(alerts.length),
              })}
            </span>
          </div>

          <div className="divide-y divide-slate-100">
            {alerts.map((alert) => (
              <div
                key={alert.id}
                className="px-5 py-4 hover:bg-[#F8FAFC] transition-colors flex items-start justify-between gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 text-xs">
                    <AlertTriangle
                      className={`w-3.5 h-3.5 shrink-0 ${
                        alert.severity === 'critical'
                          ? 'text-red-600'
                          : 'text-[#B45309]'
                      }`}
                    />
                    <span
                      className={`font-semibold ${
                        alert.severity === 'critical'
                          ? 'text-red-700'
                          : 'text-[#B45309]'
                      }`}
                    >
                      {alert.dueLabel}
                    </span>
                    <span className="text-slate-300">·</span>
                    <span
                      dir="ltr"
                      className="font-mono-tabular text-[#475569] inline-block"
                    >
                      {alert.dossierId}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-[#0F172A]">
                    {alert.title}
                  </p>
                  <p className="text-xs text-[#475569] leading-relaxed">
                    {alert.detail}
                  </p>
                </div>

                <button
                  onClick={() => onSelectDossier(alert.dossierId)}
                  className="shrink-0 px-3 py-1.5 text-xs font-medium text-[#0F172A] border border-slate-200 rounded-lg hover:bg-white hover:border-[#0F172A] transition-colors whitespace-nowrap cursor-pointer"
                >
                  {t('common.reviewFile')}
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Right: Today's Appointment & Signing Schedule */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#0F172A]">
                {t('dashboard.schedule.heading')}
              </h2>
              <p className="text-xs text-[#475569] mt-0.5">
                {t('dashboard.schedule.subheading', {
                  notaryName: officeSettings.notaryName,
                  city: officeSettings.city,
                })}
              </p>
            </div>
            <CalendarClock className="w-4 h-4 text-slate-400 shrink-0" />
          </div>

          <div className="divide-y divide-slate-100">
            {appointments.map((apt) => (
              <div
                key={apt.id}
                className="px-5 py-4 hover:bg-[#F8FAFC] transition-colors flex items-start justify-between gap-4"
              >
                <div className="flex items-start gap-4 min-w-0">
                  <div className="pt-0.5 shrink-0 w-14">
                    <span
                      dir="ltr"
                      className="text-sm font-mono-tabular font-semibold text-[#0F172A] inline-block"
                    >
                      {apt.time}
                    </span>
                    <p className="text-[11px] text-[#475569] mt-0.5">{apt.room}</p>
                  </div>

                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-semibold text-[#0F172A] truncate">
                      {apt.title}
                    </p>
                    <p className="text-xs text-[#475569] truncate">
                      {apt.clientName} · {translateContractType(apt.contractType)}
                    </p>
                    <div className="flex items-center gap-2 text-xs pt-0.5">
                      {apt.confirmedByClient ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{t('dashboard.schedule.confirmed')}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[#B45309] font-medium">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>{t('dashboard.schedule.pendingConfirmation')}</span>
                        </span>
                      )}
                      <span className="text-slate-300">·</span>
                      <span
                        dir="ltr"
                        className="font-mono-tabular text-[#475569] inline-block"
                      >
                        {apt.dossierId}
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  onClick={() => onSelectDossier(apt.dossierId)}
                  className="shrink-0 px-3 py-1.5 text-xs font-medium text-[#0F172A] border border-slate-200 rounded-lg hover:bg-white hover:border-[#0F172A] transition-colors whitespace-nowrap cursor-pointer"
                >
                  {t('common.open')}
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Recent Active Dossiers Preview */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#0F172A]">
            {t('dashboard.priorityTable.heading')}
          </h2>
          <button
            onClick={() => onFilterByStage('All')}
            className="text-xs font-medium text-[#475569] hover:text-[#0F172A] transition-colors cursor-pointer"
          >
            {t('dashboard.priorityTable.viewAll', {
              count: formatNumber(dossiers.length),
            })}
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-start border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold text-[#475569]">
                <th className="py-2.5 px-5 text-start">{t('dashboard.priorityTable.colId')}</th>
                <th className="py-2.5 px-4 text-start">{t('dashboard.priorityTable.colMatter')}</th>
                <th className="py-2.5 px-4 text-start">{t('dashboard.priorityTable.colType')}</th>
                <th className="py-2.5 px-4 text-start">{t('dashboard.priorityTable.colRef')}</th>
                <th className="py-2.5 px-4 text-start">{t('dashboard.priorityTable.colStage')}</th>
                <th className="py-2.5 px-5 text-end">{t('dashboard.priorityTable.colClerc')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {dossiers.slice(0, 4).map((d) => (
                <tr
                  key={d.id}
                  onClick={() => onSelectDossier(d.id)}
                  className="hover:bg-[#F8FAFC] cursor-pointer transition-colors"
                >
                  <td className="py-3 px-5 font-mono-tabular text-xs font-semibold text-[#0F172A] whitespace-nowrap">
                    <span dir="ltr" className="inline-block">{d.id}</span>
                  </td>
                  <td className="py-3 px-4 font-medium text-[#0F172A] max-w-xs truncate">
                    {d.title}
                  </td>
                  <td className="py-3 px-4 text-xs text-[#475569] whitespace-nowrap">
                    {translateContractType(d.contractType)}
                  </td>
                  <td className="py-3 px-4 font-mono-tabular text-xs text-[#475569] whitespace-nowrap">
                    <span dir="ltr" className="inline-block">
                      {d.propertyTitle?.titreFoncier ||
                        d.corporateInfo?.certificatNegatif ||
                        d.parties[0]?.cinOrRc ||
                        t('common.mandate')}
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    <StageText stage={d.stage} />
                  </td>
                  <td className="py-3 px-5 text-end text-xs text-[#475569] whitespace-nowrap">
                    {d.assignedClerc}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
