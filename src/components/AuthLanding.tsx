import { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  FileCheck2,
  KeyRound,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
  Users,
} from 'lucide-react';
import { PLAN_CATALOG } from '../types';
import { VerifyPortalView } from './VerifyPortalView';

interface AuthLandingProps {
  onSignIn: () => Promise<void>;
  signingIn: boolean;
  authError: string | null;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  initialVerifyCertId?: string;
}

export function AuthLanding({
  onSignIn,
  signingIn,
  authError,
  darkMode,
  onToggleDarkMode,
  initialVerifyCertId,
}: AuthLandingProps) {
  const [activeTab, setActiveTab] = useState<'overview' | 'verify'>(
    initialVerifyCertId ? 'verify' : 'overview',
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-4">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('overview');
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            SignetVault
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a
              href="#architecture"
              onClick={() => setActiveTab('overview')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Cryptography
            </a>
            <a
              href="#workflows"
              onClick={() => setActiveTab('overview')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Workflows
            </a>
            <a
              href="#plans"
              onClick={() => setActiveTab('overview')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              Plans
            </a>
            <button
              type="button"
              onClick={() => setActiveTab('verify')}
              className={`hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'verify' ? 'text-blue-700 dark:text-blue-400 font-semibold' : ''
              }`}
            >
              Verify Signature
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onToggleDarkMode}
              aria-label="Toggle color theme"
              className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => void onSignIn()}
              disabled={signingIn}
              className="inline-flex items-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {signingIn ? 'Connecting…' : 'Sign in with Google'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {authError && (
        <div className="mx-auto mt-4 max-w-6xl px-6">
          <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            {authError}
          </div>
        </div>
      )}

      {activeTab === 'verify' ? (
        <main className="mx-auto max-w-6xl px-6 py-10">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
            <div>
              <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                Public Signature Verification Portal
              </h1>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Independently validate ECDSA P-256 certificates and SHA-256 document digests without an account.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              Back to Overview
            </button>
          </div>
          <VerifyPortalView initialCertId={initialVerifyCertId} />
        </main>
      ) : (
        <main id="top">
          <section className="mx-auto max-w-6xl px-6 pt-16 pb-14">
            <div className="grid gap-12 lg:grid-cols-12 lg:items-stretch">
              <div className="lg:col-span-7 flex flex-col justify-center">
                <p className="text-xs font-semibold tracking-wider text-blue-700 uppercase dark:text-blue-400">
                  Organization Signing Infrastructure
                </p>
                <h1 className="mt-3 font-display text-4xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-5xl text-balance">
                  Sign documents numerically and verify every signature mathematically.
                </h1>
                <p className="mt-5 max-w-2xl text-base leading-relaxed text-slate-600 dark:text-slate-300">
                  Subscribe your organization, assign role-based team permissions, route sequential or
                  parallel approval workflows, and issue tamper-evident ECDSA P-256 certificates that
                  any counterparty can verify in seconds.
                </p>

                <div className="mt-8 flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() => void onSignIn()}
                    disabled={signingIn}
                    className="inline-flex items-center gap-2 rounded-md bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    {signingIn ? 'Signing in…' : 'Launch Organization Workspace'}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('verify')}
                    className="inline-flex items-center gap-2 rounded-md border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                  >
                    <ShieldCheck className="h-4 w-4 text-blue-700 dark:text-blue-400" />
                    Verify a Certificate
                  </button>
                </div>

                <div className="mt-8 flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                  <span>SHA-256 Document Fingerprinting</span>
                  <span aria-hidden="true">·</span>
                  <span>ECDSA P-256 Asymmetric Keys</span>
                  <span aria-hidden="true">·</span>
                  <span>Multi-Tenant RBAC &amp; Audit Trail</span>
                </div>
              </div>

              <div className="lg:col-span-5">
                <div className="h-full rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between border-b border-slate-200 pb-4 dark:border-slate-800">
                      <span className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                        Cryptographic Verification Proof
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="h-4 w-4" />
                        Valid Signature
                      </span>
                    </div>

                    <div className="mt-5 space-y-4 text-sm">
                      <div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">Instrument</div>
                        <div className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                          Master Services Agreement — Meridian Compute
                        </div>
                      </div>

                      <div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          Document SHA-256 Digest
                        </div>
                        <div className="mt-1 rounded bg-slate-100 px-3 py-2 font-mono text-xs text-slate-800 break-all dark:bg-slate-950 dark:text-slate-200">
                          8f4e2a91c6b03d7e44a918f5c102be77d3f90a214c7e18b5d09362f1a4b88c02
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-4 pt-1">
                        <div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">Algorithm</div>
                          <div className="mt-0.5 font-mono text-xs font-medium text-slate-800 dark:text-slate-200">
                            ECDSA-P256-SHA256
                          </div>
                        </div>
                        <div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">Key Custody</div>
                          <div className="mt-0.5 text-xs font-medium text-slate-800 dark:text-slate-200">
                            Non-Extractable WebCrypto
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-6 border-t border-slate-200 pt-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    Any single-byte change to the source document immediately invalidates the SHA-256 digest and fails signature verification.
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section
            id="architecture"
            className="border-t border-slate-200 bg-white py-14 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="mx-auto max-w-6xl px-6">
              <div className="max-w-2xl">
                <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                  Built for organizational custody and verifiable trust
                </h2>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                  Every tenant operates inside an isolated workspace with enforced Firestore security rules, role-scoped permissions, and immutable execution logs.
                </p>
              </div>

              <div id="workflows" className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-950">
                  <KeyRound className="h-5 w-5 text-blue-700 dark:text-blue-400" />
                  <h3 className="mt-4 font-display text-base font-semibold text-slate-900 dark:text-white">
                    Hardware-Style Keys
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                    Signers generate ECDSA P-256 keypairs whose private keys remain non-extractable inside browser IndexedDB.
                  </p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-950">
                  <Users className="h-5 w-5 text-blue-700 dark:text-blue-400" />
                  <h3 className="mt-4 font-display text-base font-semibold text-slate-900 dark:text-white">
                    Team RBAC &amp; Invites
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                    Configure Owner, Admin, Signer, Reviewer, and Viewer roles with per-member permission gates.
                  </p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-950">
                  <FileCheck2 className="h-5 w-5 text-blue-700 dark:text-blue-400" />
                  <h3 className="mt-4 font-display text-base font-semibold text-slate-900 dark:text-white">
                    Sequential &amp; Parallel Routing
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                    Route contracts step-by-step or concurrently, track signer progress, and revoke compromised flows.
                  </p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-950">
                  <Lock className="h-5 w-5 text-blue-700 dark:text-blue-400" />
                  <h3 className="mt-4 font-display text-base font-semibold text-slate-900 dark:text-white">
                    Zero-Knowledge File Hashing
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                    Local files are hashed via SHA-256 directly in the browser so sensitive binary attachments never leave your device.
                  </p>
                </div>
              </div>
            </div>
          </section>

          <section id="plans" className="border-t border-slate-200 py-14 dark:border-slate-800">
            <div className="mx-auto max-w-6xl px-6">
              <div className="max-w-2xl">
                <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                  Transparent organization subscriptions
                </h2>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                  Select a plan when creating your organization workspace and scale seats or workflow limits anytime.
                </p>
              </div>

              <div className="mt-8 grid gap-6 lg:grid-cols-3">
                {Object.values(PLAN_CATALOG).map((plan) => (
                  <div
                    key={plan.id}
                    className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div>
                      <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        {plan.audience}
                      </div>
                      <h3 className="mt-1 font-display text-xl font-bold text-slate-900 dark:text-white">
                        {plan.name}
                      </h3>
                      <div className="mt-4 flex items-baseline gap-1">
                        <span className="font-display text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
                          ${plan.monthlyPriceUsd}
                        </span>
                        <span className="text-sm text-slate-500 dark:text-slate-400">
                          / organization / month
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
                      onClick={() => void onSignIn()}
                      className="mt-6 w-full rounded-md border border-slate-300 bg-slate-50 px-4 py-2 text-sm font-medium text-slate-900 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700"
                    >
                      Start with {plan.name}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </main>
      )}
    </div>
  );
}
