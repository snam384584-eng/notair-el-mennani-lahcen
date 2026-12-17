export interface ComplianceConfig {
  dgiDeadlineDays: number;
  quitusWarningDays: number;
  ancfccSlaDays: number;
  propertyCertMaxAgeDays: number;
  requireNotaryValidation: boolean;
}

export interface OfficeProfile {
  notaryName: string;
  city: string;
  phone: string;
  mapsUrl: string;
  address?: string;
  workingHours: string;
  jurisdictionNote: string;
  defaultLanguage?: 'ar' | 'fr' | 'en';
  complianceConfig: ComplianceConfig;
}

export const DEFAULT_COMPLIANCE_CONFIG: ComplianceConfig = {
  dgiDeadlineDays: 30,
  quitusWarningDays: 14,
  ancfccSlaDays: 15,
  propertyCertMaxAgeDays: 30,
  requireNotaryValidation: true,
};

export const OFFICE_IDENTITY = {
  notaryNameAr: 'المناني لحسن',
  notaryNameLatin: 'El mennani lahcen',
  fullDisplayName: 'المناني لحسن / El mennani lahcen',
  city: 'انزكان',
  phone: '0666020217',
  mapsUrl: 'https://maps.app.goo.gl/Hn9Zd4aydtBGcYjG9',
} as const;

export const INITIAL_OFFICE_PROFILE: OfficeProfile = {
  notaryName: OFFICE_IDENTITY.fullDisplayName,
  city: OFFICE_IDENTITY.city,
  phone: OFFICE_IDENTITY.phone,
  mapsUrl: OFFICE_IDENTITY.mapsUrl,
  address: 'Centre-Ville, Inezgane, Maroc',
  workingHours: 'Lun–Ven 08:30–16:30 · Sam 09:00–12:30',
  jurisdictionNote:
    'Ressort du Tribunal de Première Instance d’Inezgane & Conservation Foncière d’Inezgane–Ait Melloul',
  complianceConfig: { ...DEFAULT_COMPLIANCE_CONFIG },
};

export function validateSafeMapsUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function sanitizeComplianceConfig(raw: unknown): ComplianceConfig {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<ComplianceConfig>;
  const clampInt = (val: unknown, fallback: number, min: number, max: number) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  };

  return {
    dgiDeadlineDays: clampInt(input.dgiDeadlineDays, 30, 5, 90),
    quitusWarningDays: clampInt(input.quitusWarningDays, 14, 3, 60),
    ancfccSlaDays: clampInt(input.ancfccSlaDays, 15, 3, 90),
    propertyCertMaxAgeDays: clampInt(input.propertyCertMaxAgeDays, 30, 7, 90),
    requireNotaryValidation:
      typeof input.requireNotaryValidation === 'boolean'
        ? input.requireNotaryValidation
        : true,
  };
}
