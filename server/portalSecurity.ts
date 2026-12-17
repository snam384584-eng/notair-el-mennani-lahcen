import crypto from 'crypto';
import { generateHighEntropyToken } from './crypto.ts';
import type { OfficeProfile } from './officeSettings.ts';

export interface PortalProjection {
  dossierId: string;
  referenceCode: string;
  title: string;
  contractType: string;
  status: string;
  titreFoncierNumber?: string;
  conservationFonciere?: string;
  clientTrackingToken: string;
  expiresAt?: string;
  revoked?: boolean;
  revokedAt?: string;
  isSeedDemo?: boolean;
  timeline: Array<{
    id: string;
    actionTitle: string;
    description: string;
    createdAt: string;
  }>;
  pendingDocuments: Array<{
    id: string;
    documentName: string;
    status: string;
    fileName?: string;
  }>;
  receivedDocuments: Array<{
    id: string;
    documentName: string;
    status: string;
  }>;
  nextAppointment?: {
    title: string;
    scheduledAt: string;
    room: string;
    confirmedByClient: boolean;
  };
}

export function generatePortalTrackingToken(): string {
  // 24 bytes => 192 bits of cryptographic entropy, URL-safe
  return generateHighEntropyToken(24, 'TRK-');
}

export function defaultPortalExpiryIso(days = 90): string {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

/**
 * Strict field allow-list projection for client portal data:
 * removes internal staff notes, CIN/RC numbers, accounting entries, and other clients' PII.
 */
export function sanitizePortalProjection(raw: Partial<PortalProjection>): PortalProjection | null {
  if (!raw || !raw.clientTrackingToken || !raw.dossierId) {
    return null;
  }

  const cleanToken = String(raw.clientTrackingToken).trim();
  if (cleanToken.length < 10 || cleanToken.length > 120 || !/^[a-zA-Z0-9_-]+$/.test(cleanToken)) {
    return null;
  }

  return {
    dossierId: String(raw.dossierId).trim().slice(0, 80),
    referenceCode: String(raw.referenceCode || raw.dossierId).trim().slice(0, 64),
    title: String(raw.title || '').trim().slice(0, 200),
    contractType: String(raw.contractType || '').trim().slice(0, 80),
    status: String(raw.status || 'PENDING').trim().slice(0, 60),
    titreFoncierNumber: raw.titreFoncierNumber
      ? String(raw.titreFoncierNumber).trim().slice(0, 64)
      : undefined,
    conservationFonciere: raw.conservationFonciere
      ? String(raw.conservationFonciere).trim().slice(0, 120)
      : undefined,
    clientTrackingToken: cleanToken,
    expiresAt: raw.expiresAt ? String(raw.expiresAt).slice(0, 40) : defaultPortalExpiryIso(90),
    revoked: Boolean(raw.revoked),
    revokedAt: raw.revokedAt ? String(raw.revokedAt).slice(0, 40) : undefined,
    isSeedDemo: Boolean(raw.isSeedDemo),
    timeline: Array.isArray(raw.timeline)
      ? raw.timeline.slice(0, 50).map((t) => ({
          id: String(t.id || '').slice(0, 64),
          actionTitle: String(t.actionTitle || '').slice(0, 160),
          description: String(t.description || '').slice(0, 400),
          createdAt: String(t.createdAt || '').slice(0, 40),
        }))
      : [],
    pendingDocuments: Array.isArray(raw.pendingDocuments)
      ? raw.pendingDocuments.slice(0, 30).map((d) => ({
          id: String(d.id || '').slice(0, 64),
          documentName: String(d.documentName || '').slice(0, 200),
          status: String(d.status || 'PENDING').slice(0, 40),
          fileName: d.fileName ? String(d.fileName).slice(0, 160) : undefined,
        }))
      : [],
    receivedDocuments: Array.isArray(raw.receivedDocuments)
      ? raw.receivedDocuments.slice(0, 50).map((d) => ({
          id: String(d.id || '').slice(0, 64),
          documentName: String(d.documentName || '').slice(0, 200),
          status: String(d.status || 'UPLOADED').slice(0, 40),
        }))
      : [],
    nextAppointment: raw.nextAppointment
      ? {
          title: String(raw.nextAppointment.title || '').slice(0, 180),
          scheduledAt: String(raw.nextAppointment.scheduledAt || '').slice(0, 60),
          room: String(raw.nextAppointment.room || '').slice(0, 120),
          confirmedByClient: Boolean(raw.nextAppointment.confirmedByClient),
        }
      : undefined,
  };
}

export function toPublicOfficeHeader(office: OfficeProfile) {
  return {
    notaryName: office.notaryName,
    city: office.city,
    phone: office.phone,
    mapsUrl: office.mapsUrl,
    address: office.address,
    workingHours: office.workingHours,
  };
}

export function isPortalTokenActive(portal: PortalProjection | undefined): {
  active: boolean;
  reason?: string;
} {
  if (!portal) {
    return { active: false, reason: 'Invalid or expired client tracking token.' };
  }
  if (portal.revoked) {
    return { active: false, reason: 'This client tracking link has been revoked by the office.' };
  }
  if (portal.expiresAt && new Date(portal.expiresAt).getTime() < Date.now()) {
    return { active: false, reason: 'This client tracking link has expired.' };
  }
  return { active: true };
}

// Constant-time lookup + IP brute-force protection for invalid portal token guessing
const invalidPortalAttempts = new Map<string, { count: number; blockedUntil: number }>();

export function isPortalIpBlocked(clientIp: string): number {
  const rec = invalidPortalAttempts.get(clientIp);
  if (!rec) return 0;
  if (rec.blockedUntil > Date.now()) {
    return Math.ceil((rec.blockedUntil - Date.now()) / 1000);
  }
  return 0;
}

export function recordPortalInvalidLookup(clientIp: string): void {
  const existing = invalidPortalAttempts.get(clientIp) || { count: 0, blockedUntil: 0 };
  existing.count += 1;
  if (existing.count >= 10) {
    existing.blockedUntil = Date.now() + 10 * 60 * 1000; // 10 min block against token brute-forcing
  }
  invalidPortalAttempts.set(clientIp, existing);
}

export function clearPortalInvalidLookup(clientIp: string): void {
  invalidPortalAttempts.delete(clientIp);
}

export function findPortalByTokenConstantTime(
  registry: Map<string, PortalProjection>,
  candidateToken: string
): PortalProjection | undefined {
  const candidateBuf = Buffer.from(candidateToken, 'utf8');
  let matched: PortalProjection | undefined;

  for (const [key, value] of registry.entries()) {
    const keyBuf = Buffer.from(key, 'utf8');
    if (
      keyBuf.length === candidateBuf.length &&
      crypto.timingSafeEqual(keyBuf, candidateBuf)
    ) {
      matched = value;
    }
  }
  return matched;
}
