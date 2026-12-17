import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  decryptBufferEnvelope,
  encryptBufferEnvelope,
  type EncryptedEnvelope,
} from '../server/crypto.ts';

export const BACKUPS_ROOT = path.resolve(process.cwd(), 'backups');

export interface BackupResult {
  fileName: string;
  sha256: string;
  plainSha256: string;
  keyVersion: string;
  encrypted: true;
  createdAt: string;
  sizeBytes: number;
}

export interface BackupVerificationResult {
  verified: boolean;
  fileName: string;
  keyVersion: string;
  containerSha256Match: boolean;
  envelopeIntegrityMatch: boolean;
  schemaValid: boolean;
  exportedAt: string;
  recordSummary: Record<string, number>;
}

export function runDatabaseBackup(snapshotPayload: Record<string, unknown>): BackupResult {
  if (!fs.existsSync(BACKUPS_ROOT)) {
    fs.mkdirSync(BACKUPS_ROOT, { recursive: true, mode: 0o700 });
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `etude-backup-${stamp}.json.enc`;
  const targetPath = path.resolve(BACKUPS_ROOT, fileName);

  if (!targetPath.startsWith(BACKUPS_ROOT + path.sep)) {
    throw new Error('Invalid backup output path.');
  }

  const exportedAt = new Date().toISOString();
  const serializedPlain = JSON.stringify(
    {
      exportedAt,
      version: '2.0-encrypted',
      data: snapshotPayload,
    },
    null,
    2
  );

  const envelope = encryptBufferEnvelope(
    Buffer.from(serializedPlain, 'utf8'),
    'etude-backup'
  );
  const envelopeText = JSON.stringify(envelope, null, 2);
  const sha256 = crypto.createHash('sha256').update(envelopeText, 'utf8').digest('hex');

  fs.writeFileSync(targetPath, envelopeText, { encoding: 'utf8', mode: 0o600 });
  fs.writeFileSync(
    `${targetPath}.sha256`,
    `${sha256}  ${fileName}\n`,
    { encoding: 'utf8', mode: 0o600 }
  );

  // Rotate backups older than 30 days
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  const now = Date.now();
  for (const entry of fs.readdirSync(BACKUPS_ROOT)) {
    const p = path.resolve(BACKUPS_ROOT, entry);
    if (!p.startsWith(BACKUPS_ROOT + path.sep)) continue;
    const stat = fs.lstatSync(p);
    if (stat.isFile() && now - stat.mtimeMs > thirtyDaysMs) {
      fs.unlinkSync(p);
    }
  }

  return {
    fileName,
    sha256,
    plainSha256: envelope.sha256Plain,
    keyVersion: envelope.keyVersion,
    encrypted: true,
    createdAt: exportedAt,
    sizeBytes: Buffer.byteLength(envelopeText, 'utf8'),
  };
}

export function verifyAndTestRestoreBackup(fileName?: string): BackupVerificationResult {
  if (!fs.existsSync(BACKUPS_ROOT)) {
    throw new Error('Backups directory does not exist.');
  }

  let targetFile = fileName?.trim();
  if (!targetFile) {
    const candidates = fs
      .readdirSync(BACKUPS_ROOT)
      .filter((f) => f.endsWith('.json.enc'))
      .sort()
      .reverse();
    targetFile = candidates[0];
  }

  if (!targetFile || targetFile.includes('/') || targetFile.includes('\\') || targetFile.includes('..')) {
    throw new Error('No valid encrypted backup file found to verify.');
  }

  const targetPath = path.resolve(BACKUPS_ROOT, targetFile);
  if (!targetPath.startsWith(BACKUPS_ROOT + path.sep) || !fs.existsSync(targetPath)) {
    throw new Error('Encrypted backup file not found.');
  }

  const envelopeText = fs.readFileSync(targetPath, 'utf8');
  const sidecarPath = `${targetPath}.sha256`;
  let containerSha256Match = false;
  if (fs.existsSync(sidecarPath)) {
    const expectedHash = fs.readFileSync(sidecarPath, 'utf8').trim().split(/\s+/)[0] || '';
    const actualHash = crypto.createHash('sha256').update(envelopeText, 'utf8').digest('hex');
    containerSha256Match =
      expectedHash.length === actualHash.length &&
      crypto.timingSafeEqual(Buffer.from(expectedHash, 'utf8'), Buffer.from(actualHash, 'utf8'));
  }

  const envelope = JSON.parse(envelopeText) as EncryptedEnvelope;
  const plainBuf = decryptBufferEnvelope(envelope, 'etude-backup');
  const parsed = JSON.parse(plainBuf.toString('utf8')) as {
    exportedAt?: string;
    version?: string;
    data?: Record<string, unknown>;
  };

  const schemaValid = Boolean(
    parsed &&
      typeof parsed.exportedAt === 'string' &&
      typeof parsed.version === 'string' &&
      parsed.data &&
      typeof parsed.data === 'object'
  );

  const recordSummary: Record<string, number> = {};
  if (parsed.data) {
    for (const [k, v] of Object.entries(parsed.data)) {
      if (Array.isArray(v)) {
        recordSummary[k] = v.length;
      } else if (typeof v === 'number') {
        recordSummary[k] = v;
      }
    }
  }

  return {
    verified: containerSha256Match && schemaValid,
    fileName: targetFile,
    keyVersion: envelope.keyVersion,
    containerSha256Match,
    envelopeIntegrityMatch: true,
    schemaValid,
    exportedAt: parsed.exportedAt || '',
    recordSummary,
  };
}

export function listEncryptedBackups(): Array<{
  fileName: string;
  sizeBytes: number;
  createdAt: string;
  sha256: string;
}> {
  if (!fs.existsSync(BACKUPS_ROOT)) {
    return [];
  }
  return fs
    .readdirSync(BACKUPS_ROOT)
    .filter((f) => f.endsWith('.json.enc'))
    .sort()
    .reverse()
    .map((fileName) => {
      const targetPath = path.resolve(BACKUPS_ROOT, fileName);
      const stat = fs.lstatSync(targetPath);
      const sidecarPath = `${targetPath}.sha256`;
      let sha256 = '';
      if (fs.existsSync(sidecarPath)) {
        sha256 = fs.readFileSync(sidecarPath, 'utf8').trim().split(/\s+/)[0] || '';
      } else {
        sha256 = crypto
          .createHash('sha256')
          .update(fs.readFileSync(targetPath, 'utf8'), 'utf8')
          .digest('hex');
      }
      return {
        fileName,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
        sha256,
      };
    });
}

export function readAndDecryptBackup(fileName?: string): {
  fileName: string;
  exportedAt: string;
  data: Record<string, unknown>;
} {
  const verification = verifyAndTestRestoreBackup(fileName);
  if (!verification.verified) {
    throw new Error('Backup integrity verification failed; restore aborted.');
  }
  const targetPath = path.resolve(BACKUPS_ROOT, verification.fileName);
  const envelope = JSON.parse(fs.readFileSync(targetPath, 'utf8')) as EncryptedEnvelope;
  const plainBuf = decryptBufferEnvelope(envelope, 'etude-backup');
  const parsed = JSON.parse(plainBuf.toString('utf8')) as {
    exportedAt?: string;
    data?: Record<string, unknown>;
  };
  return {
    fileName: verification.fileName,
    exportedAt: parsed.exportedAt || '',
    data: parsed.data || {},
  };
}

// Allow standalone CLI execution: `npx tsx scripts/backup.ts [--verify]`
if (
  typeof process !== 'undefined' &&
  process.argv[1] &&
  process.argv[1].endsWith('backup.ts')
) {
  if (process.argv.includes('--verify')) {
    const verification = verifyAndTestRestoreBackup();
    console.log('Backup restore verification:', JSON.stringify(verification, null, 2));
    if (!verification.verified) {
      process.exit(1);
    }
  } else {
    const result = runDatabaseBackup({
      source: 'scheduled-cli-backup',
      note: 'Encrypted snapshot generated via CLI backup script.',
    });
    const verification = verifyAndTestRestoreBackup(result.fileName);
    console.log(
      `Encrypted backup created & verified: ${result.fileName} (SHA-256: ${result.sha256}, verified=${verification.verified})`
    );
  }
}
