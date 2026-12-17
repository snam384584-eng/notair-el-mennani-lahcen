import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  ContractType,
  DocumentStatus,
  DossierStage,
  FinancialEntry,
  OfficeOperatingEntry,
  Party,
  PaymentMethod,
  ChecklistDocument,
} from '../types/notary';
import { ar } from './locales/ar';
import { en } from './locales/en';
import { fr } from './locales/fr';
import {
  formatDateLocale,
  formatMadLocale,
  formatNumberLocale,
} from './formatters';
import { Direction, Locale, TranslationDictionary } from './types';

export const STORAGE_LANG_KEY = 'etude_notariale_lang';
export const STORAGE_USER_LANG_PREFIX = 'etude_notariale_lang_user_';

export const DICTIONARIES: Record<Locale, TranslationDictionary> = {
  ar,
  fr,
  en,
};

function isValidLocale(val: unknown): val is Locale {
  return val === 'ar' || val === 'fr' || val === 'en';
}

function getNestedValue(obj: unknown, path: string): unknown {
  const parts = path.split('.');
  let curr: unknown = obj;
  for (const part of parts) {
    if (curr && typeof curr === 'object' && part in (curr as Record<string, unknown>)) {
      curr = (curr as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return curr;
}

function interpolate(
  template: string,
  params?: Record<string, string | number>
): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    params[key] !== undefined ? String(params[key]) : `{${key}}`
  );
}

export function resolveTranslation(
  locale: Locale,
  key: string,
  params?: Record<string, string | number>
): string {
  const chain: Locale[] =
    locale === 'fr'
      ? ['fr', 'en']
      : locale === 'en'
      ? ['en', 'fr']
      : [locale, 'fr', 'en'];

  for (const candidate of chain) {
    const found = getNestedValue(DICTIONARIES[candidate], key);
    if (typeof found === 'string') {
      return interpolate(found, params);
    }
  }
  return key;
}

export function getDirectionForLocale(locale: Locale): Direction {
  return locale === 'ar' ? 'rtl' : 'ltr';
}

interface I18nContextValue {
  locale: Locale;
  dir: Direction;
  dict: TranslationDictionary;
  setLocale: (next: Locale) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
  formatMad: (amount: number) => string;
  formatNumber: (value: number) => string;
  formatDate: (input: string | Date, withTime?: boolean) => string;
  translateStage: (stage: DossierStage) => string;
  translateContractType: (type: ContractType) => string;
  translateDocStatus: (status: DocumentStatus) => string;
  translateDocCategory: (category: ChecklistDocument['category']) => string;
  translateRequiredFrom: (req: ChecklistDocument['requiredFrom']) => string;
  translatePartyRole: (role: Party['role']) => string;
  translatePaymentMethod: (method: PaymentMethod) => string;
  translateFinancialStatus: (
    status: FinancialEntry['status'] | OfficeOperatingEntry['status'] | 'RECORDED' | 'REVERSED'
  ) => string;
  translateFinancialCategory: (
    cat: FinancialEntry['category'] | OfficeOperatingEntry['category']
  ) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

interface I18nProviderProps {
  children: ReactNode;
  userId?: string | null;
  officeDefaultLanguage?: Locale;
}

function detectInitialLocale(officeDefaultLanguage?: Locale): Locale {
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(STORAGE_LANG_KEY);
      if (isValidLocale(saved)) return saved;
    } catch {
      // Ignore storage access issues
    }
  }
  if (isValidLocale(officeDefaultLanguage)) return officeDefaultLanguage;
  return 'fr';
}

