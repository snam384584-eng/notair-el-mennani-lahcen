import { useState } from 'react';
import { Archive, ChevronRight, Plus, RotateCcw, Search, X } from 'lucide-react';
import {
  CONTRACT_TYPES,
  DOSSIER_STAGES,
  computeLedgerSummary,
} from '../data/mockDossiers';
import { useI18n } from '../i18n/I18nContext';
import { ContractType, Dossier, DossierStage } from '../types/notary';
import { StageText } from './StageIndicator';

interface DossiersTableViewProps {
  dossiers: Dossier[];
  stageFilter: DossierStage | 'All';
  onStageFilterChange: (stage: DossierStage | 'All') => void;
  contractFilter: ContractType | 'All';
  onContractFilterChange: (type: ContractType | 'All') => void;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  canArchiveDossier?: boolean;
  onRestoreDossier?: (dossierId: string) => void;
  onSelectDossier: (dossierId: string) => void;
  onOpenNewDossier: () => void;
}

export function DossiersTableView({
  dossiers,
  stageFilter,
  onStageFilterChange,
  contractFilter,
  onContractFilterChange,
  searchQuery,
  onSearchQueryChange,
  canArchiveDossier = false,
  onRestoreDossier,
  onSelectDossier,
  onOpenNewDossier,
}: DossiersTableViewProps) {
  const {
    t,
    formatMad,
    formatNumber,
    translateStage,
    translateContractType,
  } = useI18n();

  const [showArchived, setShowArchived] = useState(false);

  const activeDossiers = dossiers.filter((d) => !d.isArchived);
  const archivedDossiers = dossiers.filter((d) => Boolean(d.isArchived));
  const baseList = showArchived ? archivedDossiers : activeDossiers;

  const q = searchQuery.trim().toLowerCase();

  const filtered = baseList.filter((d) => {
    const matchesStage =
      showArchived || stageFilter === 'All' || d.stage === stageFilter;
    const matchesContract =
      contractFilter === 'All' || d.contractType === contractFilter;
    const matchesSearch =
      !q ||
      d.id.toLowerCase().includes(q) ||
      d.title.toLowerCase().includes(q) ||
      (d.propertyTitle?.titreFoncier.toLowerCase().includes(q) ?? false) ||
      (d.corporateInfo?.certificatNegatif.toLowerCase().includes(q) ?? false) ||
      d.parties.some(
        (p) =>
          p.fullName.toLowerCase().includes(q) ||
          p.cinOrRc.toLowerCase().includes(q) ||
          (p.iceNumber?.toLowerCase().includes(q) ?? false)
      );
    return matchesStage && matchesContract && matchesSearch;
  });

  const stageCounts = DOSSIER_STAGES.reduce<Record<DossierStage, number>>(
    (acc, st) => {
      acc[st] = activeDossiers.filter((d) => d.stage === st).length;
      return acc;
    },
    {
      'Missing Docs': 0,
      Drafting: 0,
      'Ready to Sign': 0,
      'Registration / ANCFCC': 0,
      Completed: 0,
    }
  );

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#0F172A]">
            {t('dossiers.title')}
          </h1>
          <p className="text-sm text-[#475569] mt-0.5">
            {t('dossiers.subtitle')}
          </p>
        </div>
        <button
          onClick={onOpenNewDossier}
          className="h-9 px-4 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 self-start sm:self-auto transition-colors whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>{t('common.newDossier')}</span>
        </button>
      </div>

      {/* Interactive Status Pipeline Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-2 flex items-center gap-1.5 overflow-x-auto">
        <button
          onClick={() => {
            setShowArchived(false);
            onStageFilterChange('All');
          }}
          className={`px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 flex items-center gap-2 cursor-pointer ${
            !showArchived && stageFilter === 'All'
              ? 'bg-[#0F172A] text-white'
              : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
          }`}
        >
          <span>{t('dossiers.allDossiers')}</span>
          <span
            className={`font-mono-tabular text-[11px] ${
              !showArchived && stageFilter === 'All'
                ? 'text-slate-300'
                : 'text-slate-400'
            }`}
          >
            {formatNumber(activeDossiers.length)}
          </span>
        </button>

        {DOSSIER_STAGES.map((stage, idx) => {
          const isActive = !showArchived && stageFilter === stage;
          return (
            <div key={stage} className="flex items-center gap-1.5 shrink-0">
              {idx > 0 && (
                <ChevronRight className="w-3.5 h-3.5 text-slate-300 shrink-0 rtl:rotate-180" />
              )}
              <button
                onClick={() => {
                  setShowArchived(false);
                  onStageFilterChange(stage);
                }}
                className={`px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap flex items-center gap-2 cursor-pointer ${
                  isActive
                    ? 'bg-[#0F172A] text-white'
                    : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
                }`}
              >
                <span>{translateStage(stage)}</span>
                <span
                  className={`font-mono-tabular text-[11px] ${
                    isActive ? 'text-amber-400' : 'text-slate-400'
                  }`}
                >
                  {formatNumber(stageCounts[stage])}
                </span>
              </button>
            </div>
          );
        })}

        <div className="ms-auto ps-2 border-s border-slate-200 shrink-0">
          <button
            onClick={() => setShowArchived((prev) => !prev)}
            className={`px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap flex items-center gap-2 cursor-pointer ${
              showArchived
                ? 'bg-amber-700 text-white'
                : 'text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]'
            }`}
          >
            <Archive className="w-3.5 h-3.5" />
            <span>{t('dossiers.archivedTab')}</span>
            <span
              className={`font-mono-tabular text-[11px] ${
                showArchived ? 'text-amber-100' : 'text-slate-400'
              }`}
            >
              {formatNumber(archivedDossiers.length)}
            </span>
          </button>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder={t('dossiers.filterPlaceholder')}
            className="w-full h-9 ps-9 pe-8 text-sm bg-white border border-slate-200 rounded-lg text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#0F172A]"
          />
          {searchQuery && (
            <button
              onClick={() => onSearchQueryChange('')}
              className="absolute end-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#0F172A]"
              aria-label={t('common.clear')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 overflow-x-auto">
          <span className="text-xs font-medium text-[#475569] whitespace-nowrap">
            {t('dossiers.contractTypeLabel')}
          </span>
          <select
            value={contractFilter}
            onChange={(e) =>
              onContractFilterChange(e.target.value as ContractType | 'All')
            }
            className="h-9 px-3 text-xs font-medium bg-white border border-slate-200 rounded-lg text-[#0F172A] focus:outline-none focus:border-[#0F172A]"
          >
            <option value="All">{t('dossiers.allContractTypes')}</option>
            {CONTRACT_TYPES.map((type) => (
              <option key={type} value={type}>
                {translateContractType(type)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Dossiers Data Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-14 px-6 text-center">
            <p className="text-sm font-semibold text-[#0F172A]">
              {t('dossiers.emptyTitle')}
            </p>
            <p className="text-xs text-[#475569] mt-1">
              {t('dossiers.emptySubtitle')}
            </p>
            <button
              onClick={() => {
                setShowArchived(false);
                onStageFilterChange('All');
                onContractFilterChange('All');
                onSearchQueryChange('');
              }}
              className="mt-4 px-4 py-2 text-xs font-medium text-[#0F172A] border border-slate-200 rounded-lg hover:bg-[#F8FAFC] transition-colors"
            >
              {t('dossiers.resetFilters')}
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold text-[#475569]">
                  <th className="py-3 px-5 text-start">{t('dossiers.colId')}</th>
                  <th className="py-3 px-4 text-start">{t('dossiers.colMatterParties')}</th>
                  <th className="py-3 px-4 text-start">{t('dossiers.colContractType')}</th>
                  <th className="py-3 px-4 text-start">{t('dossiers.colRef')}</th>
                  <th className="py-3 px-4 text-start">{t('dossiers.colChecklist')}</th>
                  <th className="py-3 px-4 text-start">{t('dossiers.colStage')}</th>
                  <th className="py-3 px-5 text-end">{t('dossiers.colBalanceDue')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((dossier) => {
                  const verifiedCount = dossier.checklist.filter(
                    (c) => c.status === 'Verified' || c.status === 'Received'
                  ).length;
                  const missingCount = dossier.checklist.filter(
                    (c) => c.status === 'Missing'
                  ).length;
                  const ledgerSummary = computeLedgerSummary(dossier);

                  return (
                    <tr
                      key={dossier.id}
                      onClick={() => onSelectDossier(dossier.id)}
                      className="hover:bg-[#F8FAFC] cursor-pointer transition-colors"
                    >
                      <td className="py-3.5 px-5 align-top whitespace-nowrap">
                        <span
                          dir="ltr"
                          className="font-mono-tabular text-xs font-semibold text-[#0F172A] inline-block"
                        >
                          {dossier.id}
                        </span>
                        <p className="text-[11px] text-[#475569] mt-0.5">
                          {dossier.assignedClerc}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 align-top max-w-xs">
                        <p className="font-semibold text-[#0F172A] truncate">
                          {dossier.title}
                        </p>
                        <p className="text-xs text-[#475569] truncate mt-0.5">
                          {dossier.parties
                            .map((p) => `${p.fullName} (${p.cinOrRc})`)
                            .join(' · ')}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 align-top text-xs text-[#475569] whitespace-nowrap">
                        {translateContractType(dossier.contractType)}
                      </td>
                      <td className="py-3.5 px-4 align-top font-mono-tabular text-xs text-[#0F172A] whitespace-nowrap">
                        <span dir="ltr" className="inline-block">
                          {dossier.propertyTitle?.titreFoncier ||
                            dossier.corporateInfo?.certificatNegatif ||
                            t('common.mandate')}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <span className="text-xs font-mono-tabular text-[#0F172A]">
                          {formatNumber(verifiedCount)}/{formatNumber(dossier.checklist.length)}
                        </span>
                        {missingCount > 0 && (
                          <span className="text-xs text-red-700 ms-1.5">
                            ({formatNumber(missingCount)} {t('dossiers.missingSuffix')})
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 align-top">
                        <div className="flex items-center gap-2">
                          <StageText stage={dossier.stage} />
                          {dossier.isArchived && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
                              {t('dossiers.archivedBadge')}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-5 align-top text-end font-mono-tabular text-xs whitespace-nowrap">
                        <div className="flex items-center justify-end gap-2">
                          <span
                            dir="ltr"
                            className={`inline-block ${
                              ledgerSummary.balanceDue > 0
                                ? 'font-semibold text-[#B45309]'
                                : 'text-emerald-700 font-medium'
                            }`}
                          >
                            {ledgerSummary.balanceDue > 0
                              ? formatMad(ledgerSummary.balanceDue)
                              : t('common.settled')}
                          </span>
                          {dossier.isArchived && canArchiveDossier && onRestoreDossier && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRestoreDossier(dossier.id);
                              }}
                              className="px-2 py-1 text-[11px] font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>{t('dossiers.restoreBtn')}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
