import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileCheck2,
  FileText,
  FileUp,
  KeyRound,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  type CachedDocumentFile,
  computePdfPageContentHash,
  createDetachedSignatureBundle,
  createSignedPdfWithMetadata,
  type EmbeddedSignatureManifest,
  getCachedDocumentFile,
  isPdfDocument,
  saveCachedDocumentFile,
  triggerFileDownload,
} from '../crypto/documentPackage';
import { hasLocalPrivateKey, sha256Hex } from '../crypto/signingEngine';
import {
  createDocumentWorkflow,
  createUserSigningKey,
  declineDocumentStep,
  launchDocumentWorkflow,
  listDocumentSigners,
  revokeDocumentWorkflow,
  signDocumentStep,
} from '../services/firestoreService';
import type {
  DocumentCategory,
  DocumentSigner,
  DocumentStatus,
  Organization,
  OrganizationMember,
  SigningDocument,
  SigningKeyRecord,
  WorkflowMode,
} from '../types';

interface WorkflowsViewProps {
  user: User;
  organization: Organization;
  currentMember: OrganizationMember;
  members: OrganizationMember[];
  documents: SigningDocument[];
  keys: SigningKeyRecord[];
  selectedDocId: string | null;
  onSelectDocId: (docId: string | null) => void;
  onRefresh: () => Promise<void>;
  onOpenVerifier: (certificateId: string) => void;
}

const STATUS_LABELS: Record<DocumentStatus, string> = {
  draft: 'Draft',
  in_review: 'In Review',
  awaiting_signatures: 'Awaiting Signatures',
  completed: 'Completed',
  revoked: 'Revoked',
};

const CATEGORY_LABELS: Record<DocumentCategory, string> = {
  nda: 'NDA',
  msa: 'Master Services Agreement',
  employment: 'Employment Contract',
  board_resolution: 'Board Resolution',
  vendor_contract: 'Vendor Contract',
  compliance: 'Compliance Attestation',
};

function stripFileExtension(name: string): string {
  return name.replace(/\.[^.]+$/, '');
}

