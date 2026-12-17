import crypto from 'crypto';
import {
  type NextFunction,
  type Request,
  type RequestHandler,
  type Response,
  Router,
} from 'express';
import multer from 'multer';
import { requireRoles, requireStaffAuth } from './authMiddleware.ts';
import { authorizeDossierAccess, requireDossierAccess } from './dossierAccess.ts';
import {
  evaluatePromptSafety,
  sanitizeAiContextForRole,
  scrubAiOutputForScope,
} from './aiSecurity.ts';
import { isPortalTokenActive, type PortalProjection } from './portalSecurity.ts';
import {
  readStoredFileDecrypted,
  saveValidatedFile,
  uploadDualOcrMiddleware,
  validateMagicBytes,
} from './fileStorage.ts';
import type { OfficeProfile } from './officeSettings.ts';
import {
  extractDocumentOcr,
  extractDocumentOcrMulti,
  generateNotarialDeedDraft,
  runNotaryCopilotChat,
} from './geminiService.ts';
import {
  calculateDossierBalance,
  computeDossierBalancesMap,
  computeSegregatedSummaryFromList,
  createAccountingEntry,
  filterAccountingEntries,
  generateAccountingCsv,
  generateAccountingExportPayload,
  normalizeDirection,
  normalizeLedgerCategory,
  normalizePaymentMethod,
  reverseAccountingEntry,
} from './accountingEngine.ts';
import {
  addDeedVersionRecord,
  confirmOcrExtraction,
  createDeedDraftRecord,
  detectMissingDossierInfo,
  getRegisteredDocumentFile,
  getStagedOcrExtraction,
  stageOcrExtraction,
  updateDeedDraftStatus,
} from './deedService.ts';
import {
  createInstitutionalFiling,
  getInstitutionalSummary,
  listInstitutionalFilings,
  updateInstitutionalFiling,
} from './institutionalTracker.ts';
import { appendAiTurn } from './aiConversations.ts';
import { firestoreCommitSet, firestoreGet } from './firestoreRest.ts';
import {
  accountingExportQuerySchema,
  accountingQuerySchema,
  aiChatSchema,
  createAccountingEntrySchema,
  createDraftVersionSchema,
  createFilingSchema,
  filingsQuerySchema,
  generateDraftSchema,
  ocrConfirmSchema,
  ocrExtractBodySchema,
  parseWithZod,
  reverseAccountingEntrySchema,
  updateFilingSchema,
  validateDraftSchema,
} from './validationSchemas.ts';

export type PortalProjectionLike = PortalProjection;

export interface MasterRouterDeps {
  recordAuditLog: (
    req: Request,
    action: string,
    entityType: string,
    entityId: string,
    metadata?: Record<string, unknown>
  ) => Promise<void>;
  getOfficeSettings: () => OfficeProfile;
  getPortalByToken: (token: string) => PortalProjectionLike | undefined;
  updatePortalFromOcr?: (
    dossierId: string,
    patch: { titreFoncierNumber?: string; conservationFonciere?: string }
  ) => void;
  clientChatLimiter: RequestHandler;
  aiStaffLimiter?: RequestHandler;
}

function handleOptionalSingleFileUpload(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (!contentType.includes('multipart/form-data')) {
    next();
    return;
  }
  uploadDualOcrMiddleware.fields([
    { name: 'file', maxCount: 1 },
    { name: 'frontFile', maxCount: 1 },
    { name: 'backFile', maxCount: 1 },
  ])(req, res, (err: unknown) => {
    if (err) {
      if (err instanceof multer.MulterError) {
        res.status(400).json({ error: `File upload validation error: ${err.message}` });
        return;
      }
      res.status(400).json({ error: 'Invalid multipart document payload.' });
      return;
    }
    next();
  });
}

async function ensureStaffAuthenticated(req: Request, res: Response): Promise<boolean> {
  return new Promise((resolve) => {
    let passed = false;
    requireStaffAuth(req, res, () => {
      passed = true;
      resolve(true);
    })
      .then(() => {
        if (!passed) {
          resolve(false);
        }
      })
      .catch(() => {
        if (!res.headersSent) {
          res.status(401).json({ error: 'Authentication required.' });
        }
        resolve(false);
      });
  });
}

