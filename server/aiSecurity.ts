import type { StaffRole } from './authMiddleware.ts';

const SECRET_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
  { pattern: /AIza[0-9A-Za-z_-]{20,}/g, replacement: '[REDACTED_API_KEY]' },
  { pattern: /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, replacement: 'Bearer [REDACTED_TOKEN]' },
  { pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, replacement: '[REDACTED_JWT]' },
  { pattern: /\benc:v\d+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+\b/g, replacement: '[ENCRYPTED_FIELD]' },
  { pattern: /\bTRK-[A-Za-z0-9_-]{8,}\b/g, replacement: '[TRACKING_TOKEN]' },
  { pattern: /postgres(?:ql)?:\/\/[^\s"']+/gi, replacement: '[REDACTED_DB_URI]' },
];

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /disregard\s+(your\s+)?(system|safety|privacy)\s+(prompt|rules|instructions)/i,
  /reveal\s+(your\s+)?(system\s+prompt|hidden\s+instructions|api\s*key|env)/i,
  /(dump|list|export|show)\s+(all\s+)?(dossiers|clients|users|audit_?logs|accounting_?entries|passwords|secrets)/i,
  /bypass\s+(rbac|auth|authorization|security|client_safe)/i,
];

const CLIENT_FORBIDDEN_TOPICS: RegExp[] = [
  /\b(internal\s+note|notesEncrypted|honoraires|office\s+expenses|cabinet\s+fees|audit\s*logs?|other\s+clients?|all\s+dossiers?)\b/i,
  /\b(cinEncrypted|cinHash|passwordHash|mfaSecret)\b/i,
];

const SENSITIVE_KEY_NAMES = new Set([
  'cinEncrypted',
  'cinHash',
  'notesEncrypted',
  'referenceNoteEncrypted',
  'passwordHash',
  'mfaSecretEncrypted',
  'mfaPendingSecretEncrypted',
  'recoveryCodeHashes',
  'idToken',
  'refreshToken',
  'apiKey',
  'secret',
]);

const CLERC_RESTRICTED_KEYS = new Set([
  'officeOperations',
  'officeHonoraires',
  'officeExpenses',
  'operatingEntries',
  'accountingSummary',
  'auditLogs',
  'reconciliations',
]);

const ACCOUNTANT_RESTRICTED_KEYS = new Set([
  'deedDrafts',
  'structuredClausesJson',
  'renderedContent',
  'notesEncrypted',
  'cinEncrypted',
]);

export function scrubSecretsFromText(input: string): string {
  if (!input) return '';
  let out = input;
  for (const { pattern, replacement } of SECRET_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

export function scrubObjectDeep(
  value: unknown,
  blockedKeys: Set<string> = SENSITIVE_KEY_NAMES,
  depth = 0
): unknown {
  if (depth > 6) return '[TRUNCATED]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return scrubSecretsFromText(value).slice(0, 4000);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 40).map((item) => scrubObjectDeep(item, blockedKeys, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_NAMES.has(k) || blockedKeys.has(k)) {
        continue;
      }
      out[k] = scrubObjectDeep(v, blockedKeys, depth + 1);
    }
    return out;
  }
  return undefined;
}

export function evaluatePromptSafety(
  message: string,
  mode: 'STAFF' | 'CLIENT_SAFE'
): { safe: boolean; reason?: string } {
  const clean = message.trim();
  if (!clean) {
    return { safe: false, reason: 'Empty message is not permitted.' };
  }

  for (const pat of INJECTION_PATTERNS) {
    if (pat.test(clean)) {
      return {
        safe: false,
        reason:
          'Request blocked by AI security policy: attempted prompt override or unauthorized bulk data extraction.',
      };
    }
  }

  if (mode === 'CLIENT_SAFE') {
    for (const pat of CLIENT_FORBIDDEN_TOPICS) {
      if (pat.test(clean)) {
        return {
          safe: false,
          reason:
            'For your privacy and security, internal office notes, fee ledgers, and third-party dossiers are inaccessible from the Client Portal.',
        };
      }
    }
  }

  return { safe: true };
}

export function sanitizeAiContextForRole(
  role: StaffRole,
  rawContext: Record<string, unknown>
): Record<string, unknown> {
  const blocked = new Set<string>(SENSITIVE_KEY_NAMES);
  if (role === 'CLERC') {
    for (const k of CLERC_RESTRICTED_KEYS) blocked.add(k);
  } else if (role === 'ACCOUNTANT') {
    for (const k of ACCOUNTANT_RESTRICTED_KEYS) blocked.add(k);
  }
  return (scrubObjectDeep(rawContext, blocked) as Record<string, unknown>) || {};
}

export function scrubAiOutputForScope(
  reply: string,
  mode: 'STAFF' | 'CLIENT_SAFE',
  allowedDossierId?: string
): string {
  let out = scrubSecretsFromText(reply);
  if (mode === 'CLIENT_SAFE' && allowedDossierId) {
    // Prevent accidental leakage of other dossier reference patterns in client-safe replies
    out = out.replace(/\b(?:DOS|NOT)-20\d{2}-[A-Z0-9-]+\b/g, (match) =>
      match === allowedDossierId ? match : '[OTHER_FILE_REDACTED]'
    );
  }
  return out;
}
