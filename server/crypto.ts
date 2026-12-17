import crypto from 'crypto';

export type StaffRoleJwt = 'NOTARY' | 'CLERC' | 'ACCOUNTANT' | 'ADMIN';

// ---------------------------------------------------------------------------
// 1. KEY MANAGEMENT & VERSIONED KEY RING (AES-256-GCM + Envelope Encryption)
// ---------------------------------------------------------------------------
function deriveAes256Key(rawSecret: string): Buffer {
  const trimmed = rawSecret.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  try {
    const b64 = Buffer.from(trimmed, 'base64');
    if (b64.length === 32 && b64.toString('base64').replace(/=+$/, '') === trimmed.replace(/=+$/, '')) {
      return b64;
    }
  } catch {
    // Fall through to SHA-256 KDF
  }
  return crypto.createHash('sha256').update(trimmed, 'utf8').digest();
}

function loadKeyRing(): { activeVersion: string; keys: Map<string, Buffer> } {
  const keys = new Map<string, Buffer>();
  const ringJson = process.env.FIELD_ENCRYPTION_KEYS_JSON?.trim();
  if (ringJson) {
    try {
      const parsed = JSON.parse(ringJson) as Record<string, string>;
      for (const [ver, secret] of Object.entries(parsed)) {
        if (/^v\d+$/.test(ver) && typeof secret === 'string' && secret.trim().length >= 16) {
          keys.set(ver, deriveAes256Key(secret));
        }
      }
    } catch {
      console.warn('[crypto] Invalid FIELD_ENCRYPTION_KEYS_JSON format; ignoring.');
    }
  }

  const singleRaw = process.env.FIELD_ENCRYPTION_KEY?.trim();
  if (singleRaw && !keys.has('v1')) {
    keys.set('v1', deriveAes256Key(singleRaw));
  }

  if (keys.size === 0) {
    // Ephemeral CSPRNG fallback for local dev preview when env secret is unset
    console.warn(
      '[crypto] WARNING: FIELD_ENCRYPTION_KEY is not set; using ephemeral key (encrypted data will not survive server restarts).'
    );
    keys.set('v1', crypto.randomBytes(32));
  }

  const requestedVersion = process.env.FIELD_ENCRYPTION_KEY_VERSION?.trim();
  const activeVersion =
    requestedVersion && keys.has(requestedVersion)
      ? requestedVersion
      : Array.from(keys.keys()).sort().pop() || 'v1';

  return { activeVersion, keys };
}

const KEY_RING = loadKeyRing();

const hasConfiguredJwtSecret =
  Boolean(process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 32);
if (!hasConfiguredJwtSecret) {
  console.warn(
    '[crypto] WARNING: JWT_SECRET is unset or < 32 chars; using ephemeral session signing key.'
  );
}
const JWT_SECRET = hasConfiguredJwtSecret
  ? Buffer.from(process.env.JWT_SECRET!.trim(), 'utf8')
  : crypto.randomBytes(32);

const hasConfiguredSignedUrlSecret = Boolean(
  process.env.SIGNED_URL_SECRET && process.env.SIGNED_URL_SECRET.trim().length >= 32
);
if (!hasConfiguredSignedUrlSecret) {
  console.warn(
    '[crypto] WARNING: SIGNED_URL_SECRET is unset or < 32 chars; using ephemeral signed-URL key.'
  );
}
const SIGNED_URL_SECRET = hasConfiguredSignedUrlSecret
  ? Buffer.from(process.env.SIGNED_URL_SECRET!.trim(), 'utf8')
  : crypto.randomBytes(32);

function getActiveFieldKey(): { version: string; key: Buffer } {
  const key = KEY_RING.keys.get(KEY_RING.activeVersion);
  if (!key) {
    throw new Error('Active field encryption key unavailable.');
  }
  return { version: KEY_RING.activeVersion, key };
}

export function getActiveEncryptionVersion(): string {
  return KEY_RING.activeVersion;
}

