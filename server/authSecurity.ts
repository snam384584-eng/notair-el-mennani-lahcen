import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { decryptField, encryptField } from './crypto.ts';

export type LocalStaffRole = 'NOTARY' | 'CLERC' | 'ACCOUNTANT' | 'ADMIN';

const BCRYPT_COST = 12;
const PASSWORD_PEPPER = process.env.PASSWORD_PEPPER?.trim() || '';

function applyPepper(password: string): string {
  if (!PASSWORD_PEPPER) return password;
  return crypto
    .createHmac('sha256', PASSWORD_PEPPER)
    .update(password, 'utf8')
    .digest('hex');
}

export function validatePasswordStrength(
  password: string,
  email?: string
): { valid: boolean; reason?: string } {
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
    return { valid: false, reason: 'Password must be between 12 and 128 characters.' };
  }
  if (!/[A-Z]/.test(password)) {
    return { valid: false, reason: 'Password must include at least one uppercase letter.' };
  }
  if (!/[a-z]/.test(password)) {
    return { valid: false, reason: 'Password must include at least one lowercase letter.' };
  }
  if (!/[0-9]/.test(password)) {
    return { valid: false, reason: 'Password must include at least one digit.' };
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return { valid: false, reason: 'Password must include at least one symbol.' };
  }
  if (email) {
    const localPart = email.split('@')[0]?.toLowerCase() || '';
    if (localPart.length >= 4 && password.toLowerCase().includes(localPart)) {
      return { valid: false, reason: 'Password cannot contain your email username.' };
    }
  }
  return { valid: true };
}

export async function hashPassword(password: string): Promise<string> {
  const salt = await bcrypt.genSalt(BCRYPT_COST);
  return bcrypt.hash(applyPepper(password), salt);
}

export async function verifyPassword(
  password: string,
  storedHash: string
): Promise<boolean> {
  if (!password || !storedHash) return false;
  return bcrypt.compare(applyPepper(password), storedHash);
}

// ---------------------------------------------------------------------------
// ACCOUNT LOCKOUT & EXPONENTIAL BACKOFF AFTER FAILED LOGIN / MFA ATTEMPTS
// ---------------------------------------------------------------------------
interface AttemptTracker {
  failures: number;
  lastFailureAt: number;
  backoffUntil: number;
  lockedUntil: number;
}

const attemptStore = new Map<string, AttemptTracker>();
const MAX_CONSECUTIVE_FAILURES = 5;
const BASE_BACKOFF_MS = 2_000;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes

function buildAttemptKeys(identifier: string, clientIp: string): string[] {
  const normalizedId = identifier.trim().toLowerCase() || 'unknown';
  return [`id:${normalizedId}`, `ip:${clientIp || '127.0.0.1'}`];
}

export function checkAuthLockout(
  identifier: string,
  clientIp: string
): { allowed: boolean; status?: 423 | 429; retryAfterSeconds?: number; reason?: string } {
  const now = Date.now();
  for (const key of buildAttemptKeys(identifier, clientIp)) {
    const record = attemptStore.get(key);
    if (!record) continue;

    if (record.lockedUntil > now) {
      const retryAfterSeconds = Math.max(1, Math.ceil((record.lockedUntil - now) / 1000));
      return {
        allowed: false,
        status: 423,
        retryAfterSeconds,
        reason: 'Account temporarily locked due to repeated failed authentication attempts.',
      };
    }

    if (record.backoffUntil > now) {
      const retryAfterSeconds = Math.max(1, Math.ceil((record.backoffUntil - now) / 1000));
      return {
        allowed: false,
        status: 429,
        retryAfterSeconds,
        reason: 'Too many failed attempts. Exponential backoff active.',
      };
    }
  }
  return { allowed: true };
}

