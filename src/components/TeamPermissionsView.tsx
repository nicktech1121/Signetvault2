import { useState } from 'react';
import {
  Check,
  Copy,
  Shield,
  Trash2,
  UserPlus,
  XCircle,
} from 'lucide-react';
import {
  createOrgInvitation,
  removeOrgMember,
  revokeOrgInvitation,
  updateMemberPermissions,
} from '../services/firestoreService';
import {
  type MemberPermissions,
  type MemberRole,
  type MemberStatus,
  type Organization,
  type OrganizationInvitation,
  type OrganizationMember,
  ROLE_PERMISSION_PRESETS,
} from '../types';

interface TeamPermissionsViewProps {
  organization: Organization;
  currentMember: OrganizationMember;
  members: OrganizationMember[];
  invitations: OrganizationInvitation[];
  onRefresh: () => Promise<void>;
}

const ROLE_LABELS: Record<MemberRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  signer: 'Signer',
  reviewer: 'Reviewer',
  viewer: 'Viewer',
};

const ROLE_DESCRIPTIONS: Record<MemberRole, string> = {
  owner: 'Full organization custody, billing, team RBAC, and workflow control.',
  admin: 'Manage team roles, launch/revoke workflows, and sign documents.',
  signer: 'Create document workflows, sign assigned documents, and verify proofs.',
  reviewer: 'Inspect workflows and run cryptographic signature verification only.',
  viewer: 'Read-only access to organization documents and verification proofs.',
};

const PERMISSION_KEYS: Array<{ key: keyof MemberPermissions; label: string }> = [
  { key: 'canCreateWorkflows', label: 'Create' },
  { key: 'canSignDocuments', label: 'Sign' },
  { key: 'canVerifyDocuments', label: 'Verify' },
  { key: 'canManageTeam', label: 'Team' },
  { key: 'canManageBilling', label: 'Billing' },
];

