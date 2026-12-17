import { Locale } from './types';

function getIntlLocale(locale: Locale): string {
  switch (locale) {
    case 'ar':
      return 'ar-MA';
    case 'fr':
      return 'fr-MA';
    case 'en':
      return 'en-US';
  }
}

export function formatMadLocale(amount: number, locale: Locale): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  try {
    const formattedNumber = new Intl.NumberFormat(getIntlLocale(locale), {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(safe);
    const currencyLabel = locale === 'ar' ? 'د.م.' : 'MAD';
    return `${formattedNumber} ${currencyLabel}`;
  } catch {
    return `${safe.toLocaleString('fr-MA')} MAD`;
  }
}

export function formatNumberLocale(value: number, locale: Locale): string {
  const safe = Number.isFinite(value) ? value : 0;
  try {
    return new Intl.NumberFormat(getIntlLocale(locale)).format(safe);
  } catch {
    return String(safe);
  }
}

export function formatDateLocale(
  input: string | Date,
  locale: Locale,
  withTime = false
): string {
  if (!input) return '—';
  const raw = input instanceof Date ? input : new Date(input.includes('T') ? input : input.replace(' ', 'T'));
  if (Number.isNaN(raw.getTime())) {
    return typeof input === 'string' ? input : '—';
  }
  try {
    return new Intl.DateTimeFormat(getIntlLocale(locale), {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
    }).format(raw);
  } catch {
    return typeof input === 'string' ? input : raw.toISOString().slice(0, 10);
  }
}
