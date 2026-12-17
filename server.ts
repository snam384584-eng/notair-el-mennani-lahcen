import 'dotenv/config';
import cookieParser from 'cookie-parser';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import {
  createSignedFilePath,
  decryptField,
  encryptField,
  getActiveEncryptionVersion,
  hmacBlindIndex,
  maskCin,
  maskReferenceNote,
  rotateEncryptedField,
  verifySessionJwt,
  verifySignedFileSignature,
} from './server/crypto.ts';
import {
  requireCsrfOrigin,
  requireRoles,
  requireStaffAuth,
  resolveStaffRole,
  type StaffRole,
  verifyFirebaseBearer,
} from './server/authMiddleware.ts';
import {
  beginMfaEnrollment,
  checkAuthLockout,
  confirmMfaEnrollment,
  disableStaffMfa,
  getStaffProfileByEmail,
  getStaffProfileByUid,
  recordAuthFailure,
  resetAuthFailures,
  setStaffPassword,
  upsertStaffSecurityProfile,
  verifyPassword,
  verifyStaffMfaChallenge,
} from './server/authSecurity.ts';
import {
  clearAuthSessionCookies,
  isAccessTokenActive,
  issueSessionPair,
  revokeAllUserSessions,
  revokeSessionById,
  rotateRefreshSession,
  setAuthSessionCookies,
} from './server/sessionManager.ts';
import {
  authorizeDossierAccess,
  registerDossierAssignment,
  requireDossierAccess,
} from './server/dossierAccess.ts';
import {
  clearPortalInvalidLookup,
  findPortalByTokenConstantTime,
  generatePortalTrackingToken,
  isPortalIpBlocked,
  isPortalTokenActive,
  type PortalProjection,
  recordPortalInvalidLookup,
  sanitizePortalProjection,
  toPublicOfficeHeader,
} from './server/portalSecurity.ts';
import {
  securityHeadersMiddleware,
  strictCorsMiddleware,
} from './server/securityHeaders.ts';
import {
  readStoredFileDecrypted,
  saveValidatedFile,
  uploadDualOcrMiddleware,
  uploadMiddleware,
  validateMagicBytes,
} from './server/fileStorage.ts';
import {
  firestoreCommitSet,
  firestoreGet,
  firestoreList,
} from './server/firestoreRest.ts';
import { DOCUMENT_TEMPLATES, type BackendContractType } from './server/templates.ts';
import { evaluateAutomatedAlerts } from './server/alertsEngine.ts';
import {
  listEncryptedBackups,
  readAndDecryptBackup,
  runDatabaseBackup,
  verifyAndTestRestoreBackup,
} from './scripts/backup.ts';
import {
  INITIAL_OFFICE_PROFILE,
  type OfficeProfile,
  sanitizeComplianceConfig,
  validateSafeMapsUrl,
} from './server/officeSettings.ts';
import {
  extractDocumentOcr,
  extractDocumentOcrMulti,
  generateNotarialDeedDraft,
} from './server/geminiService.ts';
import { createRateLimiter } from './server/rateLimiter.ts';
import {
  calculateDossierBalance,
  createReconciliationSnapshot,
  generateAccountingCsv,
  generateAccountingExcelXml,
  generateDossierStatementData,
  type LedgerCategory,
  listAccountingLedger,
  normalizeLedgerCategory,
} from './server/accountingEngine.ts';
import {
  addDeedVersionRecord,
  confirmOcrExtraction,
  createDeedDraftRecord,
  detectMissingDossierInfo,
  listDossierDeedDrafts,
  normalizeDeedApprovalStatus,
  registerUploadedDocumentFile,
  stageOcrExtraction,
  updateDeedDraftStatus,
} from './server/deedService.ts';
import {
  listComplianceItems,
  listProcedureSteps,
  updateComplianceItem,
  updateProcedureStep,
} from './server/alertsEngine.ts';
import {
  createInstitutionalFiling,
  type FilingStatus,
  getInstitutionalSummary,
  type InstitutionalProcedureType,
  type InstitutionType,
  listInstitutionalFilings,
  updateInstitutionalFiling,
} from './server/institutionalTracker.ts';
import {
  listAiConversations,
  recordAiMessageFeedback,
} from './server/aiConversations.ts';
import { createMasterRouter } from './server/masterRoutes.ts';

let currentOfficeSettings: OfficeProfile = {
  ...INITIAL_OFFICE_PROFILE,
  complianceConfig: { ...INITIAL_OFFICE_PROFILE.complianceConfig },
};

const authLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 20,
  keyPrefix: 'auth',
});

const aiStaffLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 30,
  keyPrefix: 'ai-staff',
});

const fileLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 60,
  keyPrefix: 'files',
});

const portalLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 30,
  keyPrefix: 'portal',
});

const clientChatLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 20,
  keyPrefix: 'ai-client',
});

interface BufferedAuditEntry {
  id: string;
  userId: string;
  userEmail?: string;
  action: string;
  entityType: string;
  entityId: string;
  ipAddress: string;
  metadata?: Record<string, unknown>;
  timestamp: string;
}

const recentAuditBuffer: BufferedAuditEntry[] = [];

// Server-side synchronized public portal cache & audit buffer
// (Updated whenever staff sync dossiers or clients upload via tracking token)
const portalRegistry = new Map<string, PortalProjection>();

function seedInitialPortals() {
  const initial: PortalProjection[] = [
    {
      dossierId: 'DOS-2026-0412',
      referenceCode: 'DOS-2026-0412',
      title: 'Villa Anfa — Cession Immobilière',
      contractType: 'Real Estate Sale',
      status: 'READY_TO_SIGN',
      titreFoncierNumber: 'TF 45892/C',
      conservationFonciere: 'Casablanca — Anfa',
      clientTrackingToken: 'TRK-8942-CASA',
      timeline: [
        {
          id: 'w-1',
          actionTitle: 'File Opened & KYC Verified',
          description: 'Identity verification completed.',
          createdAt: '2026-11-18T10:20:00Z',
        },
        {
          id: 'w-2',
          actionTitle: 'Mandatory Documents Collected',
          description: 'All clearances verified by the office.',
          createdAt: '2026-12-05T16:15:00Z',
        },
        {
          id: 'w-3',
          actionTitle: 'Notarial Deed Drafted',
          description: 'Acte de vente ready for formal signature.',
          createdAt: '2026-12-10T14:30:00Z',
        },
      ],
      pendingDocuments: [],
      receivedDocuments: [
        { id: 'chk-1', documentName: 'National ID Cards (CIN) — Seller & Buyer', status: 'VERIFIED' },
        { id: 'chk-4', documentName: 'Mainlevée Hypothécaire (Attijariwafa Bank)', status: 'VERIFIED' },
      ],
      nextAppointment: {
        title: 'Lecture et Signature de l’Acte de Vente',
        scheduledAt: '2026-12-12 11:00',
        room: 'Étude Notariale المناني لحسن / El mennani lahcen — Salle A, انزكان',
        confirmedByClient: true,
      },
    },
    {
      dossierId: 'DOS-2026-0419',
      referenceCode: 'DOS-2026-0419',
      title: 'Appartement Racine — Vente & Prêt Hypothécaire',
      contractType: 'Mortgage',
      status: 'MISSING_DOCS',
      titreFoncierNumber: 'TF 71204/I',
      conservationFonciere: 'انزكان — آيت ملول',
      clientTrackingToken: 'TRK-5104-INZG',
      timeline: [
        {
          id: 'wm-1',
          actionTitle: 'File Opened & KYC Verified',
          description: 'Bank mandate and preliminary file opened.',
          createdAt: '2026-12-01T11:00:00Z',
        },
      ],
      pendingDocuments: [
        {
          id: 'chk-m2',
          documentName: 'Borrower CIN & Marital Status Certificate',
          status: 'PENDING',
        },
        {
          id: 'chk-m4',
          documentName: 'Fire & Life Insurance Delegation',
          status: 'PENDING',
        },
      ],
      receivedDocuments: [
        { id: 'chk-m1', documentName: 'Bank Loan Offer & Amortization Schedule', status: 'VERIFIED' },
      ],
      nextAppointment: {
        title: 'Signature de l’Acte de Prêt & Hypothèque',
        scheduledAt: '2026-12-15 15:30',
        room: 'Étude Notariale المناني لحسن / El mennani lahcen — Salle B, انزكان',
        confirmedByClient: false,
      },
    },
    {
      dossierId: 'DOS-2026-0398',
      referenceCode: 'DOS-2026-0398',
      title: 'Souss MedTech SARL — Constitution de Société',
      contractType: 'Company Formation',
      status: 'DRAFTING',
      clientTrackingToken: 'TRK-3321-OMPC',
      timeline: [
        {
          id: 'wc-1',
          actionTitle: 'File Opened & Name Reserved',
          description: 'OMPIC Certificat Négatif validated.',
          createdAt: '2026-11-28T14:10:00Z',
        },
        {
          id: 'wc-2',
          actionTitle: 'Capital Blocked & Lease Verified',
          description: 'Capital deposit certificate filed.',
          createdAt: '2026-12-08T12:00:00Z',
        },
      ],
      pendingDocuments: [],
      receivedDocuments: [
        { id: 'chk-c1', documentName: 'Certificat Négatif (OMPIC)', status: 'VERIFIED' },
        { id: 'chk-c2', documentName: 'CIN of Managing Partner & Shareholders', status: 'VERIFIED' },
      ],
      nextAppointment: {
        title: 'Relecture Finale & Signature des Statuts SARL',
        scheduledAt: '2026-12-12 14:30',
        room: 'Étude Notariale المناني لحسن / El mennani lahcen — Salle A, انزكان',
        confirmedByClient: true,
      },
    },
    {
      dossierId: 'DOS-2026-0375',
      referenceCode: 'DOS-2026-0375',
      title: 'Terrain Industriel Bouskoura — Cession Foncière',
      contractType: 'Real Estate Sale',
      status: 'REGISTRATION',
      titreFoncierNumber: 'TF 18940/64',
      conservationFonciere: 'Nouaceur — Bouskoura',
      clientTrackingToken: 'TRK-7719-BSKR',
      timeline: [
        {
          id: 'wb-4',
          actionTitle: 'Formal Reading & Signing',
          description: 'Signed by both corporate directors.',
          createdAt: '2026-11-24T11:30:00Z',
        },
        {
          id: 'wb-5',
          actionTitle: 'Tax & Registration (DGI)',
          description: 'Quittance DGI N° 884012 issued (560,000 MAD settled).',
          createdAt: '2026-11-29T10:15:00Z',
        },
      ],
      pendingDocuments: [],
      receivedDocuments: [
        { id: 'chk-b2', documentName: 'Certificat de Propriété (ANCFCC)', status: 'VERIFIED' },
        { id: 'chk-b4', documentName: 'Acte de Vente Signé & Enregistré DGI', status: 'VERIFIED' },
      ],
      nextAppointment: {
        title: 'Remise du Nouveau Certificat de Propriété & Expédition',
        scheduledAt: '2026-12-18 10:30',
        room: 'Étude Notariale المناني لحسن / El mennani lahcen — Accueil, انزكان',
        confirmedByClient: false,
      },
    },
    {
      dossierId: 'DOS-2026-0421',
      referenceCode: 'DOS-2026-0421',
      title: 'Procuration Spéciale — Gestion Foncière Marrakech',
      contractType: 'Power of Attorney',
      status: 'READY_TO_SIGN',
      titreFoncierNumber: 'TF 8821/M',
      conservationFonciere: 'Marrakech — Guéliz',
      clientTrackingToken: 'TRK-2094-MRK',
      timeline: [
        {
          id: 'wp-1',
          actionTitle: 'Identity Verified',
          description: 'CIN copies verified.',
          createdAt: '2026-12-09T16:00:00Z',
        },
        {
          id: 'wp-2',
          actionTitle: 'Procuration Drafted',
          description: 'Special mandate drafted with explicit boundary powers.',
          createdAt: '2026-12-11T10:30:00Z',
        },
      ],
      pendingDocuments: [],
      receivedDocuments: [
        { id: 'chk-p1', documentName: 'Principal CIN / Passport', status: 'VERIFIED' },
        { id: 'chk-p2', documentName: 'Agent (Mandataire) CIN Copy', status: 'VERIFIED' },
      ],
      nextAppointment: {
        title: 'Signature de la Procuration Spéciale',
        scheduledAt: '2026-12-12 16:30',
        room: 'Étude Notariale المناني لحسن / El mennani lahcen — Bureau Principal, انزكان',
        confirmedByClient: false,
      },
    },
    {
      dossierId: 'DOS-2026-0351',
      referenceCode: 'DOS-2026-0351',
      title: 'Duplex Souissi Rabat — Vente Définitive',
      contractType: 'Real Estate Sale',
      status: 'COMPLETED',
      titreFoncierNumber: 'TF 29104/R',
      conservationFonciere: 'Rabat — Agdal Souissi',
      clientTrackingToken: 'TRK-6640-RBT',
      timeline: [
        {
          id: 'wr-3',
          actionTitle: 'Deed Signed & Registered DGI',
          description: 'Completed.',
          createdAt: '2026-11-04T11:00:00Z',
        },
        {
          id: 'wr-4',
          actionTitle: 'ANCFCC Title Transferred & Archived',
          description: 'New title certificate delivered to Mme Benabdellah.',
          createdAt: '2026-12-08T17:00:00Z',
        },
      ],
      pendingDocuments: [],
      receivedDocuments: [
        { id: 'chk-r2', documentName: 'Certificat de Propriété Mis à Jour (ANCFCC)', status: 'VERIFIED' },
      ],
    },
  ];

  for (const p of initial) {
    portalRegistry.set(p.clientTrackingToken, p);
  }
}

