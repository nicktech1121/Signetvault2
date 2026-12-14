import { useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, Plus, ShieldOff } from 'lucide-react';
import type { User } from 'firebase/auth';
import { hasLocalPrivateKey } from '../crypto/signingEngine';
import { createUserSigningKey, revokeUserSigningKey } from '../services/firestoreService';
import type { Organization, OrganizationMember, SigningKeyRecord } from '../types';

interface KeysViewProps {
  user: User;
  organization: Organization;
  currentMember: OrganizationMember;
  keys: SigningKeyRecord[];
  onRefresh: () => Promise<void>;
}

export function KeysView({
  user,
  organization,
  currentMember,
  keys,
  onRefresh,
}: KeysViewProps) {
  const [label, setLabel] = useState('Workstation ECDSA P-256 Key');
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [localPresence, setLocalPresence] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function checkLocalKeys() {
      const map: Record<string, boolean> = {};
      for (const k of keys) {
        map[k.id] = await hasLocalPrivateKey(k.id);
      }
      if (active) setLocalPresence(map);
    }
    void checkLocalKeys();
    return () => {
      active = false;
    };
  }, [keys]);

  async function handleGenerateKey(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      await createUserSigningKey(
        user,
        label.trim() || 'Workstation ECDSA Key',
        organization.id,
        currentMember.displayName,
      );
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate signing keypair.');
    } finally {
      setCreating(false);
    }
  }

  async function handleRevoke(keyId: string) {
    setRevokingId(keyId);
    setError(null);
    try {
      await revokeUserSigningKey(user.uid, keyId);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to revoke key.');
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Cryptographic Signing Keys
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Generate non-extractable ECDSA P-256 private keys stored locally in this browser while publishing your public verification JWK to your account.
        </p>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      <form
        onSubmit={(e) => void handleGenerateKey(e)}
        className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
      >
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
          Register New Device Signing Keypair
        </h2>
        <div className="mt-4 flex flex-wrap gap-3">
          <input
            type="text"
            required
            maxLength={100}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="e.g. MacBook Pro Chrome Hardware Key"
            className="min-w-[240px] flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
          <button
            type="submit"
            disabled={creating}
            className="inline-flex items-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            {creating ? 'Generating ECDSA P-256…' : 'Generate & Register Key'}
          </button>
        </div>
      </form>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Registered Public Keys ({keys.length})
          </h2>
        </div>

        {keys.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No cryptographic keys registered yet. Generate your first keypair above to sign documents.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {keys.map((key) => {
              const hasPrivate = localPresence[key.id] === true;
              return (
                <div
                  key={key.id}
                  className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <KeyRound className="h-4 w-4 text-blue-700 dark:text-blue-400" />
                      <span className="font-medium text-slate-900 dark:text-white">
                        {key.label}
                      </span>
                      <span
                        className={`text-xs font-semibold ${
                          key.status === 'active'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {key.status === 'active' ? 'Active' : 'Revoked'}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono">{key.algorithm}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">SHA-256: {key.fingerprint.slice(0, 20)}…</span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1">
                        {hasPrivate ? (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                            Private key present in this browser
                          </>
                        ) : (
                          'Private key stored on another device'
                        )}
                      </span>
                    </div>
                  </div>

                  {key.status === 'active' && (
                    <button
                      type="button"
                      disabled={revokingId === key.id}
                      onClick={() => void handleRevoke(key.id)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/40 whitespace-nowrap"
                    >
                      <ShieldOff className="h-3.5 w-3.5" />
                      {revokingId === key.id ? 'Revoking…' : 'Revoke Key'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
