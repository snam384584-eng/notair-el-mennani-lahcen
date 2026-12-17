# Étude Notariale (المناني لحسن — انزكان) — Master Edition Backend & Setup Guide

## 1. Architecture Overview
The backend runs on Node.js + Express (`server.ts`) paired with Firebase Authentication (Google Sign-In) and Cloud Firestore (`firestore.rules` + `firebase-blueprint.json`), plus the canonical Prisma schema (`docs/schema.prisma`) and synchronized PostgreSQL DDL (`docs/schema.sql`) covering `OfficeSettings`, `User`, `Client`, `Dossier`, `DossierParty`, `DocumentTemplate`, `DossierDocument`, `InstitutionalFiling`, `DeedDraft`, `DeedVersion`, `AccountingEntry`, `Appointment`, `DossierTimeline`, `AiConversation`, `AiMessage`, and `AuditLog`.

### Core Modules
- `server.ts`: Express server hosting `/api/*` endpoints, Vite middleware in development, and the daily scheduled SLA/alerts & backup job.
- `server/authMiddleware.ts`: Verifies Firebase ID tokens (`verifyIdToken`) and signed HTTP-only session cookies (`notary_session`), enforces CSRF origin checks on cookie mutations, and applies RBAC (`NOTARY`, `CLERC`, `ACCOUNTANT`, `ADMIN`).
- `server/officeSettings.ts`: Office identity (`المناني لحسن`, `انزكان`, `0666020217`, Google Maps URL, `address`, `workingHours`, `jurisdictionNote`) and compliance SLA thresholds (`propertyCertMaxAgeDays: 30`, `dgiDeadlineDays: 30`, `ancfccSlaDays: 15`).
- `server/institutionalTracker.ts`: Tracks `ANCFCC`, `DGI_SIMPL`, `TGR`, and `JUSTICE_COMPLIANCE` filings (`CERTIFICAT_PROPRIETE`, `PLAN_CADASTRAL`, `REQUISITION_INSCRIPTION`, `FISCAL_ATTESTATION_TH_TSC`, `ENREGISTREMENT`, `TGR_QUITTANCE`, `JUSTICE_INSPECTION_CHECK`, `OTHER`) with `issuedDate`, `expectedResponseAt`, `completedAt`, and `recencyWarningDays`.
- `server/alertsEngine.ts`: Evaluates stalled dossiers, `slaDueAt` deadlines, expiring documents, unconfirmed 48h appointments, overdue institutional filings, and **aging `Certificat de propriété` (> 30 days from `issuedDate`)** warnings.
- `server/accountingEngine.ts`: Segregated accounting ledger (`CLIENT_PROVISION`, `DISBURSEMENT_ANCFCC_DGI_TGR`, `OFFICE_HONORAIRES`, `OFFICE_EXPENSE`), `EntryDirection` (`IN`/`OUT`), `PaymentMethod` (`CASH`, `CHECK`, `BANK_TRANSFER`, `CARD_OR_ONLINE`, `OTHER`), `EntryStatus` (`RECORDED`, `RECONCILED`, `REVERSED`), paired non-destructive reversals (`reversalOfEntryId`, `correctionReason`), formula-safe CSV + multi-sheet Excel SpreadsheetML (`.xls`) exports, and dossier statement payloads.
- `server/deedService.ts`: Server-side OCR extraction staging with SHA-256 `fileHash` and mandatory human confirmation, deterministic missing-information checks, and versioned `DeedDraft` / `DeedVersion` lifecycle (`DRAFT`, `PENDING_REVIEW`, `VALIDATED_BY_NOTARY`, `REJECTED`).
- `server/aiConversations.ts` & `server/geminiService.ts`: Scope-isolated `AiConversation` threads (`INTERNAL_STAFF` vs `CLIENT_PORTAL`) powered server-side by `@google/genai` (`gemini-4-hydrogen`), with citations and message feedback.
- `server/crypto.ts`, `server/fileStorage.ts`, `server/rateLimiter.ts`, `scripts/backup.ts`: AES-256-GCM encryption at rest, HMAC-SHA256 CIN blind indexing, signed file URLs, PDF/JPG/PNG magic-byte verification with path confinement, public portal rate limiting, and SHA-256 rotated backups.

## 2. Role-Based Access Control (RBAC)
| Role | Dossiers & Institutional Filings | Smart Checklist, OCR & Deeds | Segregated Accounting Ledger | Audit Logs, Settings & Backups |
| :--- | :--- | :--- | :--- | :--- |
| `NOTARY` / `ADMIN` | Full Read / Create / Update / Soft-Delete | Full Upload / Confirm OCR / Final Validation (`VALIDATED_BY_NOTARY`) | Full Read / Entry / Reversal / Reconciliation / CSV & Excel Exports | Full Read & Manage |
| `CLERC` | Read / Create / Update (No Delete) | Upload / Confirm OCR / Draft Versions (`PENDING_REVIEW`, No Final Validation) | Dossier Balance & Statement Read-Only (Ledger Writes Blocked) | Denied |
| `ACCOUNTANT` | Read-only | Read-only | Full Read / Entry / Reversal / Reconciliation / CSV & Excel Exports | Denied |