seedInitialPortals();

async function recordAuditLog(
  req: Request,
  action: string,
  entityType: string,
  entityId: string,
  metadata?: Record<string, unknown>
): Promise<void> {
  const logId = `log-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  const ip =
    (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
    req.socket.remoteAddress ||
    '127.0.0.1';
  const entry: BufferedAuditEntry = {
    id: logId,
    userId: req.staff?.uid || 'anonymous-or-signed-link',
    userEmail: req.staff?.email || '',
    action,
    entityType,
    entityId: entityId.slice(0, 128),
    ipAddress: ip.slice(0, 64),
    metadata,
    timestamp: new Date().toISOString(),
  };

  recentAuditBuffer.unshift(entry);
  if (recentAuditBuffer.length > 300) {
    recentAuditBuffer.length = 300;
  }

  if (!req.staff?.idToken) return;
  try {
    await firestoreCommitSet(
      `audit_logs/${logId}`,
      {
        userId: req.staff.uid,
        userEmail: req.staff.email,
        action,
        entityType,
        entityId: entityId.slice(0, 128),
        ipAddress: ip.slice(0, 64),
        metadataJson: metadata ? JSON.stringify(metadata).slice(0, 1000) : '',
      },
      ['timestamp'],
      req.staff.idToken
    );
  } catch (err) {
    console.error('Audit log write skipped:', err instanceof Error ? err.message : err);
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(strictCorsMiddleware);
  app.use(securityHeadersMiddleware);
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));
  app.use('/api', requireCsrfOrigin);

  const getClientIp = (req: Request): string =>
    (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
    req.socket.remoteAddress ||
    '127.0.0.1';

  // -------------------------------------------------------------------------
  // 1. AUTHENTICATION, ROTATING REFRESH SESSIONS, LOCKOUT & OPTIONAL MFA
  // -------------------------------------------------------------------------
  app.post('/api/auth/session', authLimiter, async (req: Request, res: Response) => {
    const clientIp = getClientIp(req);
    try {
      const idToken =
        typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
      const totpCode =
        typeof req.body?.totpCode === 'string' ? req.body.totpCode.trim() : '';
      if (!idToken) {
        res.status(400).json({ error: 'idToken is required.' });
        return;
      }

      const verified = await verifyFirebaseBearer(idToken);
      if (!verified.emailVerified) {
        await recordAuditLog(req, 'LOGIN_REJECTED_UNVERIFIED', 'AUTH', verified.email || 'unknown');
        res.status(403).json({ error: 'Email verification is required.' });
        return;
      }

      const lockout = checkAuthLockout(verified.email, clientIp);
      if (!lockout.allowed) {
        res.setHeader('Retry-After', String(lockout.retryAfterSeconds || 60));
        res.status(lockout.status || 429).json({ error: lockout.reason });
        return;
      }

      const profile = await resolveStaffRole(
        verified.uid,
        verified.email,
        idToken
      );

      if (!profile.isActive) {
        await recordAuditLog(req, 'LOGIN_REJECTED_INACTIVE', 'AUTH', verified.uid);
        res.status(403).json({ error: 'Account is inactive.' });
        return;
      }

      // Bootstrap user document in Firestore if absent
      const existingUser = await firestoreGet(`users/${verified.uid}`, idToken).catch(() => null);
      if (!existingUser) {
        const assignedRole: StaffRole =
          verified.email.toLowerCase() === 'snam384584@gmail.com'
            ? 'NOTARY'
            : 'CLERC';
        await firestoreCommitSet(
          `users/${verified.uid}`,
          {
            uid: verified.uid,
            fullName: verified.name || profile.fullName,
            email: verified.email,
            role: assignedRole,
            isActive: true,
          },
          ['createdAt', 'updatedAt'],
          idToken
        ).catch(() => undefined);
      }

      const securityProfile = getStaffProfileByUid(verified.uid);
      let mfaVerified = !securityProfile?.mfaEnabled;

      if (securityProfile?.mfaEnabled) {
        if (!totpCode) {
          // Issue non-MFA-verified short session so user can complete /api/auth/mfa/verify
          const pending = issueSessionPair({
            uid: verified.uid,
            email: verified.email,
            fullName: profile.fullName || verified.name,
            role: profile.role,
            mfaVerified: false,
          });
          setAuthSessionCookies(req, res, pending.accessToken, pending.refreshToken);
          res.status(200).json({
            mfaRequired: true,
            user: {
              uid: verified.uid,
              email: verified.email,
              fullName: profile.fullName || verified.name,
              role: profile.role,
              mfaVerified: false,
            },
          });
          return;
        }

        if (!verifyStaffMfaChallenge(verified.uid, totpCode)) {
          const failure = recordAuthFailure(verified.email, clientIp);
          await recordAuditLog(
            req,
            failure.locked ? 'LOGIN_LOCKOUT' : 'MFA_CHALLENGE_FAILED',
            'AUTH',
            verified.uid
          );
          res.status(401).json({ error: 'Invalid MFA verification code.' });
          return;
        }
        mfaVerified = true;
      }

      resetAuthFailures(verified.email, clientIp);
      const sessionPair = issueSessionPair({
        uid: verified.uid,
        email: verified.email,
        fullName: profile.fullName || verified.name,
        role: profile.role,
        mfaVerified,
      });

      setAuthSessionCookies(req, res, sessionPair.accessToken, sessionPair.refreshToken);
      await recordAuditLog(req, 'LOGIN_SUCCESS', 'AUTH', verified.uid, {
        role: profile.role,
        mfaVerified,
      });

      res.json({
        expiresIn: sessionPair.expiresIn,
        user: {
          uid: verified.uid,
          email: verified.email,
          fullName: profile.fullName || verified.name,
          role: profile.role,
          mfaVerified,
        },
      });
    } catch (err) {
      recordAuthFailure('firebase-session', clientIp);
      await recordAuditLog(req, 'LOGIN_FAILED', 'AUTH', 'firebase-session');
      console.error('Session creation error:', err);
      res.status(401).json({ error: 'Authentication failed.' });
    }
  });

  app.post('/api/auth/login', authLimiter, async (req: Request, res: Response) => {
    const clientIp = getClientIp(req);
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const totpCode = typeof req.body?.totpCode === 'string' ? req.body.totpCode.trim() : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const lockout = checkAuthLockout(email, clientIp);
    if (!lockout.allowed) {
      res.setHeader('Retry-After', String(lockout.retryAfterSeconds || 60));
      res.status(lockout.status || 429).json({ error: lockout.reason });
      return;
    }

    const profile = getStaffProfileByEmail(email);
    const valid =
      profile &&
      profile.isActive &&
      profile.passwordHash &&
      (await verifyPassword(password, profile.passwordHash));

    if (!valid || !profile) {
      const fail = recordAuthFailure(email, clientIp);
      await recordAuditLog(
        req,
        fail.locked ? 'LOGIN_LOCKOUT' : 'LOGIN_FAILED',
        'AUTH',
        email,
        { failures: fail.failures }
      );
      if (fail.retryAfterSeconds > 0) {
        res.setHeader('Retry-After', String(fail.retryAfterSeconds));
      }
      res.status(fail.locked ? 423 : 401).json({
        error: fail.locked
          ? 'Account temporarily locked due to repeated failed login attempts.'
          : 'Invalid credentials.',
      });
      return;
    }

    if (profile.mfaEnabled) {
      if (!totpCode) {
        res.status(200).json({
          mfaRequired: true,
          message: 'Please provide your 6-digit authenticator code or recovery code.',
        });
        return;
      }
      if (!verifyStaffMfaChallenge(profile.uid, totpCode)) {
        const fail = recordAuthFailure(email, clientIp);
        await recordAuditLog(
          req,
          fail.locked ? 'LOGIN_LOCKOUT' : 'MFA_CHALLENGE_FAILED',
          'AUTH',
          profile.uid
        );
        res.status(401).json({ error: 'Invalid MFA verification code.' });
        return;
      }
    }

    resetAuthFailures(email, clientIp);
    const sessionPair = issueSessionPair({
      uid: profile.uid,
      email: profile.email,
      fullName: profile.fullName,
      role: profile.role,
      mfaVerified: true,
    });
    setAuthSessionCookies(req, res, sessionPair.accessToken, sessionPair.refreshToken);
    await recordAuditLog(req, 'LOGIN_SUCCESS', 'AUTH', profile.uid, {
      method: 'password',
      role: profile.role,
      mfaEnabled: profile.mfaEnabled,
    });

    res.json({
      expiresIn: sessionPair.expiresIn,
      user: {
        uid: profile.uid,
        email: profile.email,
        fullName: profile.fullName,
        role: profile.role,
        mfaVerified: true,
      },
    });
  });

  app.post('/api/auth/refresh', authLimiter, async (req: Request, res: Response) => {
    const refreshToken = String(req.cookies?.notary_refresh || '');
    const rotated = rotateRefreshSession(refreshToken);

    if (!rotated.ok) {
      clearAuthSessionCookies(req, res);
      if (rotated.reason === 'REUSE_DETECTED') {
        await recordAuditLog(
          req,
          'REFRESH_TOKEN_REUSE_DETECTED',
          'AUTH',
          rotated.uid || 'unknown',
          { sid: rotated.sid }
        );
      }
      res.status(401).json({ error: 'Refresh token invalid, expired, or revoked.' });
      return;
    }

    setAuthSessionCookies(req, res, rotated.accessToken, rotated.refreshToken);
    await recordAuditLog(req, 'REFRESH_SESSION', 'AUTH', rotated.uid, {
      sid: rotated.sid,
    });
    res.json({ ok: true, expiresIn: 900 });
  });

  app.post('/api/auth/logout', async (req: Request, res: Response) => {
    const cookieToken = req.cookies?.notary_session as string | undefined;
    if (cookieToken) {
      const payload = verifySessionJwt(cookieToken);
      if (payload) {
        revokeSessionById(payload.sid, payload.jti);
        await recordAuditLog(req, 'LOGOUT', 'AUTH', payload.uid, { sid: payload.sid });
      }
    }
    clearAuthSessionCookies(req, res);
    res.json({ ok: true });
  });

  app.post(
    '/api/auth/revoke-all',
    requireStaffAuth,
    async (req: Request, res: Response) => {
      const requestedUid =
        typeof req.body?.uid === 'string' &&
        (req.staff?.role === 'NOTARY' || req.staff?.role === 'ADMIN')
          ? req.body.uid.trim()
          : req.staff!.uid;
      const newEpoch = revokeAllUserSessions(requestedUid);
      if (requestedUid === req.staff!.uid) {
        clearAuthSessionCookies(req, res);
      }
      await recordAuditLog(req, 'REVOKE_ALL_SESSIONS', 'AUTH', requestedUid, {
        newEpoch,
      });
      res.json({ revoked: true, uid: requestedUid, newEpoch });
    }
  );

  app.post(
    '/api/auth/password/change',
    authLimiter,
    requireStaffAuth,
    async (req: Request, res: Response) => {
      try {
        const uid = req.staff!.uid;
        const currentPassword =
          typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
        const newPassword =
          typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

        const profile =
          getStaffProfileByUid(uid) ||
          upsertStaffSecurityProfile({
            uid,
            email: req.staff!.email,
            fullName: req.staff!.fullName,
            role: req.staff!.role,
            isActive: true,
          });

        if (profile.passwordHash) {
          const matches = await verifyPassword(currentPassword, profile.passwordHash);
          if (!matches) {
            res.status(401).json({ error: 'Current password is incorrect.' });
            return;
          }
        }

        await setStaffPassword(uid, newPassword);
        const newEpoch = revokeAllUserSessions(uid);
        clearAuthSessionCookies(req, res);
        await recordAuditLog(req, 'CHANGE_PASSWORD', 'AUTH', uid, { newEpoch });
        res.json({ updated: true, sessionsRevoked: true });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Password update failed.',
        });
      }
    }
  );

  app.post(
    '/api/auth/staff/provision',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN']),
    async (req: Request, res: Response) => {
      try {
        const uid = String(req.body?.uid || '').trim();
        const email = String(req.body?.email || '').trim().toLowerCase();
        const fullName = String(req.body?.fullName || '').trim();
        const role = String(req.body?.role || 'CLERC').trim() as StaffRole;
        const isActive = req.body?.isActive !== false;
        const initialPassword =
          typeof req.body?.password === 'string' ? req.body.password : undefined;

        if (!uid || !email || !['NOTARY', 'CLERC', 'ACCOUNTANT', 'ADMIN'].includes(role)) {
          res.status(400).json({ error: 'Valid uid, email, and RBAC role are required.' });
          return;
        }

        const prev = getStaffProfileByUid(uid);
        const roleChanged = Boolean(prev && (prev.role !== role || prev.isActive !== isActive));

        const profile = upsertStaffSecurityProfile({
          uid,
          email,
          fullName: fullName || email,
          role,
          isActive,
        });

        if (initialPassword) {
          await setStaffPassword(uid, initialPassword);
        }

        // Automatic server-side session revocation on role change, deactivation, or credential reset
        if (roleChanged || !isActive || initialPassword) {
          revokeAllUserSessions(uid);
        }

        await recordAuditLog(req, 'STAFF_PROVISION_OR_ROLE_UPDATE', 'USER', uid, {
          role,
          isActive,
          sessionsRevoked: roleChanged || !isActive || Boolean(initialPassword),
        });

        res.status(201).json({
          user: {
            uid: profile.uid,
            email: profile.email,
            fullName: profile.fullName,
            role: profile.role,
            isActive: profile.isActive,
            mfaEnabled: profile.mfaEnabled,
          },
        });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Staff provisioning failed.',
        });
      }
    }
  );

  app.post(
    '/api/auth/mfa/enroll',
    authLimiter,
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN']),
    async (req: Request, res: Response) => {
      try {
        upsertStaffSecurityProfile({
          uid: req.staff!.uid,
          email: req.staff!.email,
          fullName: req.staff!.fullName,
          role: req.staff!.role,
          isActive: true,
        });
        const enrollment = beginMfaEnrollment(req.staff!.uid);
        await recordAuditLog(req, 'MFA_ENROLL_STARTED', 'AUTH', req.staff!.uid);
        res.json(enrollment);
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'MFA enrollment failed.',
        });
      }
    }
  );

  app.post(
    '/api/auth/mfa/confirm',
    authLimiter,
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN']),
    async (req: Request, res: Response) => {
      const code = String(req.body?.code || '').trim();
      const confirmed = confirmMfaEnrollment(req.staff!.uid, code);
      if (!confirmed) {
        await recordAuditLog(req, 'MFA_CONFIRM_FAILED', 'AUTH', req.staff!.uid);
        res.status(400).json({ error: 'Invalid TOTP verification code.' });
        return;
      }

      revokeAllUserSessions(req.staff!.uid);
      const sessionPair = issueSessionPair({
        uid: req.staff!.uid,
        email: req.staff!.email,
        fullName: req.staff!.fullName,
        role: req.staff!.role,
        mfaVerified: true,
      });
      setAuthSessionCookies(req, res, sessionPair.accessToken, sessionPair.refreshToken);
      await recordAuditLog(req, 'MFA_ENABLED', 'AUTH', req.staff!.uid);
      res.json({ mfaEnabled: true, expiresIn: sessionPair.expiresIn });
    }
  );

  app.post('/api/auth/mfa/verify', authLimiter, async (req: Request, res: Response) => {
    const clientIp = getClientIp(req);
    const cookieToken = req.cookies?.notary_session as string | undefined;
    const session = cookieToken ? verifySessionJwt(cookieToken) : null;
    if (!session) {
      res.status(401).json({ error: 'Active session required for MFA verification.' });
      return;
    }

    const lockout = checkAuthLockout(session.email, clientIp);
    if (!lockout.allowed) {
      res.status(lockout.status || 429).json({ error: lockout.reason });
      return;
    }

    const code = String(req.body?.code || '').trim();
    if (!verifyStaffMfaChallenge(session.uid, code)) {
      recordAuthFailure(session.email, clientIp);
      await recordAuditLog(req, 'MFA_CHALLENGE_FAILED', 'AUTH', session.uid);
      res.status(401).json({ error: 'Invalid MFA code.' });
      return;
    }

    resetAuthFailures(session.email, clientIp);
    revokeSessionById(session.sid, session.jti);
    const upgraded = issueSessionPair({
      uid: session.uid,
      email: session.email,
      fullName: session.fullName,
      role: session.role,
      mfaVerified: true,
    });
    setAuthSessionCookies(req, res, upgraded.accessToken, upgraded.refreshToken);
    await recordAuditLog(req, 'MFA_CHALLENGE_PASSED', 'AUTH', session.uid);
    res.json({ mfaVerified: true, expiresIn: upgraded.expiresIn });
  });

  app.post(
    '/api/auth/mfa/disable',
    authLimiter,
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN']),
    async (req: Request, res: Response) => {
      const code = String(req.body?.code || '').trim();
      const ok = disableStaffMfa(req.staff!.uid, code);
      if (!ok) {
        res.status(400).json({ error: 'Valid TOTP or recovery code required to disable MFA.' });
        return;
      }
      revokeAllUserSessions(req.staff!.uid);
      clearAuthSessionCookies(req, res);
      await recordAuditLog(req, 'MFA_DISABLED', 'AUTH', req.staff!.uid);
      res.json({ mfaEnabled: false, sessionsRevoked: true });
    }
  );

  app.get('/api/auth/me', requireStaffAuth, (req: Request, res: Response) => {
    res.json({ user: req.staff });
  });

  // -------------------------------------------------------------------------
  // 2. ENCRYPTION, BLIND INDEXING & KEY ROTATION ENDPOINTS (PII Protection)
  // -------------------------------------------------------------------------
  app.post(
    '/api/crypto/encrypt-client',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'CLERC']),
    (req: Request, res: Response) => {
      const cin = typeof req.body?.cin === 'string' ? req.body.cin.trim() : '';
      if (!cin || cin.length < 3 || cin.length > 40) {
        res.status(400).json({ error: 'Valid CIN/RC string is required.' });
        return;
      }
      res.json({
        cinEncrypted: encryptField(cin.toUpperCase(), 'client-cin'),
        cinHash: hmacBlindIndex(cin),
        cinMasked: maskCin(cin),
        keyVersion: getActiveEncryptionVersion(),
      });
    }
  );

  app.post(
    '/api/crypto/decrypt-client',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'CLERC']),
    async (req: Request, res: Response) => {
      const cinEncrypted =
        typeof req.body?.cinEncrypted === 'string' ? req.body.cinEncrypted : '';
      const entityId =
        typeof req.body?.clientId === 'string' ? req.body.clientId : 'unknown';
      const plain = decryptField(cinEncrypted, 'client-cin');
      if (plain === null) {
        res.status(400).json({ error: 'Invalid or undecryptable ciphertext.' });
        return;
      }
      await recordAuditLog(req, 'DECRYPT_CIN', 'CLIENT', entityId);
      res.json({ cin: plain });
    }
  );

  app.post(
    '/api/crypto/encrypt-financial-note',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'ACCOUNTANT']),
    (req: Request, res: Response) => {
      const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
      if (!note) {
        res.json({ referenceNoteEncrypted: '', referenceNoteMasked: '' });
        return;
      }
      res.json({
        referenceNoteEncrypted: encryptField(note, 'financial-note'),
        referenceNoteMasked: maskReferenceNote(note),
        keyVersion: getActiveEncryptionVersion(),
      });
    }
  );

  app.post(
    '/api/crypto/rotate-field',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN']),
    async (req: Request, res: Response) => {
      const ciphertext =
        typeof req.body?.ciphertext === 'string' ? req.body.ciphertext.trim() : '';
      const aadContext =
        typeof req.body?.context === 'string' && req.body.context.trim()
          ? req.body.context.trim().slice(0, 60)
          : 'notary-field';
      const rotated = rotateEncryptedField(ciphertext, aadContext);
      if (!rotated) {
        res.status(400).json({ error: 'Ciphertext could not be decrypted for key rotation.' });
        return;
      }
      await recordAuditLog(req, 'ROTATE_FIELD_ENCRYPTION', 'CRYPTO', getActiveEncryptionVersion());
      res.json({
        ciphertext: rotated,
        keyVersion: getActiveEncryptionVersion(),
      });
    }
  );

  // -------------------------------------------------------------------------
  // 3. DOSSIERS CRUD & SMART CHECKLIST AUTO-GENERATION
  // -------------------------------------------------------------------------
  app.get('/api/dossiers', requireStaffAuth, async (req: Request, res: Response) => {
    try {
      const idToken = req.staff?.idToken;
      if (!idToken) {
        res.status(401).json({ error: 'Bearer token required for Firestore query.' });
        return;
      }
      const docs = await firestoreList('dossiers', idToken, 100);
      const active = docs.filter((d) => !d.deletedAt);
      await recordAuditLog(req, 'LIST_DOSSIERS', 'DOSSIER', `count:${active.length}`);
      res.json({ dossiers: active });
    } catch (err) {
      console.error('List dossiers error:', err);
      res.status(500).json({ error: 'Failed to load dossiers.' });
    }
  });

  app.post(
    '/api/dossiers',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'CLERC']),
    async (req: Request, res: Response) => {
      try {
        const idToken = req.staff?.idToken;
        if (!idToken || !req.staff) {
          res.status(401).json({ error: 'Bearer token required.' });
          return;
        }

        const title = String(req.body?.title || '').trim();
        const contractType = String(
          req.body?.contractType || 'REAL_ESTATE_SALE'
        ) as BackendContractType;
        if (title.length < 2 || title.length > 200) {
          res.status(400).json({ error: 'Valid dossier title is required.' });
          return;
        }

        const existingDossiers = await firestoreList('dossiers', idToken, 200);
        const seq = String(existingDossiers.length + 1).padStart(3, '0');
        const referenceCode = `NOT-2026-${seq}`;
        const dossierId = `${referenceCode}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        const trackingToken = generatePortalTrackingToken();

        const notesPlain =
          typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

        await firestoreCommitSet(
          `dossiers/${dossierId}`,
          {
            referenceCode,
            title,
            contractType,
            titreFoncierNumber: String(req.body?.titreFoncierNumber || ''),
            propertyLocation: String(req.body?.propertyLocation || ''),
            conservationFonciere: String(req.body?.conservationFonciere || ''),
            declaredValueMad: Number(req.body?.declaredValueMad || 0),
            status: 'MISSING_DOCS',
            assignedClercId: req.staff.uid,
            assignedClercName: req.staff.fullName,
            ownerUid: req.staff.uid,
            clientTrackingToken: trackingToken,
            notesEncrypted: notesPlain ? encryptField(notesPlain, `dossier:${dossierId}`) : '',
          },
          ['createdAt', 'updatedAt'],
          idToken
        );

        registerDossierAssignment({
          dossierId,
          ownerUid: req.staff.uid,
          assignedClercId: req.staff.uid,
        });

        // Smart Checklist Auto-Generation from templates
        const templates = DOCUMENT_TEMPLATES.filter(
          (t) => t.contractType === contractType
        );
        const generatedDocs: Array<Record<string, unknown>> = [];

        for (let i = 0; i < templates.length; i++) {
          const tpl = templates[i];
          const docId = `doc-${Date.now()}-${i + 1}`;
          const docPayload = {
            dossierId,
            documentName: tpl.documentName,
            category: tpl.category,
            requiredFrom: tpl.requiredFrom,
            isMandatory: tpl.isMandatory,
            status: 'PENDING',
            ownerUid: req.staff.uid,
          };
          await firestoreCommitSet(
            `dossiers/${dossierId}/documents/${docId}`,
            docPayload,
            ['createdAt', 'updatedAt'],
            idToken
          );
          generatedDocs.push({ id: docId, ...docPayload });
        }

        // Initial client-visible timeline entry
        const eventId = `evt-${Date.now()}`;
        await firestoreCommitSet(
          `dossiers/${dossierId}/timeline/${eventId}`,
          {
            dossierId,
            actionTitle: 'File Opened & Checklist Generated',
            description: `Notarial file ${referenceCode} opened with ${templates.length} checklist items.`,
            visibleToClient: true,
            createdBy: req.staff.uid,
          },
          ['createdAt'],
          idToken
        );

        // Update public portal projection through allow-list sanitizer
        const sanitizedPortal = sanitizePortalProjection({
          dossierId,
          referenceCode,
          title,
          contractType,
          status: 'MISSING_DOCS',
          titreFoncierNumber: String(req.body?.titreFoncierNumber || '') || undefined,
          conservationFonciere: String(req.body?.conservationFonciere || '') || undefined,
          clientTrackingToken: trackingToken,
          timeline: [
            {
              id: eventId,
              actionTitle: 'File Opened & Checklist Generated',
              description: `Notarial file ${referenceCode} opened.`,
              createdAt: new Date().toISOString(),
            },
          ],
          pendingDocuments: generatedDocs
            .filter((d) => d.requiredFrom === 'CLIENT')
            .map((d) => ({
              id: String(d.id),
              documentName: String(d.documentName),
              status: 'PENDING',
            })),
          receivedDocuments: [],
        });
        if (sanitizedPortal) {
          portalRegistry.set(trackingToken, sanitizedPortal);
        }

        await recordAuditLog(req, 'CREATE_DOSSIER', 'DOSSIER', dossierId);

        res.status(201).json({
          dossierId,
          referenceCode,
          clientTrackingToken: trackingToken,
          generatedDocuments: generatedDocs,
        });
      } catch (err) {
        console.error('Create dossier error:', err);
        res.status(500).json({ error: 'Failed to create dossier.' });
      }
    }
  );

  // Soft-delete dossier (NOTARY / ADMIN only)
  app.delete(
    '/api/dossiers/:id',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN']),
    requireDossierAccess('DELETE'),
    async (req: Request, res: Response) => {
      try {
        const idToken = req.staff?.idToken;
        if (!idToken) {
          res.status(401).json({ error: 'Bearer token required.' });
          return;
        }
        const dossierId = String(req.params.id);
        const existing = await firestoreGet(`dossiers/${dossierId}`, idToken);
        if (!existing) {
          res.status(404).json({ error: 'Dossier not found.' });
          return;
        }
        await firestoreCommitSet(
          `dossiers/${dossierId}`,
          {
            ...existing,
            status: 'ARCHIVED',
            deletedAt: new Date().toISOString(),
          },
          ['updatedAt'],
          idToken
        );
        await recordAuditLog(req, 'SOFT_DELETE_DOSSIER', 'DOSSIER', dossierId);
        res.json({ deleted: true, dossierId });
      } catch (err) {
        console.error('Soft-delete error:', err);
        res.status(500).json({ error: 'Failed to archive dossier.' });
      }
    }
  );

  // -------------------------------------------------------------------------
  // 4. INSTANT GLOBAL SEARCH (Indexed across reference, TF, name, blind CIN)
  // -------------------------------------------------------------------------
  app.get('/api/search', requireStaffAuth, async (req: Request, res: Response) => {
    try {
      const idToken = req.staff?.idToken;
      const q = String(req.query.q || '').trim();
      if (!q) {
        res.json({ dossiers: [], clients: [] });
        return;
      }
      if (!idToken) {
        res.status(401).json({ error: 'Bearer token required.' });
        return;
      }

      const lower = q.toLowerCase();
      const cinQueryHash = hmacBlindIndex(q);

      const [dossiers, clients] = await Promise.all([
        firestoreList('dossiers', idToken, 100),
        firestoreList('clients', idToken, 100),
      ]);

      const matchedDossiers = dossiers.filter((d) => {
        if (d.deletedAt) return false;
        const ref = String(d.referenceCode || '').toLowerCase();
        const title = String(d.title || '').toLowerCase();
        const tf = String(d.titreFoncierNumber || '').toLowerCase();
        return ref.includes(lower) || title.includes(lower) || tf.includes(lower);
      });

      const matchedClients = clients.filter((c) => {
        if (c.deletedAt) return false;
        const name = String(c.fullName || '').toLowerCase();
        const hash = String(c.cinHash || '');
        return name.includes(lower) || hash === cinQueryHash;
      });

      res.json({
        dossiers: matchedDossiers,
        clients: matchedClients.map((c) => ({
          id: c.id,
          fullName: c.fullName,
          cinMasked: c.cinMasked,
          clientType: c.clientType,
        })),
      });
    } catch (err) {
      console.error('Search error:', err);
      res.status(500).json({ error: 'Search failed.' });
    }
  });

  // -------------------------------------------------------------------------
  // 5. SECURE FILE UPLOAD & SIGNED URL VIEWING (PDF, JPG, PNG; <= 10MB)
  // -------------------------------------------------------------------------
  app.post(
    '/api/documents/upload',
    fileLimiter,
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'CLERC']),
    requireDossierAccess('WRITE'),
    uploadMiddleware.single('file'),
    async (req: Request, res: Response) => {
      try {
        if (!req.file) {
          res.status(400).json({ error: 'No document file provided.' });
          return;
        }
        const validation = validateMagicBytes(
          req.file.buffer,
          req.file.originalname
        );
        if (!validation.valid || !validation.ext || !validation.mime) {
          res.status(400).json({ error: validation.reason });
          return;
        }

        const dossierId = String(req.body?.dossierId || 'general').trim();
        const documentId =
          typeof req.body?.documentId === 'string' && req.body.documentId.trim()
            ? req.body.documentId.trim()
            : `doc-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
        const saved = saveValidatedFile(
          dossierId,
          req.file.buffer,
          validation.ext,
          validation.mime
        );
        registerUploadedDocumentFile(documentId, {
          relativePath: saved.relativePath,
          fileName: req.file.originalname,
          mimeType: validation.mime,
        });
        const signedUrl = createSignedFilePath(saved.relativePath, 180, {
          uid: req.staff?.uid,
          dossierId,
        });

        await recordAuditLog(req, 'UPLOAD_DOCUMENT', 'DOCUMENT', saved.relativePath, {
          documentId,
          dossierId,
          sha256: saved.sha256,
        });

        res.status(201).json({
          documentId,
          filePath: saved.relativePath,
          fileName: req.file.originalname,
          mimeType: validation.mime,
          sha256: saved.sha256,
          signedUrl,
        });
      } catch (err) {
        console.error('Upload error:', err);
        const msg = err instanceof Error ? err.message : 'Document upload failed.';
        res.status(msg.includes('rejected') || msg.includes('sanitization') ? 400 : 500).json({
          error: msg,
        });
      }
    }
  );

  app.get('/api/files/signed', fileLimiter, async (req: Request, res: Response) => {
    const file = String(req.query.file || '');
    const exp = String(req.query.exp || '');
    const sig = String(req.query.sig || '');
    const uid = String(req.query.uid || 'portal');
    const dossierId = String(req.query.dossierId || 'general');
    const nonce = String(req.query.nonce || '');

    if (
      !file ||
      !exp ||
      !sig ||
      !verifySignedFileSignature(file, exp, sig, { uid, dossierId, nonce })
    ) {
      res.status(403).json({ error: 'Invalid or expired signed document URL.' });
      return;
    }

    // Staff-scoped signed URLs require active staff session matching uid & dossier ACL
    if (uid !== 'portal') {
      const cookieToken = req.cookies?.notary_session as string | undefined;
      const authHeader = req.headers.authorization;
      let staffUid: string | undefined;
      let staffRole: StaffRole | undefined;

      if (authHeader?.startsWith('Bearer ')) {
        try {
          const verified = await verifyFirebaseBearer(authHeader.slice(7).trim());
          const resolved = await resolveStaffRole(verified.uid, verified.email);
          staffUid = verified.uid;
          staffRole = resolved.role;
        } catch {
          // Handled below
        }
      } else if (cookieToken) {
        const session = verifySessionJwt(cookieToken);
        if (session && isAccessTokenActive(session)) {
          const liveProfile = getStaffProfileByUid(session.uid);
          if (!liveProfile || (liveProfile.isActive && (!liveProfile.mfaEnabled || session.mfaVerified))) {
            staffUid = session.uid;
            staffRole = liveProfile?.role || session.role;
          }
        }
      }

      if (!staffUid || !staffRole || staffUid !== uid) {
        res.status(401).json({ error: 'Authenticated matching staff session required.' });
        return;
      }

      const authz = authorizeDossierAccess({ uid: staffUid, role: staffRole }, dossierId, 'READ');
      if (!authz.allowed) {
        res.status(403).json({ error: authz.reason || 'Document access denied.' });
        return;
      }
      req.staff = { uid: staffUid, email: '', fullName: '', role: staffRole };
    }

    const decrypted = readStoredFileDecrypted(file);
    if (!decrypted) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; sandbox");
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Content-Type', decrypted.mimeType);
    res.setHeader('Content-Disposition', 'inline');
    await recordAuditLog(req, 'VIEW_SIGNED_FILE', 'DOCUMENT', file, {
      dossierId,
      sha256: decrypted.sha256,
    });
    res.send(decrypted.buffer);
  });

  // -------------------------------------------------------------------------
  // 6. AUTOMATED ALERTS, PROCEDURES & COMPLIANCE TRACKING
  // -------------------------------------------------------------------------
  app.get('/api/alerts', requireStaffAuth, async (req: Request, res: Response) => {
    try {
      const idToken = req.staff?.idToken;
      const dossiers = idToken ? await firestoreList('dossiers', idToken, 100) : [];
      const alertInputs = dossiers.map((d) => ({
        id: d.id,
        referenceCode: String(d.referenceCode || d.id),
        title: String(d.title || ''),
        status: String(d.status || ''),
        updatedAt: String(d.updatedAt || ''),
        slaDueAt: d.slaDueAt
          ? String(d.slaDueAt)
          : d.slaDeadline
          ? String(d.slaDeadline)
          : undefined,
      }));
      const alerts = evaluateAutomatedAlerts(alertInputs, {
        institutionalFilings: listInstitutionalFilings(),
        propertyCertMaxAgeDays:
          currentOfficeSettings.complianceConfig.propertyCertMaxAgeDays,
      });
      res.json({ alerts, evaluatedAt: new Date().toISOString() });
    } catch (err) {
      console.error('Alerts evaluation error:', err);
      res.status(500).json({ error: 'Failed to evaluate alerts.' });
    }
  });

  app.get(
    '/api/institutional-filings',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'CLERC', 'ACCOUNTANT']),
    (req: Request, res: Response) => {
      const dossierId =
        typeof req.query.dossierId === 'string' && req.query.dossierId.trim()
          ? req.query.dossierId.trim()
          : undefined;
      const instRaw =
        typeof req.query.institution === 'string' ? req.query.institution.trim() : '';
      const validInstitutions: InstitutionType[] = [
        'ANCFCC',
        'DGI_SIMPL',
        'TGR',
        'JUSTICE_COMPLIANCE',
        'OTHER',
      ];
      const institution = validInstitutions.includes(instRaw as InstitutionType)
        ? (instRaw as InstitutionType)
        : undefined;

      res.json({
        filings: listInstitutionalFilings({ dossierId, institution }),
        summary: getInstitutionalSummary(),
      });
    }
  );

  app.post(
    '/api/institutional-filings',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'CLERC']),
    async (req: Request, res: Response) => {
      const dossierId = String(req.body?.dossierId || '').trim();
      const instRaw = String(req.body?.institution || '').trim();
      const procRaw = String(req.body?.procedureType || '').trim();
      const validInstitutions: InstitutionType[] = [
        'ANCFCC',
        'DGI_SIMPL',
        'TGR',
        'JUSTICE_COMPLIANCE',
        'OTHER',
      ];
      const validProcedures: InstitutionalProcedureType[] = [
        'CERTIFICAT_PROPRIETE',
        'PLAN_CADASTRAL',
        'REQUISITION_INSCRIPTION',
        'FISCAL_ATTESTATION_TH_TSC',
        'ENREGISTREMENT',
        'TGR_QUITTANCE',
        'JUSTICE_INSPECTION_CHECK',
        'OTHER',
      ];

      if (
        !dossierId ||
        !validInstitutions.includes(instRaw as InstitutionType) ||
        !validProcedures.includes(procRaw as InstitutionalProcedureType)
      ) {
        res.status(400).json({
          error: 'Valid dossierId, institution, and procedureType are required.',
        });
        return;
      }

      const validStatuses: FilingStatus[] = [
        'PENDING_PREP',
        'SUBMITTED',
        'IN_PROCESSING',
        'ACTION_REQUIRED',
        'COMPLETED',
        'REJECTED',
      ];
      const status = validStatuses.includes(req.body?.status)
        ? (req.body.status as FilingStatus)
        : 'PENDING_PREP';

      const created = createInstitutionalFiling({
        dossierId,
        dossierTitle:
          typeof req.body?.dossierTitle === 'string' ? req.body.dossierTitle : undefined,
        titreFoncierNumber:
          typeof req.body?.titreFoncierNumber === 'string'
            ? req.body.titreFoncierNumber
            : undefined,
        cadastreJurisdiction:
          typeof req.body?.cadastreJurisdiction === 'string'
            ? req.body.cadastreJurisdiction
            : undefined,
        institution: instRaw as InstitutionType,
        procedureType: procRaw as InstitutionalProcedureType,
        externalReference:
          typeof req.body?.externalReference === 'string'
            ? req.body.externalReference
            : undefined,
        officialPortalUrl:
          typeof req.body?.officialPortalUrl === 'string'
            ? req.body.officialPortalUrl
            : undefined,
        submissionDate:
          typeof req.body?.submissionDate === 'string'
            ? req.body.submissionDate
            : undefined,
        issuedDate:
          typeof req.body?.issuedDate === 'string'
            ? req.body.issuedDate
            : typeof req.body?.documentIssueDate === 'string'
            ? req.body.documentIssueDate
            : undefined,
        expectedResponseAt:
          typeof req.body?.expectedResponseAt === 'string'
            ? req.body.expectedResponseAt
            : typeof req.body?.expectedResponseDate === 'string'
            ? req.body.expectedResponseDate
            : undefined,
        completedAt:
          typeof req.body?.completedAt === 'string' ? req.body.completedAt : undefined,
        status,
        recencyWarningDays:
          typeof req.body?.recencyWarningDays === 'number'
            ? req.body.recencyWarningDays
            : undefined,
        notes: typeof req.body?.notes === 'string' ? req.body.notes : undefined,
        createdById: req.staff?.uid || 'staff',
      });

      await recordAuditLog(
        req,
        'CREATE_INSTITUTIONAL_FILING',
        'INSTITUTIONAL_FILING',
        created.id
      );
      res.status(201).json({ filing: created });
    }
  );

  app.patch(
    '/api/institutional-filings/:id',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'CLERC']),
    async (req: Request, res: Response) => {
      try {
        const filingId = String(req.params.id || '').trim();
        const validStatuses: FilingStatus[] = [
          'PENDING_PREP',
          'SUBMITTED',
          'IN_PROCESSING',
          'ACTION_REQUIRED',
          'COMPLETED',
          'REJECTED',
        ];
        const status = validStatuses.includes(req.body?.status)
          ? (req.body.status as FilingStatus)
          : undefined;

        const updated = updateInstitutionalFiling(filingId, {
          externalReference:
            typeof req.body?.externalReference === 'string'
              ? req.body.externalReference
              : undefined,
          submissionDate:
            typeof req.body?.submissionDate === 'string'
              ? req.body.submissionDate
              : undefined,
          issuedDate:
            typeof req.body?.issuedDate === 'string'
              ? req.body.issuedDate
              : typeof req.body?.documentIssueDate === 'string'
              ? req.body.documentIssueDate
              : undefined,
          expectedResponseAt:
            typeof req.body?.expectedResponseAt === 'string'
              ? req.body.expectedResponseAt
              : typeof req.body?.expectedResponseDate === 'string'
              ? req.body.expectedResponseDate
              : undefined,
          completedAt:
            typeof req.body?.completedAt === 'string' ? req.body.completedAt : undefined,
          status,
          recencyWarningDays:
            typeof req.body?.recencyWarningDays === 'number'
              ? req.body.recencyWarningDays
              : undefined,
          notes: typeof req.body?.notes === 'string' ? req.body.notes : undefined,
        });

        await recordAuditLog(
          req,
          'UPDATE_INSTITUTIONAL_FILING',
          'INSTITUTIONAL_FILING',
          updated.id
        );
        res.json({ filing: updated });
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Failed to update institutional filing.';
        res.status(404).json({ error: msg });
      }
    }
  );

  app.get(
    '/api/procedures/:dossierId',
    requireStaffAuth,
    requireDossierAccess('READ'),
    (req: Request, res: Response) => {
      const dossierId = String(req.params.dossierId || '').trim();
      res.json({ steps: listProcedureSteps(dossierId) });
    }
  );

  app.patch(
    '/api/procedures/:dossierId/steps/:stepId',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'CLERC']),
    requireDossierAccess('WRITE'),
    async (req: Request, res: Response) => {
      try {
        const dossierId = String(req.params.dossierId || '').trim();
        const stepId = String(req.params.stepId || '').trim();
        const statusRaw = req.body?.status;
        const allowedStatuses = ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'BLOCKED'];
        const updated = updateProcedureStep(dossierId, stepId, {
          status: allowedStatuses.includes(statusRaw) ? statusRaw : undefined,
          referenceNumber:
            typeof req.body?.referenceNumber === 'string'
              ? req.body.referenceNumber.trim().slice(0, 80)
              : undefined,
          dueDate:
            typeof req.body?.dueDate === 'string'
              ? req.body.dueDate.trim().slice(0, 30)
              : undefined,
          blockerReason:
            typeof req.body?.blockerReason === 'string'
              ? req.body.blockerReason.trim().slice(0, 300)
              : undefined,
          alertFlag:
            typeof req.body?.alertFlag === 'boolean' ? req.body.alertFlag : undefined,
        });
        await recordAuditLog(req, 'UPDATE_PROCEDURE_STEP', 'PROCEDURE_STEP', stepId);
        res.json({ step: updated });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to update procedure step.';
        res.status(404).json({ error: msg });
      }
    }
  );

  app.get('/api/compliance/items', requireStaffAuth, (req: Request, res: Response) => {
    const dossierId =
      typeof req.query.dossierId === 'string' ? req.query.dossierId.trim() : undefined;
    res.json({ items: listComplianceItems(dossierId) });
  });

  app.patch(
    '/api/compliance/items/:id',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'CLERC']),
    async (req: Request, res: Response) => {
      try {
        const itemId = String(req.params.id || '').trim();
        const statusRaw = req.body?.status;
        const allowed = ['COMPLIANT', 'PENDING_REVIEW', 'ACTION_REQUIRED'];
        const updated = updateComplianceItem(itemId, {
          status: allowed.includes(statusRaw) ? statusRaw : undefined,
          notes:
            typeof req.body?.notes === 'string'
              ? req.body.notes.trim().slice(0, 500)
              : undefined,
          dueDate:
            typeof req.body?.dueDate === 'string'
              ? req.body.dueDate.trim().slice(0, 30)
              : undefined,
          verifiedBy:
            statusRaw === 'COMPLIANT' ? req.staff?.fullName || req.staff?.email : undefined,
        });
        await recordAuditLog(req, 'UPDATE_COMPLIANCE_ITEM', 'COMPLIANCE_ITEM', itemId);
        res.json({ item: updated });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to update compliance item.';
        res.status(404).json({ error: msg });
      }
    }
  );

  // -------------------------------------------------------------------------
  // 7. RBAC ADMIN, SEGREGATED ACCOUNTING ENGINE, AUDIT LOGS & BACKUP
  // -------------------------------------------------------------------------
  app.get(
    '/api/accounting/ledger',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'ACCOUNTANT']),
    requireDossierAccess('ACCOUNTING_READ'),
    async (req: Request, res: Response) => {
      const scopeRaw =
        typeof req.query.category === 'string'
          ? req.query.category
          : typeof req.query.accountScope === 'string'
          ? req.query.accountScope
          : '';
      const accountScope = normalizeLedgerCategory(scopeRaw) || undefined;
      const dossierId =
        typeof req.query.dossierId === 'string' && req.query.dossierId.trim()
          ? req.query.dossierId.trim()
          : undefined;

      await recordAuditLog(req, 'VIEW_ACCOUNTING_LEDGER', 'ACCOUNTING', dossierId || 'ALL');
      res.json(listAccountingLedger({ accountScope, dossierId }));
    }
  );

  app.get(
    '/api/accounting/dossier/:id/balance',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'ACCOUNTANT', 'CLERC']),
    requireDossierAccess('ACCOUNTING_READ'),
    (req: Request, res: Response) => {
      const dossierId = String(req.params.id || '').trim();
      res.json({ balance: calculateDossierBalance(dossierId) });
    }
  );

  // Accounting entries, reversals, summaries, and filtered exports are handled by masterRoutes.ts

  app.post(
    '/api/accounting/reconciliations',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'ACCOUNTANT']),
    async (req: Request, res: Response) => {
      const periodLabel = String(req.body?.periodLabel || '').trim();
      const statementReference = String(req.body?.statementReference || '').trim();
      if (periodLabel.length < 2 || statementReference.length < 2) {
        res.status(400).json({ error: 'periodLabel and statementReference are required.' });
        return;
      }
      const rawCat = String(req.body?.category || req.body?.accountScope || 'ALL');
      const category: LedgerCategory | 'ALL' =
        rawCat === 'ALL' ? 'ALL' : normalizeLedgerCategory(rawCat) || 'ALL';
      const snapshot = createReconciliationSnapshot({
        periodLabel,
        category,
        dossierId: typeof req.body?.dossierId === 'string' ? req.body.dossierId : null,
        statementReference,
        reconciledBy: req.staff?.uid || 'staff',
      });
      await recordAuditLog(req, 'CREATE_RECONCILIATION', 'RECONCILIATION', snapshot.id);
      res.status(201).json({ reconciliation: snapshot });
    }
  );

  app.get(
    '/api/accounting/export.csv',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'ACCOUNTANT']),
    async (req: Request, res: Response) => {
      const csv = generateAccountingCsv(currentOfficeSettings);
      await recordAuditLog(req, 'EXPORT_ACCOUNTING_CSV', 'ACCOUNTING', 'journal-csv');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="Comptabilite_Etude_${new Date().toISOString().slice(0, 10)}.csv"`
      );
      res.send(csv);
    }
  );

  app.get(
    '/api/accounting/export.xlsx',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'ACCOUNTANT']),
    async (req: Request, res: Response) => {
      const workbookXml = generateAccountingExcelXml(currentOfficeSettings);
      await recordAuditLog(req, 'EXPORT_ACCOUNTING_XLSX', 'ACCOUNTING', 'journal-excel');
      res.setHeader('Content-Type', 'application/vnd.ms-excel; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="Comptabilite_Etude_${new Date().toISOString().slice(0, 10)}.xls"`
      );
      res.send(workbookXml);
    }
  );

  app.get(
    '/api/accounting/dossier/:id/statement',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'ACCOUNTANT', 'CLERC']),
    requireDossierAccess('ACCOUNTING_READ'),
    async (req: Request, res: Response) => {
      const dossierId = String(req.params.id || '').trim();
      const statement = generateDossierStatementData(dossierId, currentOfficeSettings);
      await recordAuditLog(req, 'VIEW_DOSSIER_STATEMENT', 'ACCOUNTING', dossierId);
      res.json({ statement });
    }
  );

  app.get(
    '/api/audit-logs',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN']),
    async (req: Request, res: Response) => {
      try {
        const idToken = req.staff?.idToken;
        const firestoreLogs = idToken ? await firestoreList('audit_logs', idToken, 100) : [];
        const seen = new Set(firestoreLogs.map((l) => l.id));
        const merged = [
          ...firestoreLogs,
          ...recentAuditBuffer.filter((b) => !seen.has(b.id)),
        ];
        res.json({ logs: merged.slice(0, 150) });
      } catch (err) {
        console.error('Audit log fetch error:', err);
        res.status(500).json({ error: 'Failed to fetch audit logs.' });
      }
    }
  );

  app.get(
    '/api/audit-logs/coverage',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN']),
    (_req: Request, res: Response) => {
      const actionsSeen = new Set(recentAuditBuffer.map((b) => b.action));
      const categories = {
        authentication: ['LOGIN_SUCCESS', 'LOGIN_FAILED', 'LOGIN_LOCKOUT', 'LOGOUT', 'REFRESH_SESSION', 'MFA_ENABLED'],
        documents: ['UPLOAD_DOCUMENT', 'VIEW_SIGNED_FILE', 'PORTAL_DOCUMENT_UPLOAD'],
        accountingReversals: ['CREATE_ACCOUNTING_ENTRY', 'REVERSE_ACCOUNTING_ENTRY', 'CREATE_RECONCILIATION'],
        aiPrompts: ['AI_OCR_EXTRACT', 'OCR_EXTRACT_STAGED', 'AI_DEED_DRAFT', 'GENERATE_DEED_DRAFT', 'AI_CHAT_INTERNAL_STAFF', 'AI_CHAT_CLIENT_PORTAL', 'AI_PROMPT_BLOCKED'],
        exportsAndBackups: ['EXPORT_ACCOUNTING_CSV', 'EXPORT_ACCOUNTING_XLSX', 'EXPORT_ACCOUNTING_STATEMENT', 'DATABASE_BACKUP', 'VERIFY_BACKUP_RESTORE'],
      };
      const observed = Object.fromEntries(
        Object.entries(categories).map(([cat, list]) => [
          cat,
          list.filter((act) => actionsSeen.has(act)),
        ])
      );
      res.json({
        bufferedAuditCount: recentAuditBuffer.length,
        configuredCategories: categories,
        observedActions: observed,
      });
    }
  );

  app.post(
    '/api/admin/backup',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN']),
    async (req: Request, res: Response) => {
      try {
        const idToken = req.staff?.idToken;
        if (!idToken) {
          res.status(401).json({ error: 'Bearer token required.' });
          return;
        }
        const [dossiers, clients, users] = await Promise.all([
          firestoreList('dossiers', idToken, 200),
          firestoreList('clients', idToken, 200),
          firestoreList('users', idToken, 100),
        ]);
        const accountingSnapshot = listAccountingLedger({});
        const institutionalFilings = listInstitutionalFilings();
        const portals = Array.from(portalRegistry.values());
        const result = runDatabaseBackup({
          triggeredBy: req.staff?.email,
          counts: {
            dossiers: dossiers.length,
            clients: clients.length,
            users: users.length,
            accountingEntries: accountingSnapshot.entries.length,
            institutionalFilings: institutionalFilings.length,
            portals: portals.length,
          },
          dossiers,
          clients,
          users,
          accountingEntries: accountingSnapshot.entries,
          institutionalFilings,
          portals,
          officeSettings: currentOfficeSettings,
        });
        const verification = verifyAndTestRestoreBackup(result.fileName);
        await recordAuditLog(req, 'DATABASE_BACKUP', 'SYSTEM', result.fileName, {
          encrypted: true,
          keyVersion: result.keyVersion,
          verified: verification.verified,
        });
        res.status(201).json({ backup: result, verification });
      } catch (err) {
        console.error('Backup error:', err);
        res.status(500).json({ error: 'Encrypted backup generation failed.' });
      }
    }
  );

  app.get(
    '/api/admin/backups',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN']),
    (_req: Request, res: Response) => {
      res.json({ backups: listEncryptedBackups() });
    }
  );

  app.post(
    '/api/admin/backup/verify',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN']),
    async (req: Request, res: Response) => {
      try {
        const fileName =
          typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : undefined;
        const verification = verifyAndTestRestoreBackup(fileName);
        await recordAuditLog(req, 'VERIFY_BACKUP_RESTORE', 'SYSTEM', verification.fileName, {
          verified: verification.verified,
          keyVersion: verification.keyVersion,
        });
        res.json({ verification });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Backup verification failed.',
        });
      }
    }
  );

  app.post(
    '/api/admin/backup/restore',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN']),
    async (req: Request, res: Response) => {
      try {
        const fileName =
          typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : undefined;
        const restored = readAndDecryptBackup(fileName);
        const data = restored.data as {
          officeSettings?: OfficeProfile;
          portals?: PortalProjection[];
          dossiers?: Array<Record<string, unknown> & { id?: string }>;
        };

        if (data.officeSettings && data.officeSettings.notaryName && data.officeSettings.city) {
          currentOfficeSettings = {
            ...currentOfficeSettings,
            ...data.officeSettings,
          };
        }
        if (Array.isArray(data.portals)) {
          for (const p of data.portals) {
            if (p && typeof p.clientTrackingToken === 'string') {
              portalRegistry.set(p.clientTrackingToken, p);
            }
          }
        }
        const restoredFirestoreCount = { dossiers: 0 };
        if (req.staff?.idToken && Array.isArray(data.dossiers)) {
          for (const d of data.dossiers.slice(0, 100)) {
            if (!d || typeof d.id !== 'string' || !d.id) continue;
            const { id, createdAt, updatedAt: _u, ...fields } = d;
            void _u;
            const payload = {
              ...fields,
              ...(typeof createdAt === 'string' && createdAt
                ? { createdAt: new Date(createdAt) }
                : {}),
            };
            await firestoreCommitSet(
              `dossiers/${id}`,
              payload,
              typeof createdAt === 'string' && createdAt ? ['updatedAt'] : ['createdAt', 'updatedAt'],
              req.staff.idToken
            ).catch(() => undefined);
            restoredFirestoreCount.dossiers += 1;
          }
        }

        await recordAuditLog(req, 'RESTORE_BACKUP', 'SYSTEM', restored.fileName, {
          exportedAt: restored.exportedAt,
          restoredDossiers: restoredFirestoreCount.dossiers,
        });
        res.json({
          restored: true,
          fileName: restored.fileName,
          exportedAt: restored.exportedAt,
          officeSettings: currentOfficeSettings,
          restoredCounts: restoredFirestoreCount,
        });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Backup restore failed.',
        });
      }
    }
  );

  // -------------------------------------------------------------------------
  // 7B. OFFICE PROFILE SETTINGS (Editable strictly by NOTARY / ADMIN)
  // -------------------------------------------------------------------------
  app.get('/api/office-settings', (_req: Request, res: Response) => {
    res.json({ officeSettings: currentOfficeSettings });
  });

  app.put(
    '/api/office-settings',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN']),
    async (req: Request, res: Response) => {
      try {
        const notaryName = String(req.body?.notaryName || '').trim();
        const city = String(req.body?.city || '').trim();
        const phone = String(req.body?.phone || '').trim();
        const mapsUrlRaw = String(req.body?.mapsUrl || '').trim();

        if (notaryName.length < 2 || notaryName.length > 160) {
          res.status(400).json({ error: 'Valid Notary Name is required.' });
          return;
        }
        if (city.length < 2 || city.length > 120) {
          res.status(400).json({ error: 'Valid City is required.' });
          return;
        }
        if (phone.length < 6 || phone.length > 40) {
          res.status(400).json({ error: 'Valid Phone Number is required.' });
          return;
        }
        const safeMapsUrl = validateSafeMapsUrl(mapsUrlRaw);
        if (!safeMapsUrl) {
          res.status(400).json({ error: 'Google Maps URL must use https://.' });
          return;
        }

        const address =
          typeof req.body?.address === 'string' && req.body.address.trim()
            ? req.body.address.trim().slice(0, 240)
            : currentOfficeSettings.address;
        const workingHours =
          typeof req.body?.workingHours === 'string' && req.body.workingHours.trim()
            ? req.body.workingHours.trim().slice(0, 120)
            : currentOfficeSettings.workingHours;
        const rawJurisdiction =
          typeof req.body?.jurisdictionNote === 'string'
            ? req.body.jurisdictionNote
            : typeof req.body?.jurisdictionNotes === 'string'
            ? req.body.jurisdictionNotes
            : '';
        const jurisdictionNote = rawJurisdiction.trim()
          ? rawJurisdiction.trim().slice(0, 300)
          : currentOfficeSettings.jurisdictionNote;
        const complianceConfig = req.body?.complianceConfig
          ? sanitizeComplianceConfig(req.body.complianceConfig)
          : currentOfficeSettings.complianceConfig;
        const rawLang = req.body?.defaultLanguage;
        const defaultLanguage =
          rawLang === 'ar' || rawLang === 'fr' || rawLang === 'en'
            ? rawLang
            : currentOfficeSettings.defaultLanguage;

        currentOfficeSettings = {
          notaryName,
          city,
          phone,
          mapsUrl: safeMapsUrl,
          address,
          workingHours,
          jurisdictionNote,
          ...(defaultLanguage ? { defaultLanguage } : {}),
          complianceConfig,
        };

        if (req.staff?.idToken) {
          const existingOffice = await firestoreGet('office_settings/default', req.staff.idToken).catch(
            () => null
          );
          const hasCreatedAt = typeof existingOffice?.createdAt === 'string' && existingOffice.createdAt;
          await firestoreCommitSet(
            'office_settings/default',
            {
              notaryName,
              city,
              phone,
              mapsUrl: safeMapsUrl,
              address: address || '',
              workingHours,
              jurisdictionNote,
              ...(defaultLanguage ? { defaultLanguage } : {}),
              complianceConfigJson: JSON.stringify(complianceConfig),
              updatedBy: req.staff.uid,
              ...(hasCreatedAt ? { createdAt: new Date(String(existingOffice.createdAt)) } : {}),
            },
            hasCreatedAt ? ['updatedAt'] : ['createdAt', 'updatedAt'],
            req.staff.idToken
          );
          await recordAuditLog(req, 'UPDATE_OFFICE_SETTINGS', 'OFFICE_SETTINGS', 'default');
        }

        res.json({ officeSettings: currentOfficeSettings });
      } catch (err) {
        console.error('Office settings update error:', err);
        res.status(500).json({ error: 'Failed to update office settings.' });
      }
    }
  );

  // -------------------------------------------------------------------------
  // 8. PUBLIC CLIENT PORTAL API (Rate-Limited, Token-Authenticated, Zero Leaks)
  // -------------------------------------------------------------------------
  app.post(
    '/api/portal/sync',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'CLERC']),
    requireDossierAccess('WRITE'),
    (req: Request, res: Response) => {
      const sanitized = sanitizePortalProjection(req.body as Partial<PortalProjection>);
      if (!sanitized) {
        res.status(400).json({ error: 'Valid dossierId and clientTrackingToken required.' });
        return;
      }
      const existing = portalRegistry.get(sanitized.clientTrackingToken);
      if (existing?.revoked) {
        res.status(409).json({ error: 'Cannot sync a revoked tracking token; rotate token first.' });
        return;
      }
      portalRegistry.set(sanitized.clientTrackingToken, sanitized);
      res.json({ synced: true, expiresAt: sanitized.expiresAt });
    }
  );

  app.post(
    '/api/portal/:token/rotate',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'CLERC']),
    async (req: Request, res: Response) => {
      const oldToken = String(req.params.token || '').trim();
      const existing = findPortalByTokenConstantTime(portalRegistry, oldToken);
      if (!existing) {
        res.status(404).json({ error: 'Portal tracking token not found.' });
        return;
      }
      const authz = authorizeDossierAccess(req.staff!, existing.dossierId, 'WRITE');
      if (!authz.allowed) {
        res.status(403).json({ error: authz.reason || 'Access denied.' });
        return;
      }

      const newToken = generatePortalTrackingToken();
      existing.revoked = true;
      existing.revokedAt = new Date().toISOString();
      const rotated = sanitizePortalProjection({
        ...existing,
        clientTrackingToken: newToken,
        revoked: false,
        revokedAt: undefined,
      });
      if (rotated) {
        portalRegistry.set(newToken, rotated);
      }
      await recordAuditLog(req, 'ROTATE_PORTAL_TOKEN', 'DOSSIER', existing.dossierId);
      res.json({ rotated: true, clientTrackingToken: newToken, expiresAt: rotated?.expiresAt });
    }
  );

  app.post(
    '/api/portal/:token/revoke',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN']),
    async (req: Request, res: Response) => {
      const token = String(req.params.token || '').trim();
      const existing = findPortalByTokenConstantTime(portalRegistry, token);
      if (!existing) {
        res.status(404).json({ error: 'Portal tracking token not found.' });
        return;
      }
      existing.revoked = true;
      existing.revokedAt = new Date().toISOString();
      await recordAuditLog(req, 'REVOKE_PORTAL_TOKEN', 'DOSSIER', existing.dossierId);
      res.json({ revoked: true, dossierId: existing.dossierId });
    }
  );

  app.get('/api/portal/:token', portalLimiter, async (req: Request, res: Response) => {
    const clientIp = getClientIp(req);
    const blockedSec = isPortalIpBlocked(clientIp);
    if (blockedSec > 0) {
      res.setHeader('Retry-After', String(blockedSec));
      res.status(429).json({ error: 'Too many invalid portal attempts. Please try again later.' });
      return;
    }

    const token = String(req.params.token || '').trim();
    const portal = findPortalByTokenConstantTime(portalRegistry, token);
    const active = isPortalTokenActive(portal);
    if (!portal || !active.active) {
      recordPortalInvalidLookup(clientIp);
      res.status(portal?.revoked ? 403 : 404).json({
        error: active.reason || 'Invalid or expired client tracking token.',
      });
      return;
    }

    clearPortalInvalidLookup(clientIp);
    const safePortal = sanitizePortalProjection(portal);
    await recordAuditLog(req, 'PORTAL_VIEW', 'DOSSIER', portal.dossierId);
    res.json({
      portal: safePortal,
      officeSettings: toPublicOfficeHeader(currentOfficeSettings),
    });
  });

  app.post(
    '/api/portal/:token/upload',
    portalLimiter,
    uploadMiddleware.single('file'),
    async (req: Request, res: Response) => {
      const clientIp = getClientIp(req);
      const blockedSec = isPortalIpBlocked(clientIp);
      if (blockedSec > 0) {
        res.setHeader('Retry-After', String(blockedSec));
        res.status(429).json({ error: 'Too many invalid portal attempts.' });
        return;
      }

      const token = String(req.params.token || '').trim();
      const portal = findPortalByTokenConstantTime(portalRegistry, token);
      const active = isPortalTokenActive(portal);
      if (!portal || !active.active) {
        recordPortalInvalidLookup(clientIp);
        res.status(404).json({ error: active.reason || 'Invalid tracking token.' });
        return;
      }
      clearPortalInvalidLookup(clientIp);

      if (!req.file) {
        res.status(400).json({ error: 'Document file required.' });
        return;
      }
      const validation = validateMagicBytes(
        req.file.buffer,
        req.file.originalname
      );
      if (!validation.valid || !validation.ext || !validation.mime) {
        res.status(400).json({ error: validation.reason });
        return;
      }

      try {
        const saved = saveValidatedFile(
          `portal-${portal.dossierId}`,
          req.file.buffer,
          validation.ext,
          validation.mime
        );
        const docId = String(req.body?.docId || '').trim();
        const docIndex = portal.pendingDocuments.findIndex((d) => d.id === docId);

        if (docIndex >= 0) {
          const [moved] = portal.pendingDocuments.splice(docIndex, 1);
          portal.receivedDocuments.push({
            id: moved.id,
            documentName: moved.documentName,
            status: 'UPLOADED',
          });
        }

        const signedUrl = createSignedFilePath(saved.relativePath, 180, {
          uid: 'portal',
          dossierId: portal.dossierId,
        });
        await recordAuditLog(req, 'PORTAL_DOCUMENT_UPLOAD', 'DOCUMENT', saved.relativePath, {
          dossierId: portal.dossierId,
          sha256: saved.sha256,
        });

        res.status(201).json({
          uploaded: true,
          fileName: req.file.originalname,
          sha256: saved.sha256,
          signedUrl,
          portal: sanitizePortalProjection(portal),
        });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Portal upload rejected.',
        });
      }
    }
  );

  app.post(
    '/api/portal/:token/confirm-appointment',
    portalLimiter,
    async (req: Request, res: Response) => {
      const token = String(req.params.token || '').trim();
      const portal = findPortalByTokenConstantTime(portalRegistry, token);
      const active = isPortalTokenActive(portal);
      if (!portal || !active.active || !portal.nextAppointment) {
        res.status(404).json({ error: active.reason || 'Appointment not found for token.' });
        return;
      }
      portal.nextAppointment.confirmedByClient = true;
      await recordAuditLog(req, 'PORTAL_CONFIRM_APPOINTMENT', 'DOSSIER', portal.dossierId);
      res.json({ confirmed: true, portal: sanitizePortalProjection(portal) });
    }
  );

  // -------------------------------------------------------------------------
  // 8B. SERVER-SIDE GEMINI AI ROUTES (Authenticated, Rate-Limited, Scoped)
  // -------------------------------------------------------------------------
  app.post(
    '/api/ai/ocr',
    aiStaffLimiter,
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'CLERC']),
    requireDossierAccess('WRITE'),
    uploadDualOcrMiddleware.fields([
      { name: 'file', maxCount: 1 },
      { name: 'frontFile', maxCount: 1 },
      { name: 'backFile', maxCount: 1 },
    ]),
    async (req: Request, res: Response) => {
      try {
        const filesMap = (req.files || {}) as Record<string, Express.Multer.File[]>;
        const singleFile = filesMap.file?.[0] || req.file;
        const frontFile = filesMap.frontFile?.[0];
        const backFile = filesMap.backFile?.[0];

        const candidateInputs: Array<{ file: Express.Multer.File; side: 'front' | 'back' | 'single' }> = [];
        if (frontFile) candidateInputs.push({ file: frontFile, side: 'front' });
        if (backFile) candidateInputs.push({ file: backFile, side: 'back' });
        if (!frontFile && !backFile && singleFile) {
          candidateInputs.push({ file: singleFile, side: 'single' });
        }

        if (candidateInputs.length === 0) {
          res.status(400).json({ error: 'Document image or PDF file is required.' });
          return;
        }

        const dossierId =
          typeof req.body?.dossierId === 'string' && req.body.dossierId.trim()
            ? req.body.dossierId.trim()
            : null;

        const preparedParts: Array<{
          buffer: Buffer;
          mimeType: string;
          fileName: string;
          side: 'front' | 'back' | 'single';
        }> = [];
        let primarySaved: ReturnType<typeof saveValidatedFile> | null = null;
        let primaryMime = 'image/jpeg';
        let primaryName = candidateInputs[0].file.originalname;

        for (const item of candidateInputs) {
          const validation = validateMagicBytes(
            item.file.buffer,
            item.file.originalname
          );
          if (!validation.valid || !validation.mime || !validation.ext) {
            res.status(400).json({
              error:
                validation.reason ||
                'Only verified PDF, JPG, and PNG files are supported for OCR.',
            });
            return;
          }
          const saved = saveValidatedFile(
            `ocr-${dossierId || 'staged'}`,
            item.file.buffer,
            validation.ext,
            validation.mime
          );
          const decrypted = readStoredFileDecrypted(saved.relativePath);
          const cleanBuf = decrypted ? decrypted.buffer : item.file.buffer;
          if (!primarySaved) {
            primarySaved = saved;
            primaryMime = validation.mime;
            primaryName = item.file.originalname;
          }
          preparedParts.push({
            buffer: cleanBuf,
            mimeType: validation.mime,
            fileName: item.file.originalname,
            side: item.side,
          });
        }

        const extraction =
          preparedParts.length > 1
            ? await extractDocumentOcrMulti(preparedParts)
            : await extractDocumentOcr(
                preparedParts[0].buffer,
                preparedParts[0].mimeType,
                preparedParts[0].fileName
              );

        const staged = stageOcrExtraction({
          dossierId,
          fileName:
            preparedParts.length > 1
              ? `${preparedParts[0].fileName} + ${preparedParts[1].fileName}`
              : primaryName,
          fileHash: primarySaved!.sha256,
          filePath: primarySaved!.relativePath,
          mimeType: primaryMime,
          extraction,
        });

        await recordAuditLog(
          req,
          'AI_OCR_EXTRACT',
          'DOCUMENT',
          `${staged.extractionId}:${primarySaved!.sha256.slice(0, 12)}`
        );
        res.json({
          extractionId: staged.extractionId,
          fileHash: primarySaved!.sha256,
          requiresHumanConfirmation: true,
          status: staged.status,
          extraction,
          aiDisclaimer:
            'AI-assisted extraction — requires Notary review and explicit confirmation before filing.',
        });
      } catch (err) {
        console.error('OCR extraction error:', err);
        const message =
          err instanceof Error ? err.message : 'AI OCR extraction failed.';
        res.status(502).json({ error: message });
      }
    }
  );

  app.post(
    '/api/ai/ocr/:extractionId/confirm',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'CLERC']),
    requireDossierAccess('WRITE'),
    async (req: Request, res: Response) => {
      try {
        const extractionId = String(req.params.extractionId || '').trim();
        const dossierId = String(req.body?.dossierId || '').trim();
        if (!dossierId) {
          res.status(400).json({ error: 'dossierId is required to confirm OCR extraction.' });
          return;
        }

        const correctedFields =
          typeof req.body?.correctedFields === 'object' && req.body.correctedFields
            ? Object.fromEntries(
                Object.entries(req.body.correctedFields as Record<string, unknown>).map(
                  ([k, v]) => [k, String(v ?? '')]
                )
              )
            : {};

        const markOfficial =
          Boolean(req.body?.markOfficial) &&
          (req.staff?.role === 'NOTARY' || req.staff?.role === 'ADMIN');

        const confirmed = confirmOcrExtraction({
          extractionId,
          dossierId,
          correctedFields,
          markOfficial,
          confirmedBy: req.staff?.uid || 'staff',
        });

        await recordAuditLog(
          req,
          'CONFIRM_OCR_EXTRACTION',
          'DOSSIER',
          `${dossierId}:${extractionId}`
        );
        res.json({ confirmed: true, staged: confirmed });
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Failed to confirm OCR extraction.';
        res.status(404).json({ error: msg });
      }
    }
  );

  app.post(
    '/api/ai/draft-deed',
    aiStaffLimiter,
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'CLERC']),
    async (req: Request, res: Response) => {
      try {
        const contractType = String(req.body?.contractType || '').trim();
        const languageModeRaw = String(req.body?.languageMode || 'Bilingual FR/AR');
        const languageMode =
          languageModeRaw === 'Français' || languageModeRaw === 'العربية'
            ? languageModeRaw
            : 'Bilingual FR/AR';
        const dossierContext =
          typeof req.body?.dossierContext === 'object' && req.body.dossierContext
            ? (req.body.dossierContext as Record<string, unknown>)
            : {};
        const dossierId = String(dossierContext.id || 'GENERAL').trim();
        const authz = authorizeDossierAccess(req.staff!, dossierId, 'DEED_DRAFT');
        if (!authz.allowed) {
          res.status(403).json({ error: authz.reason || 'Dossier access denied.' });
          return;
        }

        const customInstructions =
          typeof req.body?.customInstructions === 'string'
            ? req.body.customInstructions.slice(0, 1000)
            : undefined;

        if (!contractType) {
          res.status(400).json({ error: 'contractType is required.' });
          return;
        }

        const deterministicWarnings = detectMissingDossierInfo(
          contractType,
          dossierContext
        );

        const draft = await generateNotarialDeedDraft({
          contractType,
          languageMode,
          dossierContext,
          customInstructions,
          officeSettings: currentOfficeSettings,
        });

        const existingFields = new Set(
          draft.missingItems.map((m) => m.field.toLowerCase())
        );
        for (const dw of deterministicWarnings) {
          if (!existingFields.has(dw.field.toLowerCase())) {
            draft.missingItems.unshift(dw);
          }
        }

        const draftRecord = createDeedDraftRecord({
          dossierId,
          contractType,
          languageMode,
          draft,
          createdBy: req.staff!.uid,
        });

        await recordAuditLog(
          req,
          'AI_DEED_DRAFT',
          'DEED_DRAFT',
          `${dossierId}:${draftRecord.draftId}`
        );
        res.json({
          draftId: draftRecord.draftId,
          draftRecord,
          draft,
          aiDisclaimer: 'AI-Assisted Draft — Requires Notary Review & Validation.',
        });
      } catch (err) {
        console.error('Deed drafting error:', err);
        const message =
          err instanceof Error ? err.message : 'AI deed drafting failed.';
        res.status(502).json({ error: message });
      }
    }
  );

  app.get(
    '/api/dossiers/:id/deed-drafts',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'CLERC']),
    requireDossierAccess('READ'),
    (req: Request, res: Response) => {
      const dossierId = String(req.params.id || '').trim();
      res.json({ drafts: listDossierDeedDrafts(dossierId) });
    }
  );

  app.post(
    '/api/deed-drafts/:draftId/versions',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'CLERC']),
    async (req: Request, res: Response) => {
      try {
        const draftId = String(req.params.draftId || '').trim();
        const title = String(req.body?.title || '').trim();
        const preamble = String(req.body?.preamble || '');
        const clauses = Array.isArray(req.body?.clauses) ? req.body.clauses : [];
        if (!title || clauses.length === 0) {
          res.status(400).json({ error: 'title and clauses are required.' });
          return;
        }
        const updated = addDeedVersionRecord({
          draftId,
          title,
          preamble,
          clauses,
          missingItems: Array.isArray(req.body?.missingItems)
            ? req.body.missingItems
            : undefined,
          notaryReviewChecklist: Array.isArray(req.body?.notaryReviewChecklist)
            ? req.body.notaryReviewChecklist
            : undefined,
          createdBy: req.staff?.uid || 'staff',
          note: typeof req.body?.note === 'string' ? req.body.note : undefined,
        });
        await recordAuditLog(req, 'SAVE_DEED_VERSION', 'DEED_DRAFT', draftId);
        res.status(201).json({ draftRecord: updated });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to save deed version.';
        res.status(400).json({ error: msg });
      }
    }
  );

  app.post(
    '/api/deed-drafts/:draftId/status',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'CLERC']),
    async (req: Request, res: Response) => {
      try {
        const draftId = String(req.params.draftId || '').trim();
        const statusRaw = String(req.body?.approvalStatus || req.body?.status || '').trim();
        const normalizedStatus = normalizeDeedApprovalStatus(statusRaw);
        if (!normalizedStatus) {
          res.status(400).json({ error: 'Invalid deed draft approvalStatus.' });
          return;
        }
        if (
          normalizedStatus === 'VALIDATED_BY_NOTARY' &&
          req.staff?.role !== 'NOTARY' &&
          req.staff?.role !== 'ADMIN'
        ) {
          res.status(403).json({
            error: 'Only the Notary or Admin may formally validate a deed draft.',
          });
          return;
        }
        const updated = updateDeedDraftStatus({
          draftId,
          status: normalizedStatus,
          actorUid: req.staff?.uid || 'notary',
        });
        await recordAuditLog(
          req,
          'UPDATE_DEED_STATUS',
          'DEED_DRAFT',
          `${draftId}:${normalizedStatus}`
        );
        res.json({ draftRecord: updated });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to update deed status.';
        res.status(404).json({ error: msg });
      }
    }
  );

  // -------------------------------------------------------------------------
  // 8C. MASTER API ROUTER (Accounting, Smart OCR, Deed Drafts, Filings, AI Chat)
  // -------------------------------------------------------------------------
  app.use(
    '/api',
    createMasterRouter({
      recordAuditLog,
      getOfficeSettings: () => currentOfficeSettings,
      getPortalByToken: (token) => portalRegistry.get(token),
      updatePortalFromOcr: (dossierId, patch) => {
        for (const portal of portalRegistry.values()) {
          if (portal.dossierId === dossierId) {
            if (patch.titreFoncierNumber) {
              portal.titreFoncierNumber = patch.titreFoncierNumber;
            }
            if (patch.conservationFonciere) {
              portal.conservationFonciere = patch.conservationFonciere;
            }
          }
        }
      },
      clientChatLimiter,
      aiStaffLimiter,
    })
  );

  app.get('/api/ai/conversations', requireStaffAuth, (_req: Request, res: Response) => {
    res.json({ conversations: listAiConversations('INTERNAL_STAFF') });
  });

  app.post(
    '/api/ai/conversations/:id/feedback',
    clientChatLimiter,
    (req: Request, res: Response) => {
      try {
        const conversationId = String(req.params.id || '').trim();
        const rating = req.body?.rating === 'UP' || req.body?.rating === 'DOWN' ? req.body.rating : null;
        if (!rating) {
          res.status(400).json({ error: 'rating must be UP or DOWN.' });
          return;
        }
        const updated = recordAiMessageFeedback({
          conversationId,
          messageId: typeof req.body?.messageId === 'string' ? req.body.messageId : undefined,
          rating,
          note: typeof req.body?.note === 'string' ? req.body.note : undefined,
          expectedScope: req.staff ? undefined : 'CLIENT_PORTAL',
        });
        res.json({ message: updated });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to record feedback.';
        res.status(404).json({ error: msg });
      }
    }
  );

  const PORT = Number(process.env.PORT || 3000);
  const httpServer = http.createServer(app);

  // -------------------------------------------------------------------------
  // 9. VITE DEV MIDDLEWARE / PRODUCTION STATIC SERVING
  // -------------------------------------------------------------------------
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const dynamicAllowedHosts: string[] = [];
    const rawAppUrl = process.env.APP_URL?.trim();
    if (rawAppUrl && rawAppUrl !== 'MY_APP_URL') {
      try {
        dynamicAllowedHosts.push(new URL(rawAppUrl).hostname);
      } catch {
        // Ignore invalid APP_URL
      }
    }

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        port: PORT,
        ws: {
          server: httpServer,
        },
        ...(dynamicAllowedHosts.length > 0
          ? { allowedHosts: dynamicAllowedHosts }
          : {}),
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Étude Notariale server listening on port ${PORT}`);
  });

  // Daily background schedule for portal alerts evaluation & automated backups
  const DAY_MS = 24 * 60 * 60 * 1000;
  setInterval(() => {
    try {
      const inputs = Array.from(portalRegistry.values()).map((p) => ({
        id: p.dossierId,
        referenceCode: p.referenceCode,
        title: p.title,
        status: p.status,
        updatedAt: new Date().toISOString(),
      }));
      evaluateAutomatedAlerts(inputs, {
        institutionalFilings: listInstitutionalFilings(),
        propertyCertMaxAgeDays:
          currentOfficeSettings.complianceConfig.propertyCertMaxAgeDays,
      });
      runDatabaseBackup({
        source: 'daily-scheduler',
        portalCount: portalRegistry.size,
      });
    } catch (err) {
      console.error('Daily maintenance job error:', err);
    }
  }, DAY_MS);
}

startServer();