export function recordAuthFailure(
  identifier: string,
  clientIp: string
): { locked: boolean; failures: number; retryAfterSeconds: number } {
  const now = Date.now();
  let maxFailures = 0;
  let maxRetry = 0;
  let locked = false;

  for (const key of buildAttemptKeys(identifier, clientIp)) {
    const existing = attemptStore.get(key) || {
      failures: 0,
      lastFailureAt: 0,
      backoffUntil: 0,
      lockedUntil: 0,
    };

    // Reset counter if last failure was > 30 minutes ago
    if (existing.lastFailureAt && now - existing.lastFailureAt > 30 * 60 * 1000) {
      existing.failures = 0;
      existing.backoffUntil = 0;
      existing.lockedUntil = 0;
    }

    existing.failures += 1;
    existing.lastFailureAt = now;

    if (existing.failures >= MAX_CONSECUTIVE_FAILURES) {
      existing.lockedUntil = now + LOCKOUT_DURATION_MS;
      locked = true;
      maxRetry = Math.max(maxRetry, Math.ceil(LOCKOUT_DURATION_MS / 1000));
    } else if (existing.failures >= 2) {
      const delayMs = Math.min(
        LOCKOUT_DURATION_MS,
        BASE_BACKOFF_MS * Math.pow(2, existing.failures - 2)
      );
      existing.backoffUntil = now + delayMs;
      maxRetry = Math.max(maxRetry, Math.ceil(delayMs / 1000));
    }

    maxFailures = Math.max(maxFailures, existing.failures);
    attemptStore.set(key, existing);
  }

  return { locked, failures: maxFailures, retryAfterSeconds: maxRetry };
}

export function resetAuthFailures(identifier: string, clientIp: string): void {
  for (const key of buildAttemptKeys(identifier, clientIp)) {
    attemptStore.delete(key);
  }
}

