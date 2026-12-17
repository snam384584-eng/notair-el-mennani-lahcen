import { useEffect, useRef, useState } from 'react';
import {
  Calculator,
  Command,
  LogIn,
  LogOut,
  Menu,
  Plus,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { Dossier, OfficeSettings, UserRole } from '../types/notary';
import { useI18n } from '../i18n/I18nContext';
import { LanguageSwitcher } from './LanguageSwitcher';

interface TopHeaderProps {
  breadcrumb: string[];
  globalQuery: string;
  onGlobalQueryChange: (q: string) => void;
  dossiers: Dossier[];
  onSelectDossier: (dossierId: string) => void;
  userRole: UserRole;
  onToggleRole: (role: UserRole) => void;
  onOpenNewDossier: () => void;
  onOpenCommandPalette: () => void;
  onOpenMobileMenu: () => void;
  authUser: { fullName: string; email: string; role: string } | null;
  onSignIn: () => void;
  onSignOut: () => void;
  officeSettings: OfficeSettings;
}

export function TopHeader({
  breadcrumb,
  globalQuery,
  onGlobalQueryChange,
  dossiers,
  onSelectDossier,
  userRole,
  onToggleRole,
  onOpenNewDossier,
  onOpenCommandPalette,
  onOpenMobileMenu,
  authUser,
  onSignIn,
  onSignOut,
  officeSettings,
}: TopHeaderProps) {
  const { t, translateStage, formatNumber } = useI18n();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const query = globalQuery.trim().toLowerCase();
  const instantMatches =
    query.length > 0
      ? dossiers.filter((d) => {
          const inId = d.id.toLowerCase().includes(query);
          const inTitle = d.title.toLowerCase().includes(query);
          const inTf = d.propertyTitle?.titreFoncier.toLowerCase().includes(query);
          const inParty = d.parties.some(
            (p) =>
              p.fullName.toLowerCase().includes(query) ||
              p.cinOrRc.toLowerCase().includes(query) ||
              (p.iceNumber?.toLowerCase().includes(query) ?? false)
          );
          return inId || inTitle || inTf || inParty;
        })
      : [];

  return (
    <header className="h-16 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between gap-3 shrink-0 z-30 no-print">
      {/* Start: Mobile menu + Breadcrumb */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          onClick={onOpenMobileMenu}
          className="lg:hidden p-2 -ms-1 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-slate-100"
          aria-label={t('nav.openMenu')}
        >
          <Menu className="w-5 h-5" />
        </button>

        <nav className="hidden sm:flex items-center gap-2 text-sm min-w-0">
          {breadcrumb.map((crumb, idx) => {
            const isLast = idx === breadcrumb.length - 1;
            return (
              <span key={`${crumb}-${idx}`} className="flex items-center gap-2 min-w-0">
                {idx > 0 && <span className="text-slate-300">/</span>}
                <span
                  className={`truncate ${
                    isLast ? 'font-semibold text-[#0F172A]' : 'text-[#475569]'
                  }`}
                >
                  {crumb}
                </span>
              </span>
            );
          })}
          <span className="hidden 2xl:inline text-slate-300">·</span>
          <span className="hidden 2xl:inline text-xs font-medium text-[#475569] truncate">
            {officeSettings.notaryName} ({officeSettings.city})
          </span>
        </nav>
      </div>

      {/* Center: Global Instant Search + Command Palette Trigger */}
      <div ref={searchContainerRef} className="relative flex-1 max-w-md min-w-[140px]">
        <div className="relative flex items-center">
          <Search className="w-4 h-4 text-slate-400 absolute start-3 pointer-events-none" />
          <input
            type="text"
            value={globalQuery}
            onFocus={() => setDropdownOpen(true)}
            onChange={(e) => {
              onGlobalQueryChange(e.target.value);
              setDropdownOpen(true);
            }}
            placeholder={t('header.searchPlaceholder')}
            className="w-full h-9 ps-9 pe-16 text-sm bg-[#F8FAFC] border border-slate-200 rounded-lg text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#0F172A] transition-colors"
          />
          {globalQuery ? (
            <button
              onClick={() => onGlobalQueryChange('')}
              className="absolute end-12 text-slate-400 hover:text-[#0F172A] cursor-pointer"
              aria-label={t('header.clearSearch')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={onOpenCommandPalette}
            title={t('header.commandTooltip')}
            dir="ltr"
            className="absolute end-1.5 h-6 px-1.5 bg-white border border-slate-200 hover:border-[#0F172A] rounded text-[11px] font-mono-tabular text-[#475569] hover:text-[#0F172A] inline-flex items-center gap-0.5 cursor-pointer"
          >
            <Command className="w-3 h-3" />
            <span>K</span>
          </button>
        </div>

        {dropdownOpen && query.length > 0 && (
          <div className="absolute start-0 end-0 mt-1.5 bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden z-50">
            <div className="px-3 py-2 border-b border-slate-100 bg-[#F8FAFC] flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#475569]">
                {t('header.instantResults', {
                  count: formatNumber(instantMatches.length),
                })}
              </span>
              <span className="text-[11px] text-slate-400">
                {t('header.searchHints')}
              </span>
            </div>
            {instantMatches.length === 0 ? (
              <div className="px-4 py-5 text-center text-xs text-[#475569]">
                {t('header.noMatches', { query: globalQuery })}
              </div>
            ) : (
              <ul className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                {instantMatches.slice(0, 6).map((d) => (
                  <li key={d.id}>
                    <button
                      onClick={() => {
                        onSelectDossier(d.id);
                        setDropdownOpen(false);
                      }}
                      className="w-full text-start px-3.5 py-2.5 hover:bg-[#F8FAFC] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          dir="ltr"
                          className="text-xs font-mono-tabular font-semibold text-[#0F172A]"
                        >
                          {d.id}
                        </span>
                        <span className="text-[11px] text-[#475569]">
                          {translateStage(d.stage)}
                        </span>
                      </div>
                      <p className="text-sm font-medium text-[#0F172A] truncate mt-0.5">
                        {d.title}
                      </p>
                      <p className="text-xs text-[#475569] truncate mt-0.5">
                        {d.parties.map((p) => `${p.fullName} (${p.cinOrRc})`).join(' · ')}
                        {d.propertyTitle ? ` · ${d.propertyTitle.titreFoncier}` : ''}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* End: Language Switcher + Auth / 3-Role Switcher + Primary CTA */}
      <div className="flex items-center gap-2 shrink-0">
        <LanguageSwitcher compact />

        {authUser ? (
          <div className="hidden md:flex items-center gap-2">
            {(authUser.role === 'NOTARY' || authUser.role === 'ADMIN') && (
              <div
                className="hidden xl:flex items-center p-0.5 bg-[#F8FAFC] border border-slate-200 rounded-lg"
                role="group"
                aria-label={t('roles.switcherLabel')}
              >
                <button
                  onClick={() => onToggleRole('Notaire')}
                  className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1 cursor-pointer ${
                    userRole === 'Notaire'
                      ? 'bg-[#0F172A] text-white'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  <ShieldCheck className="w-3 h-3" />
                  <span>{t('roles.notary')}</span>
                </button>
                <button
                  onClick={() => onToggleRole('Clerc')}
                  className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    userRole === 'Clerc'
                      ? 'bg-[#0F172A] text-white'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {t('roles.clerc')}
                </button>
                <button
                  onClick={() => onToggleRole('Accountant')}
                  className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1 cursor-pointer ${
                    userRole === 'Accountant'
                      ? 'bg-[#0F172A] text-white'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  <Calculator className="w-3 h-3" />
                  <span>{t('roles.accountant')}</span>
                </button>
              </div>
            )}
            <div className="flex items-center gap-2 px-2.5 h-9 bg-[#F8FAFC] border border-slate-200 rounded-lg text-xs">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span className="font-medium text-[#0F172A] max-w-[120px] truncate">
                {authUser.fullName}
              </span>
              <span className="text-slate-300">·</span>
              <span className="font-mono-tabular font-semibold text-[#B45309]">
                {authUser.role}
              </span>
              <button
                onClick={onSignOut}
                className="ms-1 text-[#475569] hover:text-[#0F172A] cursor-pointer"
                title={t('common.signOut')}
                aria-label={t('common.signOut')}
              >
                <LogOut className="w-3.5 h-3.5 rtl:rotate-180" />
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button
              onClick={onSignIn}
              className="h-9 px-3 border border-slate-200 hover:border-[#0F172A] text-xs font-medium text-[#0F172A] rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>{t('common.signIn')}</span>
            </button>
          </div>
        )}

        <button
          onClick={onOpenNewDossier}
          className="h-9 px-3.5 bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span className="hidden sm:inline">{t('common.newDossier')}</span>
        </button>
      </div>
    </header>
  );
}
