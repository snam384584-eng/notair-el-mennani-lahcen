import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import {
  decryptBufferEnvelope,
  encryptBufferEnvelope,
  type EncryptedEnvelope,
} from './crypto.ts';

export const STORAGE_ROOT = path.resolve(process.cwd(), 'storage', 'documents');
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

if (!fs.existsSync(STORAGE_ROOT)) {
  fs.mkdirSync(STORAGE_ROOT, { recursive: true, mode: 0o700 });
}

export const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
});

export const uploadDualOcrMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 3,
  },
});

export type AllowedMime = 'application/pdf' | 'image/jpeg' | 'image/png';

const DANGEROUS_PDF_PATTERNS = [
  /\/JavaScript\b/i,
  /\/JS\b/i,
  /\/Launch\b/i,
  /\/OpenAction\b/i,
  /\/AA\b/i,
  /\/RichMedia\b/i,
  /\/SubmitForm\b/i,
  /\/ImportData\b/i,
];

const POLYGLOT_HTML_SCRIPT_PATTERN = /<\s*(script|iframe|object|embed|svg)\b|javascript:|<\?php/i;

export function validateMagicBytes(
  buffer: Buffer,
  originalName: string
): { valid: boolean; mime?: AllowedMime; ext?: string; reason?: string } {
  if (!buffer || buffer.length < 8) {
    return { valid: false, reason: 'Empty or corrupted file.' };
  }

  const ext = path.extname(originalName).toLowerCase();

  // PDF: %PDF-
  const isPdfMagic =
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d;

  if (isPdfMagic && ext === '.pdf') {
    const asciiScan = buffer.toString('latin1');
    if (DANGEROUS_PDF_PATTERNS.some((re) => re.test(asciiScan))) {
      return {
        valid: false,
        reason:
          'PDF contains active scripts, launch actions, or unsafe embedded actions and was rejected.',
      };
    }
    return { valid: true, mime: 'application/pdf', ext: '.pdf' };
  }

  // JPEG: FF D8 FF
  const isJpegMagic =
    buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (isJpegMagic && (ext === '.jpg' || ext === '.jpeg')) {
    return { valid: true, mime: 'image/jpeg', ext: '.jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  const isPngMagic =
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;
  if (isPngMagic && ext === '.png') {
    return { valid: true, mime: 'image/png', ext: '.png' };
  }

  return {
    valid: false,
    reason: 'Invalid file format. Only verified PDF, JPG, and PNG documents are permitted.',
  };
}

/**
 * Strips EXIF / XMP / Comment metadata segments from JPEG buffers so GPS/device
 * metadata and embedded polyglot payloads are eliminated while image frames stay intact.
 */
function stripJpegUnsafeMetadata(buffer: Buffer): Buffer {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    return buffer;
  }
  const chunks: Buffer[] = [buffer.subarray(0, 2)]; // Keep SOI (FFD8)
  let offset = 2;

  while (offset + 1 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      chunks.push(buffer.subarray(offset));
      break;
    }

    // Skip padding 0xFF bytes
    while (offset < buffer.length && buffer[offset] === 0xff) {
      offset++;
    }
    if (offset >= buffer.length) break;

    const marker = buffer[offset];
    offset++;

    // Start of Scan (DA) or End of Image (D9): copy remainder verbatim
    if (marker === 0xda || marker === 0xd9) {
      chunks.push(Buffer.from([0xff, marker]));
      chunks.push(buffer.subarray(offset));
      break;
    }

    // Standalone markers (RST0-RST7, TEM) have no length
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      chunks.push(Buffer.from([0xff, marker]));
      continue;
    }

    if (offset + 2 > buffer.length) break;
    const segLen = buffer.readUInt16BE(offset);
    if (segLen < 2 || offset + segLen > buffer.length) {
      // Malformed length: stop copying metadata
      break;
    }

    // Strip APP1..APP15 (EXIF/XMP/IPTC, keeping APP0 JFIF) and COM (0xFE) comments
    const isUnsafeMetadataSegment =
      (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;

    if (!isUnsafeMetadataSegment) {
      chunks.push(Buffer.from([0xff, marker]));
      chunks.push(buffer.subarray(offset, offset + segLen));
    }

    offset += segLen;
  }

  return Buffer.concat(chunks);
}

/**
 * Strips PNG ancillary metadata chunks (tEXt, zTXt, iTXt, eXIf, tIME, etc.)
 * preserving critical and color rendering chunks.
 */
function stripPngUnsafeMetadata(buffer: Buffer): Buffer {
  const sig = buffer.subarray(0, 8);
  const kept: Buffer[] = [sig];
  let offset = 8;
  const safeChunks = new Set([
    'IHDR',
    'PLTE',
    'IDAT',
    'IEND',
    'tRNS',
    'gAMA',
    'cHRM',
    'sRGB',
    'iCCP',
    'sBIT',
    'bKGD',
    'hIST',
    'pHYs',
    'sPLT',
  ]);

  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const chunkType = buffer.toString('ascii', offset + 4, offset + 8);
    const totalChunkSize = 12 + length;
    if (offset + totalChunkSize > buffer.length) {
      break;
    }
    if (safeChunks.has(chunkType)) {
      kept.push(buffer.subarray(offset, offset + totalChunkSize));
    }
    offset += totalChunkSize;
    if (chunkType === 'IEND') break;
  }

  return kept.length > 1 ? Buffer.concat(kept) : buffer;
}

