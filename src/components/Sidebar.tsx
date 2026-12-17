import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FolderKanban,
  Landmark,
  LayoutDashboard,
  MapPin,
  Phone,
  Scale,
  ScanLine,
  ShieldCheck,
  Smartphone,
  Wallet,
  X,
} from 'lucide-react';
import { OfficeSettings } from '../types/notary';
import { useI18n } from '../i18n/I18nContext';

export type ActiveNav =
  | 'dashboard'
  | 'dossiers'
  | 'compliance'
  | 'accounting'
  | 'studio'
  | 'client-portal'
  | 'governance';

interface SidebarProps {
  activeNav: ActiveNav;
  onSelectNav: (nav: ActiveNav) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  activeCount: number;
  officeSettings: OfficeSettings;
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

export function Sidebar({
  activeNav,
  onSelectNav,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  activeCount,
  officeSettings,
}: SidebarProps) {
  const { t, formatNumber } = useI18n();

  const navItems: Array<{
    id: ActiveNav;
    label: string;
    icon: typeof LayoutDashboard;
    count?: number;
  }> = [
    { id: 'dashboard', label: t('nav.dashboard'), icon: LayoutDashboard },
    { id: 'dossiers', label: t('nav.dossiers'), icon: FolderKanban, count: activeCount },
    { id: 'compliance', label: t('nav.compliance'), icon: Landmark },
    { id: 'accounting', label: t('nav.accounting'), icon: Wallet },
    { id: 'studio', label: t('nav.studio'), icon: ScanLine },
    { id: 'client-portal', label: t('nav.clientPortal'), icon: Smartphone },
    { id: 'governance', label: t('nav.governance'), icon: ShieldCheck },
  ];

  const handleNav = (id: ActiveNav) => {
    onSelectNav(id);
    onCloseMobile();
  };

  const safeMapsUrl = getSafeMapsUrl(officeSettings.mapsUrl);
  const cleanPhoneHref = `tel:${officeSettings.phone.replace(/[^\d+]/g, '')}`;

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-[#0F172A]/40 backdrop-blur-xs z-40 lg:hidden"
          onClick={onCloseMobile}
        />
      )}

      <aside
        className={`fixed lg:static inset-y-0 start-0 z-50 flex flex-col bg-[#0F172A] text-white border-e border-slate-800 transition-all duration-200 no-print ${
          collapsed ? 'w-[72px]' : 'w-[256px]'
        } ${
          mobileOpen
            ? 'translate-x-0'
            : 'ltr:-translate-x-full rtl:translate-x-full lg:translate-x-0 rtl:lg:translate-x-0'
        }`}
      >
        {/* Brand Header */}
        <div className="h-16 flex items-center justify-between px-4 border-b border-slate-800/80 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center shrink-0">
              <Scale className="w-4 h-4 text-amber-500" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <p className="text-[13px] font-semibold leading-snug tracking-tight text-white">
                  {officeSettings.notaryName}
                </p>
                <p className="text-[11px] text-slate-400 truncate mt-0.5">
                  {t('meta.brandTitle')} · {officeSettings.city}
                </p>
              </div>
            )}
          </div>
          <button
            onClick={onCloseMobile}
            className="lg:hidden p-1.5 text-slate-400 hover:text-white rounded-md"
            aria-label={t('nav.closeMenu')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 px-3 py-5 space-y-1.5 overflow-y-auto">
          {!collapsed && (
            <p className="px-3 pb-2 text-[11px] font-medium text-slate-400 tracking-wide">
              {t('nav.practiceManagement')}
            </p>
          )}
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeNav === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleNav(item.id)}
                title={collapsed ? item.label : undefined}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-slate-800 text-white border border-slate-700/80'
                    : 'text-slate-300 hover:bg-slate-800/60 hover:text-white border border-transparent'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-amber-500' : 'text-slate-400'
                    }`}
                  />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </span>
                {!collapsed && typeof item.count === 'number' && (
                  <span className="text-xs font-mono-tabular text-slate-400">
                    {formatNumber(item.count)}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Office Identity Card & Collapse Toggle */}
        <div className="p-3 border-t border-slate-800/80 space-y-2 shrink-0">
          {!collapsed && (
            <div className="px-3 py-2.5 rounded-lg bg-slate-900/90 border border-slate-800 space-y-1.5">
              <p className="text-xs font-semibold leading-snug text-slate-100">
                {officeSettings.notaryName} — {officeSettings.city}
              </p>
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <a
                  href={cleanPhoneHref}
                  dir="ltr"
                  className="inline-flex items-center gap-1 text-slate-300 hover:text-amber-400 font-mono-tabular transition-colors"
                >
                  <Phone className="w-3 h-3 text-amber-400 shrink-0" />
                  <span>{officeSettings.phone}</span>
                </a>
                <a
                  href={safeMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-slate-300 hover:text-white transition-colors whitespace-nowrap"
                >
                  <MapPin className="w-3 h-3 text-amber-400 shrink-0" />
                  <span>{t('nav.maps')}</span>
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              </div>
            </div>
          )}

          <button
            onClick={onToggleCollapse}
            className="hidden lg:flex w-full items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-400 hover:text-white hover:bg-slate-800/60 transition-colors cursor-pointer whitespace-nowrap"
            aria-label={collapsed ? t('nav.expandSidebar') : t('nav.collapseSidebar')}
          >
            {collapsed ? (
              <ChevronRight className="w-4 h-4 rtl:rotate-180" />
            ) : (
              <>
                <ChevronLeft className="w-4 h-4 rtl:rotate-180" />
                <span>{t('nav.collapseSidebar')}</span>
              </>
            )}
          </button>
        </div>
      </aside>
    </>
  );
}