## 3. Environment & Verification
1. Set `GEMINI_API_KEY` and optional `FIELD_ENCRYPTION_KEY` in Settings -> Secrets (or `.env`); if deploying PostgreSQL with Prisma (`docs/schema.prisma`), configure `DATABASE_URL`.
2. Run `npm install` and `npm run dev` to start the Express + Vite server on port `3000`.
3. Run `npm run lint` and `npm run lint:rules` to validate TypeScript and Firestore security rules.

## 4. API Routes & Concise Usage Examples

All staff endpoints require `Authorization: Bearer <firebaseIdToken>` (or the `notary_session` HttpOnly cookie) and enforce Zod validation (`server/validationSchemas.ts`) + `AuditLog` persistence.

### Accounting API (`/api/accounting/...`)
- **`GET /api/accounting/summary` & `GET /api/accounting/entries`** (filter by `dossierId`, `category`, `direction`, `status`, `fromDate`, `toDate`):
  ```bash
  curl -H "Authorization: Bearer $TOKEN" \
    "http://localhost:3000/api/accounting/summary?dossierId=DOS-2026-0412&fromDate=2026-11-01&toDate=2026-12-31"
  ```
- **`POST /api/accounting/entries`** (`NOTARY`, `ADMIN`, `ACCOUNTANT`, or `CLERC` strictly restricted to `CLIENT_PROVISION` / `DISBURSEMENT_ANCFCC_DGI_TGR`):
  ```bash
  curl -X POST http://localhost:3000/api/accounting/entries \
    -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
    -d '{"dossierId":"DOS-2026-0412","category":"CLIENT_PROVISION","direction":"IN","amount":50000,"paymentMethod":"BANK_TRANSFER","description":"Complément provision ANCFCC"}'
  ```
- **`POST /api/accounting/entries/:id/reverse`** (`NOTARY`, `ADMIN`, `ACCOUNTANT`; creates linked `reversalOfEntryId` and marks original `REVERSED`):
  ```bash
  curl -X POST http://localhost:3000/api/accounting/entries/l-2/reverse \
    -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
    -d '{"correctionReason":"Erreur de ventilation DGI corrigée par bordereau #412"}'
  ```
- **`GET /api/accounting/export?format=csv|json&dossierId=...&fromDate=...&toDate=...`**:
  ```bash
  curl -H "Authorization: Bearer $TOKEN" \
    "http://localhost:3000/api/accounting/export?format=csv&dossierId=DOS-2026-0412"
  ```

### Smart OCR & Deed Drafting API (`/api/ocr/...` & `/api/drafts/...`)
- **`POST /api/ocr/extract`** (multipart `file` or existing `documentId`; stages `ocrExtractedJson` & `ocrConfidence` as `PENDING_REVIEW`):
  ```bash
  curl -X POST http://localhost:3000/api/ocr/extract \
    -H "Authorization: Bearer $TOKEN" \
    -F "dossierId=DOS-2026-0412" -F "file=@./certificat_propriete.pdf"
  ```
- **`POST /api/ocr/documents/:id/confirm`** (applies human-verified fields, sets `ocrVerifiedAt` & `verifiedById`):
  ```bash
  curl -X POST http://localhost:3000/api/ocr/documents/doc-123/confirm \
    -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
    -d '{"dossierId":"DOS-2026-0412","correctedFields":{"titreFoncierNumber":"TF 45892/C"},"applyToDossier":true,"markOfficial":true}'
  ```
- **`POST /api/drafts/generate`** (`FR` or `AR`, detects missing mandatory fields in `validationWarnings`, creates v1):
  ```bash
  curl -X POST http://localhost:3000/api/drafts/generate \
    -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
    -d '{"dossierId":"DOS-2026-0412","contractType":"REAL_ESTATE_SALE","language":"FR"}'
  ```
- **`POST /api/drafts/:id/versions`** & **`POST /api/drafts/:id/validate`** (`VALIDATED_BY_NOTARY` strictly restricted to `NOTARY` role):
  ```bash
  curl -X POST http://localhost:3000/api/drafts/draft-123/validate \
    -H "Authorization: Bearer $NOTARY_TOKEN" -H "Content-Type: application/json" \
    -d '{"decision":"VALIDATED_BY_NOTARY","validationNotes":"Conforme Loi 32-09"}'
  ```

### Institutional Filings & AI Assistant API (`/api/filings` & `/api/ai/chat`)
- **`GET / POST / PATCH /api/filings`** (`ANCFCC`, `DGI_SIMPL`, `TGR`, `JUSTICE_COMPLIANCE`; computes `isOlderThan30Days` dynamically on `CERTIFICAT_PROPRIETE`):
  ```bash
  curl -X POST http://localhost:3000/api/filings \
    -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
    -d '{"dossierId":"DOS-2026-0412","institution":"ANCFCC","procedureType":"CERTIFICAT_PROPRIETE","issuedDate":"2026-10-01","status":"SUBMITTED"}'
  ```
- **`POST /api/ai/chat`** (`INTERNAL_STAFF` requires staff auth & role scoping; `CLIENT_PORTAL` requires valid `clientTrackingToken` and uses strict server-side projection):
  ```bash
  curl -X POST http://localhost:3000/api/ai/chat \
    -H "Content-Type: application/json" \
    -d '{"scope":"CLIENT_PORTAL","clientTrackingToken":"TRK-8942-CASA","message":"Quel est le statut de mon dossier ?"}'
  ```