export function WorkflowsView({
  user,
  organization,
  currentMember,
  members,
  documents,
  keys,
  selectedDocId,
  onSelectDocId,
  onRefresh,
  onOpenVerifier,
}: WorkflowsViewProps) {
  const canCreateWorkflows =
    currentMember.role === 'owner' ||
    currentMember.role === 'admin' ||
    currentMember.permissions.canCreateWorkflows;
  const canSignDocuments =
    currentMember.role === 'owner' ||
    currentMember.role === 'admin' ||
    currentMember.role === 'signer' ||
    currentMember.permissions.canSignDocuments;
  const isOrgAdmin =
    currentMember.role === 'owner' ||
    currentMember.role === 'admin' ||
    currentMember.permissions.canManageTeam;

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | DocumentStatus>('all');
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Detail & deliverable state
  const [signers, setSigners] = useState<DocumentSigner[]>([]);
  const [loadingSigners, setLoadingSigners] = useState(false);
  const [cachedFile, setCachedFile] = useState<CachedDocumentFile | null>(null);
  const [localKeysMap, setLocalKeysMap] = useState<Record<string, boolean>>({});
  const [selectedKeyId, setSelectedKeyId] = useState('');
  const [signingBusy, setSigningBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [declineMode, setDeclineMode] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [copiedText, setCopiedText] = useState<string | null>(null);

  // Create workflow form state (Upload-first)
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<DocumentCategory>('msa');
  const [workflowMode, setWorkflowMode] = useState<WorkflowMode>('sequential');
  const [expiresAt, setExpiresAt] = useState('2027-03-31');
  const [launchNow, setLaunchNow] = useState(true);
  const [uploadedFileBuffer, setUploadedFileBuffer] = useState<ArrayBuffer | null>(null);
  const [fileName, setFileName] = useState('');
  const [fileSize, setFileSize] = useState(0);
  const [mimeType, setMimeType] = useState('');
  const [contentPreview, setContentPreview] = useState('');
  const [computedHash, setComputedHash] = useState('');
  const [pdfPageValid, setPdfPageValid] = useState<boolean | null>(null);
  const [selectedSigners, setSelectedSigners] = useState<
    Array<{ uid: string; displayName: string; email: string; roleLabel: string }>
  >([]);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const selectedDoc = useMemo(
    () => documents.find((d) => d.id === selectedDocId) ?? null,
    [documents, selectedDocId],
  );

  const eligibleSigners = useMemo(
    () =>
      members.filter(
        (m) =>
          m.status === 'active' &&
          (m.permissions.canSignDocuments ||
            m.role === 'owner' ||
            m.role === 'admin' ||
            m.role === 'signer'),
      ),
    [members],
  );

  const filteredDocs = useMemo(() => {
    return documents.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const needle = searchQuery.toLowerCase();
        return (
          d.title.toLowerCase().includes(needle) ||
          d.fileName.toLowerCase().includes(needle) ||
          d.documentHash.toLowerCase().includes(needle) ||
          d.createdByName.toLowerCase().includes(needle)
        );
      }
      return true;
    });
  }, [documents, statusFilter, searchQuery]);

  useEffect(() => {
    let active = true;
    async function checkKeys() {
      const next: Record<string, boolean> = {};
      for (const k of keys) {
        if (k.status === 'active') {
          next[k.id] = await hasLocalPrivateKey(k.id);
        }
      }
      if (!active) return;
      setLocalKeysMap(next);
      const firstUsable = keys.find((k) => k.status === 'active' && next[k.id]);
      if (firstUsable) {
        setSelectedKeyId((prev) => (prev && next[prev] ? prev : firstUsable.id));
      } else {
        setSelectedKeyId('');
      }
    }
    void checkKeys();
    return () => {
      active = false;
    };
  }, [keys]);

  useEffect(() => {
    let active = true;
    async function loadSelectedDetails() {
      if (!selectedDoc) {
        setSigners([]);
        setCachedFile(null);
        return;
      }
      setLoadingSigners(true);
      setActionError(null);
      setActionSuccess(null);
      setDeclineMode(false);
      try {
        const [list, cached] = await Promise.all([
          listDocumentSigners(organization.id, selectedDoc.id),
          getCachedDocumentFile(selectedDoc.id),
        ]);
        if (active) {
          setSigners(list);
          setCachedFile(cached);
        }
      } catch (err) {
        if (active) {
          setActionError(err instanceof Error ? err.message : 'Unable to load workflow details.');
        }
      } finally {
        if (active) setLoadingSigners(false);
      }
    }
    void loadSelectedDetails();
    return () => {
      active = false;
    };
  }, [organization.id, selectedDoc]);

  async function handleUploadFileForCreate(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setCreateError(null);
    const buffer = await file.arrayBuffer();
    const digest = await sha256Hex(buffer);

    const isPdf = isPdfDocument(file.name, file.type);
    if (isPdf) {
      try {
        await computePdfPageContentHash(buffer);
        setPdfPageValid(true);
      } catch {
        setPdfPageValid(false);
        setCreateError(
          'The selected PDF could not be parsed cleanly. Please verify it is a valid, uncorrupted PDF.',
        );
        return;
      }
    } else {
      setPdfPageValid(null);
    }

    setUploadedFileBuffer(buffer);
    setComputedHash(digest);
    setFileName(file.name);
    setFileSize(file.size);
    setMimeType(file.type || (isPdf ? 'application/pdf' : 'application/octet-stream'));

    if (file.type.startsWith('text/') || /\.(txt|md|json|csv)$/i.test(file.name)) {
      const text = await file.text();
      setContentPreview(text.slice(0, 3800));
    } else if (isPdf) {
      setContentPreview(
        `PDF uploaded (${file.name}, ${file.size} bytes). Cryptographic signature will be written into PDF metadata without visual seals.`,
      );
    } else {
      setContentPreview(
        `Document uploaded (${file.name}, ${file.size} bytes). Cryptographic signature will be exported as a separate .sig.json file alongside this document.`,
      );
    }

    if (!title.trim()) {
      setTitle(stripFileExtension(file.name));
    }
  }

  async function handleAttachMissingSourceFile(
    e: React.ChangeEvent<HTMLInputElement>,
    docItem: SigningDocument,
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    setActionError(null);
    const buffer = await file.arrayBuffer();
    const digest = await sha256Hex(buffer);
    if (digest !== docItem.documentHash) {
      setActionError(
        `Uploaded file SHA-256 (${digest.slice(0, 12)}…) does not match this workflow's original document hash (${docItem.documentHash.slice(0, 12)}…).`,
      );
      return;
    }
    const entry: CachedDocumentFile = {
      docId: docItem.id,
      fileName: docItem.fileName,
      mimeType: docItem.mimeType,
      bytes: buffer,
    };
    await saveCachedDocumentFile(entry);
    setCachedFile(entry);
    setActionSuccess('Original file verified and linked to this browser session.');
  }

  function openCreateModal() {
    setTitle('');
    setCategory('msa');
    setWorkflowMode('sequential');
    setUploadedFileBuffer(null);
    setFileName('');
    setFileSize(0);
    setMimeType('');
    setContentPreview('');
    setComputedHash('');
    setPdfPageValid(null);
    setCreateError(null);
    setSelectedSigners([
      {
        uid: currentMember.uid,
        displayName: currentMember.displayName,
        email: currentMember.email,
        roleLabel: 'Authorized Signatory',
      },
    ]);
    setShowCreateModal(true);
  }

  function toggleMemberAsSigner(member: OrganizationMember) {
    setSelectedSigners((prev) => {
      if (prev.some((s) => s.uid === member.uid)) {
        return prev.filter((s) => s.uid !== member.uid);
      }
      if (prev.length >= 10) return prev;
      return [
        ...prev,
        {
          uid: member.uid,
          displayName: member.displayName,
          email: member.email,
          roleLabel: member.department ? `${member.department} Signer` : 'Authorized Signer',
        },
      ];
    });
  }

  function moveSigner(index: number, delta: -1 | 1) {
    setSelectedSigners((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  }

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canCreateWorkflows) return;
    if (!uploadedFileBuffer || !computedHash || !fileName) {
      setCreateError('Please upload a document file to initiate this workflow.');
      return;
    }
    if (selectedSigners.length === 0) {
      setCreateError('Assign at least one authorized signer to the workflow.');
      return;
    }

    setCreateBusy(true);
    setCreateError(null);
    try {
      const created = await createDocumentWorkflow(organization, currentMember, {
        title: title.trim(),
        category,
        fileName,
        fileSize,
        mimeType: mimeType || 'application/octet-stream',
        contentPreview,
        documentHash: computedHash,
        workflowMode,
        launchImmediately: launchNow,
        expiresAt,
        signers: selectedSigners,
      });
      await saveCachedDocumentFile({
        docId: created.id,
        fileName,
        mimeType: mimeType || 'application/octet-stream',
        bytes: uploadedFileBuffer,
      });
      setShowCreateModal(false);
      await onRefresh();
      onSelectDocId(created.id);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Unable to create document workflow.');
    } finally {
      setCreateBusy(false);
    }
  }

  async function handleInlineCreateKey() {
    setSigningBusy(true);
    setActionError(null);
    try {
      const newKey = await createUserSigningKey(
        user,
        'Browser Signing Key (ECDSA P-256)',
        organization.id,
        currentMember.displayName,
      );
      await onRefresh();
      setSelectedKeyId(newKey.id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to generate device key.');
    } finally {
      setSigningBusy(false);
    }
  }

  async function handleSignDocument(docItem: SigningDocument, step: DocumentSigner) {
    const keyRecord = keys.find((k) => k.id === selectedKeyId && k.status === 'active');
    if (!keyRecord) {
      setActionError('Select or generate an active local signing key first.');
      return;
    }

    const isPdf = isPdfDocument(docItem.fileName, docItem.mimeType);
    let pdfPageHash: string | undefined;
    if (isPdf) {
      if (!cachedFile) {
        setActionError(
          `Attach the original PDF (${docItem.fileName}) above before signing so SignetVault can bind the PDF page stream hash and generate the metadata-signed PDF.`,
        );
        return;
      }
      pdfPageHash = await computePdfPageContentHash(cachedFile.bytes);
    }

    setSigningBusy(true);
    setActionError(null);
    setActionSuccess(null);
    try {
      await signDocumentStep(
        organization,
        docItem,
        step,
        currentMember,
        keyRecord,
        pdfPageHash,
      );
      await onRefresh();
      const updatedSigners = await listDocumentSigners(organization.id, docItem.id);
      setSigners(updatedSigners);
      setActionSuccess(
        isPdf
          ? 'PDF signed cryptographically. Download the new metadata-signed PDF below to share publicly without any visual seal.'
          : 'Document signed cryptographically. Download the separate signature file (.sig.json) below to share alongside the original document.',
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Cryptographic signing failed.');
    } finally {
      setSigningBusy(false);
    }
  }

  async function handleDecline(docItem: SigningDocument) {
    setSigningBusy(true);
    setActionError(null);
    try {
      await declineDocumentStep(
        organization.id,
        docItem,
        currentMember,
        declineReason.trim() || 'Declined by signer',
      );
      setDeclineMode(false);
      setDeclineReason('');
      await onRefresh();
      const updatedSigners = await listDocumentSigners(organization.id, docItem.id);
      setSigners(updatedSigners);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to decline workflow.');
    } finally {
      setSigningBusy(false);
    }
  }

  async function handleLaunchDraft(docItem: SigningDocument) {
    setSigningBusy(true);
    setActionError(null);
    try {
      await launchDocumentWorkflow(organization.id, docItem, currentMember);
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to launch draft.');
    } finally {
      setSigningBusy(false);
    }
  }

  async function handleRevoke(docItem: SigningDocument) {
    setSigningBusy(true);
    setActionError(null);
    try {
      const certIds = signers.map((s) => s.certificateId).filter(Boolean);
      await revokeDocumentWorkflow(organization.id, docItem, currentMember, certIds);
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to revoke workflow.');
    } finally {
      setSigningBusy(false);
    }
  }

  function buildSignedEntries() {
    return signers
      .filter((s) => s.status === 'signed' && s.publicKeyJwk)
      .map((s) => ({
        signerUid: s.uid,
        signerName: s.displayName,
        roleLabel: s.roleLabel,
        order: s.order,
        certificateId: s.certificateId,
        signatureB64: s.signatureB64,
        signedPayload: s.signedPayload,
        publicKeyJwk: s.publicKeyJwk!,
        keyFingerprint: s.keyFingerprint,
        signedAtIso: s.signedAtIso,
        algorithm: 'ECDSA-P256-SHA256' as const,
      }));
  }

  async function handleDownloadSignedPdf(docItem: SigningDocument) {
    if (!cachedFile) {
      setActionError(
        `Original PDF bytes are not cached in this browser yet. Attach "${docItem.fileName}" below to generate the signed PDF.`,
      );
      return;
    }
    const signedEntries = buildSignedEntries();
    if (signedEntries.length === 0) return;

    setExportBusy(true);
    setActionError(null);
    try {
      const pdfPageContentHash = await computePdfPageContentHash(cachedFile.bytes);
      const manifest: EmbeddedSignatureManifest = {
        format: 'SIGNETVAULT_PDF_METADATA_V1',
        orgId: organization.id,
        orgName: organization.name,
        docId: docItem.id,
        documentTitle: docItem.title,
        originalFileName: docItem.fileName,
        originalFileSize: docItem.fileSize,
        originalMimeType: docItem.mimeType,
        documentHash: docItem.documentHash,
        pdfPageContentHash,
        signatures: signedEntries,
        generatedAtIso: new Date().toISOString(),
      };
      const signedPdfBytes = await createSignedPdfWithMetadata(cachedFile.bytes, manifest);
      const outName = `${stripFileExtension(docItem.fileName)}-signed.pdf`;
      triggerFileDownload(signedPdfBytes, outName, 'application/pdf');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to build signed PDF.');
    } finally {
      setExportBusy(false);
    }
  }

  function handleDownloadDetachedSignature(docItem: SigningDocument) {
    const signedEntries = buildSignedEntries();
    if (signedEntries.length === 0) return;

    const bundle = createDetachedSignatureBundle({
      orgId: organization.id,
      orgName: organization.name,
      docId: docItem.id,
      documentTitle: docItem.title,
      originalFileName: docItem.fileName,
      originalFileSize: docItem.fileSize,
      originalMimeType: docItem.mimeType,
      documentHash: docItem.documentHash,
      signatures: signedEntries,
      generatedAtIso: new Date().toISOString(),
    });
    triggerFileDownload(
      JSON.stringify(bundle, null, 2),
      `${docItem.fileName}.sig.json`,
      'application/json',
    );
  }

  function downloadSingleCertificateJson(docItem: SigningDocument, step: DocumentSigner) {
    const payload = {
      certificateId: step.certificateId,
      orgId: organization.id,
      orgName: organization.name,
      documentTitle: docItem.title,
      documentHash: docItem.documentHash,
      signatureB64: step.signatureB64,
      signedPayload: step.signedPayload,
      publicKeyJwk: step.publicKeyJwk,
      keyFingerprint: step.keyFingerprint,
      signerName: step.displayName,
      signedAtIso: step.signedAtIso,
      algorithm: 'ECDSA-P256-SHA256',
      revoked: docItem.status === 'revoked',
    };
    triggerFileDownload(
      JSON.stringify(payload, null, 2),
      `${step.certificateId}.json`,
      'application/json',
    );
  }

  async function copyValue(label: string, val: string) {
    await navigator.clipboard.writeText(val);
    setCopiedText(label);
    setTimeout(() => setCopiedText(null), 1800);
  }

  const myStep = signers.find((s) => s.uid === currentMember.uid);
  const isMySequentialTurn = useMemo(() => {
    if (!selectedDoc || !myStep || myStep.status !== 'pending') return false;
    if (selectedDoc.workflowMode === 'parallel') return true;
    const earlierPending = signers.some(
      (s) => s.order < myStep.order && s.status !== 'signed',
    );
    return !earlierPending;
  }, [myStep, selectedDoc, signers]);

  const selectedIsPdf = selectedDoc
    ? isPdfDocument(selectedDoc.fileName, selectedDoc.mimeType)
    : false;
  const signedStepsCount = signers.filter((s) => s.status === 'signed').length;
  const uploadedIsPdf = fileName ? isPdfDocument(fileName, mimeType) : false;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Documents &amp; Signing Workflows
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Upload a document to sign: PDFs receive embedded metadata signatures with zero visual seals, while non-PDF files generate a separate signature file.
          </p>
        </div>

        {canCreateWorkflows ? (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Upload &amp; Start Workflow
          </button>
        ) : (
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Workflow creation restricted by your {currentMember.role} role
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search documents by title, filename, SHA-256 hash, or author…"
            className="w-full rounded-md border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 text-xs dark:bg-slate-800">
          {(['all', 'awaiting_signatures', 'completed', 'draft', 'revoked'] as const).map(
            (st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-md px-3 py-1.5 font-medium transition-colors whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                {st === 'all' ? 'All' : STATUS_LABELS[st]}
              </button>
            ),
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className={selectedDoc ? 'lg:col-span-6' : 'lg:col-span-12'}>
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            {filteredDocs.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <FileText className="mx-auto h-9 w-9 text-slate-300 dark:text-slate-700" />
                <h2 className="mt-3 font-display text-base font-semibold text-slate-900 dark:text-white">
                  No document workflows yet
                </h2>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  {canCreateWorkflows
                    ? 'Upload a PDF or other document file to initiate cryptographic signing.'
                    : 'Documents assigned to your organization will appear here.'}
                </p>
                {canCreateWorkflows && (
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="mt-5 inline-flex items-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
                  >
                    <Plus className="h-4 w-4" />
                    Upload First Document
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                    <tr>
                      <th className="px-5 py-3">Document</th>
                      <th className="px-4 py-3">Delivery Mode</th>
                      <th className="px-4 py-3">Signatures</th>
                      <th className="px-5 py-3 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {filteredDocs.map((docItem) => {
                      const activeRow = selectedDoc?.id === docItem.id;
                      const isPdf = isPdfDocument(docItem.fileName, docItem.mimeType);
                      return (
                        <tr
                          key={docItem.id}
                          onClick={() => onSelectDocId(docItem.id)}
                          className={`cursor-pointer transition-colors ${
                            activeRow
                              ? 'bg-blue-50/70 dark:bg-blue-950/30'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="px-5 py-3.5">
                            <div className="font-medium text-slate-900 dark:text-white">
                              {docItem.title}
                            </div>
                            <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                              {docItem.fileName} · {CATEGORY_LABELS[docItem.category]}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                            {isPdf ? 'Signed PDF (Metadata)' : 'File + Detached .sig.json'}
                          </td>
                          <td className="px-4 py-3.5 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                            {docItem.completedSignaturesCount} / {docItem.requiredSignersCount}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <span
                              className={`text-xs font-semibold ${
                                docItem.status === 'completed'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : docItem.status === 'revoked'
                                    ? 'text-red-700 dark:text-red-400'
                                    : docItem.status === 'awaiting_signatures'
                                      ? 'text-amber-700 dark:text-amber-400'
                                      : 'text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {STATUS_LABELS[docItem.status]}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {selectedDoc && (
          <div className="lg:col-span-6 rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
              <div className="min-w-0">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {CATEGORY_LABELS[selectedDoc.category]} · {selectedDoc.fileName}
                </div>
                <h2 className="mt-1 font-display text-lg font-bold text-slate-900 dark:text-white">
                  {selectedDoc.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onSelectDocId(null)}
                aria-label="Close document inspector"
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {actionError && (
              <div className="mt-4 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                {actionError}
              </div>
            )}

            {actionSuccess && (
              <div className="mt-4 rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                {actionSuccess}
              </div>
            )}

            <div className="mt-4 space-y-4">
              <div className="rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                {selectedIsPdf ? (
                  <span>
                    <strong className="font-semibold text-slate-900 dark:text-white">
                      PDF Metadata Mode:
                    </strong>{' '}
                    Signatures are embedded strictly inside the PDF Info dictionary without adding any visual seal or altering page graphics.
                  </span>
                ) : (
                  <span>
                    <strong className="font-semibold text-slate-900 dark:text-white">
                      Detached Signature Mode:
                    </strong>{' '}
                    Original file remains untouched; share the generated{' '}
                    <span className="font-mono">.sig.json</span> file alongside{' '}
                    <span className="font-mono">{selectedDoc.fileName}</span>.
                  </span>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>Original Document SHA-256 Digest</span>
                  <button
                    type="button"
                    onClick={() => void copyValue('hash', selectedDoc.documentHash)}
                    className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline dark:text-blue-400"
                  >
                    {copiedText === 'hash' ? (
                      <>
                        <Check className="h-3 w-3" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> Copy Digest
                      </>
                    )}
                  </button>
                </div>
                <div className="mt-1 rounded bg-slate-100 px-3 py-2 font-mono text-xs break-all text-slate-800 dark:bg-slate-950 dark:text-slate-200">
                  {selectedDoc.documentHash}
                </div>
              </div>

              {!cachedFile && (
                <div className="rounded-md border border-amber-200 bg-amber-50 p-3.5 dark:border-amber-900/60 dark:bg-amber-950/30">
                  <div className="text-xs font-medium text-amber-900 dark:text-amber-300">
                    Original file ({selectedDoc.fileName}) is not cached in this browser.
                  </div>
                  <p className="mt-1 text-xs text-amber-800 dark:text-amber-400">
                    Attach the matching local file to bind PDF metadata or export the public deliverable.
                  </p>
                  <label className="mt-2.5 inline-flex cursor-pointer items-center gap-1.5 rounded border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-200">
                    <FileUp className="h-3.5 w-3.5" />
                    Attach {selectedDoc.fileName}
                    <input
                      type="file"
                      onChange={(e) => void handleAttachMissingSourceFile(e, selectedDoc)}
                      className="hidden"
                    />
                  </label>
                </div>
              )}

              {signedStepsCount > 0 && (
                <div className="rounded-md border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/20">
                  <div className="flex items-center gap-2 font-display text-sm font-semibold text-emerald-900 dark:text-emerald-300">
                    <FileCheck2 className="h-4 w-4" />
                    Public Sharing Deliverable Ready
                  </div>
                  <p className="mt-1 text-xs text-emerald-800 dark:text-emerald-400">
                    {selectedIsPdf
                      ? 'Export the newly generated PDF containing all embedded cryptographic metadata (no visual seal added).'
                      : 'Download the separate detached signature document (.sig.json) and share it together with the original file.'}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {selectedIsPdf ? (
                      <button
                        type="button"
                        disabled={exportBusy || !cachedFile}
                        onClick={() => void handleDownloadSignedPdf(selectedDoc)}
                        className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                      >
                        <Download className="h-3.5 w-3.5" />
                        {exportBusy ? 'Embedding Metadata…' : 'Download Signed PDF (No Visual Seal)'}
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handleDownloadDetachedSignature(selectedDoc)}
                          className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Download Separate Signature (.sig.json)
                        </button>
                        {cachedFile && (
                          <button
                            type="button"
                            onClick={() =>
                              triggerFileDownload(
                                cachedFile.bytes,
                                cachedFile.fileName,
                                cachedFile.mimeType,
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-white px-3.5 py-2 text-xs font-medium text-emerald-900 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-200"
                          >
                            <Download className="h-3.5 w-3.5" />
                            Download Original File
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}

              {selectedDoc.status === 'draft' && (canCreateWorkflows || isOrgAdmin) && (
                <div className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950">
                  <span className="text-sm text-slate-700 dark:text-slate-300">
                    This workflow is saved as a draft.
                  </span>
                  <button
                    type="button"
                    disabled={signingBusy}
                    onClick={() => void handleLaunchDraft(selectedDoc)}
                    className="rounded-md bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
                  >
                    Launch Signature Workflow
                  </button>
                </div>
              )}

              <div>
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Signer Chain ({selectedDoc.workflowMode === 'sequential' ? 'Sequential Order' : 'Parallel'})
                </h3>
                {loadingSigners ? (
                  <div className="mt-3 space-y-2">
                    <div className="h-14 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                  </div>
                ) : (
                  <div className="mt-2.5 space-y-2.5">
                    {signers.map((step) => (
                      <div
                        key={step.uid}
                        className="rounded-md border border-slate-200 p-3.5 dark:border-slate-800"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="font-mono text-xs text-slate-400 mr-2">
                              0{step.order}.
                            </span>
                            <span className="font-medium text-slate-900 dark:text-white">
                              {step.displayName}
                            </span>
                            <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                              {step.roleLabel}
                            </span>
                          </div>
                          <span
                            className={`text-xs font-semibold ${
                              step.status === 'signed'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : step.status === 'declined'
                                  ? 'text-red-700 dark:text-red-400'
                                  : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {step.status.charAt(0).toUpperCase() + step.status.slice(1)}
                          </span>
                        </div>

                        {step.status === 'signed' && (
                          <div className="mt-3 border-t border-slate-200 pt-2.5 text-xs dark:border-slate-800">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-slate-600 dark:text-slate-400">
                              <span className="font-mono">Cert: {step.certificateId}</span>
                              <span className="font-mono tabular-nums">{step.signedAtIso}</span>
                            </div>
                            <div className="mt-2.5 flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => onOpenVerifier(step.certificateId)}
                                className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-800 hover:bg-blue-100 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300"
                              >
                                <ShieldCheck className="h-3.5 w-3.5" />
                                Verify in Portal
                              </button>
                              <button
                                type="button"
                                onClick={() => downloadSingleCertificateJson(selectedDoc, step)}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                              >
                                <Download className="h-3.5 w-3.5" />
                                Raw Certificate
                              </button>
                            </div>
                          </div>
                        )}

                        {step.status === 'declined' && step.declineReason && (
                          <div className="mt-2 text-xs text-red-700 dark:text-red-400">
                            Reason: {step.declineReason}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {selectedDoc.status === 'awaiting_signatures' &&
                myStep?.status === 'pending' && (
                  <div className="rounded-md border border-blue-200 bg-blue-50/50 p-4 dark:border-blue-900/60 dark:bg-blue-950/20">
                    {!canSignDocuments ? (
                      <div className="flex items-center gap-2 text-sm text-amber-800 dark:text-amber-300">
                        <ShieldAlert className="h-4 w-4 shrink-0" />
                        <span>
                          Your current role ({currentMember.role}) restricts signing permissions. Contact an organization administrator.
                        </span>
                      </div>
                    ) : !isMySequentialTurn ? (
                      <div className="text-sm text-slate-600 dark:text-slate-300">
                        Sequential workflow: waiting for earlier signers in the chain to execute before your signature unlocks.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                            Execute Your Cryptographic Signature
                          </span>
                          <span className="font-mono text-xs text-slate-500">ECDSA-P256-SHA256</span>
                        </div>

                        {keys.filter((k) => k.status === 'active' && localKeysMap[k.id]).length === 0 ? (
                          <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-amber-200 bg-amber-50 p-3 dark:border-amber-900/60 dark:bg-amber-950/40">
                            <span className="text-xs text-amber-900 dark:text-amber-300">
                              No local private key found in this browser keystore. Generate one to sign securely.
                            </span>
                            <button
                              type="button"
                              disabled={signingBusy}
                              onClick={() => void handleInlineCreateKey()}
                              className="inline-flex items-center gap-1.5 rounded bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                              Generate &amp; Register Key
                            </button>
                          </div>
                        ) : (
                          <div>
                            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                              Signing Keypair
                            </label>
                            <select
                              value={selectedKeyId}
                              onChange={(e) => setSelectedKeyId(e.target.value)}
                              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                            >
                              {keys
                                .filter((k) => k.status === 'active' && localKeysMap[k.id])
                                .map((k) => (
                                  <option key={k.id} value={k.id}>
                                    {k.label} ({k.fingerprint.slice(0, 14)}…)
                                  </option>
                                ))}
                            </select>
                          </div>
                        )}

                        {declineMode ? (
                          <div className="space-y-2">
                            <input
                              type="text"
                              maxLength={300}
                              value={declineReason}
                              onChange={(e) => setDeclineReason(e.target.value)}
                              placeholder="Enter reason for declining…"
                              className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                            />
                            <div className="flex gap-2">
                              <button
                                type="button"
                                disabled={signingBusy}
                                onClick={() => void handleDecline(selectedDoc)}
                                className="rounded-md bg-red-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-red-800"
                              >
                                Confirm Decline
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeclineMode(false)}
                                className="rounded-md border border-slate-300 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2.5 pt-1">
                            <button
                              type="button"
                              disabled={signingBusy || !selectedKeyId || (selectedIsPdf && !cachedFile)}
                              onClick={() => void handleSignDocument(selectedDoc, myStep)}
                              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-4 w-4" />
                              {signingBusy ? 'Signing…' : 'Sign Document Cryptographically'}
                            </button>
                            <button
                              type="button"
                              disabled={signingBusy}
                              onClick={() => setDeclineMode(true)}
                              className="rounded-md border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              Decline
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

              {isOrgAdmin && selectedDoc.status !== 'revoked' && (
                <div className="flex justify-end border-t border-slate-200 pt-4 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={signingBusy}
                    onClick={() => void handleRevoke(selectedDoc)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40"
                  >
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Revoke Document &amp; Certificates
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4 dark:border-slate-800">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Upload Document &amp; Create Signing Workflow
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                aria-label="Close modal"
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {createError && (
              <div className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                {createError}
              </div>
            )}

            <form onSubmit={(e) => void handleCreateSubmit(e)} className="mt-5 space-y-5">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  1. Upload Document File (PDF, DOCX, TXT, PNG, etc.)
                </label>
                <label className="mt-2 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-7 text-center hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:hover:bg-slate-800">
                  <FileUp className="h-6 w-6 text-blue-700 dark:text-blue-400" />
                  <span className="text-sm font-medium text-slate-900 dark:text-white">
                    {fileName
                      ? `${fileName} (${fileSize.toLocaleString()} bytes)`
                      : 'Click to upload document from your device'}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Files are hashed locally in your browser via SHA-256 and never uploaded raw to external servers.
                  </span>
                  <input
                    type="file"
                    onChange={(e) => void handleUploadFileForCreate(e)}
                    className="hidden"
                  />
                </label>

                {computedHash && (
                  <div className="mt-2.5 space-y-2">
                    <div className="rounded bg-slate-100 px-3 py-2 font-mono text-xs break-all text-slate-700 dark:bg-slate-950 dark:text-slate-300">
                      SHA-256: {computedHash}
                    </div>
                    <div className="rounded border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-200">
                      {uploadedIsPdf
                        ? `PDF detected${pdfPageValid ? ' (page stream integrity verified)' : ''}: signing will create a new publicly shareable PDF with embedded signature metadata and no visual seal.`
                        : 'Non-PDF document detected: signing will create a separate detached signature file (.sig.json) to share alongside the original document.'}
                    </div>
                  </div>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Document Title
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={160}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Vendor DPA — Cloud Storage"
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Instrument Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as DocumentCategory)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Routing Mode
                  </label>
                  <select
                    value={workflowMode}
                    onChange={(e) => setWorkflowMode(e.target.value as WorkflowMode)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    <option value="sequential">Sequential (Ordered Signer Chain)</option>
                    <option value="parallel">Parallel (Sign in Any Order)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Expiration Date
                  </label>
                  <input
                    type="date"
                    value={expiresAt}
                    onChange={(e) => setExpiresAt(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    Assign Authorized Signers (only members with Sign permission)
                  </label>
                  {organization.requireDualApproval && selectedSigners.length < 2 && (
                    <span className="text-xs text-amber-700 dark:text-amber-400">
                      Org policy recommends 2+ signers
                    </span>
                  )}
                </div>

                <div className="mt-2 flex flex-wrap gap-2">
                  {eligibleSigners.map((member) => {
                    const active = selectedSigners.some((s) => s.uid === member.uid);
                    return (
                      <button
                        key={member.uid}
                        type="button"
                        onClick={() => toggleMemberAsSigner(member)}
                        className={`inline-flex items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium transition-colors ${
                          active
                            ? 'border-blue-700 bg-blue-50 text-blue-800 dark:border-blue-500 dark:bg-blue-950/50 dark:text-blue-300'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                        }`}
                      >
                        {active && <Check className="h-3.5 w-3.5" />}
                        {member.displayName} ({member.role})
                      </button>
                    );
                  })}
                </div>

                {selectedSigners.length > 0 && (
                  <div className="mt-3 space-y-2">
                    {selectedSigners.map((s, idx) => (
                      <div
                        key={s.uid}
                        className="flex items-center gap-2 rounded border border-slate-200 px-3 py-2 text-xs dark:border-slate-800"
                      >
                        <span className="font-mono text-slate-400">0{idx + 1}.</span>
                        <span className="font-medium text-slate-900 dark:text-white">
                          {s.displayName}
                        </span>
                        <input
                          type="text"
                          value={s.roleLabel}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSelectedSigners((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, roleLabel: val } : item,
                              ),
                            );
                          }}
                          className="ml-auto w-44 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => moveSigner(idx, -1)}
                          disabled={idx === 0}
                          aria-label="Move signer up"
                          className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveSigner(idx, 1)}
                          disabled={idx === selectedSigners.length - 1}
                          aria-label="Move signer down"
                          className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-4 dark:border-slate-800">
                <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={launchNow}
                    onChange={(e) => setLaunchNow(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-700"
                  />
                  Launch workflow immediately for signatures
                </label>

                <button
                  type="submit"
                  disabled={createBusy || !computedHash}
                  className="rounded-md bg-blue-700 px-5 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {createBusy ? 'Creating Workflow…' : 'Create Workflow'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