export function TeamPermissionsView({
  organization,
  currentMember,
  members,
  invitations,
  onRefresh,
}: TeamPermissionsViewProps) {
  const canManageTeam =
    currentMember.role === 'owner' ||
    currentMember.role === 'admin' ||
    currentMember.permissions.canManageTeam;

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<Exclude<MemberRole, 'owner'>>('signer');
  const [inviteDept, setInviteDept] = useState('Legal');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pendingInvites = invitations.filter((inv) => inv.status === 'pending');
  const seatsUsed = members.length + pendingInvites.length;
  const seatLimitReached = seatsUsed >= organization.seatLimit;

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!canManageTeam) return;
    if (seatLimitReached) {
      setError(
        `Seat limit (${organization.seatLimit}) reached on the ${organization.plan} plan. Upgrade your subscription to invite more members.`,
      );
      return;
    }
    setBusyId('invite');
    setError(null);
    try {
      await createOrgInvitation(organization, currentMember, {
        email: inviteEmail.trim(),
        role: inviteRole,
        department: inviteDept.trim() || 'General',
      });
      setInviteEmail('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send invitation.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRoleChange(member: OrganizationMember, nextRole: MemberRole) {
    if (!canManageTeam || member.role === 'owner') return;
    setBusyId(member.uid);
    setError(null);
    try {
      await updateMemberPermissions(organization.id, currentMember, member, {
        role: nextRole,
        permissions: ROLE_PERMISSION_PRESETS[nextRole],
        department: member.department,
        status: member.status,
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update member role.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleTogglePermission(
    member: OrganizationMember,
    permKey: keyof MemberPermissions,
  ) {
    if (!canManageTeam || member.role === 'owner') return;
    setBusyId(`${member.uid}-${permKey}`);
    setError(null);
    try {
      const nextPermissions: MemberPermissions = {
        ...member.permissions,
        [permKey]: !member.permissions[permKey],
      };
      await updateMemberPermissions(organization.id, currentMember, member, {
        role: member.role,
        permissions: nextPermissions,
        department: member.department,
        status: member.status,
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update permission.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleStatus(member: OrganizationMember) {
    if (!canManageTeam || member.role === 'owner') return;
    const nextStatus: MemberStatus = member.status === 'active' ? 'suspended' : 'active';
    setBusyId(`status-${member.uid}`);
    setError(null);
    try {
      await updateMemberPermissions(organization.id, currentMember, member, {
        role: member.role,
        permissions: member.permissions,
        department: member.department,
        status: nextStatus,
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update member status.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemoveMember(member: OrganizationMember) {
    if (!canManageTeam || member.role === 'owner') return;
    setBusyId(`del-${member.uid}`);
    setError(null);
    try {
      await removeOrgMember(organization.id, currentMember, member);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove member.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRevokeInvite(inviteId: string) {
    if (!canManageTeam) return;
    setBusyId(inviteId);
    setError(null);
    try {
      await revokeOrgInvitation(organization.id, currentMember, inviteId);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to revoke invitation.');
    } finally {
      setBusyId(null);
    }
  }

  async function copyInvite(invite: OrganizationInvitation) {
    const url = `${window.location.origin}/?joinOrg=${encodeURIComponent(invite.orgId)}&invite=${encodeURIComponent(invite.id)}`;
    await navigator.clipboard.writeText(url);
    setCopiedId(invite.id);
    setTimeout(() => setCopiedId(null), 2000);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Team &amp; Role-Based Permissions
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Invite team members, assign roles, and restrict document workflow actions across {organization.name}.
          </p>
        </div>

        <div className="rounded-md border border-slate-200 bg-white px-4 py-2 text-sm dark:border-slate-800 dark:bg-slate-900">
          <span className="text-slate-500 dark:text-slate-400">Seats allocated: </span>
          <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
            {seatsUsed} / {organization.seatLimit}
          </span>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-5">
        {(['owner', 'admin', 'signer', 'reviewer', 'viewer'] as MemberRole[]).map((role) => (
          <div
            key={role}
            className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              {ROLE_LABELS[role]}
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {ROLE_DESCRIPTIONS[role]}
            </p>
          </div>
        ))}
      </div>

      {canManageTeam ? (
        <form
          onSubmit={(e) => void handleInvite(e)}
          className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Invite Team Member
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Shareable invite link bound to recipient email
            </span>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-5">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Work Email
              </label>
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="colleague@company.com"
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Assigned Role
              </label>
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as Exclude<MemberRole, 'owner'>)}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              >
                <option value="admin">Admin</option>
                <option value="signer">Signer</option>
                <option value="reviewer">Reviewer</option>
                <option value="viewer">Viewer</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Department
              </label>
              <input
                type="text"
                maxLength={80}
                value={inviteDept}
                onChange={(e) => setInviteDept(e.target.value)}
                placeholder="Legal"
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            <div className="sm:col-span-2 flex items-end">
              <button
                type="submit"
                disabled={busyId === 'invite' || seatLimitReached}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
              >
                <UserPlus className="h-4 w-4" />
                {busyId === 'invite' ? 'Sending…' : 'Invite'}
              </button>
            </div>
          </div>
        </form>
      ) : (
        <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white px-5 py-4 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
          <Shield className="h-4 w-4 shrink-0 text-slate-400" />
          <span>
            You are viewing team permissions with the {ROLE_LABELS[currentMember.role]} role. Only organization Owners and Admins can invite members or modify RBAC policies.
          </span>
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Active Team Directory &amp; Permission Gates
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
              <tr>
                <th className="px-5 py-3">Member</th>
                <th className="px-4 py-3">Department</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Workflow Permissions</th>
                <th className="px-4 py-3">Status</th>
                {canManageTeam && <th className="px-5 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {members.map((member) => {
                const isSelf = member.uid === currentMember.uid;
                const isOwnerRow = member.role === 'owner';
                return (
                  <tr
                    key={member.uid}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                  >
                    <td className="px-5 py-3.5">
                      <div className="font-medium text-slate-900 dark:text-white">
                        {member.displayName} {isSelf && '(You)'}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {member.email}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-slate-600 dark:text-slate-300">
                      {member.department || 'General'}
                    </td>
                    <td className="px-4 py-3.5">
                      {canManageTeam && !isOwnerRow ? (
                        <select
                          aria-label={`Role for ${member.displayName}`}
                          disabled={busyId === member.uid}
                          value={member.role}
                          onChange={(e) =>
                            void handleRoleChange(member, e.target.value as MemberRole)
                          }
                          className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        >
                          <option value="admin">Admin</option>
                          <option value="signer">Signer</option>
                          <option value="reviewer">Reviewer</option>
                          <option value="viewer">Viewer</option>
                        </select>
                      ) : (
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {ROLE_LABELS[member.role]}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex flex-wrap gap-1.5">
                        {PERMISSION_KEYS.map(({ key, label }) => {
                          const enabled = member.permissions[key];
                          const editable = canManageTeam && !isOwnerRow;
                          return (
                            <button
                              key={key}
                              type="button"
                              disabled={!editable || busyId === `${member.uid}-${key}`}
                              onClick={() => void handleTogglePermission(member, key)}
                              className={`inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                                enabled
                                  ? 'bg-blue-50 text-blue-800 border border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800'
                                  : 'bg-slate-100 text-slate-500 border border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
                              } ${editable ? 'cursor-pointer hover:opacity-80' : 'cursor-default'}`}
                            >
                              {enabled && <Check className="h-3 w-3" />}
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`text-xs font-semibold ${
                          member.status === 'active'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {member.status === 'active' ? 'Active' : 'Suspended'}
                      </span>
                    </td>
                    {canManageTeam && (
                      <td className="px-5 py-3.5 text-right">
                        {!isOwnerRow && (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busyId === `status-${member.uid}`}
                              onClick={() => void handleToggleStatus(member)}
                              className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap"
                            >
                              {member.status === 'active' ? 'Suspend' : 'Restore'}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === `del-${member.uid}`}
                              onClick={() => void handleRemoveMember(member)}
                              aria-label={`Remove ${member.displayName}`}
                              className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {canManageTeam && (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Pending &amp; Past Invitations
            </h2>
          </div>
          {invitations.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No invitations issued yet. Invite a teammate above to share an access link.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                  <tr>
                    <th className="px-5 py-3">Recipient Email</th>
                    <th className="px-4 py-3">Role · Dept</th>
                    <th className="px-4 py-3">Invite Code</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {invitations.map((inv) => (
                    <tr key={inv.id}>
                      <td className="px-5 py-3 font-medium text-slate-900 dark:text-white">
                        {inv.email}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                        {ROLE_LABELS[inv.role]} · {inv.department}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-400">
                        {inv.orgId}:{inv.id}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`text-xs font-semibold ${
                            inv.status === 'pending'
                              ? 'text-amber-700 dark:text-amber-400'
                              : inv.status === 'accepted'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {inv.status.charAt(0).toUpperCase() + inv.status.slice(1)}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right">
                        {inv.status === 'pending' && (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void copyInvite(inv)}
                              className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                            >
                              {copiedId === inv.id ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                                  Copied Link
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3.5 w-3.5" />
                                  Copy Link
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={busyId === inv.id}
                              onClick={() => void handleRevokeInvite(inv.id)}
                              className="inline-flex items-center gap-1 rounded border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40 whitespace-nowrap"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Revoke
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
