import { useEffect, useState } from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  FileCheck2,
  FileText,
  FileUp,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  type EmbeddedSignatureEntry,
  type EmbeddedSignatureManifest,
  extractSignedPdfMetadata,
} from '../crypto/documentPackage';
import {
  verifyCryptographicSignature,
  type VerificationResult,
} from '../crypto/signingEngine';
import {
  lookupVerificationCertificate,
  recordVerificationAudit,
} from '../services/firestoreService';
import type { OrganizationMember, VerificationCertificate } from '../types';

interface VerifyPortalViewProps {
  initialCertId?: string;
  activeOrgId?: string;
  activeMember?: OrganizationMember | null;
}

interface ManifestVerificationSummary {
  manifest: EmbeddedSignatureManifest;
  pdfMetadataSummary?: {
    title?: string;
    subject?: string;
    producer?: string;
    keywords?: string;
    pageCount: number;
  };
  signerResults: Array<{
    entry: EmbeddedSignatureEntry;
    result: VerificationResult;
    revokedInRegistry: boolean;
  }>;
  allValid: boolean;
}

export function VerifyPortalView({
  initialCertId,
  activeOrgId,
  activeMember,
}: VerifyPortalViewProps) {
  const [mode, setMode] = useState<'signed_pdf' | 'detached_pair' | 'registry'>(
    initialCertId ? 'registry' : 'signed_pdf',
  );

  // Mode: Signed PDF
  const [signedPdfName, setSignedPdfName] = useState<string | null>(null);
  const [signedPdfBytes, setSignedPdfBytes] = useState<ArrayBuffer | null>(null);
  const [optionalUnsignedPdfBytes, setOptionalUnsignedPdfBytes] = useState<ArrayBuffer | null>(null);
  const [optionalUnsignedPdfName, setOptionalUnsignedPdfName] = useState<string | null>(null);

  // Mode: Detached Pair (Original Doc + .sig.json)
  const [pairOriginalBytes, setPairOriginalBytes] = useState<ArrayBuffer | null>(null);
  const [pairOriginalName, setPairOriginalName] = useState<string | null>(null);
  const [pairSigBundle, setPairSigBundle] = useState<EmbeddedSignatureManifest | null>(null);
  const [pairSigFileName, setPairSigFileName] = useState<string | null>(null);

  const [manifestReport, setManifestReport] = useState<ManifestVerificationSummary | null>(null);

  // Mode: Registry Certificate ID
  const [certIdInput, setCertIdInput] = useState(initialCertId || '');
  const [loadedCert, setLoadedCert] = useState<VerificationCertificate | null>(null);
  const [candidateFileBytes, setCandidateFileBytes] = useState<ArrayBuffer | null>(null);
  const [candidateFileName, setCandidateFileName] = useState<string | null>(null);
  const [registryVerification, setRegistryVerification] = useState<VerificationResult | null>(null);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function verifyManifestEntries(
    manifest: EmbeddedSignatureManifest,
    candidateFileBuffer: ArrayBuffer | null,
    candidatePdfPageHash: string | null,
    pdfMetadataSummary?: ManifestVerificationSummary['pdfMetadataSummary'],
  ): Promise<ManifestVerificationSummary> {
    const signerResults: ManifestVerificationSummary['signerResults'] = [];

    for (const entry of manifest.signatures) {
      let revokedInRegistry = false;
      try {
        const regCert = await lookupVerificationCertificate(entry.certificateId);
        if (regCert?.revoked) {
          revokedInRegistry = true;
        }
      } catch {
        // Offline or unreachable registry falls back to cryptographic check
      }

      const result = await verifyCryptographicSignature({
        publicKeyJwk: entry.publicKeyJwk,
        signatureB64: entry.signatureB64,
        signedPayload: entry.signedPayload,
        expectedDocumentHash: manifest.documentHash,
        candidateContent: candidateFileBuffer,
        candidatePdfPageHash,
        revoked: revokedInRegistry,
      });

      signerResults.push({ entry, result, revokedInRegistry });
    }

    const allValid =
      signerResults.length > 0 && signerResults.every((item) => item.result.valid);

    if (activeOrgId && activeMember && activeMember.permissions.canVerifyDocuments) {
      void recordVerificationAudit(
        activeOrgId,
        activeMember,
        `${manifest.documentTitle} (${manifest.format})`,
      );
    }

    return {
      manifest,
      pdfMetadataSummary,
      signerResults,
      allValid,
    };
  }

  async function runSignedPdfCheck(
    pdfBytes: ArrayBuffer,
    unsignedBytes: ArrayBuffer | null,
  ) {
    setLoading(true);
    setErrorMsg(null);
    setManifestReport(null);
    try {
      const extracted = await extractSignedPdfMetadata(pdfBytes);
      if (!extracted.manifest) {
        setErrorMsg(
          'No SignetVault cryptographic metadata was found inside this PDF. Ensure you uploaded the metadata-signed PDF.',
        );
        return;
      }
      const report = await verifyManifestEntries(
        extracted.manifest,
        unsignedBytes,
        extracted.pageContentHash,
        extracted.pdfMetadataSummary,
      );
      setManifestReport(report);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to parse or verify the uploaded PDF.',
      );
    } finally {
      setLoading(false);
    }
  }

  async function runDetachedPairCheck(
    origBytes: ArrayBuffer | null,
    bundle: EmbeddedSignatureManifest | null,
  ) {
    if (!bundle) return;
    setLoading(true);
    setErrorMsg(null);
    setManifestReport(null);
    try {
      const report = await verifyManifestEntries(bundle, origBytes, null);
      setManifestReport(report);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to verify detached signature bundle.',
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleSignedPdfUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    setSignedPdfName(file.name);
    setSignedPdfBytes(buffer);
    await runSignedPdfCheck(buffer, optionalUnsignedPdfBytes);
  }

  async function handleOptionalUnsignedPdfUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    setOptionalUnsignedPdfName(file.name);
    setOptionalUnsignedPdfBytes(buffer);
    if (signedPdfBytes) {
      await runSignedPdfCheck(signedPdfBytes, buffer);
    }
  }

  async function handlePairOriginalUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    setPairOriginalName(file.name);
    setPairOriginalBytes(buffer);
    if (pairSigBundle) {
      await runDetachedPairCheck(buffer, pairSigBundle);
    }
  }

  async function handlePairSigUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as EmbeddedSignatureManifest;
      if (!parsed.documentHash || !Array.isArray(parsed.signatures)) {
        throw new Error('Selected file is not a valid SignetVault .sig.json signature bundle.');
      }
      setPairSigFileName(file.name);
      setPairSigBundle(parsed);
      await runDetachedPairCheck(pairOriginalBytes, parsed);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Could not parse detached signature file.',
      );
    }
  }

  async function handleLookupCertificate(targetId?: string) {
    const id = (targetId ?? certIdInput).trim();
    if (!id) {
      setErrorMsg('Enter a Certificate ID (e.g., cert_...).');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    setRegistryVerification(null);
    try {
      const cert = await lookupVerificationCertificate(id);
      if (!cert) {
        setLoadedCert(null);
        setErrorMsg('No verification certificate found for that ID.');
        return;
      }
      setLoadedCert(cert);
      const res = await verifyCryptographicSignature({
        publicKeyJwk: cert.publicKeyJwk,
        signatureB64: cert.signatureB64,
        signedPayload: cert.signedPayload,
        expectedDocumentHash: cert.documentHash,
        candidateContent: candidateFileBytes,
        revoked: cert.revoked,
      });
      setRegistryVerification(res);
      if (activeOrgId && activeMember && activeMember.permissions.canVerifyDocuments) {
        void recordVerificationAudit(
          activeOrgId,
          activeMember,
          `${cert.documentTitle} (${cert.certificateId})`,
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to query verification registry.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (initialCertId) {
      setMode('registry');
      setCertIdInput(initialCertId);
      void handleLookupCertificate(initialCertId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCertId]);

  useEffect(() => {
    if (mode === 'registry' && loadedCert) {
      void verifyCryptographicSignature({
        publicKeyJwk: loadedCert.publicKeyJwk,
        signatureB64: loadedCert.signatureB64,
        signedPayload: loadedCert.signedPayload,
        expectedDocumentHash: loadedCert.documentHash,
        candidateContent: candidateFileBytes,
        revoked: loadedCert.revoked,
      }).then(setRegistryVerification);
    }
  }, [candidateFileBytes, loadedCert, mode]);

  async function handleRegistryCandidateFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    setCandidateFileBytes(buffer);
    setCandidateFileName(file.name);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => {
              setMode('signed_pdf');
              setErrorMsg(null);
            }}
            className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
              mode === 'signed_pdf'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
            }`}
          >
            Verify Signed PDF
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('detached_pair');
              setErrorMsg(null);
            }}
            className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
              mode === 'detached_pair'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
            }`}
          >
            Original File + Separate Signature
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('registry');
              setErrorMsg(null);
            }}
            className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
              mode === 'registry'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
            }`}
          >
            Certificate ID Lookup
          </button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5 space-y-5">
          {mode === 'signed_pdf' && (
            <>
              <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  1. Upload Publicly Shared Signed PDF
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  Reads embedded cryptographic metadata from the PDF Info dictionary and checks page stream integrity against ECDSA P-256 signatures.
                </p>

                <label className="mt-4 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:hover:bg-slate-800">
                  <FileUp className="h-5 w-5 text-blue-700 dark:text-blue-400" />
                  <span className="text-sm font-medium text-slate-900 dark:text-white">
                    {signedPdfName ? `Selected: ${signedPdfName}` : 'Choose Signed PDF File (.pdf)'}
                  </span>
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={(e) => void handleSignedPdfUpload(e)}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  2. Compare Original Unsigned PDF (Optional)
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Optionally attach the pre-signature PDF to confirm exact raw byte SHA-256 identity.
                </p>
                <label className="mt-3 flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300">
                  <FileUp className="h-4 w-4 text-blue-700 dark:text-blue-400" />
                  <span>
                    {optionalUnsignedPdfName
                      ? `Original: ${optionalUnsignedPdfName}`
                      : 'Attach Original Unsigned PDF'}
                  </span>
                  <input
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={(e) => void handleOptionalUnsignedPdfUpload(e)}
                    className="hidden"
                  />
                </label>
              </div>
            </>
          )}

          {mode === 'detached_pair' && (
            <>
              <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  1. Upload Separate Signature File (.sig.json)
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Select the detached signature document exported by SignetVault for non-PDF files.
                </p>
                <label className="mt-4 flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300">
                  <FileCheck2 className="h-4 w-4 text-blue-700 dark:text-blue-400" />
                  <span>
                    {pairSigFileName ? `Selected: ${pairSigFileName}` : 'Choose .sig.json File'}
                  </span>
                  <input
                    type="file"
                    accept=".json,.sig.json,application/json"
                    onChange={(e) => void handlePairSigUpload(e)}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  2. Upload Original Document
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Attach the original document shared alongside the .sig.json file to verify its SHA-256 fingerprint byte-for-byte.
                </p>
                <label className="mt-4 flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-5 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300">
                  <FileUp className="h-4 w-4 text-blue-700 dark:text-blue-400" />
                  <span>
                    {pairOriginalName ? `Selected: ${pairOriginalName}` : 'Choose Original Document'}
                  </span>
                  <input
                    type="file"
                    onChange={(e) => void handlePairOriginalUpload(e)}
                    className="hidden"
                  />
                </label>
              </div>
            </>
          )}

          {mode === 'registry' && (
            <>
              <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  1. Certificate Identifier
                </h2>
                <div className="mt-4 flex gap-2">
                  <input
                    type="text"
                    value={certIdInput}
                    onChange={(e) => setCertIdInput(e.target.value)}
                    placeholder="cert_7f9a21b8..."
                    className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void handleLookupCertificate()}
                    className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <Search className="h-4 w-4" />
                    {loading ? 'Checking…' : 'Verify'}
                  </button>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  2. Compare Original Document File (Optional)
                </h2>
                <label className="mt-3 flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300">
                  <FileUp className="h-4 w-4 text-blue-700 dark:text-blue-400" />
                  <span>
                    {candidateFileName ? `Selected: ${candidateFileName}` : 'Upload Original File'}
                  </span>
                  <input
                    type="file"
                    onChange={(e) => void handleRegistryCandidateFile(e)}
                    className="hidden"
                  />
                </label>
              </div>
            </>
          )}

          {errorMsg && (
            <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {errorMsg}
            </div>
          )}
        </div>

        <div className="lg:col-span-7">
          {mode !== 'registry' && manifestReport ? (
            <div className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-start gap-3 border-b border-slate-200 pb-5 dark:border-slate-800">
                {manifestReport.allValid ? (
                  <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-700 dark:text-emerald-400" />
                ) : (
                  <ShieldAlert className="h-6 w-6 shrink-0 text-red-700 dark:text-red-400" />
                )}
                <div>
                  <div
                    className={`font-display text-lg font-bold ${
                      manifestReport.allValid
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {manifestReport.allValid
                      ? manifestReport.manifest.format === 'SIGNETVAULT_PDF_METADATA_V1'
                        ? 'Signed PDF Metadata & Page Integrity Verified'
                        : 'Detached Signature Bundle Verified'
                      : 'Verification Failed'}
                  </div>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                    {manifestReport.manifest.documentTitle} · {manifestReport.manifest.orgName}
                  </p>
                </div>
              </div>

              <dl className="mt-5 divide-y divide-slate-200 text-sm dark:divide-slate-800">
                <div className="grid grid-cols-3 gap-4 py-2.5">
                  <dt className="text-slate-500 dark:text-slate-400">Original Filename</dt>
                  <dd className="col-span-2 font-medium text-slate-900 dark:text-white">
                    {manifestReport.manifest.originalFileName}
                  </dd>
                </div>
                <div className="grid grid-cols-3 gap-4 py-2.5">
                  <dt className="text-slate-500 dark:text-slate-400">Original SHA-256</dt>
                  <dd className="col-span-2 font-mono text-xs break-all text-slate-800 dark:text-slate-200">
                    {manifestReport.manifest.documentHash}
                  </dd>
                </div>
                {manifestReport.pdfMetadataSummary && (
                  <div className="grid grid-cols-3 gap-4 py-2.5">
                    <dt className="text-slate-500 dark:text-slate-400">PDF Metadata</dt>
                    <dd className="col-span-2 text-xs text-slate-700 dark:text-slate-300">
                      {manifestReport.pdfMetadataSummary.pageCount} page(s) · Visual pages unmodified (no seal overlay)
                    </dd>
                  </div>
                )}
              </dl>

              <div className="mt-5 space-y-3">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Embedded Cryptographic Signatures ({manifestReport.signerResults.length})
                </h3>
                {manifestReport.signerResults.map(({ entry, result }) => (
                  <div
                    key={entry.certificateId}
                    className="rounded-md border border-slate-200 p-4 dark:border-slate-800"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-medium text-slate-900 dark:text-white">
                          {entry.signerName}
                        </span>
                        <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                          {entry.roleLabel}
                        </span>
                      </div>
                      <span
                        className={`text-xs font-semibold ${
                          result.valid
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {result.valid ? 'Authentic' : 'Invalid'}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                      {result.reason}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-3 font-mono text-xs text-slate-500 dark:text-slate-400">
                      <span>Cert: {entry.certificateId}</span>
                      <span>·</span>
                      <span>Key: {result.keyFingerprint.slice(0, 16)}…</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : mode === 'registry' && loadedCert && registryVerification ? (
            <div className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-3 border-b border-slate-200 pb-5 dark:border-slate-800">
                {registryVerification.valid ? (
                  <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-700 dark:text-emerald-400" />
                ) : loadedCert.revoked ? (
                  <AlertOctagon className="h-6 w-6 shrink-0 text-red-700 dark:text-red-400" />
                ) : (
                  <ShieldAlert className="h-6 w-6 shrink-0 text-red-700 dark:text-red-400" />
                )}
                <div>
                  <div
                    className={`font-display text-lg font-bold ${
                      registryVerification.valid
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {registryVerification.valid
                      ? 'Cryptographic Signature Verified'
                      : 'Verification Failed'}
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    {registryVerification.reason}
                  </p>
                </div>
              </div>

              <dl className="mt-5 divide-y divide-slate-200 text-sm dark:divide-slate-800">
                <div className="grid grid-cols-3 gap-4 py-3">
                  <dt className="text-slate-500 dark:text-slate-400">Document</dt>
                  <dd className="col-span-2 flex items-center gap-2 font-medium text-slate-900 dark:text-white">
                    <FileText className="h-4 w-4 text-slate-400" />
                    {loadedCert.documentTitle}
                  </dd>
                </div>
                <div className="grid grid-cols-3 gap-4 py-3">
                  <dt className="text-slate-500 dark:text-slate-400">Organization</dt>
                  <dd className="col-span-2 font-medium text-slate-900 dark:text-white">
                    {loadedCert.orgName}
                  </dd>
                </div>
                <div className="grid grid-cols-3 gap-4 py-3">
                  <dt className="text-slate-500 dark:text-slate-400">Authorized Signer</dt>
                  <dd className="col-span-2 font-medium text-slate-900 dark:text-white">
                    {loadedCert.signerName}
                  </dd>
                </div>
                <div className="grid grid-cols-3 gap-4 py-3">
                  <dt className="text-slate-500 dark:text-slate-400">Signed SHA-256</dt>
                  <dd className="col-span-2 font-mono text-xs break-all text-slate-800 dark:text-slate-200">
                    {loadedCert.documentHash}
                  </dd>
                </div>
                {registryVerification.computedHash && (
                  <div className="grid grid-cols-3 gap-4 py-3">
                    <dt className="text-slate-500 dark:text-slate-400">Uploaded File SHA-256</dt>
                    <dd
                      className={`col-span-2 font-mono text-xs break-all ${
                        registryVerification.hashMatched
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {registryVerification.computedHash}
                    </dd>
                  </div>
                )}
              </dl>
            </div>
          ) : (
            <div className="flex h-full min-h-[340px] flex-col items-center justify-center rounded-lg border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
              <ShieldCheck className="h-10 w-10 text-slate-300 dark:text-slate-700" />
              <h3 className="mt-4 font-display text-base font-semibold text-slate-900 dark:text-white">
                Ready for cryptographic inspection
              </h3>
              <p className="mt-2 max-w-md text-sm text-slate-500 dark:text-slate-400">
                Upload a metadata-signed PDF, pair a non-PDF original document with its .sig.json file, or query a Certificate ID to verify ECDSA P-256 authenticity.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