export function I18nProvider({
  children,
  userId,
  officeDefaultLanguage,
}: I18nProviderProps) {
  const [locale, setLocaleState] = useState<Locale>(() =>
    detectInitialLocale(officeDefaultLanguage)
  );

  const dir = getDirectionForLocale(locale);

  // Sync user-specific preference on sign-in if user hasn't explicitly overridden or has saved preference
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (userId) {
      try {
        const userSaved = window.localStorage.getItem(
          `${STORAGE_USER_LANG_PREFIX}${userId}`
        );
        if (isValidLocale(userSaved)) {
          setLocaleState(userSaved);
          window.localStorage.setItem(STORAGE_LANG_KEY, userSaved);
          return;
        }
      } catch {
        // Ignore
      }
    }
    if (isValidLocale(officeDefaultLanguage)) {
      try {
        const explicit = window.localStorage.getItem(STORAGE_LANG_KEY);
        if (!explicit) {
          setLocaleState(officeDefaultLanguage);
        }
      } catch {
        // Ignore
      }
    }
  }, [userId, officeDefaultLanguage]);

  // Synchronize <html lang="..." dir="..."> and document.dir whenever locale changes
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const html = document.documentElement;
    html.lang = locale;
    html.dir = dir;
    document.dir = dir;
  }, [locale, dir]);

  const setLocale = useCallback(
    (next: Locale) => {
      setLocaleState(next);
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(STORAGE_LANG_KEY, next);
          if (userId) {
            window.localStorage.setItem(
              `${STORAGE_USER_LANG_PREFIX}${userId}`,
              next
            );
          }
        } catch {
          // Ignore storage quota errors
        }
      }
    },
    [userId]
  );

  const t = useCallback(
    (key: string, params?: Record<string, string | number>) =>
      resolveTranslation(locale, key, params),
    [locale]
  );

  const dict = DICTIONARIES[locale] ?? DICTIONARIES.fr;

  const value = useMemo<I18nContextValue>(() => {
    const translateStage = (stage: DossierStage): string => {
      switch (stage) {
        case 'Missing Docs':
          return dict.stages.missingDocs;
        case 'Drafting':
          return dict.stages.drafting;
        case 'Ready to Sign':
          return dict.stages.readyToSign;
        case 'Registration / ANCFCC':
          return dict.stages.registrationAncfcc;
        case 'Completed':
          return dict.stages.completed;
      }
    };

    const translateContractType = (type: ContractType): string => {
      switch (type) {
        case 'Real Estate Sale':
          return dict.contractTypes.realEstateSale;
        case 'Mortgage':
          return dict.contractTypes.mortgage;
        case 'Power of Attorney':
          return dict.contractTypes.powerOfAttorney;
        case 'Company Formation':
          return dict.contractTypes.companyFormation;
      }
    };

    const translateDocStatus = (status: DocumentStatus): string => {
      switch (status) {
        case 'Verified':
          return dict.docStatus.verified;
        case 'Received':
          return dict.docStatus.received;
        case 'Expiring Soon':
          return dict.docStatus.expiringSoon;
        case 'Missing':
          return dict.docStatus.missing;
      }
    };

    const translateDocCategory = (
      category: ChecklistDocument['category']
    ): string => {
      switch (category) {
        case 'Identity':
          return dict.docCategory.identity;
        case 'Property & Registry':
          return dict.docCategory.propertyRegistry;
        case 'Tax & Fiscal':
          return dict.docCategory.taxFiscal;
        case 'Corporate':
          return dict.docCategory.corporate;
        case 'Banking':
          return dict.docCategory.banking;
      }
    };

    const translateRequiredFrom = (
      req: ChecklistDocument['requiredFrom']
    ): string =>
      req === 'Client'
        ? dict.requiredFrom.client
        : dict.requiredFrom.officeAdmin;

    const translatePartyRole = (role: Party['role']): string => {
      switch (role) {
        case 'Seller':
          return dict.partyRoles.seller;
        case 'Buyer':
          return dict.partyRoles.buyer;
        case 'Borrower':
          return dict.partyRoles.borrower;
        case 'Lender Bank':
          return dict.partyRoles.lenderBank;
        case 'Principal':
          return dict.partyRoles.principal;
        case 'Agent':
          return dict.partyRoles.agent;
        case 'Managing Partner':
          return dict.partyRoles.managingPartner;
        case 'Shareholder':
          return dict.partyRoles.shareholder;
      }
    };

    const translatePaymentMethod = (method: PaymentMethod): string => {
      switch (method) {
        case 'Virement Bancaire':
          return dict.paymentMethods.bankTransfer;
        case 'Chèque Certifié':
          return dict.paymentMethods.certifiedCheque;
        case 'Espèces':
          return dict.paymentMethods.cash;
        case 'Prélèvement':
          return dict.paymentMethods.directDebit;
        case 'Carte / En ligne':
          return dict.paymentMethods.onlineCard;
      }
    };

    const translateFinancialStatus = (
      status: FinancialEntry['status'] | OfficeOperatingEntry['status'] | 'RECORDED' | 'REVERSED'
    ): string => {
      switch (status) {
        case 'Settled':
          return dict.common.settled;
        case 'Pending':
          return dict.common.pending;
        case 'Scheduled':
          return dict.common.scheduled;
        case 'RECORDED':
          return dict.common.recorded;
        case 'Reversed':
        case 'REVERSED':
          return dict.common.reversed;
      }
    };

    const translateFinancialCategory = (
      cat: FinancialEntry['category'] | OfficeOperatingEntry['category']
    ): string => {
      switch (cat) {
        case 'Client Deposit':
          return dict.accounting.categories.clientDeposit;
        case 'Registration Duty (DGI)':
          return dict.accounting.categories.dgiDuty;
        case 'Land Registry (ANCFCC)':
          return dict.accounting.categories.ancfccFee;
        case 'TGR / Paiements Tiers':
          return dict.accounting.categories.tgrThirdParty;
        case 'Stamp & Timber':
          return dict.accounting.categories.stampTimber;
        case 'Notary Fees (Honoraires)':
          return dict.accounting.categories.notaryHonoraires;
        case 'Honoraires Notariaux':
          return dict.accounting.categories.officeHonoraires;
        case 'Loyer & Charges Étude':
          return dict.accounting.categories.officeRent;
        case 'Fournitures & Télécoms':
          return dict.accounting.categories.officeSupplies;
        case 'Salaires & CNSS':
          return dict.accounting.categories.officeSalaries;
        case 'TVA & Impôts Cabinet':
          return dict.accounting.categories.officeTaxes;
      }
    };

    return {
      locale,
      dir,
      dict,
      setLocale,
      t,
      formatMad: (amount: number) => formatMadLocale(amount, locale),
      formatNumber: (v: number) => formatNumberLocale(v, locale),
      formatDate: (input: string | Date, withTime = false) =>
        formatDateLocale(input, locale, withTime),
      translateStage,
      translateContractType,
      translateDocStatus,
      translateDocCategory,
      translateRequiredFrom,
      translatePartyRole,
      translatePaymentMethod,
      translateFinancialStatus,
      translateFinancialCategory,
    };
  }, [locale, dir, dict, setLocale, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within an I18nProvider');
  }
  return ctx;
}
