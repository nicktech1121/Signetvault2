import { useState } from 'react';
import { Building2, Check, Sparkles, UserPlus, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  acceptOrgInvitation,
  createOrganization,
  seedSampleOrganization,
} from '../services/firestoreService';
import { type BillingCycle, type Organization, type OrgPlanId, PLAN_CATALOG } from '../types';

interface OnboardingModalProps {
  user: User;
  isFirstOrg: boolean;
  initialInviteCode?: string;
  onSuccess: (orgId: string) => Promise<void>;
  onClose?: () => void;
}

export function OnboardingModal({
  user,
  isFirstOrg,
  initialInviteCode,
  onSuccess,
  onClose,
}: OnboardingModalProps) {
  const [mode, setMode] = useState<'create' | 'join'>(initialInviteCode ? 'join' : 'create');
  const [orgName, setOrgName] = useState('');
  const [domain, setDomain] = useState('');
  const [plan, setPlan] = useState<OrgPlanId>('growth');
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('annual');
  const [inviteCode, setInviteCode] = useState(initialInviteCode || '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (orgName.trim().length < 2) {
      setError('Organization name must be at least 2 characters.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const created: Organization = await createOrganization(user, {
        name: orgName.trim(),
        domain: domain.trim(),
        plan,
        billingCycle,
      });
      await onSuccess(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create organization.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSeedSample() {
    setSubmitting(true);
    setError(null);
    try {
      const seeded = await seedSampleOrganization(user);
      await onSuccess(seeded.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to initialize sample workspace.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = inviteCode.trim();
    const parts = cleaned.split(':');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      setError('Enter an invite code in the format org_xxx:inv_xxx.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await acceptOrgInvitation(parts[0].trim(), parts[1].trim(), user);
      await onSuccess(parts[0].trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to accept invitation.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className={
        isFirstOrg
          ? 'min-h-screen bg-slate-50 px-6 py-12 dark:bg-slate-950'
          : 'fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4'
      }
    >
      <div className="mx-auto w-full max-w-2xl rounded-lg border border-slate-200 bg-white p-6 md:p-8 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              {isFirstOrg ? 'Set up your organization workspace' : 'Add or join an organization'}
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Signed in as {user.email}. Create a new tenant workspace or accept a team invitation.
            </p>
          </div>
          {!isFirstOrg && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="rounded-md p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="mt-5 flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => {
              setMode('create');
              setError(null);
            }}
            className={`flex-1 inline-flex items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
              mode === 'create'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            <Building2 className="h-4 w-4" />
            Create Organization
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('join');
              setError(null);
            }}
            className={`flex-1 inline-flex items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
              mode === 'join'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            <UserPlus className="h-4 w-4" />
            Join via Invite Code
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        )}

        {mode === 'create' ? (
          <form onSubmit={(e) => void handleCreate(e)} className="mt-6 space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
                  Organization Name
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  placeholder="Acme Legal Holdings"
                  className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
                  Corporate Domain (optional)
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={domain}
                  onChange={(e) => setDomain(e.target.value)}
                  placeholder="acme-legal.com"
                  className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Subscription Tier
                </label>
                <div className="inline-flex items-center gap-1 rounded-md bg-slate-100 p-0.5 text-xs dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setBillingCycle('monthly')}
                    className={`rounded px-2.5 py-1 font-medium transition-colors ${
                      billingCycle === 'monthly'
                        ? 'bg-white text-slate-900 dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Monthly
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillingCycle('annual')}
                    className={`rounded px-2.5 py-1 font-medium transition-colors ${
                      billingCycle === 'annual'
                        ? 'bg-white text-slate-900 dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Annual (Save 18%)
                  </button>
                </div>
              </div>

              <div className="mt-2.5 grid gap-3 sm:grid-cols-3">
                {Object.values(PLAN_CATALOG).map((item) => {
                  const selected = plan === item.id;
                  const price =
                    billingCycle === 'annual' ? item.annualPriceUsd : item.monthlyPriceUsd;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setPlan(item.id)}
                      className={`flex flex-col justify-between rounded-md border p-3.5 text-left transition-colors ${
                        selected
                          ? 'border-blue-700 bg-blue-50/60 dark:border-blue-500 dark:bg-blue-950/30'
                          : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950 dark:hover:border-slate-700'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                            {item.name}
                          </span>
                          {selected && <Check className="h-4 w-4 text-blue-700 dark:text-blue-400" />}
                        </div>
                        <div className="mt-1 font-display text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                          ${price}
                          <span className="text-xs font-normal text-slate-500">/mo</span>
                        </div>
                      </div>
                      <div className="mt-2 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                        {item.seatLimit} seats · {item.monthlyDocLimit} docs/mo
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-5 dark:border-slate-800">
              {isFirstOrg ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSeedSample()}
                  className="inline-flex items-center gap-2 rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <Sparkles className="h-4 w-4 text-blue-700 dark:text-blue-400" />
                  Load Sample Organization
                </button>
              ) : (
                <span />
              )}

              <button
                type="submit"
                disabled={submitting}
                className="rounded-md bg-blue-700 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
              >
                {submitting ? 'Provisioning Workspace…' : 'Create Organization'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={(e) => void handleJoin(e)} className="mt-6 space-y-5">
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
                Organization Invite Code
              </label>
              <input
                type="text"
                required
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder="org_1a2b3c4d5e6f:inv_9f8e7d6c5b4a"
                className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                Invitations are bound to your verified email ({user.email}). Your organization administrator can copy your invite link or code from Team &amp; Permissions.
              </p>
            </div>

            <div className="flex justify-end border-t border-slate-200 pt-5 dark:border-slate-800">
              <button
                type="submit"
                disabled={submitting}
                className="rounded-md bg-blue-700 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
              >
                {submitting ? 'Verifying Invitation…' : 'Accept & Join Organization'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
