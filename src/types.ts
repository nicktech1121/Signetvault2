import type { Timestamp } from 'firebase/firestore';

export type OrgPlanId = 'starter' | 'growth' | 'enterprise';
export type BillingCycle = 'monthly' | 'annual';
export type SubscriptionStatus = 'active' | 'trialing' | 'past_due';

export type MemberRole = 'owner' | 'admin' | 'signer' | 'reviewer' | 'viewer';
export type MemberStatus = 'active' | 'suspended';

export interface MemberPermissions {
  canCreateWorkflows: boolean;
  canSignDocuments: boolean;
  canVerifyDocuments: boolean;
  canManageTeam: boolean;
  canManageBilling: boolean;
}

export interface PlanDefinition {
  id: OrgPlanId;
  name: string;
  audience: string;
  monthlyPriceUsd: number;
  annualPriceUsd: number;
  seatLimit: number;
  monthlyDocLimit: number;
  auditRetentionDays: number;
  features: string[];
}

export const PLAN_CATALOG: Record<OrgPlanId, PlanDefinition> = {
  starter: {
    id: 'starter',
    name: 'Starter',
    audience: 'For early-stage teams',
    monthlyPriceUsd: 29,
    annualPriceUsd: 24,
    seatLimit: 5,
    monthlyDocLimit: 25,
    auditRetentionDays: 90,
    features: [
      'Up to 5 team members with role presets',
      '25 cryptographic document workflows / month',
      'ECDSA P-256 + SHA-256 verification certificates',
      '90-day immutable audit log retention',
    ],
  },
  growth: {
    id: 'growth',
    name: 'Growth',
    audience: 'For scaling operations',
    monthlyPriceUsd: 99,
    annualPriceUsd: 79,
    seatLimit: 25,
    monthlyDocLimit: 500,
    auditRetentionDays: 365,
    features: [
      'Up to 25 team members with granular permissions',
      '500 cryptographic document workflows / month',
      'Sequential & parallel multi-signer routing',
      '1-year immutable audit log retention',
    ],
  },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise',
    audience: 'For regulated organizations',
    monthlyPriceUsd: 299,
    annualPriceUsd: 249,
    seatLimit: 250,
    monthlyDocLimit: 10000,
    auditRetentionDays: 2555,
    features: [
      'Up to 250 seats & multi-department RBAC',
      '10,000 cryptographic document workflows / month',
      'Dual-approval policy enforcement & instant revocation',
      '7-year compliance audit log retention',
    ],
  },
};

export const ROLE_PERMISSION_PRESETS: Record<MemberRole, MemberPermissions> = {
  owner: {
    canCreateWorkflows: true,
    canSignDocuments: true,
    canVerifyDocuments: true,
    canManageTeam: true,
    canManageBilling: true,
  },
  admin: {
    canCreateWorkflows: true,
    canSignDocuments: true,
    canVerifyDocuments: true,
    canManageTeam: true,
    canManageBilling: false,
  },
  signer: {
    canCreateWorkflows: true,
    canSignDocuments: true,
    canVerifyDocuments: true,
    canManageTeam: false,
    canManageBilling: false,
  },
  reviewer: {
    canCreateWorkflows: false,
    canSignDocuments: false,
    canVerifyDocuments: true,
    canManageTeam: false,
    canManageBilling: false,
  },
  viewer: {
    canCreateWorkflows: false,
    canSignDocuments: false,
    canVerifyDocuments: true,
    canManageTeam: false,
    canManageBilling: false,
  },
};

export interface PublicKeyJwkMap {
  kty: 'EC';
  crv: 'P-256';
  x: string;
  y: string;
  ext?: boolean;
  key_ops?: string[];
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  defaultOrgId?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface SigningKeyRecord {
  id: string;
  userId: string;
  label: string;
  algorithm: 'ECDSA-P256-SHA256';
  publicKeyJwk: PublicKeyJwkMap;
  fingerprint: string;
  status: 'active' | 'revoked';
  createdAt?: Timestamp;
}

export interface OrgMembershipIndex {
  orgId: string;
  userId: string;
  orgName: string;
  role: MemberRole;
  joinedAt?: Timestamp;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  domain?: string;
  ownerId: string;
  plan: OrgPlanId;
  billingCycle: BillingCycle;
  subscriptionStatus: SubscriptionStatus;
  seatLimit: number;
  monthlyDocLimit: number;
  docsUsedThisMonth: number;
  requireDualApproval: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface OrganizationMember {
  uid: string;
  orgId: string;
  displayName: string;
  email: string;
  role: MemberRole;
  permissions: MemberPermissions;
  department: string;
  status: MemberStatus;
  addedBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface OrganizationInvitation {
  id: string;
  orgId: string;
  orgName: string;
  email: string;
  role: Exclude<MemberRole, 'owner'>;
  department: string;
  invitedBy: string;
  invitedByName: string;
  status: 'pending' | 'accepted' | 'revoked';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type DocumentCategory =
  | 'nda'
  | 'msa'
  | 'employment'
  | 'board_resolution'
  | 'vendor_contract'
  | 'compliance';

export type WorkflowMode = 'sequential' | 'parallel';

export type DocumentStatus =
  | 'draft'
  | 'in_review'
  | 'awaiting_signatures'
  | 'completed'
  | 'revoked';

export interface SigningDocument {
  id: string;
  orgId: string;
  title: string;
  category: DocumentCategory;
  fileName: string;
  fileSize: number;
  mimeType: string;
  contentPreview: string;
  documentHash: string;
  workflowMode: WorkflowMode;
  status: DocumentStatus;
  createdBy: string;
  createdByName: string;
  requiredSignersCount: number;
  completedSignaturesCount: number;
  expiresAt: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface DocumentSigner {
  uid: string;
  docId: string;
  orgId: string;
  displayName: string;
  email: string;
  order: number;
  roleLabel: string;
  status: 'pending' | 'approved' | 'signed' | 'declined';
  signatureB64: string;
  signedPayload: string;
  publicKeyJwk?: PublicKeyJwkMap | null;
  keyFingerprint: string;
  certificateId: string;
  signedAtIso: string;
  declineReason: string;
  updatedAt?: Timestamp;
}

export type AuditAction =
  | 'org_created'
  | 'plan_updated'
  | 'member_invited'
  | 'member_updated'
  | 'member_removed'
  | 'document_created'
  | 'workflow_launched'
  | 'document_signed'
  | 'document_declined'
  | 'document_verified'
  | 'document_revoked'
  | 'key_registered';

export interface AuditLogEntry {
  id: string;
  orgId: string;
  docId: string;
  actorUid: string;
  actorName: string;
  action: AuditAction;
  targetLabel: string;
  metadataHash: string;
  createdAt?: Timestamp;
}

export interface VerificationCertificate {
  certificateId: string;
  orgId: string;
  orgName: string;
  documentTitle: string;
  documentHash: string;
  signatureB64: string;
  signedPayload: string;
  publicKeyJwk: PublicKeyJwkMap;
  keyFingerprint: string;
  signerName: string;
  signedAtIso: string;
  algorithm: 'ECDSA-P256-SHA256';
  revoked: boolean;
  issuerUid: string;
  createdAt?: Timestamp;
}

export type NavSection =
  | 'overview'
  | 'workflows'
  | 'verify'
  | 'team'
  | 'billing'
  | 'keys'
  | 'audit';
