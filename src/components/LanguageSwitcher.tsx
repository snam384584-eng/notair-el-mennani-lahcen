import { Globe } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { Locale } from '../i18n/types';

interface LanguageSwitcherProps {
  compact?: boolean;
}

const LANGUAGE_OPTIONS: Array<{ code: Locale; label: string; short: string }> = [
  { code: 'ar', label: 'العربية', short: 'ع' },
  { code: 'fr', label: 'Français', short: 'FR' },
  { code: 'en', label: 'English', short: 'EN' },
];

export function LanguageSwitcher({ compact = false }: LanguageSwitcherProps) {
  const { locale, setLocale, t } = useI18n();

  return (
    <div
      className="inline-flex items-center p-0.5 bg-[#F8FAFC] border border-slate-200 rounded-lg shrink-0"
      role="group"
      aria-label={t('common.selectLanguage')}
    >
      <Globe
        className="w-3.5 h-3.5 text-[#475569] mx-1.5 shrink-0 hidden sm:block"
        aria-hidden="true"
      />
      {LANGUAGE_OPTIONS.map((opt) => {
        const isActive = locale === opt.code;
        return (
          <button
            key={opt.code}
            type="button"
            lang={opt.code}
            onClick={() => setLocale(opt.code)}
            aria-pressed={isActive}
            title={opt.label}
            className={`px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isActive
                ? 'bg-[#0F172A] text-white'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            {compact ? (
              <>
                <span className="sm:hidden">{opt.short}</span>
                <span className="hidden sm:inline">{opt.label}</span>
              </>
            ) : (
              opt.label
            )}
          </button>
        );
      })}
    </div>
  );
}
