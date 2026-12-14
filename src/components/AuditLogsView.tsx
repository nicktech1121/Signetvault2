import { useMemo, useState } from 'react';
import { Download, Search } from 'lucide-react';
import type { AuditLogEntry, Organization } from '../types';

interface AuditLogsViewProps {
  organization: Organization;
  auditLogs: AuditLogEntry[];
}

export function AuditLogsView({ organization, auditLogs }: AuditLogsViewProps) {
  const [queryText, setQueryText] = useState('');
  const [actionFilter, setActionFilter] = useState('all');

  const filtered = useMemo(() => {
    return auditLogs.filter((entry) => {
      if (actionFilter !== 'all' && entry.action !== actionFilter) return false;
      if (queryText.trim()) {
        const needle = queryText.toLowerCase();
        return (
          entry.targetLabel.toLowerCase().includes(needle) ||
          entry.actorName.toLowerCase().includes(needle) ||
          entry.action.toLowerCase().includes(needle)
        );
      }
      return true;
    });
  }, [auditLogs, actionFilter, queryText]);

  function exportCsv() {
    const header = ['id', 'action', 'actorName', 'targetLabel', 'metadataHash', 'timestamp'].join(
      ',',
    );
    const rows = filtered.map((e) => {
      const ts = e.createdAt ? e.createdAt.toDate().toISOString() : '';
      return [
        e.id,
        e.action,
        `"${e.actorName.replace(/"/g, '""')}"`,
        `"${e.targetLabel.replace(/"/g, '""')}"`,
        e.metadataHash,
        ts,
      ].join(',');
    });
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${organization.slug}-audit-trail.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Immutable Audit Trail
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Append-only log of every organization policy change, RBAC update, signature execution, and verification check.
          </p>
        </div>

        <button
          type="button"
          onClick={exportCsv}
          disabled={filtered.length === 0}
          className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
        >
          <Download className="h-4 w-4" />
          Export CSV
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Filter by actor, target, or event…"
            className="w-full rounded-md border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
        </div>

        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          aria-label="Filter by action type"
          className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
        >
          <option value="all">All Events</option>
          <option value="document_signed">Document Signed</option>
          <option value="document_created">Document Created</option>
          <option value="workflow_launched">Workflow Launched</option>
          <option value="document_verified">Document Verified</option>
          <option value="document_revoked">Document Revoked</option>
          <option value="member_invited">Member Invited</option>
          <option value="member_updated">Member Updated</option>
          <option value="plan_updated">Plan Updated</option>
          <option value="key_registered">Key Registered</option>
        </select>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {filtered.length === 0 ? (
          <div className="px-5 py-12 text-center text-sm text-slate-500 dark:text-slate-400">
            No matching audit events found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3">Event</th>
                  <th className="px-4 py-3">Target</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Checksum</th>
                  <th className="px-5 py-3 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filtered.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-3 font-mono text-xs font-medium text-slate-800 dark:text-slate-200">
                      {entry.action}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">
                      {entry.targetLabel}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      {entry.actorName}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-500 dark:text-slate-400">
                      {entry.metadataHash.slice(0, 14)}…
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                      {entry.createdAt
                        ? entry.createdAt.toDate().toISOString().replace('T', ' ').slice(0, 19)
                        : 'Just now'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