export function registerKeyVersionForRotation(version: string, rawSecret: string): void {
  if (!/^v\d+$/.test(version)) {
    throw new Error('Key version must match pattern v<number> (e.g. v2).');
  }
  if (!rawSecret || rawSecret.trim().length < 16) {
    throw new Error('Encryption key material must be at least 16 characters.');
  }
  KEY_RING.keys.set(version, deriveAes256Key(rawSecret));
}

export function setActiveKeyVersion(version: string): void {
  if (!KEY_RING.keys.has(version)) {
    throw new Error(`Encryption key version '${version}' is not loaded in key ring.`);
  }
  KEY_RING.activeVersion = version;
}

const BLIND_INDEX_KEY: Buffer = crypto
  .createHash('sha256')
  .update(
    Buffer.concat([
      KEY_RING.keys.get('v1') || getActiveFieldKey().key,
      Buffer.from(':cin-blind-index'),
    ])
  )
  .digest();

// ---------------------------------------------------------------------------
// 2. FIELD-LEVEL AES-256-GCM ENCRYPTION WITH KEY VERSIONING & ROTATION
// ---------------------------------------------------------------------------
export function encryptField(plaintext: string, aadContext = 'notary-field'): string {
  const { version, key } = getActiveFieldKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(`${version}:${aadContext}`, 'utf8'));
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `enc:${version}:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptField(ciphertext: string, aadContext = 'notary-field'): string | null {
  if (!ciphertext || typeof ciphertext !== 'string') {
    return null;
  }
  if (!ciphertext.startsWith('enc:')) {
    // Fail closed: reject unencrypted or malformed payloads instead of passing through
    return null;
  }
  try {
    const parts = ciphertext.split(':');
    if (parts.length !== 5) return null;
    const [, version, ivB64, tagB64, dataB64] = parts;
    const key = KEY_RING.keys.get(version);
    if (!key) return null;

    const iv = Buffer.from(ivB64, 'base64');
    const tag = Buffer.from(tagB64, 'base64');
    const data = Buffer.from(dataB64, 'base64');
    if (iv.length !== 12 || tag.length !== 16) return null;

    // Support both AAD-bound payloads and legacy v1 payloads encrypted without AAD
    for (const useAad of [true, false]) {
      try {
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
        if (useAad) {
          decipher.setAAD(Buffer.from(`${version}:${aadContext}`, 'utf8'));
        }
        decipher.setAuthTag(tag);
        const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
        return decrypted.toString('utf8');
      } catch {
        // Try fallback without AAD only for legacy v1 records
        if (version !== 'v1' || !useAad) break;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function rotateEncryptedField(ciphertext: string, aadContext = 'notary-field'): string | null {
  const plain = decryptField(ciphertext, aadContext);
  if (plain === null) return null;
  return encryptField(plain, aadContext);
}

// ---------------------------------------------------------------------------
// 3. ENVELOPE ENCRYPTION (DEK wrapped by Versioned KEK) FOR FILES & BACKUPS
// ---------------------------------------------------------------------------
export interface EncryptedEnvelope {
  format: 'etude-envelope-v1';
  keyVersion: string;
  wrappedDekB64: string;
  dekIvB64: string;
  dekTagB64: string;
  payloadIvB64: string;
  payloadTagB64: string;
  ciphertextB64: string;
  sha256Plain: string;
}

export function encryptBufferEnvelope(
  plainBuffer: Buffer,
  aadContext = 'etude-storage'
): EncryptedEnvelope {
  const { version, key: kek } = getActiveFieldKey();
  const dek = crypto.randomBytes(32);

  // Encrypt payload with random DEK
  const payloadIv = crypto.randomBytes(12);
  const payloadCipher = crypto.createCipheriv('aes-256-gcm', dek, payloadIv);
  payloadCipher.setAAD(Buffer.from(`${version}:${aadContext}:payload`, 'utf8'));
  const ciphertext = Buffer.concat([payloadCipher.update(plainBuffer), payloadCipher.final()]);
  const payloadTag = payloadCipher.getAuthTag();

  // Wrap DEK with KEK
  const dekIv = crypto.randomBytes(12);
  const dekCipher = crypto.createCipheriv('aes-256-gcm', kek, dekIv);
  dekCipher.setAAD(Buffer.from(`${version}:${aadContext}:dek`, 'utf8'));
  const wrappedDek = Buffer.concat([dekCipher.update(dek), dekCipher.final()]);
  const dekTag = dekCipher.getAuthTag();

  const sha256Plain = crypto.createHash('sha256').update(plainBuffer).digest('hex');

  return {
    format: 'etude-envelope-v1',
    keyVersion: version,
    wrappedDekB64: wrappedDek.toString('base64'),
    dekIvB64: dekIv.toString('base64'),
    dekTagB64: dekTag.toString('base64'),
    payloadIvB64: payloadIv.toString('base64'),
    payloadTagB64: payloadTag.toString('base64'),
    ciphertextB64: ciphertext.toString('base64'),
    sha256Plain,
  };
}

export function decryptBufferEnvelope(
  envelope: EncryptedEnvelope,
  aadContext = 'etude-storage'
): Buffer {
  if (!envelope || envelope.format !== 'etude-envelope-v1') {
    throw new Error('Invalid encrypted envelope format.');
  }
  const kek = KEY_RING.keys.get(envelope.keyVersion);
  if (!kek) {
    throw new Error(`Unknown encryption key version: ${envelope.keyVersion}`);
  }

  const dekDecipher = crypto.createDecipheriv(
    'aes-256-gcm',
    kek,
    Buffer.from(envelope.dekIvB64, 'base64')
  );
  dekDecipher.setAAD(Buffer.from(`${envelope.keyVersion}:${aadContext}:dek`, 'utf8'));
  dekDecipher.setAuthTag(Buffer.from(envelope.dekTagB64, 'base64'));
  const dek = Buffer.concat([
    dekDecipher.update(Buffer.from(envelope.wrappedDekB64, 'base64')),
    dekDecipher.final(),
  ]);

  const payloadDecipher = crypto.createDecipheriv(
    'aes-256-gcm',
    dek,
    Buffer.from(envelope.payloadIvB64, 'base64')
  );
  payloadDecipher.setAAD(Buffer.from(`${envelope.keyVersion}:${aadContext}:payload`, 'utf8'));
  payloadDecipher.setAuthTag(Buffer.from(envelope.payloadTagB64, 'base64'));
  const plain = Buffer.concat([
    payloadDecipher.update(Buffer.from(envelope.ciphertextB64, 'base64')),
    payloadDecipher.final(),
  ]);

  const digest = crypto.createHash('sha256').update(plain).digest('hex');
  if (!crypto.timingSafeEqual(Buffer.from(digest, 'utf8'), Buffer.from(envelope.sha256Plain, 'utf8'))) {
    throw new Error('Envelope integrity hash mismatch.');
  }

  return plain;
}

// ---------------------------------------------------------------------------
// 4. BLIND INDEXING & DISPLAY MASKING
// ---------------------------------------------------------------------------
export function hmacBlindIndex(value: string): string {
  const normalized = value.trim().toUpperCase().replace(/\s+/g, '');
  return crypto
    .createHmac('sha256', BLIND_INDEX_KEY)
    .update(normalized)
    .digest('hex');
}

export function maskCin(cin: string): string {
  const clean = cin.trim().toUpperCase();
  if (clean.length <= 4) return '****';
  return `${clean.slice(0, 2)}${'*'.repeat(Math.max(2, clean.length - 4))}${clean.slice(-2)}`;
}

export function maskReferenceNote(note: string): string {
  const clean = note.trim();
  if (clean.length <= 6) return '******';
  return `${clean.slice(0, 4)}****${clean.slice(-2)}`;
}

export function generateHighEntropyToken(byteLength = 24, prefix = ''): string {
  const token = crypto.randomBytes(byteLength).toString('base64url');
  return prefix ? `${prefix}${token}` : token;
}

// ---------------------------------------------------------------------------
// 5. SHORT-LIVED ACCESS JWT & SCOPED SIGNED FILE LINKS
// ---------------------------------------------------------------------------
export interface SessionJwtPayload {
  jti: string;
  sid: string;
  uid: string;
  email: string;
  role: StaffRoleJwt;
  fullName: string;
  mfaVerified: boolean;
  tokenEpoch: number;
  iat: number;
  exp: number;
}

function base64UrlEncode(buf: Buffer | string): string {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(str: string): Buffer {
  const padded = str + '==='.slice((str.length + 3) % 4);
  return Buffer.from(padded.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

export function signSessionJwt(
  payload: Omit<SessionJwtPayload, 'jti' | 'sid' | 'mfaVerified' | 'tokenEpoch' | 'iat' | 'exp'> & {
    jti?: string;
    sid?: string;
    mfaVerified?: boolean;
    tokenEpoch?: number;
  },
  ttlSeconds = 900 // Short-lived 15-minute access token by default
): string {
  const now = Math.floor(Date.now() / 1000);
  const fullPayload: SessionJwtPayload = {
    jti: payload.jti || crypto.randomBytes(12).toString('hex'),
    sid: payload.sid || crypto.randomBytes(12).toString('hex'),
    uid: payload.uid,
    email: payload.email,
    role: payload.role,
    fullName: payload.fullName,
    mfaVerified: payload.mfaVerified ?? false,
    tokenEpoch: payload.tokenEpoch ?? 1,
    iat: now,
    exp: now + ttlSeconds,
  };
  const headerB64 = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadB64 = base64UrlEncode(JSON.stringify(fullPayload));
  const signature = crypto
    .createHmac('sha256', JWT_SECRET)
    .update(`${headerB64}.${payloadB64}`)
    .digest();
  return `${headerB64}.${payloadB64}.${base64UrlEncode(signature)}`;
}

export function verifySessionJwt(token: string): SessionJwtPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as { alg?: string; typ?: string };
    if (header.alg !== 'HS256' || header.typ !== 'JWT') return null;

    const expectedSig = crypto
      .createHmac('sha256', JWT_SECRET)
      .update(`${headerB64}.${payloadB64}`)
      .digest();
    const actualSig = base64UrlDecode(sigB64);
    if (
      expectedSig.length !== actualSig.length ||
      !crypto.timingSafeEqual(expectedSig, actualSig)
    ) {
      return null;
    }
    const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as SessionJwtPayload;
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    if (!payload.uid || !payload.role || !payload.jti || !payload.sid) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function createSignedFilePath(
  relativePath: string,
  ttlSeconds = 180,
  scope?: { uid?: string; dossierId?: string }
): string {
  const safeTtl = Math.min(600, Math.max(30, Math.floor(ttlSeconds)));
  const exp = Math.floor(Date.now() / 1000) + safeTtl;
  const uid = scope?.uid || 'portal';
  const dossierId = scope?.dossierId || 'general';
  const nonce = crypto.randomBytes(8).toString('hex');
  const sig = crypto
    .createHmac('sha256', SIGNED_URL_SECRET)
    .update(`${relativePath}:${exp}:${uid}:${dossierId}:${nonce}`)
    .digest('hex');
  const params = new URLSearchParams({
    file: relativePath,
    exp: String(exp),
    uid,
    dossierId,
    nonce,
    sig,
  });
  return `/api/files/signed?${params.toString()}`;
}

export function verifySignedFileSignature(
  relativePath: string,
  expStr: string,
  sigHex: string,
  scope?: { uid?: string; dossierId?: string; nonce?: string }
): boolean {
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const uid = scope?.uid || 'portal';
  const dossierId = scope?.dossierId || 'general';
  const nonce = scope?.nonce || '';
  const expected = crypto
    .createHmac('sha256', SIGNED_URL_SECRET)
    .update(`${relativePath}:${exp}:${uid}:${dossierId}:${nonce}`)
    .digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(sigHex, 'utf8');
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}
