import {
  ArrowRight,
  CheckCircle2,
  Clock,
  FileSignature,
  KeyRound,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  type AuditLogEntry,
  type NavSection,
  type Organization,
  type OrganizationMember,
  PLAN_CATALOG,
  type SigningDocument,
  type SigningKeyRecord,
} from '../types';

interface OverviewViewProps {
  organization: Organization;
  currentMember: OrganizationMember;
  members: OrganizationMember[];
  documents: SigningDocument[];
  auditLogs: AuditLogEntry[];
  keys: SigningKeyRecord[];
  onNavigate: (section: NavSection) => void;
  onOpenDocument: (docId: string) => void;
}

export function OverviewView({
  organization,
  currentMember,
  members,
  documents,
  auditLogs,
  keys,
  onNavigate,
  onOpenDocument,
}: OverviewViewProps) {
  const activeWorkflows = documents.filter((d) => d.status === 'awaiting_signatures').length;
  const completedDocs = documents.filter((d) => d.status === 'completed').length;
  const activeKeys = keys.filter((k) => k.status === 'active').length;
  const planDef = PLAN_CATALOG[organization.plan];

  const awaitingActionDocs = documents
    .filter((d) => d.status === 'awaiting_signatures')
    .slice(0, 5);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            {organization.name}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>{planDef.name} Subscription</span>
            <span aria-hidden="true">·</span>
            <span>Your role: {currentMember.role.toUpperCase()}</span>
            <span aria-hidden="true">·</span>
            <span>{organization.requireDualApproval ? 'Dual-approval policy active' : 'Standard approval policy'}</span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {activeKeys === 0 && currentMember.permissions.canSignDocuments && (
            <button
              type="button"
              onClick={() => onNavigate('keys')}
              className="inline-flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300 whitespace-nowrap"
            >
              <KeyRound className="h-3.5 w-3.5" />
              Register Signing Key
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('workflows')}
            className="inline-flex items-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 whitespace-nowrap"
          >
            <FileSignature className="h-4 w-4" />
            Open Workflows
          </button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Active Workflows</span>
            <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="mt-2 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {activeWorkflows}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Awaiting signatures
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Completed &amp; Certified</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
          </div>
          <div className="mt-2 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {completedDocs}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {organization.docsUsedThisMonth} / {organization.monthlyDocLimit} monthly quota
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Team Members</span>
            <Users className="h-4 w-4 text-blue-700 dark:text-blue-400" />
          </div>
          <div className="mt-2 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {members.length}
            <span className="text-sm font-normal text-slate-400"> / {organization.seatLimit}</span>
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Role-restricted seats
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Your Signing Keys</span>
            <ShieldCheck className="h-4 w-4 text-blue-700 dark:text-blue-400" />
          </div>
          <div className="mt-2 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {activeKeys}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Active ECDSA P-256 keys
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Active Signing Queue
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('workflows')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
            >
              View all
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          {awaitingActionDocs.length === 0 ? (
            <div className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No workflows are currently awaiting signatures.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {awaitingActionDocs.map((docItem) => (
                <button
                  key={docItem.id}
                  type="button"
                  onClick={() => onOpenDocument(docItem.id)}
                  className="flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-slate-900 dark:text-white">
                      {docItem.title}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>{docItem.workflowMode === 'sequential' ? 'Sequential' : 'Parallel'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{docItem.documentHash.slice(0, 12)}…</span>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-mono text-xs font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                      {docItem.completedSignaturesCount} / {docItem.requiredSignersCount} signed
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Recent Audit Events
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('audit')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
            >
              Full trail
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          {auditLogs.length === 0 ? (
            <div className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No audit events recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {auditLogs.slice(0, 6).map((entry) => (
                <div key={entry.id} className="px-5 py-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-900 dark:text-white truncate">
                      {entry.targetLabel}
                    </span>
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400 shrink-0">
                      {entry.action.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    By {entry.actorName}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
