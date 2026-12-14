import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFString,
  StandardFonts,
  rgb,
} from 'pdf-lib';
import { sha256Hex } from './signingEngine';
import type { PublicKeyJwkMap } from '../types';

const FILE_DB_NAME = 'signetvault_file_cache';
const FILE_STORE_NAME = 'original_files';

export interface CachedDocumentFile {
  docId: string;
  fileName: string;
  mimeType: string;
  bytes: ArrayBuffer;
}

export interface EmbeddedSignatureEntry {
  signerUid: string;
  signerName: string;
  roleLabel: string;
  order: number;
  certificateId: string;
  signatureB64: string;
  signedPayload: string;
  publicKeyJwk: PublicKeyJwkMap;
  keyFingerprint: string;
  signedAtIso: string;
  algorithm: 'ECDSA-P256-SHA256';
}

export interface EmbeddedSignatureManifest {
  format: 'SIGNETVAULT_PDF_METADATA_V1' | 'SIGNETVAULT_DETACHED_SIGNATURE_V1';
  orgId: string;
  orgName: string;
  docId: string;
  documentTitle: string;
  originalFileName: string;
  originalFileSize: number;
  originalMimeType: string;
  documentHash: string;
  pdfPageContentHash?: string;
  signatures: EmbeddedSignatureEntry[];
  generatedAtIso: string;
}

export function isPdfDocument(fileName: string, mimeType?: string): boolean {
  return (
    mimeType === 'application/pdf' ||
    fileName.trim().toLowerCase().endsWith('.pdf')
  );
}

function openFileCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(FILE_DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(FILE_STORE_NAME)) {
        db.createObjectStore(FILE_STORE_NAME, { keyPath: 'docId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveCachedDocumentFile(entry: CachedDocumentFile): Promise<void> {
  const db = await openFileCacheDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(FILE_STORE_NAME, 'readwrite');
    tx.objectStore(FILE_STORE_NAME).put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getCachedDocumentFile(
  docId: string,
): Promise<CachedDocumentFile | null> {
  try {
    const db = await openFileCacheDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(FILE_STORE_NAME, 'readonly');
      const req = tx.objectStore(FILE_STORE_NAME).get(docId);
      req.onsuccess = () => resolve((req.result as CachedDocumentFile | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function computePdfPageContentHash(
  pdfBytes: ArrayBuffer | Uint8Array,
): Promise<string> {
  const doc = await PDFDocument.load(pdfBytes, {
    updateMetadata: false,
    ignoreEncryption: true,
  });

  const chunks: Uint8Array[] = [];
  const encoder = new TextEncoder();

  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    chunks.push(encoder.encode(`${width}x${height}|`));
    const rawContents = page.node.get(PDFName.of('Contents'));
    const items =
      rawContents instanceof PDFArray
        ? rawContents.asArray()
        : rawContents
          ? [rawContents]
          : [];

    for (const item of items) {
      const resolved = item instanceof PDFRef ? doc.context.lookup(item) : item;
      if (resolved instanceof PDFRawStream) {
        chunks.push(resolved.contents);
      } else if (resolved) {
        chunks.push(encoder.encode(resolved.toString()));
      }
    }
  }

  const totalLength = chunks.reduce((sum, c) => sum + c.length, 0);
  const combined = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.length;
  }

  return sha256Hex(combined);
}

/**
 * Generates a new publicly shareable PDF with cryptographic signature metadata embedded
 * inside the PDF Info dictionary and Keywords, without adding any visual seals or annotations.
 */
export async function createSignedPdfWithMetadata(
  originalPdfBytes: ArrayBuffer | Uint8Array,
  manifest: EmbeddedSignatureManifest,
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(originalPdfBytes, {
    updateMetadata: false,
    ignoreEncryption: true,
  });

  // Preserve original title if present, otherwise use workflow title
  if (!pdfDoc.getTitle()) {
    pdfDoc.setTitle(manifest.documentTitle);
  }
  pdfDoc.setSubject(
    `SignetVault Cryptographic Signature | SHA-256: ${manifest.documentHash} | Org: ${manifest.orgName}`,
  );
  pdfDoc.setProducer('SignetVault ECDSA-P256 Metadata Signer');
  pdfDoc.setCreator(`SignetVault (${manifest.orgName})`);

  const existingKeywordsRaw = pdfDoc.getKeywords();
  const existingKeywords = existingKeywordsRaw
    ? existingKeywordsRaw
        .split(/[,;]\s*/)
        .map((k) => k.trim())
        .filter((k) => k.length > 0 && !k.startsWith('SignetVault'))
    : [];

  const certTags = manifest.signatures.map(
    (s) => `SignetVault-Cert:${s.certificateId}`,
  );
  pdfDoc.setKeywords([
    ...existingKeywords,
    'SignetVault-Verified-Metadata',
    `SignetVault-SHA256:${manifest.documentHash}`,
    ...certTags,
  ]);

  const infoRef = pdfDoc.context.trailerInfo.Info;
  if (infoRef) {
    const infoDict = pdfDoc.context.lookup(infoRef, PDFDict);
    infoDict.set(
      PDFName.of('SignetVaultProof'),
      PDFString.of(JSON.stringify(manifest)),
    );
    infoDict.set(
      PDFName.of('SignetVaultOriginalSHA256'),
      PDFString.of(manifest.documentHash),
    );
  }

  return pdfDoc.save();
}

export async function extractSignedPdfMetadata(pdfBytes: ArrayBuffer | Uint8Array): Promise<{
  manifest: EmbeddedSignatureManifest | null;
  pageContentHash: string | null;
  pdfMetadataSummary: {
    title?: string;
    subject?: string;
    producer?: string;
    keywords?: string;
    pageCount: number;
  };
}> {
  const pdfDoc = await PDFDocument.load(pdfBytes, {
    updateMetadata: false,
    ignoreEncryption: true,
  });

  const pageContentHash = await computePdfPageContentHash(pdfBytes);

  let manifest: EmbeddedSignatureManifest | null = null;
  const infoRef = pdfDoc.context.trailerInfo.Info;
  if (infoRef) {
    const infoDict = pdfDoc.context.lookup(infoRef, PDFDict);
    const proofObj = infoDict.lookup(PDFName.of('SignetVaultProof'));
    if (proofObj instanceof PDFString) {
      try {
        manifest = JSON.parse(proofObj.decodeText()) as EmbeddedSignatureManifest;
      } catch {
        manifest = null;
      }
    }
  }

  return {
    manifest,
    pageContentHash,
    pdfMetadataSummary: {
      title: pdfDoc.getTitle(),
      subject: pdfDoc.getSubject(),
      producer: pdfDoc.getProducer(),
      keywords: pdfDoc.getKeywords(),
      pageCount: pdfDoc.getPageCount(),
    },
  };
}

export function createDetachedSignatureBundle(
  manifest: Omit<EmbeddedSignatureManifest, 'format' | 'pdfPageContentHash'>,
): EmbeddedSignatureManifest {
  return {
    ...manifest,
    format: 'SIGNETVAULT_DETACHED_SIGNATURE_V1',
  };
}

export async function generateSamplePdfDocument(
  title: string,
  paragraphs: string[],
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595, 842]);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

  let y = 780;
  page.drawText(title, {
    x: 56,
    y,
    size: 16,
    font: fontBold,
    color: rgb(0.08, 0.12, 0.2),
  });
  y -= 32;

  for (const para of paragraphs) {
    const words = para.split(' ');
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (candidate.length > 78) {
        page.drawText(line, {
          x: 56,
          y,
          size: 11,
          font: fontRegular,
          color: rgb(0.2, 0.25, 0.33),
        });
        y -= 18;
        line = word;
      } else {
        line = candidate;
      }
    }
    if (line) {
      page.drawText(line, {
        x: 56,
        y,
        size: 11,
        font: fontRegular,
        color: rgb(0.2, 0.25, 0.33),
      });
      y -= 24;
    }
  }

  pdfDoc.setTitle(title);
  return pdfDoc.save();
}

export function triggerFileDownload(
  data: Uint8Array | ArrayBuffer | string,
  fileName: string,
  mimeType: string,
): void {
  let blobPart: BlobPart;
  if (typeof data === 'string') {
    blobPart = data;
  } else if (data instanceof Uint8Array) {
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    blobPart = copy.buffer;
  } else {
    blobPart = data;
  }
  const blob = new Blob([blobPart], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
