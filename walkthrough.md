# Security Summary

**Reviewed Files**: 14
**Issues Resolved**: 4

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Unauthenticated AI Endpoints | `server.ts` | 2211 | `POST /api/ai/ocr` and `POST /api/ai/draft-deed` could be invoked without staff authentication or dossier authorization. | High | Fixed | Added dedicated `aiStaffLimiter`, `requireStaffAuth`, `requireRoles(['NOTARY', 'ADMIN', 'CLERC'])`, and `requireDossierAccess` middleware. |
| Plaintext Backup Snapshots | `scripts/backup.ts` | 33 | Scheduled and CLI database backups wrote unencrypted `.json` snapshots to disk. | High | Fixed | Replaced plaintext backup output with AES-256-GCM envelope-encrypted `.json.enc` archives (`0600`), SHA-256 sidecars, and automated restore verification (`verifyAndTestRestoreBackup`). |
| Decrypt Plaintext Passthrough | `server/crypto.ts` | 126 | `decryptField()` returned strings without an `enc:` prefix directly instead of failing closed. | Medium | Fixed | Updated `decryptField()` to fail closed (`null`) on unencrypted or malformed payloads and added multi-version key rotation (`v1` -> `v2`). |
| Firestore Office Settings Schema Gap | `firestore.rules` | 666 | `PUT /api/office-settings` wrote `address` and `jurisdictionNote` fields not permitted in `office_settings` validation rules. | Medium | Fixed | Synchronized `firebase-blueprint.json` and `firestore.rules` to allow bounded `address` and `jurisdictionNote` fields and deployed updated rules. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Password, Lockout & MFA | `server/authSecurity.ts` | Enforces strong password complexity, bcrypt cost-12 hashing with optional HMAC pepper, exponential backoff + 15-minute lockout after 5 failures, and RFC 6238 TOTP MFA with replay protection for `NOTARY` and `ADMIN`. |
| Short-Lived Sessions & Rotation | `server/sessionManager.ts` | Issues 15-minute access JWTs with 7-day rotating refresh tokens (`HttpOnly; Secure`), detects refresh token replay to revoke entire session families, and supports server-side logout/epoch revocation. |
| Least-Privilege Access & Files | `server/dossierAccess.ts`, `server/fileStorage.ts` | Enforces per-dossier role/assignment checks, strips JPEG EXIF and PNG metadata, rejects PDFs with active `/JavaScript` or launch directives, encrypts uploads at rest inside `storage/documents`, and gates downloads on scoped signed URLs. |
| AI Context & Portal Isolation | `server/aiSecurity.ts`, `server/portalSecurity.ts`, `server/securityHeaders.ts` | Blocks prompt overrides, strips secrets and role-restricted fields from AI prompts, enforces 192-bit CSPRNG portal tokens with expiry/revocation and brute-force IP blocking, and applies strict CORS/CSP/HSTS/no-store headers. |

## PoC Verification

### Unauthenticated AI OCR & Deed Drafting Access

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Sign-In and Role Verification on AI Routes |
| Impact | High |
| Affected File | `server.ts:2211` |
| Test Scenario | `POST /api/ai/ocr` sent without an `Authorization` header or active `notary_session` cookie. |

#### How It Was Fixed
Wrapped `/api/ai/ocr` and `/api/ai/draft-deed` with `aiStaffLimiter`, `requireStaffAuth`, `requireRoles(['NOTARY', 'ADMIN', 'CLERC'])`, and `requireDossierAccess`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthenticated `POST /api/ai/ocr` hits `aiStaffLimiter` | Rate limit checked |
| 2 | Request enters `requireStaffAuth` (`server/authMiddleware.ts:183`) | No Bearer token or session cookie found |
| 3 | Middleware returns HTTP `401 Authentication required.` before `uploadMiddleware` or Gemini runs | **Handled Safely** |

#### Conclusion
**Fix Verified** - Unauthenticated callers are rejected at `requireStaffAuth` before any file buffering, disk write, or AI call can execute.

### Plaintext Database Backup Exposure

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unencrypted Snapshot Storage |
| Impact | High |
| Affected File | `scripts/backup.ts:33` |
| Test Scenario | Invoke `runDatabaseBackup()` and inspect the generated artifact on disk and via `verifyAndTestRestoreBackup()`. |

#### How It Was Fixed
Updated `runDatabaseBackup()` to serialize snapshots inside an AES-256-GCM envelope (`etude-envelope-v1`) using a per-backup random 256-bit DEK wrapped by the active versioned KEK, written with `0600` permissions and a `.sha256` integrity manifest.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `runDatabaseBackup()` invokes `encryptBufferEnvelope(buf, 'etude-backup')` (`server/crypto.ts:188`) | Generates fresh DEK and AES-256-GCM ciphertext |
| 2 | Output is written to `backups/etude-backup-*.json.enc` (`0600`) with `.sha256` sidecar | Plaintext never touches disk |
| 3 | `verifyAndTestRestoreBackup()` checks SHA-256, decrypts envelope, and validates schema (`scripts/backup.ts:94`) | **Handled Safely** |

#### Conclusion
**Fix Verified** - Backups are encrypted at rest with verifiable integrity and tested by `scripts/verify-security.ts`.
