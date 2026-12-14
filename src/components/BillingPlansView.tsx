import { useState } from 'react';
import { CheckCircle2, CreditCard, ShieldCheck } from 'lucide-react';
import { updateOrganizationPlan } from '../services/firestoreService';
import {
  type BillingCycle,
  type Organization,
  type OrganizationMember,
  type OrgPlanId,
  PLAN_CATALOG,
} from '../types';

interface BillingPlansViewProps {
  organization: Organization;
  currentMember: OrganizationMember;
  memberCount: number;
  onRefresh: () => Promise<void>;
}

export function BillingPlansView({
  organization,
  currentMember,
  memberCount,
  onRefresh,
}: BillingPlansViewProps) {
  const canManageBilling =
    currentMember.role === 'owner' ||
    currentMember.role === 'admin' ||
    currentMember.permissions.canManageBilling;

  const [billingCycle, setBillingCycle] = useState<BillingCycle>(organization.billingCycle);
  const [requireDualApproval, setRequireDualApproval] = useState<boolean>(
    organization.requireDualApproval,
  );
  const [saving, setSaving] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSelectPlan(planId: OrgPlanId) {
    if (!canManageBilling) return;
    setSaving(planId);
    setError(null);
    setMessage(null);
    try {
      await updateOrganizationPlan(organization.id, currentMember, {
        plan: planId,
        billingCycle,
        requireDualApproval,
      });
      await onRefresh();
      setMessage(`Organization subscription updated to ${PLAN_CATALOG[planId].name} (${billingCycle}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update subscription plan.');
    } finally {
      setSaving(null);
    }
  }

  async function handleToggleDualApproval() {
    if (!canManageBilling) return;
    const nextVal = !requireDualApproval;
    setRequireDualApproval(nextVal);
    setSaving('policy');
    setError(null);
    setMessage(null);
    try {
      await updateOrganizationPlan(organization.id, currentMember, {
        plan: organization.plan,
        billingCycle,
        requireDualApproval: nextVal,
      });
      await onRefresh();
      setMessage(
        nextVal
          ? 'Dual-approval signature policy enabled for workflows.'
          : 'Dual-approval signature policy disabled.',
      );
    } catch (err) {
      setRequireDualApproval(!nextVal);
      setError(err instanceof Error ? err.message : 'Unable to update policy.');
    } finally {
      setSaving(null);
    }
  }

  const currentPlanDef = PLAN_CATALOG[organization.plan];
  const docPct = Math.min(
    100,
    Math.round((organization.docsUsedThisMonth / organization.monthlyDocLimit) * 100),
  );
  const seatPct = Math.min(100, Math.round((memberCount / organization.seatLimit) * 100));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Subscription &amp; Organization Policies
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Manage plan limits, billing cadence, and signature compliance policies for {organization.name}.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-sm dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setBillingCycle('monthly')}
            className={`rounded-md px-3 py-1.5 font-medium transition-colors whitespace-nowrap ${
              billingCycle === 'monthly'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Monthly Billing
          </button>
          <button
            type="button"
            onClick={() => setBillingCycle('annual')}
            className={`rounded-md px-3 py-1.5 font-medium transition-colors whitespace-nowrap ${
              billingCycle === 'annual'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Annual Billing (Save 18%)
          </button>
        </div>
      </div>

      {message && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-600 dark:text-slate-400">
              Current Plan
            </span>
            <CreditCard className="h-4 w-4 text-blue-700 dark:text-blue-400" />
          </div>
          <div className="mt-2 font-display text-xl font-bold text-slate-900 dark:text-white">
            {currentPlanDef.name} · {organization.billingCycle === 'annual' ? 'Annual' : 'Monthly'}
          </div>
          <div className="mt-4 space-y-3">
            <div>
              <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400">
                <span>Monthly Document Workflows</span>
                <span className="font-mono tabular-nums">
                  {organization.docsUsedThisMonth} / {organization.monthlyDocLimit}
                </span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className="h-full bg-blue-700 dark:bg-blue-500"
                  style={{ width: `${docPct}%` }}
                />
              </div>
            </div>
            <div>
              <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400">
                <span>Active Team Seats</span>
                <span className="font-mono tabular-nums">
                  {memberCount} / {organization.seatLimit}
                </span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className="h-full bg-blue-700 dark:bg-blue-500"
                  style={{ width: `${seatPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-slate-600 dark:text-slate-400">
                Organization Signing Policy
              </span>
              <ShieldCheck className="h-4 w-4 text-blue-700 dark:text-blue-400" />
            </div>
            <h2 className="mt-2 font-display text-base font-semibold text-slate-900 dark:text-white">
              Dual-Signer Governance Recommendation
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
              Require at least two authorized signatories when launching high-value agreements inside {organization.name}.
            </p>
          </div>
          <div className="mt-5 flex items-center justify-between border-t border-slate-200 pt-4 dark:border-slate-800">
            <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
              {requireDualApproval ? 'Enabled' : 'Disabled'}
            </span>
            <button
              type="button"
              disabled={!canManageBilling || saving === 'policy'}
              onClick={() => void handleToggleDualApproval()}
              className="rounded-md border border-slate-300 px-3.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {requireDualApproval ? 'Disable Policy' : 'Enable Policy'}
            </button>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {Object.values(PLAN_CATALOG).map((plan) => {
          const isCurrent = organization.plan === plan.id && organization.billingCycle === billingCycle;
          const price = billingCycle === 'annual' ? plan.annualPriceUsd : plan.monthlyPriceUsd;
          return (
            <div
              key={plan.id}
              className={`flex flex-col justify-between rounded-lg border p-6 ${
                organization.plan === plan.id
                  ? 'border-blue-700 bg-white dark:border-blue-500 dark:bg-slate-900'
                  : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {plan.audience}
                  </span>
                  {organization.plan === plan.id && (
                    <span className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                      Active Plan
                    </span>
                  )}
                </div>
                <h3 className="mt-1 font-display text-xl font-bold text-slate-900 dark:text-white">
                  {plan.name}
                </h3>
                <div className="mt-4 flex items-baseline gap-1">
                  <span className="font-display text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
                    ${price}
                  </span>
                  <span className="text-sm text-slate-500 dark:text-slate-400">
                    / org / month
                  </span>
                </div>
                <div className="mt-5 border-t border-slate-200 pt-4 space-y-2.5 text-sm text-slate-600 dark:border-slate-800 dark:text-slate-300">
                  {plan.features.map((feat) => (
                    <div key={feat} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400" />
                      <span>{feat}</span>
                    </div>
                  ))}
                </div>
              </div>

              <button
                type="button"
                disabled={!canManageBilling || isCurrent || saving === plan.id}
                onClick={() => void handleSelectPlan(plan.id)}
                className={`mt-6 w-full rounded-md px-4 py-2 text-sm font-medium transition-colors ${
                  isCurrent
                    ? 'border border-slate-200 bg-slate-100 text-slate-500 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-400'
                    : 'bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-50'
                }`}
              >
                {saving === plan.id
                  ? 'Updating…'
                  : isCurrent
                    ? 'Current Plan'
                    : canManageBilling
                      ? `Switch to ${plan.name}`
                      : 'Requires Billing Permission'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