// ---------------------------------------------------------------------------
// OPTIONAL TOTP MFA/2FA (RFC 6238) FOR NOTARY & ADMIN ACCOUNTS
// ---------------------------------------------------------------------------
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateBase32Secret(byteLength = 20): string {
  const bytes = crypto.randomBytes(byteLength);
  let bits = 0;
  let value = 0;
  let output = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(secret: string): Buffer {
  const clean = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpCode(
  base32Secret: string,
  timestampMs = Date.now(),
  stepSeconds = 30
): string {
  const key = decodeBase32(base32Secret);
  const counter = Math.floor(timestampMs / 1000 / stepSeconds);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    (((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff)) %
    1_000_000;
  return String(code).padStart(6, '0');
}

export function verifyTotpCode(
  base32Secret: string,
  candidateCode: string,
  lastAcceptedStep?: number
): { valid: boolean; matchedStep?: number } {
  const cleanCode = candidateCode.trim().replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) {
    return { valid: false };
  }

  const now = Date.now();
  const currentStep = Math.floor(now / 1000 / 30);

  for (const delta of [-1, 0, 1]) {
    const step = currentStep + delta;
    if (typeof lastAcceptedStep === 'number' && step <= lastAcceptedStep) {
      continue; // Replay protection against reusing the same TOTP step
    }
    const expected = generateTotpCode(base32Secret, step * 30 * 1000, 30);
    if (
      crypto.timingSafeEqual(Buffer.from(cleanCode, 'utf8'), Buffer.from(expected, 'utf8'))
    ) {
      return { valid: true, matchedStep: step };
    }
  }
  return { valid: false };
}

export function buildTotpProvisioningUri(email: string, secret: string): string {
  const issuer = encodeURIComponent('Etude Notariale El Mannani Lahcen');
  const account = encodeURIComponent(email);
  return `otpauth://totp/${issuer}:${account}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
}

// ---------------------------------------------------------------------------
// LOCAL CREDENTIAL & MFA PROFILE STORE
// ---------------------------------------------------------------------------
export interface StaffCredentialProfile {
  uid: string;
  email: string;
  fullName: string;
  role: LocalStaffRole;
  isActive: boolean;
  passwordHash?: string;
  mfaEnabled: boolean;
  mfaSecretEncrypted?: string;
  mfaPendingSecretEncrypted?: string;
  mfaLastAcceptedStep?: number;
  recoveryCodeHashes: string[];
  updatedAt: string;
}

const staffCredentialStore = new Map<string, StaffCredentialProfile>();
const emailToUidIndex = new Map<string, string>();

function hashRecoveryCode(code: string): string {
  return crypto
    .createHash('sha256')
    .update(code.trim().toUpperCase(), 'utf8')
    .digest('hex');
}

export function upsertStaffSecurityProfile(input: {
  uid: string;
  email: string;
  fullName: string;
  role: LocalStaffRole;
  isActive: boolean;
}): StaffCredentialProfile {
  const normEmail = input.email.trim().toLowerCase();
  const existing = staffCredentialStore.get(input.uid);
  const profile: StaffCredentialProfile = existing
    ? {
        ...existing,
        email: normEmail,
        fullName: input.fullName,
        role: input.role,
        isActive: input.isActive,
        updatedAt: new Date().toISOString(),
      }
    : {
        uid: input.uid,
        email: normEmail,
        fullName: input.fullName,
        role: input.role,
        isActive: input.isActive,
        mfaEnabled: false,
        recoveryCodeHashes: [],
        updatedAt: new Date().toISOString(),
      };
  staffCredentialStore.set(input.uid, profile);
  emailToUidIndex.set(normEmail, input.uid);
  return profile;
}

export function getStaffProfileByUid(uid: string): StaffCredentialProfile | undefined {
  return staffCredentialStore.get(uid);
}

export function getStaffProfileByEmail(email: string): StaffCredentialProfile | undefined {
  const uid = emailToUidIndex.get(email.trim().toLowerCase());
  return uid ? staffCredentialStore.get(uid) : undefined;
}

export async function setStaffPassword(
  uid: string,
  newPassword: string
): Promise<StaffCredentialProfile> {
  const profile = staffCredentialStore.get(uid);
  if (!profile) {
    throw new Error('Staff profile not found.');
  }
  const check = validatePasswordStrength(newPassword, profile.email);
  if (!check.valid) {
    throw new Error(check.reason || 'Password does not meet security requirements.');
  }
  profile.passwordHash = await hashPassword(newPassword);
  profile.updatedAt = new Date().toISOString();
  return profile;
}

export function beginMfaEnrollment(uid: string): {
  secret: string;
  otpauthUri: string;
  recoveryCodes: string[];
} {
  const profile = staffCredentialStore.get(uid);
  if (!profile) {
    throw new Error('Staff profile not found.');
  }
  if (profile.role !== 'NOTARY' && profile.role !== 'ADMIN') {
    throw new Error('MFA enrollment is reserved for NOTARY and ADMIN accounts.');
  }
  const secret = generateBase32Secret(20);
  const recoveryCodes = Array.from({ length: 8 }, () =>
    `${crypto.randomBytes(3).toString('hex').toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`
  );
  profile.mfaPendingSecretEncrypted = encryptField(secret, `mfa:${uid}`);
  profile.recoveryCodeHashes = recoveryCodes.map(hashRecoveryCode);
  profile.updatedAt = new Date().toISOString();

  return {
    secret,
    otpauthUri: buildTotpProvisioningUri(profile.email, secret),
    recoveryCodes,
  };
}

export function confirmMfaEnrollment(uid: string, totpCode: string): boolean {
  const profile = staffCredentialStore.get(uid);
  if (!profile || !profile.mfaPendingSecretEncrypted) {
    return false;
  }
  const secret = decryptField(profile.mfaPendingSecretEncrypted, `mfa:${uid}`);
  if (!secret) return false;

  const verification = verifyTotpCode(secret, totpCode);
  if (!verification.valid) return false;

  profile.mfaSecretEncrypted = profile.mfaPendingSecretEncrypted;
  profile.mfaPendingSecretEncrypted = undefined;
  profile.mfaEnabled = true;
  profile.mfaLastAcceptedStep = verification.matchedStep;
  profile.updatedAt = new Date().toISOString();
  return true;
}

export function verifyStaffMfaChallenge(uid: string, code: string): boolean {
  const profile = staffCredentialStore.get(uid);
  if (!profile || !profile.mfaEnabled || !profile.mfaSecretEncrypted) {
    return false;
  }

  const secret = decryptField(profile.mfaSecretEncrypted, `mfa:${uid}`);
  if (secret) {
    const res = verifyTotpCode(secret, code, profile.mfaLastAcceptedStep);
    if (res.valid) {
      profile.mfaLastAcceptedStep = res.matchedStep;
      return true;
    }
  }

  // Fallback: single-use recovery code
  const candidateHash = hashRecoveryCode(code);
  const idx = profile.recoveryCodeHashes.findIndex((h) =>
    crypto.timingSafeEqual(Buffer.from(h, 'utf8'), Buffer.from(candidateHash, 'utf8'))
  );
  if (idx >= 0) {
    profile.recoveryCodeHashes.splice(idx, 1);
    return true;
  }

  return false;
}

export function disableStaffMfa(uid: string, code: string): boolean {
  const profile = staffCredentialStore.get(uid);
  if (!profile || !profile.mfaEnabled) return false;
  if (!verifyStaffMfaChallenge(uid, code)) return false;

  profile.mfaEnabled = false;
  profile.mfaSecretEncrypted = undefined;
  profile.mfaPendingSecretEncrypted = undefined;
  profile.mfaLastAcceptedStep = undefined;
  profile.recoveryCodeHashes = [];
  profile.updatedAt = new Date().toISOString();
  return true;
}