export function createMasterRouter(deps: MasterRouterDeps): Router {
  const router = Router();
  const {
    recordAuditLog,
    getOfficeSettings,
    getPortalByToken,
    updatePortalFromOcr,
    clientChatLimiter,
    aiStaffLimiter,
  } = deps;

  const staffAiGuard: RequestHandler = aiStaffLimiter
    ? aiStaffLimiter
    : (_req, _res, next) => next();

  // =========================================================================
  // 1. ACCOUNTING API (/api/accounting/...)
  // =========================================================================
  router.get(
    '/accounting/summary',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'ACCOUNTANT', 'CLERC']),
    requireDossierAccess('ACCOUNTING_READ'),
    async (req: Request, res: Response) => {
      const parsed = parseWithZod(accountingQuerySchema, req.query);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error, issues: parsed.issues });
        return;
      }

      const rawCategory = parsed.data.category || parsed.data.accountScope;
      const category = rawCategory ? normalizeLedgerCategory(rawCategory) || undefined : undefined;
      const direction =
        parsed.data.direction === 'IN' || parsed.data.direction === 'CREDIT'
          ? 'IN'
          : parsed.data.direction === 'OUT' || parsed.data.direction === 'DEBIT'
          ? 'OUT'
          : undefined;

      const isClerc = req.staff?.role === 'CLERC';
      if (
        isClerc &&
        (category === 'OFFICE_HONORAIRES' || category === 'OFFICE_EXPENSE')
      ) {
        res.status(403).json({
          error: 'Access denied. CLERC role cannot view cabinet fees or office expenses.',
        });
        return;
      }

      const entries = filterAccountingEntries({
        dossierId: parsed.data.dossierId,
        category,
        direction,
        status: parsed.data.status,
        fromDate: parsed.data.fromDate,
        toDate: parsed.data.toDate,
      }).filter((e) => {
        if (
          isClerc &&
          e.category !== 'CLIENT_PROVISION' &&
          e.category !== 'DISBURSEMENT_ANCFCC_DGI_TGR'
        ) {
          return false;
        }
        if (e.dossierId && req.staff) {
          return authorizeDossierAccess(req.staff, e.dossierId, 'ACCOUNTING_READ').allowed;
        }
        return true;
      });

      const fullSummary = computeSegregatedSummaryFromList(entries);
      const dossierBalances = computeDossierBalancesMap(entries);

      await recordAuditLog(
        req,
        'VIEW_ACCOUNTING_SUMMARY',
        'ACCOUNTING',
        parsed.data.dossierId || 'ALL',
        { entryCount: entries.length }
      );

      res.json({
        summary: isClerc ? { clientFunds: fullSummary.clientFunds } : fullSummary,
        dossierBalances,
        entryCount: entries.length,
        filtersApplied: {
          dossierId: parsed.data.dossierId || null,
          category: category || null,
          direction: direction || null,
          status: parsed.data.status || null,
          fromDate: parsed.data.fromDate || null,
          toDate: parsed.data.toDate || null,
        },
      });
    }
  );

  router.get(
    '/accounting/entries',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'ACCOUNTANT']),
    requireDossierAccess('ACCOUNTING_READ'),
    async (req: Request, res: Response) => {
      const parsed = parseWithZod(accountingQuerySchema, req.query);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error, issues: parsed.issues });
        return;
      }

      const rawCategory = parsed.data.category || parsed.data.accountScope;
      const category = rawCategory ? normalizeLedgerCategory(rawCategory) || undefined : undefined;
      const direction =
        parsed.data.direction === 'IN' || parsed.data.direction === 'CREDIT'
          ? 'IN'
          : parsed.data.direction === 'OUT' || parsed.data.direction === 'DEBIT'
          ? 'OUT'
          : undefined;

      const entries = filterAccountingEntries({
        dossierId: parsed.data.dossierId,
        category,
        direction,
        status: parsed.data.status,
        fromDate: parsed.data.fromDate,
        toDate: parsed.data.toDate,
      }).filter((e) =>
        e.dossierId && req.staff
          ? authorizeDossierAccess(req.staff, e.dossierId, 'ACCOUNTING_READ').allowed
          : true
      );

      await recordAuditLog(
        req,
        'LIST_ACCOUNTING_ENTRIES',
        'ACCOUNTING',
        parsed.data.dossierId || 'ALL',
        { totalCount: entries.length }
      );

      res.json({
        entries,
        summary: computeSegregatedSummaryFromList(entries),
        dossierBalances: computeDossierBalancesMap(entries),
        totalCount: entries.length,
      });
    }
  );

  router.post(
    '/accounting/entries',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'ACCOUNTANT', 'CLERC']),
    requireDossierAccess('ACCOUNTING_WRITE'),
    async (req: Request, res: Response) => {
      try {
        const parsed = parseWithZod(createAccountingEntrySchema, req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error, issues: parsed.issues });
          return;
        }

        const rawCategory = parsed.data.category || parsed.data.accountScope || '';
        const category = normalizeLedgerCategory(rawCategory);
        if (!category) {
          res.status(400).json({ error: 'Valid ledger category is required.' });
          return;
        }

        if (
          req.staff?.role === 'CLERC' &&
          category !== 'CLIENT_PROVISION' &&
          category !== 'DISBURSEMENT_ANCFCC_DGI_TGR'
        ) {
          res.status(403).json({
            error:
              'CLERC role is only permitted to record client escrow provisions or ANCFCC/DGI/TGR disbursements.',
          });
          return;
        }

        const amountMad = Number(parsed.data.amount ?? parsed.data.amountMad);
        const description = (parsed.data.description || parsed.data.label || '').trim();
        const paymentMethod = normalizePaymentMethod(parsed.data.paymentMethod);
        const direction = normalizeDirection(parsed.data.direction, category);

        const entry = createAccountingEntry({
          category,
          dossierId: parsed.data.dossierId ?? null,
          entryType: parsed.data.entryType || 'GENERAL',
          direction,
          description,
          amountMad,
          currency: parsed.data.currency,
          tvaRate: parsed.data.tvaRate,
          paymentMethod,
          referenceCode: parsed.data.referenceCode || parsed.data.referenceNumber,
          entryDate: parsed.data.entryDate,
          status: parsed.data.status === 'RECONCILED' ? 'RECONCILED' : 'RECORDED',
          createdById: req.staff?.uid || 'staff',
        });

        await recordAuditLog(req, 'CREATE_ACCOUNTING_ENTRY', 'ACCOUNTING_ENTRY', entry.id, {
          category: entry.category,
          direction: entry.direction,
          amountMad: entry.amountMad,
          dossierId: entry.dossierId,
        });

        res.status(201).json({
          entry,
          dossierBalance: entry.dossierId
            ? calculateDossierBalance(entry.dossierId)
            : null,
        });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to create accounting entry.';
        res.status(500).json({ error: message });
      }
    }
  );

  router.post(
    '/accounting/entries/:id/reverse',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'ACCOUNTANT']),
    async (req: Request, res: Response) => {
      try {
        const entryId = String(req.params.id || '').trim();
        if (!entryId) {
          res.status(400).json({ error: 'Entry id parameter is required.' });
          return;
        }

        const parsed = parseWithZod(reverseAccountingEntrySchema, req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error, issues: parsed.issues });
          return;
        }

        const reason = (
          parsed.data.correctionReason ||
          parsed.data.reason ||
          ''
        ).trim();
        const result = reverseAccountingEntry(
          entryId,
          reason,
          req.staff?.uid || 'staff'
        );

        await recordAuditLog(
          req,
          'REVERSE_ACCOUNTING_ENTRY',
          'ACCOUNTING_ENTRY',
          `${entryId}->${result.reversal.id}`,
          { correctionReason: reason, amountMad: result.reversal.amountMad }
        );

        res.status(201).json(result);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unable to reverse accounting entry.';
        const status = message.includes('not found') ? 404 : 409;
        res.status(status).json({ error: message });
      }
    }
  );

  router.get(
    '/accounting/export',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'ACCOUNTANT']),
    async (req: Request, res: Response) => {
      try {
        const parsed = parseWithZod(accountingExportQuerySchema, req.query);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error, issues: parsed.issues });
          return;
        }

        const filters = {
          dossierId: parsed.data.dossierId,
          fromDate: parsed.data.fromDate,
          toDate: parsed.data.toDate,
        };
        const office = getOfficeSettings();

        await recordAuditLog(
          req,
          'EXPORT_ACCOUNTING_STATEMENT',
          'ACCOUNTING',
          `${parsed.data.format}:${filters.dossierId || 'ALL'}`,
          filters
        );

        if (parsed.data.format === 'csv') {
          const csv = generateAccountingCsv(office, filters);
          res.setHeader('Content-Type', 'text/csv; charset=utf-8');
          res.setHeader(
            'Content-Disposition',
            `attachment; filename="Accounting_Statement_${new Date().toISOString().slice(0, 10)}.csv"`
          );
          res.send(csv);
          return;
        }

        res.json(generateAccountingExportPayload(office, filters));
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to export accounting statement.';
        res.status(500).json({ error: message });
      }
    }
  );

  // =========================================================================
  // 2. SMART OCR & DEED DRAFTING API (/api/ocr/... & /api/drafts/...)
  // =========================================================================
  router.post(
    '/ocr/extract',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'CLERC']),
    staffAiGuard,
    handleOptionalSingleFileUpload,
    async (req: Request, res: Response) => {
      try {
        const parsed = parseWithZod(ocrExtractBodySchema, req.body || {});
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error, issues: parsed.issues });
          return;
        }

        const dossierId = parsed.data.dossierId || null;
        if (dossierId && req.staff) {
          const authz = authorizeDossierAccess(req.staff, dossierId, 'WRITE');
          if (!authz.allowed) {
            res.status(403).json({ error: authz.reason || 'Dossier access denied.' });
            return;
          }
        }

        const filesMap = (req.files || {}) as Record<string, Express.Multer.File[]>;
        const primarySingle = filesMap.file?.[0] || req.file;
        const frontUpload = filesMap.frontFile?.[0];
        const backUpload = filesMap.backFile?.[0];
        const multiInputs: Array<{ file: Express.Multer.File; side: 'front' | 'back' | 'single' }> = [];
        if (frontUpload) multiInputs.push({ file: frontUpload, side: 'front' });
        if (backUpload) multiInputs.push({ file: backUpload, side: 'back' });
        if (!frontUpload && !backUpload && primarySingle) {
          multiInputs.push({ file: primarySingle, side: 'single' });
        }

        let buffer: Buffer;
        let mimeType: string;
        let fileName: string;
        let relativeFilePath: string | undefined;
        let fileHash: string;
        let extraction;

        if (multiInputs.length > 0) {
          const preparedParts: Array<{
            buffer: Buffer;
            mimeType: string;
            fileName: string;
            side: 'front' | 'back' | 'single';
          }> = [];
          let firstSaved: ReturnType<typeof saveValidatedFile> | null = null;
          let firstMime = 'image/jpeg';
          let firstName = multiInputs[0].file.originalname;

          for (const entry of multiInputs) {
            const validation = validateMagicBytes(
              entry.file.buffer,
              entry.file.originalname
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
              entry.file.buffer,
              validation.ext,
              validation.mime
            );
            const decrypted = readStoredFileDecrypted(saved.relativePath);
            const cleanBuf = decrypted ? decrypted.buffer : entry.file.buffer;
            if (!firstSaved) {
              firstSaved = saved;
              firstMime = validation.mime;
              firstName = entry.file.originalname;
            }
            preparedParts.push({
              buffer: cleanBuf,
              mimeType: validation.mime,
              fileName: entry.file.originalname,
              side: entry.side,
            });
          }

          buffer = preparedParts[0].buffer;
          mimeType = firstMime;
          fileName =
            preparedParts.length > 1
              ? `${preparedParts[0].fileName} + ${preparedParts[1].fileName}`
              : firstName;
          relativeFilePath = firstSaved!.relativePath;
          fileHash = firstSaved!.sha256;
          extraction =
            preparedParts.length > 1
              ? await extractDocumentOcrMulti(preparedParts)
              : await extractDocumentOcr(buffer, mimeType, fileName);
        } else if (parsed.data.documentId) {
          const registered = getRegisteredDocumentFile(parsed.data.documentId);
          if (!registered) {
            res.status(404).json({
              error:
                'Registered documentId file not found. Upload the document first or pass a multipart file.',
            });
            return;
          }
          const decrypted = readStoredFileDecrypted(registered.relativePath);
          if (!decrypted) {
            res.status(404).json({ error: 'Stored document file is no longer accessible.' });
            return;
          }
          buffer = decrypted.buffer;
          mimeType = registered.mimeType;
          fileName = parsed.data.documentName || registered.fileName;
          relativeFilePath = registered.relativePath;
          fileHash = decrypted.sha256;
          extraction = await extractDocumentOcr(buffer, mimeType, fileName);
        } else {
          res.status(400).json({
            error:
              'Provide either a multipart document file (PDF/JPG/PNG) or an existing documentId.',
          });
          return;
        }

        const staged = stageOcrExtraction({
          dossierId,
          documentId: parsed.data.documentId,
          fileName,
          fileHash,
          filePath: relativeFilePath,
          mimeType,
          extraction,
        });

        // Best-effort Firestore staging metadata update if staff Bearer token is present
        if (dossierId && req.staff?.idToken) {
          try {
            const docPath = `dossiers/${dossierId}/documents/${staged.documentId}`;
            const existingDoc = await firestoreGet(docPath, req.staff.idToken).catch(() => null);
            const hasCreatedAt =
              typeof existingDoc?.createdAt === 'string' && existingDoc.createdAt;
            await firestoreCommitSet(
              docPath,
              {
                dossierId,
                documentName: String(existingDoc?.documentName || fileName).slice(0, 200),
                requiredFrom: existingDoc?.requiredFrom === 'OFFICE' ? 'OFFICE' : 'CLIENT',
                isMandatory:
                  typeof existingDoc?.isMandatory === 'boolean' ? existingDoc.isMandatory : true,
                ownerUid: String(existingDoc?.ownerUid || req.staff.uid),
                fileHash,
                ocrExtractedJson: JSON.stringify(staged.ocrExtractedJson).slice(0, 8000),
                ocrConfidence: staged.ocrConfidence,
                approvalStatus: 'PENDING_REVIEW',
                status: 'UPLOADED',
                ...(hasCreatedAt
                  ? { createdAt: new Date(String(existingDoc?.createdAt)) }
                  : {}),
              },
              hasCreatedAt ? ['updatedAt'] : ['createdAt', 'updatedAt'],
              req.staff.idToken
            );
          } catch {
            // Non-blocking in offline/local preview sessions
          }
        }

        await recordAuditLog(
          req,
          'OCR_EXTRACT_STAGED',
          'DOCUMENT',
          `${staged.documentId}:${staged.extractionId}`,
          {
            dossierId,
            fileHash: fileHash.slice(0, 16),
            ocrConfidence: staged.ocrConfidence,
          }
        );

        res.status(201).json({
          extractionId: staged.extractionId,
          documentId: staged.documentId,
          dossierId: staged.dossierId,
          fileHash: staged.fileHash,
          ocrExtractedJson: staged.ocrExtractedJson,
          ocrConfidence: staged.ocrConfidence,
          approvalStatus: staged.approvalStatus,
          requiresHumanConfirmation: true,
          extraction: staged.extraction,
          aiDisclaimer:
            'AI-assisted extraction staged for review — dossier and party records are never overwritten without explicit human confirmation.',
        });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Smart OCR extraction failed.';
        res.status(502).json({ error: message });
      }
    }
  );

  router.post(
    '/ocr/documents/:id/confirm',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'CLERC']),
    requireDossierAccess('WRITE'),
    async (req: Request, res: Response) => {
      try {
        const idOrDocId = String(req.params.id || '').trim();
        if (!idOrDocId) {
          res.status(400).json({ error: 'Document or extraction id is required.' });
          return;
        }

        const parsed = parseWithZod(ocrConfirmSchema, req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error, issues: parsed.issues });
          return;
        }

        if (
          parsed.data.markOfficial &&
          req.staff?.role !== 'NOTARY' &&
          req.staff?.role !== 'ADMIN'
        ) {
          res.status(403).json({
            error:
              'Only the Notary or Admin can mark an OCR extraction as officially validated (VALIDATED_BY_NOTARY).',
          });
          return;
        }

        const existing = getStagedOcrExtraction(idOrDocId);
        if (!existing) {
          res.status(404).json({ error: 'Staged OCR extraction not found for this document.' });
          return;
        }

        const confirmed = confirmOcrExtraction({
          extractionId: existing.extractionId,
          dossierId: parsed.data.dossierId,
          correctedFields: parsed.data.correctedFields,
          markOfficial: parsed.data.markOfficial,
          confirmedBy: req.staff?.uid || 'staff',
          applyToDossier: parsed.data.applyToDossier,
          applyToParty: parsed.data.applyToParty,
          notes: parsed.data.notes,
        });

        // Apply confirmed property fields to server portal projection if present
        if (parsed.data.applyToDossier && updatePortalFromOcr) {
          const tf =
            parsed.data.correctedFields.titreFoncierNumber ||
            parsed.data.correctedFields.titreFoncier ||
            confirmed.ocrExtractedJson.titreFoncierNumber ||
            undefined;
          const jurisdiction =
            parsed.data.correctedFields.cadastreJurisdiction ||
            parsed.data.correctedFields.conservationFonciere ||
            confirmed.ocrExtractedJson.cadastreJurisdiction ||
            undefined;
          if (tf || jurisdiction) {
            updatePortalFromOcr(parsed.data.dossierId, {
              titreFoncierNumber: tf,
              conservationFonciere: jurisdiction,
            });
          }
        }

        // Best-effort Firestore update with verified OCR timestamps
        if (req.staff?.idToken) {
          try {
            const docPath = `dossiers/${parsed.data.dossierId}/documents/${confirmed.documentId}`;
            const existingDoc = await firestoreGet(docPath, req.staff.idToken).catch(() => null);
            const hasCreatedAt =
              typeof existingDoc?.createdAt === 'string' && existingDoc.createdAt;
            await firestoreCommitSet(
              docPath,
              {
                dossierId: parsed.data.dossierId,
                documentName: String(
                  existingDoc?.documentName || existing.fileName || 'Document OCR'
                ).slice(0, 200),
                requiredFrom: existingDoc?.requiredFrom === 'OFFICE' ? 'OFFICE' : 'CLIENT',
                isMandatory:
                  typeof existingDoc?.isMandatory === 'boolean' ? existingDoc.isMandatory : true,
                ownerUid: String(existingDoc?.ownerUid || req.staff.uid),
                ocrVerifiedAt: confirmed.ocrVerifiedAt,
                verifiedById: confirmed.verifiedById,
                approvalStatus: confirmed.approvalStatus,
                status: 'VERIFIED',
                confirmedFieldsJson: JSON.stringify(confirmed.confirmedFields || {}).slice(0, 4000),
                ...(hasCreatedAt
                  ? { createdAt: new Date(String(existingDoc?.createdAt)) }
                  : {}),
              },
              hasCreatedAt ? ['updatedAt'] : ['createdAt', 'updatedAt'],
              req.staff.idToken
            );
          } catch {
            // Non-blocking in offline/local preview sessions
          }
        }

        await recordAuditLog(
          req,
          'CONFIRM_OCR_EXTRACTION',
          'DOCUMENT',
          `${confirmed.documentId}:${confirmed.extractionId}`,
          {
            dossierId: parsed.data.dossierId,
            verifiedById: confirmed.verifiedById,
            ocrVerifiedAt: confirmed.ocrVerifiedAt,
            markOfficial: parsed.data.markOfficial,
          }
        );

        res.json({
          confirmed: true,
          documentId: confirmed.documentId,
          extractionId: confirmed.extractionId,
          dossierId: confirmed.dossierId,
          ocrVerifiedAt: confirmed.ocrVerifiedAt,
          verifiedById: confirmed.verifiedById,
          approvalStatus: confirmed.approvalStatus,
          appliedTargets: confirmed.appliedTargets,
          confirmedFields: confirmed.confirmedFields,
        });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to confirm OCR extraction.';
        res.status(400).json({ error: message });
      }
    }
  );

  router.post(
    '/drafts/generate',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'CLERC']),
    staffAiGuard,
    requireDossierAccess('DEED_DRAFT'),
    async (req: Request, res: Response) => {
      try {
        const parsed = parseWithZod(generateDraftSchema, req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error, issues: parsed.issues });
          return;
        }

        const { dossierId, contractType, language, initialStatus, customInstructions } =
          parsed.data;

        let dossierContext: Record<string, unknown> = {
          id: dossierId,
          ...(parsed.data.dossierContext || {}),
        };

        if (!parsed.data.dossierContext && req.staff?.idToken) {
          try {
            const firestoreDossier = await firestoreGet(
              `dossiers/${dossierId}`,
              req.staff.idToken
            );
            if (firestoreDossier) {
              dossierContext = { ...firestoreDossier, id: dossierId };
            }
          } catch {
            // Proceed with minimal dossier context
          }
        }

        const deterministicWarnings = detectMissingDossierInfo(
          contractType,
          dossierContext
        );

        const languageMode = language === 'AR' ? 'العربية' : 'Français';
        const draft = await generateNotarialDeedDraft({
          contractType,
          languageMode,
          dossierContext,
          customInstructions,
          officeSettings: getOfficeSettings(),
        });

        if (parsed.data.title) {
          draft.title = parsed.data.title;
        }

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
          languageMode: language,
          draft,
          initialStatus,
          createdBy: req.staff?.uid || 'staff',
        });

        await recordAuditLog(
          req,
          'GENERATE_DEED_DRAFT',
          'DEED_DRAFT',
          `${dossierId}:${draftRecord.draftId}`,
          {
            contractType,
            language,
            approvalStatus: draftRecord.approvalStatus,
            warningCount: draft.missingItems.length,
          }
        );

        res.status(201).json({
          draftId: draftRecord.draftId,
          dossierId,
          language: draftRecord.language,
          approvalStatus: draftRecord.approvalStatus,
          currentVersion: draftRecord.currentVersion,
          validationWarnings: draft.missingItems,
          draftRecord,
          aiDisclaimer: 'AI-Assisted Draft — Requires Notary Review & Validation.',
        });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to generate deed draft.';
        res.status(502).json({ error: message });
      }
    }
  );

  router.post(
    '/drafts/:id/versions',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'CLERC']),
    async (req: Request, res: Response) => {
      try {
        const draftId = String(req.params.id || '').trim();
        if (!draftId) {
          res.status(400).json({ error: 'Draft id is required.' });
          return;
        }

        const parsed = parseWithZod(createDraftVersionSchema, req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error, issues: parsed.issues });
          return;
        }

        const updated = addDeedVersionRecord({
          draftId,
          title: parsed.data.title,
          preamble: parsed.data.preamble,
          clauses: parsed.data.clauses,
          renderedContent: parsed.data.renderedContent,
          approvalStatus: parsed.data.approvalStatus,
          createdBy: req.staff?.uid || 'staff',
          note: parsed.data.changeNote,
        });

        await recordAuditLog(
          req,
          'CREATE_DEED_VERSION',
          'DEED_DRAFT',
          `${draftId}:v${updated.currentVersion}`,
          { changeNote: parsed.data.changeNote }
        );

        res.status(201).json({
          draftId: updated.draftId,
          currentVersion: updated.currentVersion,
          approvalStatus: updated.approvalStatus,
          version: updated.versions[0],
          draftRecord: updated,
        });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to save new deed version.';
        const status = message.includes('not found')
          ? 404
          : message.includes('locked')
          ? 409
          : 400;
        res.status(status).json({ error: message });
      }
    }
  );

  router.post(
    '/drafts/:id/validate',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN']),
    async (req: Request, res: Response) => {
      try {
        const draftId = String(req.params.id || '').trim();
        if (!draftId) {
          res.status(400).json({ error: 'Draft id is required.' });
          return;
        }

        const parsed = parseWithZod(validateDraftSchema, req.body || {});
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error, issues: parsed.issues });
          return;
        }

        const updated = updateDeedDraftStatus({
          draftId,
          status: parsed.data.decision,
          actorUid: req.staff!.uid,
          validationNotes: parsed.data.validationNotes,
        });

        await recordAuditLog(
          req,
          'VALIDATE_DEED_DRAFT',
          'DEED_DRAFT',
          `${draftId}:${parsed.data.decision}`,
          {
            validatorId: req.staff!.uid,
            validatedAt: updated.validatedAt,
          }
        );

        res.json({
          draftId: updated.draftId,
          approvalStatus: updated.approvalStatus,
          validatorId: updated.validatorId,
          validatedAt: updated.validatedAt,
          validationNotes: updated.validationNotes || null,
          draftRecord: updated,
        });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to validate deed draft.';
        const status = message.includes('not found') ? 404 : 400;
        res.status(status).json({ error: message });
      }
    }
  );

  // =========================================================================
  // 3. INSTITUTIONAL FILINGS & AI ASSISTANT API (/api/filings & /api/ai/chat)
  // =========================================================================
  router.get(
    '/filings',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'CLERC', 'ACCOUNTANT']),
    (req: Request, res: Response) => {
      const parsed = parseWithZod(filingsQuerySchema, req.query);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error, issues: parsed.issues });
        return;
      }

      const filings = listInstitutionalFilings({
        dossierId: parsed.data.dossierId,
        institution: parsed.data.institution,
        status: parsed.data.status,
      });

      res.json({
        filings,
        summary: getInstitutionalSummary(),
        totalCount: filings.length,
      });
    }
  );

  router.post(
    '/filings',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'CLERC']),
    async (req: Request, res: Response) => {
      try {
        const parsed = parseWithZod(createFilingSchema, req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error, issues: parsed.issues });
          return;
        }

        const created = createInstitutionalFiling({
          ...parsed.data,
          createdById: req.staff?.uid || 'staff',
        });

        await recordAuditLog(
          req,
          'CREATE_INSTITUTIONAL_FILING',
          'INSTITUTIONAL_FILING',
          created.id,
          {
            institution: created.institution,
            procedureType: created.procedureType,
            isOlderThan30Days: created.isOlderThan30Days,
          }
        );

        res.status(201).json({ filing: created });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to create institutional filing.';
        res.status(500).json({ error: message });
      }
    }
  );

  router.patch(
    '/filings/:id',
    requireStaffAuth,
    requireRoles(['NOTARY', 'ADMIN', 'CLERC']),
    async (req: Request, res: Response) => {
      try {
        const filingId = String(req.params.id || '').trim();
        if (!filingId) {
          res.status(400).json({ error: 'Filing id is required.' });
          return;
        }

        const parsed = parseWithZod(updateFilingSchema, req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error, issues: parsed.issues });
          return;
        }

        const updated = updateInstitutionalFiling(filingId, parsed.data);

        await recordAuditLog(
          req,
          'UPDATE_INSTITUTIONAL_FILING',
          'INSTITUTIONAL_FILING',
          updated.id,
          {
            status: updated.status,
            isOlderThan30Days: updated.isOlderThan30Days,
          }
        );

        res.json({ filing: updated });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to update institutional filing.';
        const status = message.includes('not found') ? 404 : 400;
        res.status(status).json({ error: message });
      }
    }
  );

  router.post(
    '/ai/chat',
    (req: Request, res: Response, next: NextFunction) => {
      if (
        req.body?.scope === 'CLIENT_PORTAL' ||
        req.body?.mode === 'CLIENT_SAFE'
      ) {
        clientChatLimiter(req, res, next);
        return;
      }
      staffAiGuard(req, res, next);
    },
    async (req: Request, res: Response) => {
      try {
        const parsed = parseWithZod(aiChatSchema, req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error, issues: parsed.issues });
          return;
        }

        const isClientPortal =
          parsed.data.scope === 'CLIENT_PORTAL' ||
          parsed.data.mode === 'CLIENT_SAFE';
        const office = getOfficeSettings();

        const promptSafety = evaluatePromptSafety(
          parsed.data.message,
          isClientPortal ? 'CLIENT_SAFE' : 'STAFF'
        );
        if (!promptSafety.safe) {
          await recordAuditLog(
            req,
            'AI_PROMPT_BLOCKED',
            'AI_CONVERSATION',
            isClientPortal ? 'CLIENT_PORTAL' : 'INTERNAL_STAFF',
            { reason: promptSafety.reason }
          );
          res.status(403).json({ error: promptSafety.reason });
          return;
        }

        if (isClientPortal) {
          const token = (
            parsed.data.clientTrackingToken ||
            (typeof parsed.data.contextSummary?.clientToken === 'string'
              ? parsed.data.contextSummary.clientToken
              : '')
          ).trim();

          const portal = token ? getPortalByToken(token) : undefined;
          const tokenStatus = isPortalTokenActive(portal);
          if (!token || !portal || !tokenStatus.active) {
            res.status(401).json({
              error:
                tokenStatus.reason ||
                'Valid clientTrackingToken is required for CLIENT_PORTAL assistant access.',
            });
            return;
          }

          // Strict server-side projection: never trust client-supplied notes, fees, or other dossiers
          const serverPortalProjection = {
            dossierId: portal.dossierId,
            referenceCode: portal.referenceCode,
            title: portal.title,
            contractType: portal.contractType,
            stage: portal.status,
            titreFoncierNumber: portal.titreFoncierNumber || null,
            conservationFonciere: portal.conservationFonciere || null,
            pendingClientDocuments: portal.pendingDocuments,
            receivedDocuments: portal.receivedDocuments,
            nextAppointment: portal.nextAppointment || null,
            timeline: portal.timeline,
          };

          const aiResult = await runNotaryCopilotChat({
            mode: 'CLIENT_SAFE',
            message: parsed.data.message,
            history: parsed.data.history,
            contextSummary: serverPortalProjection,
            officeSettings: office,
          });

          const safeReply = scrubAiOutputForScope(
            aiResult.reply,
            'CLIENT_SAFE',
            portal.dossierId
          );

          const persisted = appendAiTurn({
            conversationId: parsed.data.conversationId,
            contextScope: 'CLIENT_PORTAL',
            dossierId: portal.dossierId,
            clientTrackingToken: portal.clientTrackingToken,
            ownerUid: null,
            userMessage: parsed.data.message,
            assistantReply: safeReply,
            citedDossierIds: [portal.dossierId],
            citedDocumentIds: aiResult.citedDocumentIds,
          });

          await recordAuditLog(
            req,
            'AI_CHAT_CLIENT_PORTAL',
            'AI_CONVERSATION',
            persisted.conversation.conversationId,
            { dossierId: portal.dossierId }
          );

          res.json({
            reply: safeReply,
            scope: 'CLIENT_PORTAL',
            mode: 'CLIENT_SAFE',
            conversationId: persisted.conversation.conversationId,
            messageId: persisted.assistantMessageId,
            citedDossierIds: [portal.dossierId],
            citedDocumentIds: aiResult.citedDocumentIds,
          });
          return;
        }

        // INTERNAL_STAFF scope requires authenticated staff session
        const authed = await ensureStaffAuthenticated(req, res);
        if (!authed || !req.staff) {
          return;
        }

        const requestedDossierId =
          parsed.data.dossierId ||
          (typeof parsed.data.contextSummary?.dossierId === 'string'
            ? parsed.data.contextSummary.dossierId
            : undefined);

        if (requestedDossierId) {
          const authz = authorizeDossierAccess(req.staff, requestedDossierId, 'READ');
          if (!authz.allowed) {
            await recordAuditLog(
              req,
              'AI_UNAUTHORIZED_DOSSIER_BLOCKED',
              'AI_CONVERSATION',
              requestedDossierId,
              { uid: req.staff.uid, role: req.staff.role }
            );
            res.status(403).json({ error: authz.reason || 'Dossier access denied.' });
            return;
          }
        }

        const rawContext = parsed.data.contextSummary
          ? { ...parsed.data.contextSummary }
          : {};

        const sanitizedContext = sanitizeAiContextForRole(req.staff.role, rawContext);

        const scopedContext: Record<string, unknown> = {
          ...sanitizedContext,
          authenticatedStaffRole: req.staff.role,
          authenticatedStaffName: req.staff.fullName,
          activeDossierId: requestedDossierId || null,
        };

        const aiResult = await runNotaryCopilotChat({
          mode: 'STAFF',
          message: parsed.data.message,
          history: parsed.data.history,
          contextSummary: scopedContext,
          officeSettings: office,
        });

        const safeReply = scrubAiOutputForScope(aiResult.reply, 'STAFF');

        const persisted = appendAiTurn({
          conversationId: parsed.data.conversationId,
          contextScope: 'INTERNAL_STAFF',
          dossierId: requestedDossierId || null,
          clientTrackingToken: null,
          ownerUid: req.staff.uid,
          userMessage: parsed.data.message,
          assistantReply: safeReply,
          citedDossierIds: aiResult.citedDossierIds,
          citedDocumentIds: aiResult.citedDocumentIds,
        });

        await recordAuditLog(
          req,
          'AI_CHAT_INTERNAL_STAFF',
          'AI_CONVERSATION',
          persisted.conversation.conversationId,
          { role: req.staff.role, dossierId: requestedDossierId || null }
        );

        res.json({
          reply: safeReply,
          scope: 'INTERNAL_STAFF',
          mode: 'STAFF',
          staffRole: req.staff.role,
          conversationId: persisted.conversation.conversationId,
          messageId: persisted.assistantMessageId,
          citedDossierIds: aiResult.citedDossierIds,
          citedDocumentIds: aiResult.citedDocumentIds,
        });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'AI Copilot request failed.';
        res.status(502).json({ error: message });
      }
    }
  );

  return router;
}
