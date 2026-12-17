# Security Specification — Étude Notariale (المناني لحسن — انزكان)

## Data Invariants
1. Every document in `dossiers` and its subcollections (`parties`, `documents`, `deed_drafts`, `versions`, `procedure_steps`, `timeline`, `appointments`, `financial_entries`) is strictly protected by verified authentication (`request.auth != null && request.auth.token.email_verified == true`) and RBAC staff membership in `/users/{uid}`.
2. `NOTARY` and `ADMIN` roles hold full administrative, deed approval (`APPROVED_BY_NOTARY`), compliance verification, financial approval, user management, and audit log privileges.
3. `CLERC` users may create/manage dossiers, clients, documents, deed drafts (only `DRAFT`/`UNDER_REVIEW`, never `APPROVED_BY_NOTARY`), procedure steps, timelines, and appointments, but are strictly blocked from deleting dossiers or modifying `accounting_entries` / `financial_entries` / `reconciliations`.
4. `ACCOUNTANT` users have read/write access to `financial_entries`, `accounting_entries`, and `reconciliations` (append/reconcile/reversal only — historical entries cannot be deleted), and read access to `dossiers` for reconciliation, but cannot alter legal deeds, documents, or user roles.
5. `audit_logs` are strictly append-only (`allow update, delete: if false`) and readable only by `NOTARY` or `ADMIN`.
6. Self-role escalation in `/users/{uid}` is forbidden; users cannot set or elevate their own `role` to `NOTARY`, `ADMIN`, or `ACCOUNTANT`.
7. Public Client Portal access and Client-Safe AI chat are mediated strictly through rate-limited backend token-verified endpoints (`/api/portal/:token`, `/api/ai/chat`) which enforce `CLIENT_PORTAL` scope and omit all internal notes, accounting balances, and counterparty PII.
8. OCR extractions require explicit staff confirmation (`POST /api/ai/ocr/:extractionId/confirm`) before mutating core dossier, party, or checklist records.

## Dirty Dozen Adversarial Payloads
1. Unauthenticated read on `/dossiers/DOS-2026-0412` -> `PERMISSION_DENIED`
2. Unverified email user writing to `/dossiers` -> `PERMISSION_DENIED`
3. User attempting self-elevation `{ role: "NOTARY" }` in `/users/{uid}` -> `PERMISSION_DENIED`
4. `CLERC` attempting to write to `/accounting_entries/{entryId}` or `/reconciliations/{id}` -> `PERMISSION_DENIED`
5. `CLERC` attempting to approve a deed draft `{ status: "APPROVED_BY_NOTARY" }` -> `PERMISSION_DENIED`
6. `ACCOUNTANT` attempting to delete an immutable `/accounting_entries/{entryId}` -> `PERMISSION_DENIED`
7. `CLERC` attempting to read or delete `/audit_logs/{logId}` -> `PERMISSION_DENIED`
8. Shadow field injection `{ referenceCode: "NOT-2026-999", isAdminOverride: true }` on `/dossiers/{id}` -> `PERMISSION_DENIED`
9. Client-spoofed `createdAt` timestamp not equal to `request.time` -> `PERMISSION_DENIED`
10. Oversized ID poisoning (`1500` character document ID) -> `PERMISSION_DENIED`
11. Modifying immutable `createdAt` or `createdBy` during update -> `PERMISSION_DENIED`
12. Staff member reading or modifying another user's `/ai_conversations/{conversationId}` without `NOTARY`/`ADMIN` privilege -> `PERMISSION_DENIED`
