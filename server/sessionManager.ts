import crypto from 'crypto';
import type { Request, Response } from 'express';
import { type SessionJwtPayload, signSessionJwt, type StaffRoleJwt } from './crypto.ts';

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60; // 15 minutes
export const REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

interface SessionFamilyRecord {
  sid: string;
  uid: string;
  email: string;
  fullName: string;
  role: StaffRoleJwt;
  mfaVerified: boolean;
  tokenEpoch: number;
  currentRefreshHash: string;
  previousRefreshHashes: Set<string>;
  revoked: boolean;
  expiresAtMs: number;
  createdAt: string;
  lastRotatedAt: string;
}

const sessionFamilies = new Map<string, SessionFamilyRecord>();
const revokedSessionIds = new Set<string>();
const revokedJtis = new Set<string>();
const userEpochs = new Map<string, number>();

function hashRefreshToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function getUserSessionEpoch(uid: string): number {
  return userEpochs.get(uid) || 1;
}

export function revokeAllUserSessions(uid: string): number {
  const nextEpoch = getUserSessionEpoch(uid) + 1;
  userEpochs.set(uid, nextEpoch);
  for (const family of sessionFamilies.values()) {
    if (family.uid === uid) {
      family.revoked = true;
      revokedSessionIds.add(family.sid);
    }
  }
  return nextEpoch;
}

export function revokeSessionById(sid: string, jti?: string): void {
  if (sid) {
    revokedSessionIds.add(sid);
    const family = sessionFamilies.get(sid);
    if (family) {
      family.revoked = true;
    }
  }
  if (jti) {
    revokedJtis.add(jti);
  }
}

export function isAccessTokenActive(payload: SessionJwtPayload): boolean {
  if (revokedSessionIds.has(payload.sid) || revokedJtis.has(payload.jti)) {
    return false;
  }
  const family = sessionFamilies.get(payload.sid);
  if (family && family.revoked) {
    return false;
  }
  if (payload.tokenEpoch < getUserSessionEpoch(payload.uid)) {
    return false;
  }
  return true;
}

export function issueSessionPair(input: {
  uid: string;
  email: string;
  fullName: string;
  role: StaffRoleJwt;
  mfaVerified: boolean;
}): { accessToken: string; refreshToken: string; sid: string; expiresIn: number } {
  const sid = `sid-${crypto.randomBytes(12).toString('hex')}`;
  const refreshToken = crypto.randomBytes(32).toString('base64url');
  const tokenEpoch = getUserSessionEpoch(input.uid);
  const nowIso = new Date().toISOString();

  sessionFamilies.set(sid, {
    sid,
    uid: input.uid,
    email: input.email,
    fullName: input.fullName,
    role: input.role,
    mfaVerified: input.mfaVerified,
    tokenEpoch,
    currentRefreshHash: hashRefreshToken(refreshToken),
    previousRefreshHashes: new Set(),
    revoked: false,
    expiresAtMs: Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000,
    createdAt: nowIso,
    lastRotatedAt: nowIso,
  });

  const accessToken = signSessionJwt(
    {
      sid,
      uid: input.uid,
      email: input.email,
      fullName: input.fullName,
      role: input.role,
      mfaVerified: input.mfaVerified,
      tokenEpoch,
    },
    ACCESS_TOKEN_TTL_SECONDS
  );

  return {
    accessToken,
    refreshToken,
    sid,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
  };
}

export function rotateRefreshSession(
  refreshToken: string
):
  | {
      ok: true;
      accessToken: string;
      refreshToken: string;
      sid: string;
      uid: string;
      role: StaffRoleJwt;
    }
  | {
      ok: false;
      reason: 'MISSING' | 'INVALID' | 'EXPIRED' | 'REUSE_DETECTED' | 'REVOKED';
      uid?: string;
      sid?: string;
    } {
  if (!refreshToken || refreshToken.length < 24) {
    return { ok: false, reason: 'MISSING' };
  }

  const candidateHash = hashRefreshToken(refreshToken);

  for (const family of sessionFamilies.values()) {
    // Replay of an old rotated refresh token -> compromise detected! Revoke whole family
    if (family.previousRefreshHashes.has(candidateHash)) {
      family.revoked = true;
      revokedSessionIds.add(family.sid);
      return {
        ok: false,
        reason: 'REUSE_DETECTED',
        uid: family.uid,
        sid: family.sid,
      };
    }

    if (
      crypto.timingSafeEqual(
        Buffer.from(family.currentRefreshHash, 'utf8'),
        Buffer.from(candidateHash, 'utf8')
      )
    ) {
      if (family.revoked || revokedSessionIds.has(family.sid)) {
        return { ok: false, reason: 'REVOKED', uid: family.uid, sid: family.sid };
      }
      if (family.tokenEpoch < getUserSessionEpoch(family.uid)) {
        family.revoked = true;
        return { ok: false, reason: 'REVOKED', uid: family.uid, sid: family.sid };
      }
      if (family.expiresAtMs < Date.now()) {
        family.revoked = true;
        return { ok: false, reason: 'EXPIRED', uid: family.uid, sid: family.sid };
      }

      // Rotate token cleanly
      family.previousRefreshHashes.add(family.currentRefreshHash);
      const nextRefreshToken = crypto.randomBytes(32).toString('base64url');
      family.currentRefreshHash = hashRefreshToken(nextRefreshToken);
      family.lastRotatedAt = new Date().toISOString();

      const accessToken = signSessionJwt(
        {
          sid: family.sid,
          uid: family.uid,
          email: family.email,
          fullName: family.fullName,
          role: family.role,
          mfaVerified: family.mfaVerified,
          tokenEpoch: family.tokenEpoch,
        },
        ACCESS_TOKEN_TTL_SECONDS
      );

      return {
        ok: true,
        accessToken,
        refreshToken: nextRefreshToken,
        sid: family.sid,
        uid: family.uid,
        role: family.role,
      };
    }
  }

  return { ok: false, reason: 'INVALID' };
}

function resolveCookieAttributes(req: Request): string {
  // Enforce SameSite=Strict by default; allow cross-site preview iframe only when Sec-Fetch-Site is cross-site
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  const forceStrict = process.env.STRICT_SAME_SITE === 'true';
  const isCrossSiteIframe = !forceStrict && secFetchSite === 'cross-site';

  if (isCrossSiteIframe) {
    return 'Path=/; HttpOnly; Secure; SameSite=None; Partitioned';
  }
  return 'Path=/; HttpOnly; Secure; SameSite=Strict';
}

export function setAuthSessionCookies(
  req: Request,
  res: Response,
  accessToken: string,
  refreshToken: string
): void {
  const attrs = resolveCookieAttributes(req);
  res.setHeader('Set-Cookie', [
    `notary_session=${accessToken}; Max-Age=${ACCESS_TOKEN_TTL_SECONDS}; ${attrs}`,
    `notary_refresh=${refreshToken}; Max-Age=${REFRESH_TOKEN_TTL_SECONDS}; ${attrs}`,
  ]);
}

export function clearAuthSessionCookies(req: Request, res: Response): void {
  const attrs = resolveCookieAttributes(req);
  res.setHeader('Set-Cookie', [
    `notary_session=; Max-Age=0; ${attrs}`,
    `notary_refresh=; Max-Age=0; ${attrs}`,
  ]);
}
