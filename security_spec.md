# Security Specification & Threat Model — SignetVault

## 1. Data Invariants
1. **Strict Tenant Isolation**: Every organization document, member record, invitation, workflow document, signer step, and audit log belongs to a single `/organizations/{orgId}` subtree and is accessible ONLY to verified active members of `{orgId}` (`exists(/databases/$(database)/documents/organizations/$(orgId)/members/$(request.auth.uid))` with `status == 'active'`).
2. **No Self-Assigned Roles**: Creating `/users/{userId}/orgMemberships/{orgId}` requires the corresponding `/organizations/{orgId}/members/{userId}` document to exist or be atomically created (`existsAfter(...)`), and joining an existing org via invite requires a valid `pending` invitation matching `request.auth.token.email` (`email_verified == true`).
3. **Immutable Ownership & Timestamps**: `ownerId`, `createdBy`, `uid`, `orgId`, and `createdAt` cannot be modified after creation. `createdAt == request.time` on creation and `updatedAt == request.time` on updates.
4. **Terminal Workflow Locking**: Once a `SigningDocument` reaches `completed` or `revoked`, signers can no longer modify signatures, and audit logs are strictly append-only (`update: false, delete: false`).
5. **PII Isolation**: User emails are isolated inside `/users/{userId}` (owner-only) and `/organizations/{orgId}/members/{memberUid}` (active org-members only). Public verification certificates at `/verifications/{certificateId}` contain zero emails, phone numbers, or addresses, and disallow `list` queries.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Cross-Tenant Read/List**: Non-member queries `/organizations/org_alpha/documents`. Expect `PERMISSION_DENIED`.
2. **ID Poisoning**: Creating `/organizations/<2000-char-string>` or invalid characters `../admin`. Expect `PERMISSION_DENIED`.
3. **Shadow Field Injection**: Creating an organization with `{ ..., isEnterpriseFree: true }` not in `hasOnly`. Expect `PERMISSION_DENIED`.
4. **Privilege Escalation on Self**: A `signer` member updates their own `/organizations/org_1/members/{uid}` to `{ role: 'owner', permissions: { canManageBilling: true } }`. Expect `PERMISSION_DENIED`.
5. **Owner Hijack**: Updating `/organizations/org_1` to change `ownerId` to attacker UID. Expect `PERMISSION_DENIED`.
6. **Spoofed Creation Timestamp**: Creating a document with backdated `createdAt: Timestamp(2020-01-01)`. Expect `PERMISSION_DENIED`.
7. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts to sign a document or create an org. Expect `PERMISSION_DENIED`.
8. **Invalid SHA-256 Hash**: Creating a `SigningDocument` with `documentHash: "short"` instead of 64-char lowercase hex. Expect `PERMISSION_DENIED`.
9. **Terminal State Bypass**: Attempting to update a signer record on a document whose status is already `completed` or `revoked`. Expect `PERMISSION_DENIED`.
10. **Audit Log Tampering**: Org owner attempts `update` or `delete` on `/organizations/org_1/auditLogs/log_1`. Expect `PERMISSION_DENIED`.
11. **Public Verification Scraping**: Unauthenticated or signed-in user attempts `list` on `/verifications`. Expect `PERMISSION_DENIED`.
12. **Blanket User Profile Read**: Signed-in User B attempts `get` on `/users/userA`. Expect `PERMISSION_DENIED`.
