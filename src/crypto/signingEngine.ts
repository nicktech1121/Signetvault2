import type { PublicKeyJwkMap } from '../types';

const DB_NAME = 'signetvault_keystore';
const STORE_NAME = 'signing_keys';

function openKeyStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'keyId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function savePrivateKey(keyId: string, privateKey: CryptoKey): Promise<void> {
  const db = await openKeyStore();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put({ keyId, privateKey });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadPrivateKey(keyId: string): Promise<CryptoKey | null> {
  const db = await openKeyStore();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(keyId);
    req.onsuccess = () => {
      const record = req.result as { keyId: string; privateKey: CryptoKey } | undefined;
      resolve(record?.privateKey ?? null);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function hasLocalPrivateKey(keyId: string): Promise<boolean> {
  try {
    const key = await loadPrivateKey(keyId);
    return key !== null;
  } catch {
    return false;
  }
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export async function sha256Hex(input: string | ArrayBuffer | Uint8Array): Promise<string> {
  let data: Uint8Array;
  if (typeof input === 'string') {
    data = new TextEncoder().encode(input);
  } else if (input instanceof ArrayBuffer) {
    data = new Uint8Array(input);
  } else {
    data = input;
  }
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return bytesToHex(new Uint8Array(digest));
}

export async function generateDeviceSigningKey(keyId: string): Promise<{
  publicKeyJwk: PublicKeyJwkMap;
  fingerprint: string;
}> {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: 'ECDSA',
      namedCurve: 'P-256',
    },
    false,
    ['sign', 'verify'],
  );

  await savePrivateKey(keyId, keyPair.privateKey);
  const rawJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  if (!rawJwk.x || !rawJwk.y || rawJwk.kty !== 'EC' || rawJwk.crv !== 'P-256') {
    throw new Error('Generated public key did not match ECDSA P-256 JWK format.');
  }

  const publicKeyJwk: PublicKeyJwkMap = {
    kty: 'EC',
    crv: 'P-256',
    x: rawJwk.x,
    y: rawJwk.y,
    ext: true,
    key_ops: ['verify'],
  };

  const fingerprint = await sha256Hex(
    `${publicKeyJwk.kty}:${publicKeyJwk.crv}:${publicKeyJwk.x}:${publicKeyJwk.y}`,
  );

  return { publicKeyJwk, fingerprint };
}

export function buildCanonicalSigningPayload(params: {
  documentHash: string;
  docId: string;
  orgId: string;
  signerUid: string;
  signedAtIso: string;
  pdfPageContentHash?: string;
}): string {
  const parts = [
    'SIGNETVAULT_V1',
    params.orgId,
    params.docId,
    params.signerUid,
    params.documentHash,
    params.signedAtIso,
  ];
  if (params.pdfPageContentHash) {
    parts.push(params.pdfPageContentHash);
  }
  return parts.join('|');
}

export async function signCanonicalPayload(
  keyId: string,
  canonicalPayload: string,
): Promise<string> {
  const privateKey = await loadPrivateKey(keyId);
  if (!privateKey) {
    throw new Error(
      'Private signing key not found in this browser keystore. Generate or select an active device key.',
    );
  }
  const encoded = new TextEncoder().encode(canonicalPayload);
  const signatureBuffer = await crypto.subtle.sign(
    {
      name: 'ECDSA',
      hash: { name: 'SHA-256' },
    },
    privateKey,
    encoded,
  );
  return bytesToBase64(new Uint8Array(signatureBuffer));
}

export interface VerificationResult {
  valid: boolean;
  signatureValid: boolean;
  hashMatched: boolean | null;
  pdfPageMatched: boolean | null;
  payloadBound: boolean;
  computedHash: string | null;
  keyFingerprint: string;
  reason: string;
}

export async function verifyCryptographicSignature(params: {
  publicKeyJwk: PublicKeyJwkMap;
  signatureB64: string;
  signedPayload: string;
  expectedDocumentHash: string;
  candidateContent?: string | ArrayBuffer | null;
  candidatePdfPageHash?: string | null;
  revoked?: boolean;
}): Promise<VerificationResult> {
  const keyFingerprint = await sha256Hex(
    `${params.publicKeyJwk.kty}:${params.publicKeyJwk.crv}:${params.publicKeyJwk.x}:${params.publicKeyJwk.y}`,
  );

  let computedHash: string | null = null;
  let hashMatched: boolean | null = null;

  if (params.candidateContent !== undefined && params.candidateContent !== null) {
    computedHash = await sha256Hex(params.candidateContent);
    hashMatched = computedHash === params.expectedDocumentHash;
  }

  const payloadParts = params.signedPayload.split('|');
  const payloadBound =
    (payloadParts.length === 6 || payloadParts.length === 7) &&
    payloadParts[0] === 'SIGNETVAULT_V1' &&
    payloadParts[4] === params.expectedDocumentHash;

  let pdfPageMatched: boolean | null = null;
  if (params.candidatePdfPageHash && payloadParts.length === 7) {
    pdfPageMatched = payloadParts[6] === params.candidatePdfPageHash;
  }

  let signatureValid = false;
  try {
    const publicKey = await crypto.subtle.importKey(
      'jwk',
      {
        kty: params.publicKeyJwk.kty,
        crv: params.publicKeyJwk.crv,
        x: params.publicKeyJwk.x,
        y: params.publicKeyJwk.y,
        ext: true,
      },
      {
        name: 'ECDSA',
        namedCurve: 'P-256',
      },
      true,
      ['verify'],
    );
    const sigBytes = base64ToBytes(params.signatureB64);
    const sigCopy = new Uint8Array(sigBytes.byteLength);
    sigCopy.set(sigBytes);
    const payloadBytes = new TextEncoder().encode(params.signedPayload);
    signatureValid = await crypto.subtle.verify(
      {
        name: 'ECDSA',
        hash: { name: 'SHA-256' },
      },
      publicKey,
      sigCopy.buffer,
      payloadBytes,
    );
  } catch {
    signatureValid = false;
  }

  if (params.revoked) {
    return {
      valid: false,
      signatureValid,
      hashMatched,
      pdfPageMatched,
      payloadBound,
      computedHash,
      keyFingerprint,
      reason: 'Certificate or workflow has been revoked by an organization administrator.',
    };
  }

  if (hashMatched === false) {
    return {
      valid: false,
      signatureValid,
      hashMatched,
      pdfPageMatched,
      payloadBound,
      computedHash,
      keyFingerprint,
      reason: 'Document integrity mismatch: supplied document SHA-256 digest differs from signed digest.',
    };
  }

  if (pdfPageMatched === false) {
    return {
      valid: false,
      signatureValid,
      hashMatched,
      pdfPageMatched,
      payloadBound,
      computedHash,
      keyFingerprint,
      reason: 'PDF page content mismatch: page streams inside this PDF were modified after signing.',
    };
  }

  if (!payloadBound) {
    return {
      valid: false,
      signatureValid,
      hashMatched,
      pdfPageMatched,
      payloadBound,
      computedHash,
      keyFingerprint,
      reason: 'Signed payload does not bind cleanly to the expected document hash.',
    };
  }

  if (!signatureValid) {
    return {
      valid: false,
      signatureValid,
      hashMatched,
      pdfPageMatched,
      payloadBound,
      computedHash,
      keyFingerprint,
      reason: 'ECDSA P-256 cryptographic signature check failed against the public key.',
    };
  }

  return {
    valid: true,
    signatureValid: true,
    hashMatched,
    pdfPageMatched,
    payloadBound: true,
    computedHash,
    keyFingerprint,
    reason:
      hashMatched === true
        ? 'Verified: original document SHA-256 digest and ECDSA P-256 signature match.'
        : pdfPageMatched === true
          ? 'Verified: signed PDF metadata signature and PDF page content streams are authentic and unmodified.'
          : 'Verified: ECDSA P-256 cryptographic signature and certificate payload are authentic.',
  };
}
