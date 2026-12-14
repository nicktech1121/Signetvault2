/**
 * Security Rule Verification Matrix for SignetVault
 * Maps the 12 adversarial "Dirty Dozen" payloads to expected Firestore Security Rule rejections.
 */

export interface AdversarialCase {
  id: string;
  title: string;
  targetPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expectedOutcome: 'PERMISSION_DENIED';
  enforcedByPillar: string;
  payloadSummary: Record<string, unknown>;
}

export const DIRTY_DOZEN_SECURITY_CASES: AdversarialCase[] = [
  {
    id: 'DD-01',
    title: 'Cross-Tenant Document List',
    targetPath: '/organizations/org_victim/documents',
    operation: 'list',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 1 (Master Gate) & Pillar 8 (Secure List Queries)',
    payloadSummary: { callerUid: 'attacker_uid', isMember: false },
  },
  {
    id: 'DD-02',
    title: 'ID Poisoning via Oversized Path ID',
    targetPath: '/organizations/' + 'a'.repeat(200),
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 3 (Path Variable Hardening isValidId)',
    payloadSummary: { idLength: 200 },
  },
  {
    id: 'DD-03',
    title: 'Shadow Field Injection on Organization Create',
    targetPath: '/organizations/org_test',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 2 (Validation Blueprints hasOnly)',
    payloadSummary: { name: 'Acme', shadowField: 'adminBypass' },
  },
  {
    id: 'DD-04',
    title: 'Self-Promotion Privilege Escalation',
    targetPath: '/organizations/org_1/members/signer_uid',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 4 (Tiered Identity Logic)',
    payloadSummary: { role: 'owner', canManageBilling: true },
  },
  {
    id: 'DD-05',
    title: 'Organization Owner Hijack',
    targetPath: '/organizations/org_1',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByPillar: 'Immortal Field Rule (ownerId immutable)',
    payloadSummary: { ownerId: 'attacker_uid' },
  },
  {
    id: 'DD-06',
    title: 'Backdated Timestamp Spoofing',
    targetPath: '/organizations/org_1/documents/doc_1',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByPillar: 'Temporal Integrity (createdAt == request.time)',
    payloadSummary: { createdAt: '2020-01-01T00:00:00Z' },
  },
  {
    id: 'DD-07',
    title: 'Unverified Email Signing Attempt',
    targetPath: '/organizations/org_1/documents/doc_1/signers/user_1',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByPillar: 'Email Verification Gate (email_verified == true)',
    payloadSummary: { email_verified: false, status: 'signed' },
  },
  {
    id: 'DD-08',
    title: 'Malformed SHA-256 Document Hash',
    targetPath: '/organizations/org_1/documents/doc_2',
    operation: 'create',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 2 (Regex & Size Validation)',
    payloadSummary: { documentHash: 'not-a-valid-sha256-digest' },
  },
  {
    id: 'DD-09',
    title: 'Terminal State Signature Overwrite',
    targetPath: '/organizations/org_1/documents/doc_completed/signers/user_1',
    operation: 'update',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByPillar: 'Terminal State Locking (parent doc status != completed/revoked)',
    payloadSummary: { status: 'declined' },
  },
  {
    id: 'DD-10',
    title: 'Audit Log Modification or Deletion',
    targetPath: '/organizations/org_1/auditLogs/log_1',
    operation: 'delete',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByPillar: 'Immutable Audit Trail (allow update, delete: if false)',
    payloadSummary: { action: 'delete' },
  },
  {
    id: 'DD-11',
    title: 'Public Verification Collection Scraping',
    targetPath: '/verifications',
    operation: 'list',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 8 (allow list: if false on public verifications)',
    payloadSummary: { query: 'all' },
  },
  {
    id: 'DD-12',
    title: 'Cross-User Private Profile Read',
    targetPath: '/users/victim_uid',
    operation: 'get',
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 6 (PII Isolation isOwner)',
    payloadSummary: { callerUid: 'attacker_uid' },
  },
];

if (DIRTY_DOZEN_SECURITY_CASES.length !== 12) {
  throw new Error('Expected exactly 12 Dirty Dozen security cases.');
}
