# Étude Notariale (`المناني لحسن — انزكان`) — Deployment, Security & Release Operations Runbook

- **Notary Office:** Étude Notariale — المناني لحسن (El Mannani Lahcen)
- **City / Jurisdiction:** انزكان (Inezgane, Morocco)
- **Phone:** `0666020217`
- **Google Maps:** `https://maps.app.goo.gl/Hn9Zd4aydtBGcYjG9`

---

## 1. Environment Configuration (`.env.example`)
Copy `.env.example` to `.env` locally (or configure secrets in your hosting Secrets Manager) and generate high-entropy secrets:

```bash
cp .env.example .env
openssl rand -hex 32   # Use separate outputs for JWT_SECRET, REFRESH_TOKEN_SECRET, SIGNED_URL_SECRET, FIELD_ENCRYPTION_KEY, PASSWORD_PEPPER
```

Key configuration groups in `.env.example`:
- **Database & Pool (`DATABASE_URL`, `DATABASE_POOL_*`):** PostgreSQL connection string with `?sslmode=require` in production and pool bounds (`MIN=2`, `MAX=10`).
- **Authentication & Sessions (`JWT_SECRET`, `REFRESH_TOKEN_SECRET`, `SESSION_COOKIE_NAME`, `ACCESS_TOKEN_TTL_SECONDS=900`, `REFRESH_TOKEN_TTL_SECONDS=604800`, `PASSWORD_PEPPER`):** Short-lived 15-minute access JWTs paired with 7-day rotating refresh tokens (`HttpOnly; Secure; SameSite=Strict` when `STRICT_SAME_SITE=true`).
- **Field Encryption (`FIELD_ENCRYPTION_KEY`, `FIELD_ENCRYPTION_KEYS_JSON`, `FIELD_ENCRYPTION_KEY_VERSION`):** 32+ byte AES-256-GCM key ring for CIN numbers, financial reference notes, MFA TOTP secrets, and `.json.enc` database backups.
- **Private Document Storage (`STORAGE_PROVIDER`, `STORAGE_ROOT`, `STORAGE_BUCKET`, `STORAGE_ENDPOINT`, `STORAGE_REGION`, `SIGNED_URL_EXPIRY_SECONDS=180`):** Private non-public storage encrypted at rest and served exclusively via short-lived HMAC-signed URLs (`uid` + `dossierId` bound).
- **AI & OCR (`AI_PROVIDER=gemini`, `OCR_PROVIDER=gemini`, `GEMINI_API_KEY`, `AI_REQUEST_TIMEOUT_MS=30000`, `OCR_CONFIDENCE_THRESHOLD=0.75`, `AI_RATE_LIMIT_MAX=20`):** Strictly server-side invocation via `/api/ai/*` and `/api/ocr/*`.
- **Office & i18n Defaults:** `DEFAULT_LOCALE=ar`, `SUPPORTED_LOCALES=ar,fr,en`, `OFFICE_NOTARY_NAME="المناني لحسن"`, `OFFICE_CITY="انزكان"`, `OFFICE_PHONE="0666020217"`, `OFFICE_MAPS_URL="https://maps.app.goo.gl/Hn9Zd4aydtBGcYjG9"`.

---

## 2. Local Setup, Prisma Migrations & Seed Commands

### Step 1: Install Dependencies
```bash
npm install
```

### Step 2: PostgreSQL / Prisma Schema Generation, Migration & Seed (when using `docs/schema.prisma`)
```bash
# Generate Prisma Client from canonical schema
npx prisma generate --schema=docs/schema.prisma

# Apply development migrations (creates tables + enums + audit columns)
npx prisma migrate dev --schema=docs/schema.prisma --name init_etude_notariale

# Seed initial office_settings, document_templates, compliance items & RBAC baseline
npx prisma db seed
```
*(Production migration command: `npx prisma migrate deploy --schema=docs/schema.prisma`.)*

### Step 3: Firestore Rules Validation (Firebase Mode)
```bash
npm run lint:rules
```

### Step 4: Start Local Dev Server (Port 3000)
```bash
npm run dev
```

---

## 3. Local Smoke-Test & Verification Checklist
Run the automated TypeScript, security-rules, and defense-in-depth verification suite:
```bash
npm run lint
npm run lint:rules
npx tsx scripts/verify-security.ts
```

