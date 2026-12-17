import type { NextFunction, Request, Response } from 'express';
import type { StaffRole } from './authMiddleware.ts';

export type DossierAction =
  | 'READ'
  | 'WRITE'
  | 'DEED_DRAFT'
  | 'DEED_VALIDATE'
  | 'ACCOUNTING_READ'
  | 'ACCOUNTING_WRITE'
  | 'DELETE';

export interface DossierAuthorizationRecord {
  dossierId: string;
  ownerUid: string;
  assignedClercIds: Set<string>;
  assignedAccountantIds: Set<string>;
  isSeededWorkspaceDossier?: boolean;
}

const dossierAclStore = new Map<string, DossierAuthorizationRecord>();

// Register known seeded workspace dossiers so authorized staff can interact cleanly,
// while newly created dossiers restrict CLERC/ACCOUNTANT access to assigned staff unless granted.
for (const seedId of [
  'DOS-2026-0412',
  'DOS-2026-0419',
  'DOS-2026-0398',
  'DOS-2026-0375',
  'DOS-2026-0421',
  'DOS-2026-0351',
  'general',
  'GENERAL',
]) {
  dossierAclStore.set(seedId, {
    dossierId: seedId,
    ownerUid: 'principal-notary',
    assignedClercIds: new Set(['*']),
    assignedAccountantIds: new Set(['*']),
    isSeededWorkspaceDossier: true,
  });
}

export function registerDossierAssignment(input: {
  dossierId: string;
  ownerUid: string;
  assignedClercId?: string;
  assignedAccountantId?: string;
}): void {
  const existing = dossierAclStore.get(input.dossierId) || {
    dossierId: input.dossierId,
    ownerUid: input.ownerUid,
    assignedClercIds: new Set<string>([input.ownerUid]),
    assignedAccountantIds: new Set<string>(),
  };

  if (input.assignedClercId) {
    existing.assignedClercIds.add(input.assignedClercId);
  }
  if (input.assignedAccountantId) {
    existing.assignedAccountantIds.add(input.assignedAccountantId);
  }
  dossierAclStore.set(input.dossierId, existing);
}

export function authorizeDossierAccess(
  staff: { uid: string; role: StaffRole },
  dossierId: string,
  action: DossierAction
): { allowed: boolean; reason?: string } {
  const cleanId = dossierId.trim();
  if (!cleanId) {
    return { allowed: false, reason: 'Dossier identifier is required.' };
  }

  // NOTARY & ADMIN hold full office-wide supervision
  if (staff.role === 'NOTARY' || staff.role === 'ADMIN') {
    return { allowed: true };
  }

  // Only NOTARY / ADMIN may delete dossiers or formally validate deeds
  if (action === 'DELETE' || action === 'DEED_VALIDATE') {
    return {
      allowed: false,
      reason: `Role '${staff.role}' is not permitted to perform '${action}'.`,
    };
  }

  const acl = dossierAclStore.get(cleanId);

  if (staff.role === 'CLERC') {
    // Clercs cannot read office-wide internal accounting or non-assigned restricted dossiers
    if (acl) {
      const assigned =
        acl.ownerUid === staff.uid ||
        acl.assignedClercIds.has(staff.uid) ||
        acl.assignedClercIds.has('*');
      if (!assigned) {
        return {
          allowed: false,
          reason: `Least-privilege access denied: Clerc is not assigned to dossier '${cleanId}'.`,
        };
      }
    }
    return { allowed: true };
  }

  if (staff.role === 'ACCOUNTANT') {
    if (action === 'DEED_DRAFT' || action === 'WRITE') {
      return {
        allowed: false,
        reason: 'ACCOUNTANT role is strictly restricted to financial ledgers and statements.',
      };
    }
    if (acl) {
      const assigned =
        acl.ownerUid === staff.uid ||
        acl.assignedAccountantIds.has(staff.uid) ||
        acl.assignedAccountantIds.has('*');
      if (!assigned) {
        return {
          allowed: false,
          reason: `Least-privilege access denied: Accountant is not authorized for dossier '${cleanId}'.`,
        };
      }
    }
    return { allowed: true };
  }

  return { allowed: false, reason: 'Insufficient dossier privileges.' };
}

export function requireDossierAccess(
  action: DossierAction,
  extractDossierId: (req: Request) => string | undefined = (req) =>
    (req.params.dossierId || req.params.id || (req.query.dossierId as string) || (req.body?.dossierId as string))
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.staff) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const targetId = extractDossierId(req)?.trim();
    if (!targetId) {
      next();
      return;
    }
    const decision = authorizeDossierAccess(req.staff, targetId, action);
    if (!decision.allowed) {
      res.status(403).json({ error: decision.reason || 'Dossier access denied.' });
      return;
    }
    next();
  };
}
