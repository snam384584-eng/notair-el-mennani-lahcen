import { getApps, initializeApp, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import type { NextFunction, Request, Response } from 'express';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };
import { verifySessionJwt } from './crypto.ts';
import { firestoreGet } from './firestoreRest.ts';
import { getStaffProfileByUid, upsertStaffSecurityProfile } from './authSecurity.ts';
import { isAccessTokenActive } from './sessionManager.ts';

export type StaffRole = 'NOTARY' | 'CLERC' | 'ACCOUNTANT' | 'ADMIN';

const adminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

export interface AuthenticatedStaff {
  uid: string;
  email: string;
  fullName: string;
  role: StaffRole;
  idToken?: string;
  sid?: string;
  jti?: string;
  mfaVerified?: boolean;
}

declare global {
  namespace Express {
    interface Request {
      staff?: AuthenticatedStaff;
    }
  }
}

export async function verifyFirebaseBearer(idToken: string): Promise<{
  uid: string;
  email: string;
  name: string;
  emailVerified: boolean;
}> {
  const decoded = await adminAuth.verifyIdToken(idToken);
  return {
    uid: decoded.uid,
    email: decoded.email || '',
    name: (decoded.name as string) || decoded.email || 'Staff Member',
    emailVerified: Boolean(decoded.email_verified),
  };
}

export async function resolveStaffRole(
  uid: string,
  email: string,
  idToken?: string
): Promise<{ role: StaffRole; fullName: string; isActive: boolean }> {
  if (idToken) {
    try {
      const doc = await firestoreGet(`users/${uid}`, idToken);
      if (doc) {
        const resolved = {
          role: (doc.role as StaffRole) || 'CLERC',
          fullName: (doc.fullName as string) || email,
          isActive: doc.isActive !== false,
        };
        upsertStaffSecurityProfile({
          uid,
          email,
          fullName: resolved.fullName,
          role: resolved.role,
          isActive: resolved.isActive,
        });
        return resolved;
      }
    } catch {
      // Fallback to principal email or local store below
    }
  }

  const localProfile = getStaffProfileByUid(uid);
  if (localProfile) {
    return {
      role: localProfile.role,
      fullName: localProfile.fullName,
      isActive: localProfile.isActive,
    };
  }

  if (email.toLowerCase() === 'snam384584@gmail.com') {
    const resolved = {
      role: 'NOTARY' as StaffRole,
      fullName: 'المناني لحسن / El mennani lahcen',
      isActive: true,
    };
    upsertStaffSecurityProfile({ uid, email, ...resolved });
    return resolved;
  }

  const fallback = {
    role: 'CLERC' as StaffRole,
    fullName: email,
    isActive: true,
  };
  upsertStaffSecurityProfile({ uid, email, ...fallback });
  return fallback;
}

function getAllowedOrigins(req: Request): Set<string> {
  const allowed = new Set<string>();
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host;
  if (host) {
    allowed.add(`https://${host}`);
    allowed.add(`http://${host}`);
  }
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && appUrl !== 'MY_APP_URL') {
    try {
      allowed.add(new URL(appUrl).origin);
    } catch {
      // Ignore invalid placeholder
    }
  }
  const extra = process.env.CORS_ALLOWED_ORIGINS?.split(',') || [];
  for (const item of extra) {
    const clean = item.trim();
    if (clean) allowed.add(clean);
  }
  return allowed;
}

export function requireCsrfOrigin(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    next();
    return;
  }

  const origin = req.headers.origin;
  const allowedOrigins = getAllowedOrigins(req);

  // If Origin header is present, ALWAYS validate it against the strict allow-list
  if (origin) {
    try {
      const originObj = new URL(origin);
      if (!allowedOrigins.has(originObj.origin)) {
        res.status(403).json({ error: 'Cross-origin request rejected by CSRF guard.' });
        return;
      }
    } catch {
      res.status(403).json({ error: 'Malformed Origin header rejected.' });
      return;
    }
  }

  const hasBearer = req.headers.authorization?.startsWith('Bearer ');
  if (hasBearer) {
    next();
    return;
  }

  // Public token-scoped client portal mutations are rate-limited and token-authenticated
  if (req.path.startsWith('/portal/') && !req.path.startsWith('/portal/sync')) {
    next();
    return;
  }

  const xRequestedWith = req.headers['x-requested-with'];
  if (origin && allowedOrigins.has(origin)) {
    next();
    return;
  }

  if (xRequestedWith === 'XMLHttpRequest') {
    next();
    return;
  }

  res.status(403).json({ error: 'CSRF validation failed for state-changing request.' });
}

export async function requireStaffAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    const cookieToken = req.cookies?.notary_session as string | undefined;

    if (authHeader && authHeader.startsWith('Bearer ')) {
      const idToken = authHeader.slice(7).trim();
      const verified = await verifyFirebaseBearer(idToken);
      if (!verified.emailVerified) {
        res.status(403).json({ error: 'Verified email required for staff access.' });
        return;
      }
      const profile = await resolveStaffRole(verified.uid, verified.email, idToken);
      if (!profile.isActive) {
        res.status(403).json({ error: 'Staff account is deactivated.' });
        return;
      }

      // If a session cookie is also present and MFA is enabled on this account, ensure MFA check isn't bypassed
      const localProfile = getStaffProfileByUid(verified.uid);
      if (localProfile?.mfaEnabled && cookieToken) {
        const cookieSession = verifySessionJwt(cookieToken);
        if (cookieSession && !isAccessTokenActive(cookieSession)) {
          res.status(401).json({ error: 'Session has been revoked. Please sign in again.' });
          return;
        }
      }

      req.staff = {
        uid: verified.uid,
        email: verified.email,
        fullName: profile.fullName || verified.name,
        role: profile.role,
        idToken,
        mfaVerified: !localProfile?.mfaEnabled,
      };
      next();
      return;
    }

    if (cookieToken) {
      const session = verifySessionJwt(cookieToken);
      if (!session) {
        res.status(401).json({ error: 'Invalid or expired access token.' });
        return;
      }
      if (!isAccessTokenActive(session)) {
        res.status(401).json({ error: 'Session has been revoked.' });
        return;
      }

      // Re-validate live profile state (role/active status) from server store
      const liveProfile = getStaffProfileByUid(session.uid);
      if (liveProfile) {
        if (!liveProfile.isActive) {
          res.status(403).json({ error: 'Staff account is deactivated.' });
          return;
        }
        if (liveProfile.role !== session.role) {
          res.status(401).json({ error: 'Role changed; please refresh or re-authenticate.' });
          return;
        }
        if (liveProfile.mfaEnabled && !session.mfaVerified) {
          res.status(403).json({ error: 'MFA verification required for this account.' });
          return;
        }
      }

      req.staff = {
        uid: session.uid,
        email: session.email,
        fullName: session.fullName,
        role: session.role,
        sid: session.sid,
        jti: session.jti,
        mfaVerified: session.mfaVerified,
      };
      next();
      return;
    }

    res.status(401).json({ error: 'Authentication required.' });
  } catch {
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

export function requireRoles(allowedRoles: StaffRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.staff) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(req.staff.role)) {
      res.status(403).json({
        error: `Access denied. Role '${req.staff.role}' lacks permission for this action.`,
      });
      return;
    }
    next();
  };
}