export function sanitizeUploadedDocument(
  buffer: Buffer,
  mime: AllowedMime
): { safe: boolean; buffer: Buffer; sha256: string; reason?: string } {
  let cleanBuffer = buffer;

  if (mime === 'image/jpeg') {
    cleanBuffer = stripJpegUnsafeMetadata(buffer);
  } else if (mime === 'image/png') {
    cleanBuffer = stripPngUnsafeMetadata(buffer);
  } else if (mime === 'application/pdf') {
    const textCheck = buffer.toString('latin1');
    if (DANGEROUS_PDF_PATTERNS.some((re) => re.test(textCheck))) {
      return {
        safe: false,
        buffer,
        sha256: '',
        reason: 'PDF rejected due to active script or launch action directives.',
      };
    }
    // Strip trailing HTML/script polyglot appendages after %%EOF if present
    const eofIdx = textCheck.lastIndexOf('%%EOF');
    if (eofIdx >= 0) {
      const trailing = textCheck.slice(eofIdx + 5).trim();
      if (trailing.length > 0 && POLYGLOT_HTML_SCRIPT_PATTERN.test(trailing)) {
        cleanBuffer = buffer.subarray(0, eofIdx + 5);
      }
    }
  }

  // Final polyglot scan on text headers/trailers for images
  if (mime !== 'application/pdf') {
    const headTailScan = cleanBuffer.subarray(0, Math.min(cleanBuffer.length, 4096)).toString('latin1');
    if (POLYGLOT_HTML_SCRIPT_PATTERN.test(headTailScan)) {
      return {
        safe: false,
        buffer,
        sha256: '',
        reason: 'Suspicious script or polyglot content detected in uploaded file.',
      };
    }
  }

  const sha256 = crypto.createHash('sha256').update(cleanBuffer).digest('hex');
  return { safe: true, buffer: cleanBuffer, sha256 };
}

export function sanitizeSegment(input: string): string {
  return input.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'general';
}

export function saveValidatedFile(
  scopeFolder: string,
  buffer: Buffer,
  ext: string,
  mime: AllowedMime = ext === '.pdf' ? 'application/pdf' : ext === '.png' ? 'image/png' : 'image/jpeg'
): { relativePath: string; absolutePath: string; sha256: string } {
  const sanitized = sanitizeUploadedDocument(buffer, mime);
  if (!sanitized.safe) {
    throw new Error(sanitized.reason || 'Document failed security sanitization.');
  }

  const safeFolder = sanitizeSegment(scopeFolder);
  const folderPath = path.resolve(STORAGE_ROOT, safeFolder);

  // Strict path traversal confinement check
  if (!folderPath.startsWith(STORAGE_ROOT + path.sep)) {
    throw new Error('Invalid storage directory scope.');
  }

  if (!fs.existsSync(folderPath)) {
    fs.mkdirSync(folderPath, { recursive: true, mode: 0o700 });
  }

  // Store encrypted-at-rest envelope (.enc) inside private STORAGE_ROOT
  const fileName = `${Date.now()}-${crypto.randomBytes(12).toString('hex')}${ext}.enc`;
  const absolutePath = path.resolve(folderPath, fileName);

  if (!absolutePath.startsWith(folderPath + path.sep)) {
    throw new Error('Invalid storage file path.');
  }

  const envelope = encryptBufferEnvelope(sanitized.buffer, `doc:${safeFolder}`);
  fs.writeFileSync(absolutePath, JSON.stringify(envelope), { encoding: 'utf8', mode: 0o600 });

  return {
    relativePath: `${safeFolder}/${fileName}`,
    absolutePath,
    sha256: sanitized.sha256,
  };
}

export function resolveSafeStoredFile(relativePath: string): string | null {
  if (!relativePath || relativePath.includes('\0')) return null;
  const cleanRel = relativePath.replace(/^\/+/, '');
  const resolved = path.resolve(STORAGE_ROOT, cleanRel);
  if (!resolved.startsWith(STORAGE_ROOT + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  const stat = fs.lstatSync(resolved);
  if (!stat.isFile() || stat.isSymbolicLink()) {
    return null;
  }
  return resolved;
}

export function readStoredFileDecrypted(relativePath: string): {
  buffer: Buffer;
  mimeType: AllowedMime;
  sha256: string;
} | null {
  const absPath = resolveSafeStoredFile(relativePath);
  if (!absPath) return null;

  const isEncrypted = absPath.endsWith('.enc');
  const baseExt = isEncrypted
    ? path.extname(absPath.slice(0, -4)).toLowerCase()
    : path.extname(absPath).toLowerCase();

  const mimeType: AllowedMime =
    baseExt === '.pdf'
      ? 'application/pdf'
      : baseExt === '.png'
      ? 'image/png'
      : 'image/jpeg';

  if (isEncrypted) {
    const scopeFolder = relativePath.split('/')[0] || 'general';
    const envelope = JSON.parse(fs.readFileSync(absPath, 'utf8')) as EncryptedEnvelope;
    const buffer = decryptBufferEnvelope(envelope, `doc:${sanitizeSegment(scopeFolder)}`);
    return { buffer, mimeType, sha256: envelope.sha256Plain };
  }

  const buffer = fs.readFileSync(absPath);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  return { buffer, mimeType, sha256 };
}