Manual & API smoke-test checklist:
1. **Login, MFA & RBAC Roles:**
   - Sign in as `NOTARY`, `CLERC`, and `ACCOUNTANT`.
   - Confirm `POST /api/auth/mfa/enroll` + `POST /api/auth/mfa/confirm` succeeds for `NOTARY`/`ADMIN` and is blocked for non-admin roles.
   - Verify `CLERC` cannot invoke `POST /api/drafts/:id/validate` (`VALIDATED_BY_NOTARY`) and cannot read `/api/audit-logs`; verify `ACCOUNTANT` can manage accounting entries/exports but cannot alter deeds.
2. **`FIELD_ENCRYPTION_KEY` Encryption/Decryption Roundtrip:**
   - Create/read a client CIN via `POST /api/clients` -> `POST /api/clients/:id/decrypt-cin` (authenticated `NOTARY`/`ADMIN`), confirming stored ciphertext uses `enc:v1:...` and never returns raw plaintext in unprivileged responses.
   - Verify key rotation via `POST /api/crypto/rotate-field` (`v1` -> `v2`).
3. **OCR Draft `PENDING_REVIEW` & Human Confirmation Workflow:**
   - Upload a PDF/JPG/PNG to `POST /api/ocr/extract` -> verify extraction stays `PENDING_REVIEW` (`requiresHumanConfirmation: true`) until `POST /api/ocr/documents/:id/confirm` explicitly commits verified fields.
   - Verify PDFs containing `/JavaScript` are rejected and JPEG EXIF metadata is stripped at upload.
4. **Accounting Reversal Entry (`AuditLog`):**
   - Record an entry (`POST /api/accounting/entries`), then reverse it (`POST /api/accounting/entries/:id/reverse` with non-empty `correctionReason`).
   - Confirm original entry is marked `REVERSED`, a linked reversal entry (`reversalOfEntryId`) is created, and both actions appear in `GET /api/audit-logs`.
5. **30-Day `Certificat de propriété` Recency Warning:**
   - Create an `ANCFCC` / `CERTIFICAT_PROPRIETE` filing with `issuedDate` > 30 days ago (`POST /api/filings`) and confirm `GET /api/alerts` flags the recency warning.
6. **Arabic (`ar`), French (`fr`), English (`en`) & `RTL`/`LTR` Switching:**
   - Switch between `العربية`, `Français`, and `English` in TopHeader and Client Tracking Portal; confirm `document.documentElement.dir` updates between `rtl` (`ar`) and `ltr` (`fr`/`en`) and persists across page reloads.

---

## 4. Production Build, Security & Backup Readiness

### Production Build & Startup
```bash
npm run build
NODE_ENV=production STRICT_SAME_SITE=true STRICT_FRAME_POLICY=true npm start
```

### Reverse Proxy / HTTPS (`TLS`) & Security Headers Check
Terminate TLS 1.2/1.3 at your reverse proxy (Nginx / Cloud Run / Cloudflare) and forward `X-Forwarded-Proto: https` and `X-Forwarded-Host`. Verify headers on live responses:
```bash
curl -sI https://<YOUR_DOMAIN>/api/office-settings | grep -Ei 'strict-transport-security|x-frame-options|x-content-type-options|content-security-policy|referrer-policy|cache-control'
```
Expected protections:
- `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload`
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY` on `/api/*` (and globally when `STRICT_FRAME_POLICY=true`)
- `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'` on `/api/*`
- `Cache-Control: no-store, no-cache, must-revalidate, private` on authenticated/sensitive `/api/*` routes

### Private Document Storage Bucket Lockdown
- If using S3/GCS (`STORAGE_PROVIDER=s3` or `gcs`), block all public ACLs/IAM (`Public Access Prevention: Enforced`), enable bucket-level KMS/AES-256 encryption and versioning, and restrict bucket IAM exclusively to the backend service principal.
- Local storage (`STORAGE_ROOT=storage/documents`) stays outside Vite/static public web roots with `0700` directory and `0600` `.enc` file permissions, decrypted only after `verifySignedFileSignature` (`exp`, `uid`, `dossierId`, `nonce`) and dossier ACL checks.

### Automated Encrypted Database Backup & Restore Verification
The server schedules daily backups (`etude-backup-*.json.enc` + `.sha256` sidecar, 30-day retention). Manually run and verify a restore drill before go-live and on a recurring cron schedule:
```bash
# Create AES-256-GCM encrypted backup + automatic restore & SHA-256 verification
npx tsx scripts/backup.ts

# Verify latest encrypted backup without creating a new snapshot
npx tsx scripts/backup.ts --verify
```
Authenticated `NOTARY` / `ADMIN` staff can also trigger and verify backups via `POST /api/admin/backup` and `POST /api/admin/backup/verify`.
