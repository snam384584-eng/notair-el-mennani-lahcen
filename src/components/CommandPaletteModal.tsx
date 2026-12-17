import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CreditCard,
  FileText,
  FolderKanban,
  Landmark,
  Plus,
  Scale,
  ScanLine,
  Search,
  Smartphone,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { Dossier, InstitutionalWindowTab } from '../types/notary';
import { ActiveNav } from './Sidebar';

interface CommandPaletteModalProps {
  open: boolean;
  dossiers: Dossier[];
  onClose: () => void;
  onSelectDossier: (dossierId: string) => void;
  onNavigate: (nav: ActiveNav) => void;
  onOpenInstitutionalTab: (tab: InstitutionalWindowTab) => void;
  onOpenNewDossier: () => void;
  onOpenStudio: (dossierId: string | null, tab: 'ocr' | 'drafting') => void;
  onOpenCopilot: () => void;
}

interface PaletteItem {
  id: string;
  section: string;
  title: string;
  subtitle: string;
  icon: typeof Search;
  onExecute: () => void;
}

export function CommandPaletteModal({
  open,
  dossiers,
  onClose,
  onSelectDossier,
  onNavigate,
  onOpenInstitutionalTab,
  onOpenNewDossier,
  onOpenStudio,
  onOpenCopilot,
}: CommandPaletteModalProps) {
  const { t, translateStage, translateContractType } = useI18n();

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();

    const quickActions: PaletteItem[] = [
      {
        id: 'act-new-dossier',
        section: t('commandPalette.sectionQuickActions'),
        title: t('commandPalette.actions.newDossierTitle'),
        subtitle: t('commandPalette.actions.newDossierSub'),
        icon: Plus,
        onExecute: () => {
          onClose();
          onOpenNewDossier();
        },
      },
      {
        id: 'act-ocr',
        section: t('commandPalette.sectionQuickActions'),
        title: t('commandPalette.actions.ocrTitle'),
        subtitle: t('commandPalette.actions.ocrSub'),
        icon: ScanLine,
        onExecute: () => {
          onClose();
          onOpenStudio(null, 'ocr');
        },
      },
      {
        id: 'act-draft',
        section: t('commandPalette.sectionQuickActions'),
        title: t('commandPalette.actions.draftTitle'),
        subtitle: t('commandPalette.actions.draftSub'),
        icon: FileText,
        onExecute: () => {
          onClose();
          onOpenStudio(null, 'drafting');
        },
      },
      {
        id: 'act-accounting',
        section: t('commandPalette.sectionQuickActions'),
        title: t('commandPalette.actions.accountingTitle'),
        subtitle: t('commandPalette.actions.accountingSub'),
        icon: Wallet,
        onExecute: () => {
          onClose();
          onNavigate('accounting');
        },
      },
      {
        id: 'act-copilot',
        section: t('commandPalette.sectionQuickActions'),
        title: t('commandPalette.actions.copilotTitle'),
        subtitle: t('commandPalette.actions.copilotSub'),
        icon: Sparkles,
        onExecute: () => {
          onClose();
          onOpenCopilot();
        },
      },
      {
        id: 'act-portal',
        section: t('commandPalette.sectionQuickActions'),
        title: t('commandPalette.actions.portalTitle'),
        subtitle: t('commandPalette.actions.portalSub'),
        icon: Smartphone,
        onExecute: () => {
          onClose();
          onNavigate('client-portal');
        },
      },
    ];

    const institutionalWindows: PaletteItem[] = [
      {
        id: 'inst-ancfcc',
        section: t('commandPalette.sectionInstitutional'),
        title: t('commandPalette.windows.ancfccTitle'),
        subtitle: t('commandPalette.windows.ancfccSub'),
        icon: Landmark,
        onExecute: () => {
          onClose();
          onOpenInstitutionalTab('ancfcc');
        },
      },
      {
        id: 'inst-dgi',
        section: t('commandPalette.sectionInstitutional'),
        title: t('commandPalette.windows.dgiTitle'),
        subtitle: t('commandPalette.windows.dgiSub'),
        icon: Building2,
        onExecute: () => {
          onClose();
          onOpenInstitutionalTab('dgi');
        },
      },
      {
        id: 'inst-tgr',
        section: t('commandPalette.sectionInstitutional'),
        title: t('commandPalette.windows.tgrTitle'),
        subtitle: t('commandPalette.windows.tgrSub'),
        icon: CreditCard,
        onExecute: () => {
          onClose();
          onOpenInstitutionalTab('tgr');
        },
      },
      {
        id: 'inst-justice',
        section: t('commandPalette.sectionInstitutional'),
        title: t('commandPalette.windows.justiceTitle'),
        subtitle: t('commandPalette.windows.justiceSub'),
        icon: Scale,
        onExecute: () => {
          onClose();
          onOpenInstitutionalTab('justice');
        },
      },
    ];

    const dossierItems: PaletteItem[] = dossiers
      .filter((d) => {
        if (!q) return true;
        return (
          d.id.toLowerCase().includes(q) ||
          d.title.toLowerCase().includes(q) ||
          d.contractType.toLowerCase().includes(q) ||
          (d.propertyTitle?.titreFoncier.toLowerCase().includes(q) ?? false) ||
          (d.propertyTitle?.conservation.toLowerCase().includes(q) ?? false) ||
          (d.corporateInfo?.certificatNegatif.toLowerCase().includes(q) ?? false) ||
          d.parties.some(
            (p) =>
              p.fullName.toLowerCase().includes(q) ||
              p.cinOrRc.toLowerCase().includes(q) ||
              (p.iceNumber?.toLowerCase().includes(q) ?? false)
          )
        );
      })
      .map((d) => ({
        id: `dos-${d.id}`,
        section: t('commandPalette.sectionDossiers'),
        title: `${d.id} — ${d.title}`,
        subtitle: `${translateStage(d.stage)} · ${
          d.propertyTitle?.titreFoncier ||
          d.corporateInfo?.certificatNegatif ||
          translateContractType(d.contractType)
        } · ${d.parties.map((p) => p.fullName).join(', ')}`,
        icon: FolderKanban,
        onExecute: () => {
          onClose();
          onSelectDossier(d.id);
        },
      }));

    const filteredActions = [...quickActions, ...institutionalWindows].filter(
      (item) =>
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q)
    );

    return q
      ? [...dossierItems, ...filteredActions].slice(0, 12)
      : [...dossierItems.slice(0, 4), ...filteredActions].slice(0, 12);
  }, [
    dossiers,
    onClose,
    onNavigate,
    onOpenCopilot,
    onOpenInstitutionalTab,
    onOpenNewDossier,
    onOpenStudio,
    onSelectDossier,
    query,
    t,
    translateContractType,
    translateStage,
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (items.length ? (prev + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        items.length ? (prev - 1 + items.length) % items.length : 0
      );
    } else if (e.key === 'Enter' && items[activeIndex]) {
      e.preventDefault();
      items[activeIndex].onExecute();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] p-4 bg-[#0F172A]/45 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        role="dialog"
        aria-modal="true"
        aria-label={t('header.commandTooltip')}
      >
        <div className="flex items-center gap-3 px-4 h-13 border-b border-slate-200">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('commandPalette.placeholder')}
            className="flex-1 text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none bg-transparent"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-[#0F172A] rounded cursor-pointer"
            aria-label={t('common.close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto divide-y divide-slate-100">
          {items.length === 0 ? (
            <div className="py-10 px-6 text-center text-xs text-[#475569]">
              {t('commandPalette.noResults', { query })}
            </div>
          ) : (
            items.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={item.onExecute}
                  className={`w-full px-4 py-3 text-start flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#F8FAFC]' : 'bg-white hover:bg-[#F8FAFC]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                        isSelected
                          ? 'bg-[#0F172A] border-[#0F172A] text-amber-400'
                          : 'bg-[#F8FAFC] border-slate-200 text-[#475569]'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#0F172A] truncate">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-[#475569] truncate mt-0.5">
                        {item.section} · {item.subtitle}
                      </p>
                    </div>
                  </div>
                  <ArrowRight
                    className={`w-3.5 h-3.5 shrink-0 rtl:rotate-180 ${
                      isSelected ? 'text-[#0F172A]' : 'text-slate-300'
                    }`}
                  />
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2.5 bg-[#F8FAFC] border-t border-slate-200 flex items-center justify-between text-[11px] text-[#475569]">
          <span>{t('commandPalette.footerHelp')}</span>
          <span dir="ltr" className="font-mono-tabular inline-block">
            ⌘K / Ctrl+K
          </span>
        </div>
      </div>
    </div>
  );
}
