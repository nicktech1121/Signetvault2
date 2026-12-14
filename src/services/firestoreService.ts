import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  buildCanonicalSigningPayload,
  generateDeviceSigningKey,
  sha256Hex,
  signCanonicalPayload,
} from '../crypto/signingEngine';
import {
  computePdfPageContentHash,
  generateSamplePdfDocument,
  saveCachedDocumentFile,
} from '../crypto/documentPackage';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  type AuditAction,
  type AuditLogEntry,
  type BillingCycle,
  type DocumentCategory,
  type DocumentSigner,
  type MemberPermissions,
  type MemberRole,
  type MemberStatus,
  type Organization,
  type OrganizationInvitation,
  type OrganizationMember,
  type OrgMembershipIndex,
  type OrgPlanId,
  PLAN_CATALOG,
  ROLE_PERMISSION_PRESETS,
  type SigningDocument,
  type SigningKeyRecord,
  type UserProfile,
  type VerificationCertificate,
  type WorkflowMode,
} from '../types';

export function makeId(prefix: string): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${prefix}_${hex}`;
}

function clampStr(value: string, max: number): string {
  return value.trim().slice(0, max);
}

function sanitizeSlug(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return cleaned.length >= 2 ? cleaned : `org-${Date.now().toString(36)}`;
}

async function makeAuditHash(
  orgId: string,
  actorUid: string,
  action: AuditAction,
  targetLabel: string,
): Promise<string> {
  return sha256Hex(`${orgId}|${actorUid}|${action}|${targetLabel}|${Date.now()}`);
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    const safeName = clampStr(user.displayName || user.email?.split('@')[0] || 'Workspace User', 120);
    const safeEmail = clampStr((user.email || 'user@example.com').toLowerCase(), 200);
    if (!snap.exists()) {
      const payload = {
        uid: user.uid,
        email: safeEmail,
        displayName: safeName,
        defaultOrgId: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, payload);
      return {
        uid: user.uid,
        email: safeEmail,
        displayName: safeName,
        defaultOrgId: '',
      };
    }
    return snap.data() as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function setDefaultUserOrg(uid: string, orgId: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      defaultOrgId: clampStr(orgId, 128),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listUserMemberships(uid: string): Promise<OrgMembershipIndex[]> {
  const path = `users/${uid}/orgMemberships`;
  try {
    const q = query(collection(db, 'users', uid, 'orgMemberships'), limit(25));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as OrgMembershipIndex);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getOrganization(orgId: string): Promise<Organization | null> {
  const path = `organizations/${orgId}`;
  try {
    const snap = await getDoc(doc(db, 'organizations', orgId));
    return snap.exists() ? (snap.data() as Organization) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createOrganization(
  user: User,
  input: {
    name: string;
    domain?: string;
    plan: OrgPlanId;
    billingCycle: BillingCycle;
  },
): Promise<Organization> {
  const orgId = makeId('org');
  const planDef = PLAN_CATALOG[input.plan];
  const safeName = clampStr(input.name, 120);
  const slug = sanitizeSlug(safeName);
  const safeDomain = clampStr(input.domain || '', 120);
  const displayName = clampStr(user.displayName || user.email?.split('@')[0] || 'Owner', 120);
  const email = clampStr((user.email || '').toLowerCase(), 200);
  const logId = makeId('log');
  const metadataHash = await makeAuditHash(orgId, user.uid, 'org_created', safeName);

  const batch = writeBatch(db);
  const orgRef = doc(db, 'organizations', orgId);
  const memberRef = doc(db, 'organizations', orgId, 'members', user.uid);
  const membershipRef = doc(db, 'users', user.uid, 'orgMemberships', orgId);
  const userRef = doc(db, 'users', user.uid);
  const logRef = doc(db, 'organizations', orgId, 'auditLogs', logId);

  const orgPayload = {
    id: orgId,
    name: safeName,
    slug,
    domain: safeDomain,
    ownerId: user.uid,
    plan: input.plan,
    billingCycle: input.billingCycle,
    subscriptionStatus: 'active' as const,
    seatLimit: planDef.seatLimit,
    monthlyDocLimit: planDef.monthlyDocLimit,
    docsUsedThisMonth: 0,
    requireDualApproval: input.plan === 'enterprise',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  batch.set(orgRef, orgPayload);
  batch.set(memberRef, {
    uid: user.uid,
    orgId,
    displayName,
    email,
    role: 'owner',
    permissions: ROLE_PERMISSION_PRESETS.owner,
    department: 'Executive',
    status: 'active',
    addedBy: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(membershipRef, {
    orgId,
    userId: user.uid,
    orgName: safeName,
    role: 'owner',
    joinedAt: serverTimestamp(),
  });
  batch.update(userRef, {
    defaultOrgId: orgId,
    updatedAt: serverTimestamp(),
  });
  batch.set(logRef, {
    id: logId,
    orgId,
    docId: '',
    actorUid: user.uid,
    actorName: displayName,
    action: 'org_created',
    targetLabel: `${safeName} (${planDef.name} plan)`,
    metadataHash,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return {
      ...orgPayload,
      createdAt: undefined,
      updatedAt: undefined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `organizations/${orgId}`);
  }
}

export async function updateOrganizationPlan(
  orgId: string,
  actor: OrganizationMember,
  updates: {
    plan: OrgPlanId;
    billingCycle: BillingCycle;
    requireDualApproval: boolean;
  },
): Promise<void> {
  const planDef = PLAN_CATALOG[updates.plan];
  const logId = makeId('log');
  const metadataHash = await makeAuditHash(orgId, actor.uid, 'plan_updated', planDef.name);
  const batch = writeBatch(db);

  batch.update(doc(db, 'organizations', orgId), {
    plan: updates.plan,
    billingCycle: updates.billingCycle,
    seatLimit: planDef.seatLimit,
    monthlyDocLimit: planDef.monthlyDocLimit,
    requireDualApproval: updates.requireDualApproval,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'organizations', orgId, 'auditLogs', logId), {
    id: logId,
    orgId,
    docId: '',
    actorUid: actor.uid,
    actorName: actor.displayName,
    action: 'plan_updated',
    targetLabel: `${planDef.name} · ${updates.billingCycle}`,
    metadataHash,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `organizations/${orgId}`);
  }
}

export async function listOrgMembers(orgId: string): Promise<OrganizationMember[]> {
  const path = `organizations/${orgId}/members`;
  try {
    const q = query(collection(db, 'organizations', orgId, 'members'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as OrganizationMember);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateMemberPermissions(
  orgId: string,
  actor: OrganizationMember,
  targetMember: OrganizationMember,
  updates: {
    role: MemberRole;
    permissions: MemberPermissions;
    department: string;
    status: MemberStatus;
  },
): Promise<void> {
  const logId = makeId('log');
  const metadataHash = await makeAuditHash(
    orgId,
    actor.uid,
    'member_updated',
    `${targetMember.email}:${updates.role}`,
  );
  const batch = writeBatch(db);
  const effectiveRole = targetMember.role === 'owner' ? 'owner' : updates.role;

  batch.update(doc(db, 'organizations', orgId, 'members', targetMember.uid), {
    role: effectiveRole,
    permissions: updates.permissions,
    department: clampStr(updates.department, 80),
    status: targetMember.role === 'owner' ? 'active' : updates.status,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'organizations', orgId, 'auditLogs', logId), {
    id: logId,
    orgId,
    docId: '',
    actorUid: actor.uid,
    actorName: actor.displayName,
    action: 'member_updated',
    targetLabel: `${targetMember.displayName} (${effectiveRole})`,
    metadataHash,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `organizations/${orgId}/members/${targetMember.uid}`,
    );
  }
}

export async function removeOrgMember(
  orgId: string,
  actor: OrganizationMember,
  targetMember: OrganizationMember,
): Promise<void> {
  if (targetMember.role === 'owner') {
    throw new Error('The organization owner cannot be removed.');
  }
  const logId = makeId('log');
  const metadataHash = await makeAuditHash(orgId, actor.uid, 'member_removed', targetMember.email);
  const batch = writeBatch(db);

  batch.delete(doc(db, 'organizations', orgId, 'members', targetMember.uid));
  batch.delete(doc(db, 'users', targetMember.uid, 'orgMemberships', orgId));
  batch.set(doc(db, 'organizations', orgId, 'auditLogs', logId), {
    id: logId,
    orgId,
    docId: '',
    actorUid: actor.uid,
    actorName: actor.displayName,
    action: 'member_removed',
    targetLabel: `${targetMember.displayName} (${targetMember.email})`,
    metadataHash,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `organizations/${orgId}/members/${targetMember.uid}`,
    );
  }
}

export async function listOrgInvitations(orgId: string): Promise<OrganizationInvitation[]> {
  const path = `organizations/${orgId}/invitations`;
  try {
    const q = query(collection(db, 'organizations', orgId, 'invitations'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as OrganizationInvitation);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createOrgInvitation(
  org: Organization,
  actor: OrganizationMember,
  input: {
    email: string;
    role: Exclude<MemberRole, 'owner'>;
    department: string;
  },
): Promise<OrganizationInvitation> {
  const inviteId = makeId('inv');
  const safeEmail = clampStr(input.email.toLowerCase(), 200);
  const safeDept = clampStr(input.department || 'General', 80);
  const logId = makeId('log');
  const metadataHash = await makeAuditHash(org.id, actor.uid, 'member_invited', safeEmail);

  const batch = writeBatch(db);
  const invitePayload = {
    id: inviteId,
    orgId: org.id,
    orgName: org.name,
    email: safeEmail,
    role: input.role,
    department: safeDept,
    invitedBy: actor.uid,
    invitedByName: actor.displayName,
    status: 'pending' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  batch.set(doc(db, 'organizations', org.id, 'invitations', inviteId), invitePayload);
  batch.set(doc(db, 'organizations', org.id, 'auditLogs', logId), {
    id: logId,
    orgId: org.id,
    docId: '',
    actorUid: actor.uid,
    actorName: actor.displayName,
    action: 'member_invited',
    targetLabel: `${safeEmail} (${input.role})`,
    metadataHash,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return {
      ...invitePayload,
      createdAt: undefined,
      updatedAt: undefined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `organizations/${org.id}/invitations/${inviteId}`);
  }
}

export async function revokeOrgInvitation(
  orgId: string,
  actor: OrganizationMember,
  inviteId: string,
): Promise<void> {
  const path = `organizations/${orgId}/invitations/${inviteId}`;
  try {
    await updateDoc(doc(db, 'organizations', orgId, 'invitations', inviteId), {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function acceptOrgInvitation(
  orgId: string,
  inviteId: string,
  user: User,
): Promise<void> {
  const invitePath = `organizations/${orgId}/invitations/${inviteId}`;
  let inviteSnap;
  try {
    inviteSnap = await getDoc(doc(db, 'organizations', orgId, 'invitations', inviteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, invitePath);
  }

  if (!inviteSnap.exists()) {
    throw new Error('Invitation was not found or has been deleted.');
  }

  const invite = inviteSnap.data() as OrganizationInvitation;
  if (invite.status !== 'pending') {
    throw new Error(`Invitation is already ${invite.status}.`);
  }
  if ((user.email || '').toLowerCase() !== invite.email.toLowerCase()) {
    throw new Error(
      `This invitation was issued to ${invite.email}. Sign in with that verified email to accept.`,
    );
  }

  const displayName = clampStr(user.displayName || user.email?.split('@')[0] || 'Member', 120);
  const batch = writeBatch(db);

  batch.set(doc(db, 'organizations', orgId, 'members', user.uid), {
    uid: user.uid,
    orgId,
    displayName,
    email: (user.email || '').toLowerCase(),
    role: invite.role,
    permissions: ROLE_PERMISSION_PRESETS[invite.role],
    department: invite.department || 'General',
    status: 'active',
    addedBy: inviteId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', user.uid, 'orgMemberships', orgId), {
    orgId,
    userId: user.uid,
    orgName: invite.orgName,
    role: invite.role,
    joinedAt: serverTimestamp(),
  });

  batch.update(doc(db, 'organizations', orgId, 'invitations', inviteId), {
    status: 'accepted',
    updatedAt: serverTimestamp(),
  });

  batch.update(doc(db, 'users', user.uid), {
    defaultOrgId: orgId,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, invitePath);
  }
}

export async function listUserSigningKeys(uid: string): Promise<SigningKeyRecord[]> {
  const path = `users/${uid}/keys`;
  try {
    const q = query(collection(db, 'users', uid, 'keys'), limit(25));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as SigningKeyRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createUserSigningKey(
  user: User,
  label: string,
  orgId?: string,
  actorName?: string,
): Promise<SigningKeyRecord> {
  const keyId = makeId('key');
  const safeLabel = clampStr(label || 'Workstation ECDSA P-256 Key', 100);
  const { publicKeyJwk, fingerprint } = await generateDeviceSigningKey(keyId);
  const path = `users/${user.uid}/keys/${keyId}`;

  const keyPayload = {
    id: keyId,
    userId: user.uid,
    label: safeLabel,
    algorithm: 'ECDSA-P256-SHA256' as const,
    publicKeyJwk,
    fingerprint,
    status: 'active' as const,
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', user.uid, 'keys', keyId), keyPayload);
    if (orgId && actorName) {
      const logId = makeId('log');
      const metadataHash = await makeAuditHash(orgId, user.uid, 'key_registered', safeLabel);
      await setDoc(doc(db, 'organizations', orgId, 'auditLogs', logId), {
        id: logId,
        orgId,
        docId: '',
        actorUid: user.uid,
        actorName: clampStr(actorName, 120),
        action: 'key_registered',
        targetLabel: `${safeLabel} (${fingerprint.slice(0, 12)}…)`,
        metadataHash,
        createdAt: serverTimestamp(),
      });
    }
    return {
      ...keyPayload,
      createdAt: undefined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function revokeUserSigningKey(uid: string, keyId: string): Promise<void> {
  const path = `users/${uid}/keys/${keyId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'keys', keyId), {
      status: 'revoked',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listOrgDocuments(orgId: string): Promise<SigningDocument[]> {
  const path = `organizations/${orgId}/documents`;
  try {
    const q = query(
      collection(db, 'organizations', orgId, 'documents'),
      orderBy('createdAt', 'desc'),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as SigningDocument);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listDocumentSigners(orgId: string, docId: string): Promise<DocumentSigner[]> {
  const path = `organizations/${orgId}/documents/${docId}/signers`;
  try {
    const q = query(collection(db, 'organizations', orgId, 'documents', docId, 'signers'), limit(20));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as DocumentSigner)
      .sort((a, b) => a.order - b.order);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createDocumentWorkflow(
  org: Organization,
  actor: OrganizationMember,
  input: {
    title: string;
    category: DocumentCategory;
    fileName: string;
    fileSize: number;
    mimeType: string;
    contentPreview: string;
    documentHash: string;
    workflowMode: WorkflowMode;
    launchImmediately: boolean;
    expiresAt: string;
    signers: Array<{
      uid: string;
      displayName: string;
      email: string;
      roleLabel: string;
    }>;
  },
): Promise<SigningDocument> {
  if (org.docsUsedThisMonth >= org.monthlyDocLimit) {
    throw new Error(
      `Monthly document limit (${org.monthlyDocLimit}) reached for the ${PLAN_CATALOG[org.plan].name} plan. Upgrade your subscription to add more workflows.`,
    );
  }
  if (input.signers.length === 0 || input.signers.length > 10) {
    throw new Error('Select between 1 and 10 signers for the workflow.');
  }

  const docId = makeId('doc');
  const logId = makeId('log');
  const safeTitle = clampStr(input.title, 160);
  const status = input.launchImmediately ? 'awaiting_signatures' : 'draft';
  const metadataHash = await makeAuditHash(org.id, actor.uid, 'document_created', safeTitle);

  const batch = writeBatch(db);
  const docPayload = {
    id: docId,
    orgId: org.id,
    title: safeTitle,
    category: input.category,
    fileName: clampStr(input.fileName, 160),
    fileSize: Math.max(0, Math.round(input.fileSize)),
    mimeType: clampStr(input.mimeType || 'application/octet-stream', 120),
    contentPreview: clampStr(input.contentPreview, 4000),
    documentHash: input.documentHash.toLowerCase(),
    workflowMode: input.workflowMode,
    status,
    createdBy: actor.uid,
    createdByName: actor.displayName,
    requiredSignersCount: input.signers.length,
    completedSignaturesCount: 0,
    expiresAt: clampStr(input.expiresAt, 64),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  } as const;

  batch.set(doc(db, 'organizations', org.id, 'documents', docId), docPayload);

  input.signers.forEach((signer, index) => {
    batch.set(doc(db, 'organizations', org.id, 'documents', docId, 'signers', signer.uid), {
      uid: signer.uid,
      docId,
      orgId: org.id,
      displayName: clampStr(signer.displayName, 120),
      email: clampStr(signer.email.toLowerCase(), 200),
      order: index + 1,
      roleLabel: clampStr(signer.roleLabel || 'Authorized Signer', 80),
      status: 'pending',
      signatureB64: '',
      signedPayload: '',
      publicKeyJwk: null,
      keyFingerprint: '',
      certificateId: '',
      signedAtIso: '',
      declineReason: '',
      updatedAt: serverTimestamp(),
    });
  });

  batch.update(doc(db, 'organizations', org.id), {
    docsUsedThisMonth: org.docsUsedThisMonth + 1,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'organizations', org.id, 'auditLogs', logId), {
    id: logId,
    orgId: org.id,
    docId,
    actorUid: actor.uid,
    actorName: actor.displayName,
    action: input.launchImmediately ? 'workflow_launched' : 'document_created',
    targetLabel: safeTitle,
    metadataHash,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return {
      ...docPayload,
      createdAt: undefined,
      updatedAt: undefined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `organizations/${org.id}/documents/${docId}`);
  }
}

export async function launchDocumentWorkflow(
  orgId: string,
  docItem: SigningDocument,
  actor: OrganizationMember,
): Promise<void> {
  const logId = makeId('log');
  const metadataHash = await makeAuditHash(orgId, actor.uid, 'workflow_launched', docItem.title);
  const batch = writeBatch(db);

  batch.update(doc(db, 'organizations', orgId, 'documents', docItem.id), {
    status: 'awaiting_signatures',
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'organizations', orgId, 'auditLogs', logId), {
    id: logId,
    orgId,
    docId: docItem.id,
    actorUid: actor.uid,
    actorName: actor.displayName,
    action: 'workflow_launched',
    targetLabel: docItem.title,
    metadataHash,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `organizations/${orgId}/documents/${docItem.id}`,
    );
  }
}

export async function signDocumentStep(
  org: Organization,
  docItem: SigningDocument,
  signerStep: DocumentSigner,
  actor: OrganizationMember,
  signingKey: SigningKeyRecord,
  pdfPageContentHash?: string,
): Promise<VerificationCertificate> {
  const signedAtIso = new Date().toISOString();
  const canonicalPayload = buildCanonicalSigningPayload({
    documentHash: docItem.documentHash,
    docId: docItem.id,
    orgId: org.id,
    signerUid: actor.uid,
    signedAtIso,
    pdfPageContentHash,
  });

  const signatureB64 = await signCanonicalPayload(signingKey.id, canonicalPayload);
  const certificateId = makeId('cert');
  const logId = makeId('log');
  const nextCompleted = docItem.completedSignaturesCount + 1;
  const nextDocStatus =
    nextCompleted >= docItem.requiredSignersCount ? 'completed' : 'awaiting_signatures';
  const metadataHash = await makeAuditHash(
    org.id,
    actor.uid,
    'document_signed',
    `${docItem.title}:${certificateId}`,
  );

  const certPayload = {
    certificateId,
    orgId: org.id,
    orgName: org.name,
    documentTitle: docItem.title,
    documentHash: docItem.documentHash,
    signatureB64,
    signedPayload: canonicalPayload,
    publicKeyJwk: signingKey.publicKeyJwk,
    keyFingerprint: signingKey.fingerprint,
    signerName: actor.displayName,
    signedAtIso,
    algorithm: 'ECDSA-P256-SHA256' as const,
    revoked: false,
    issuerUid: actor.uid,
    createdAt: serverTimestamp(),
  };

  const batch = writeBatch(db);

  batch.update(
    doc(db, 'organizations', org.id, 'documents', docItem.id, 'signers', signerStep.uid),
    {
      status: 'signed',
      signatureB64,
      signedPayload: canonicalPayload,
      publicKeyJwk: signingKey.publicKeyJwk,
      keyFingerprint: signingKey.fingerprint,
      certificateId,
      signedAtIso,
      declineReason: '',
      updatedAt: serverTimestamp(),
    },
  );

  batch.update(doc(db, 'organizations', org.id, 'documents', docItem.id), {
    completedSignaturesCount: nextCompleted,
    status: nextDocStatus,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'verifications', certificateId), certPayload);

  batch.set(doc(db, 'organizations', org.id, 'auditLogs', logId), {
    id: logId,
    orgId: org.id,
    docId: docItem.id,
    actorUid: actor.uid,
    actorName: actor.displayName,
    action: 'document_signed',
    targetLabel: `${docItem.title} (${certificateId})`,
    metadataHash,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return {
      ...certPayload,
      createdAt: undefined,
    };
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `organizations/${org.id}/documents/${docItem.id}`,
    );
  }
}

export async function declineDocumentStep(
  orgId: string,
  docItem: SigningDocument,
  actor: OrganizationMember,
  reason: string,
): Promise<void> {
  const logId = makeId('log');
  const safeReason = clampStr(reason || 'Declined by signer', 300);
  const metadataHash = await makeAuditHash(orgId, actor.uid, 'document_declined', docItem.title);
  const batch = writeBatch(db);

  batch.update(doc(db, 'organizations', orgId, 'documents', docItem.id, 'signers', actor.uid), {
    status: 'declined',
    declineReason: safeReason,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'organizations', orgId, 'auditLogs', logId), {
    id: logId,
    orgId,
    docId: docItem.id,
    actorUid: actor.uid,
    actorName: actor.displayName,
    action: 'document_declined',
    targetLabel: `${docItem.title} — ${safeReason}`,
    metadataHash,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `organizations/${orgId}/documents/${docItem.id}/signers/${actor.uid}`,
    );
  }
}

export async function revokeDocumentWorkflow(
  orgId: string,
  docItem: SigningDocument,
  actor: OrganizationMember,
  certificateIds: string[],
): Promise<void> {
  const logId = makeId('log');
  const metadataHash = await makeAuditHash(orgId, actor.uid, 'document_revoked', docItem.title);
  const batch = writeBatch(db);

  batch.update(doc(db, 'organizations', orgId, 'documents', docItem.id), {
    status: 'revoked',
    updatedAt: serverTimestamp(),
  });

  for (const certId of certificateIds) {
    if (certId) {
      batch.update(doc(db, 'verifications', certId), { revoked: true });
    }
  }

  batch.set(doc(db, 'organizations', orgId, 'auditLogs', logId), {
    id: logId,
    orgId,
    docId: docItem.id,
    actorUid: actor.uid,
    actorName: actor.displayName,
    action: 'document_revoked',
    targetLabel: docItem.title,
    metadataHash,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `organizations/${orgId}/documents/${docItem.id}`,
    );
  }
}

export async function listAuditLogs(orgId: string): Promise<AuditLogEntry[]> {
  const path = `organizations/${orgId}/auditLogs`;
  try {
    const q = query(
      collection(db, 'organizations', orgId, 'auditLogs'),
      orderBy('createdAt', 'desc'),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AuditLogEntry);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function lookupVerificationCertificate(
  certificateId: string,
): Promise<VerificationCertificate | null> {
  const cleanId = certificateId.trim();
  if (cleanId.length < 16 || !/^[a-zA-Z0-9_-]+$/.test(cleanId)) {
    return null;
  }
  const path = `verifications/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'verifications', cleanId));
    return snap.exists() ? (snap.data() as VerificationCertificate) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function recordVerificationAudit(
  orgId: string,
  actor: OrganizationMember,
  targetLabel: string,
): Promise<void> {
  const logId = makeId('log');
  const metadataHash = await makeAuditHash(orgId, actor.uid, 'document_verified', targetLabel);
  try {
    await setDoc(doc(db, 'organizations', orgId, 'auditLogs', logId), {
      id: logId,
      orgId,
      docId: '',
      actorUid: actor.uid,
      actorName: actor.displayName,
      action: 'document_verified',
      targetLabel: clampStr(targetLabel, 200),
      metadataHash,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `organizations/${orgId}/auditLogs/${logId}`);
  }
}

export async function seedSampleOrganization(user: User): Promise<Organization> {
  const org = await createOrganization(user, {
    name: 'Northstar Legal Operations',
    domain: 'northstar-ops.example',
    plan: 'growth',
    billingCycle: 'annual',
  });

  const displayName = clampStr(user.displayName || user.email?.split('@')[0] || 'Owner', 120);
  const email = clampStr((user.email || '').toLowerCase(), 200);
  const actorMember: OrganizationMember = {
    uid: user.uid,
    orgId: org.id,
    displayName,
    email,
    role: 'owner',
    permissions: ROLE_PERMISSION_PRESETS.owner,
    department: 'Executive',
    status: 'active',
    addedBy: user.uid,
  };

  const keyRecord = await createUserSigningKey(
    user,
    'Primary Workstation ECDSA Key',
    org.id,
    displayName,
  );

  const msaParagraphs = [
    'Effective Date: December 14, 2026',
    'Parties: Northstar Legal Operations & Meridian Compute Corp.',
    '1. Scope of Services: Provider shall deliver redundant cryptographic custody and workflow routing with 99.95% uptime SLA.',
    '2. Data Integrity: All executed instruments shall be hashed via SHA-256 and signed with ECDSA P-256 keys without altering visual PDF content.',
  ];
  const msaPdfBytes = await generateSamplePdfDocument(
    'MASTER SERVICES AGREEMENT — MERIDIAN COMPUTE',
    msaParagraphs,
  );
  const msaPdfBuffer = msaPdfBytes.slice().buffer;
  const msaHash = await sha256Hex(msaPdfBuffer);
  const msaPageHash = await computePdfPageContentHash(msaPdfBuffer);

  const msaDoc = await createDocumentWorkflow(org, actorMember, {
    title: 'Master Services Agreement — Meridian Compute',
    category: 'msa',
    fileName: 'MSA-Meridian-Compute-2026.pdf',
    fileSize: msaPdfBytes.byteLength,
    mimeType: 'application/pdf',
    contentPreview: msaParagraphs.join('\n'),
    documentHash: msaHash,
    workflowMode: 'sequential',
    launchImmediately: true,
    expiresAt: '2027-01-31',
    signers: [
      {
        uid: user.uid,
        displayName,
        email,
        roleLabel: 'Authorized Signatory',
      },
    ],
  });

  await saveCachedDocumentFile({
    docId: msaDoc.id,
    fileName: 'MSA-Meridian-Compute-2026.pdf',
    mimeType: 'application/pdf',
    bytes: msaPdfBuffer,
  });

  await signDocumentStep(
    { ...org, docsUsedThisMonth: 1 },
    msaDoc,
    {
      uid: user.uid,
      docId: msaDoc.id,
      orgId: org.id,
      displayName,
      email,
      order: 1,
      roleLabel: 'Authorized Signatory',
      status: 'pending',
      signatureB64: '',
      signedPayload: '',
      keyFingerprint: '',
      certificateId: '',
      signedAtIso: '',
      declineReason: '',
    },
    actorMember,
    keyRecord,
    msaPageHash,
  );

  const ndaBody = [
    'MUTUAL NON-DISCLOSURE AGREEMENT — Q1 PARTNER ONBOARDING',
    'Confidentiality Term: 36 Months from Execution.',
    'Both parties agree to protect proprietary technical specifications, cryptographic architectures, and pricing schedules.',
  ].join('\n');
  const ndaBuffer = new TextEncoder().encode(ndaBody).buffer;
  const ndaHash = await sha256Hex(ndaBuffer);

  const ndaDoc = await createDocumentWorkflow(
    { ...org, docsUsedThisMonth: 1 },
    actorMember,
    {
      title: 'Mutual NDA — Helix Security Audit',
      category: 'nda',
      fileName: 'Mutual-NDA-Helix-Security.txt',
      fileSize: ndaBuffer.byteLength,
      mimeType: 'text/plain',
      contentPreview: ndaBody,
      documentHash: ndaHash,
      workflowMode: 'parallel',
      launchImmediately: true,
      expiresAt: '2027-02-15',
      signers: [
        {
          uid: user.uid,
          displayName,
          email,
          roleLabel: 'Executive Approver',
        },
      ],
    },
  );

  await saveCachedDocumentFile({
    docId: ndaDoc.id,
    fileName: 'Mutual-NDA-Helix-Security.txt',
    mimeType: 'text/plain',
    bytes: ndaBuffer,
  });

  await createOrgInvitation(org, actorMember, {
    email: 'counsel@northstar-ops.example',
    role: 'reviewer',
    department: 'Legal & Compliance',
  });

  const refreshed = await getOrganization(org.id);
  return refreshed ?? org;
}
