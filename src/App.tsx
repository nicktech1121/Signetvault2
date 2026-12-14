import { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  ClipboardList,
  CreditCard,
  FileSignature,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Plus,
  ShieldCheck,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { AuditLogsView } from './components/AuditLogsView';
import { AuthLanding } from './components/AuthLanding';
import { BillingPlansView } from './components/BillingPlansView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { KeysView } from './components/KeysView';
import { OnboardingModal } from './components/OnboardingModal';
import { OverviewView } from './components/OverviewView';
import { TeamPermissionsView } from './components/TeamPermissionsView';
import { VerifyPortalView } from './components/VerifyPortalView';
import { WorkflowsView } from './components/WorkflowsView';
import { auth, googleProvider } from './firebase';
import {
  ensureUserProfile,
  getOrganization,
  listAuditLogs,
  listOrgDocuments,
  listOrgInvitations,
  listOrgMembers,
  listUserMemberships,
  listUserSigningKeys,
  setDefaultUserOrg,
} from './services/firestoreService';
import type {
  AuditLogEntry,
  NavSection,
  Organization,
  OrganizationInvitation,
  OrganizationMember,
  OrgMembershipIndex,
  SigningDocument,
  SigningKeyRecord,
} from './types';

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'workflows', label: 'Workflows', icon: FileSignature },
  { id: 'verify', label: 'Verify Signature', icon: ShieldCheck },
  { id: 'team', label: 'Team & RBAC', icon: Users },
  { id: 'billing', label: 'Subscription', icon: CreditCard },
  { id: 'keys', label: 'Signing Keys', icon: KeyRound },
  { id: 'audit', label: 'Audit Trail', icon: ClipboardList },
];

function WorkspaceShell() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem('signetvault_theme') === 'dark';
  });

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [memberships, setMemberships] = useState<OrgMembershipIndex[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<string | null>(null);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [invitations, setInvitations] = useState<OrganizationInvitation[]>([]);
  const [documents, setDocuments] = useState<SigningDocument[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [keys, setKeys] = useState<SigningKeyRecord[]>([]);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);

  const [navSection, setNavSection] = useState<NavSection>('overview');
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [verifyCertId, setVerifyCertId] = useState<string | undefined>(undefined);
  const [showOrgModal, setShowOrgModal] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pendingInviteCode, setPendingInviteCode] = useState<string | undefined>(undefined);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('signetvault_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('signetvault_theme', 'light');
    }
  }, [darkMode]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const certParam = params.get('cert');
    const joinOrg = params.get('joinOrg');
    const invite = params.get('invite');
    if (certParam) {
      setVerifyCertId(certParam);
      setNavSection('verify');
    }
    if (joinOrg && invite) {
      setPendingInviteCode(`${joinOrg}:${invite}`);
      setShowOrgModal(true);
    }
  }, []);

  const loadOrganizationData = useCallback(
    async (uid: string, targetOrgId: string) => {
      setWorkspaceLoading(true);
      try {
        const [orgData, orgMembers, orgDocs, orgLogs, userKeys] = await Promise.all([
          getOrganization(targetOrgId),
          listOrgMembers(targetOrgId),
          listOrgDocuments(targetOrgId),
          listAuditLogs(targetOrgId),
          listUserSigningKeys(uid),
        ]);

        if (!orgData) {
          setOrganization(null);
          return;
        }

        const me = orgMembers.find((m) => m.uid === uid) ?? null;
        const canAdmin =
          me?.role === 'owner' || me?.role === 'admin' || me?.permissions.canManageTeam;

        const orgInvites = canAdmin ? await listOrgInvitations(targetOrgId) : [];

        setOrganization(orgData);
        setMembers(orgMembers);
        setInvitations(orgInvites);
        setDocuments(orgDocs);
        setAuditLogs(orgLogs);
        setKeys(userKeys);
      } finally {
        setWorkspaceLoading(false);
      }
    },
    [],
  );

  const bootstrapUser = useCallback(
    async (firebaseUser: User, preferredOrgId?: string) => {
      setWorkspaceLoading(true);
      try {
        const [profile, userMemberships, userKeys] = await Promise.all([
          ensureUserProfile(firebaseUser),
          listUserMemberships(firebaseUser.uid),
          listUserSigningKeys(firebaseUser.uid),
        ]);

        setMemberships(userMemberships);
        setKeys(userKeys);

        const nextOrgId =
          preferredOrgId && userMemberships.some((m) => m.orgId === preferredOrgId)
            ? preferredOrgId
            : profile.defaultOrgId &&
                userMemberships.some((m) => m.orgId === profile.defaultOrgId)
              ? profile.defaultOrgId
              : userMemberships[0]?.orgId ?? null;

        setActiveOrgId(nextOrgId);
        if (nextOrgId) {
          await loadOrganizationData(firebaseUser.uid, nextOrgId);
        } else {
          setOrganization(null);
        }
      } finally {
        setWorkspaceLoading(false);
      }
    },
    [loadOrganizationData],
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        void bootstrapUser(firebaseUser);
      } else {
        setMemberships([]);
        setActiveOrgId(null);
        setOrganization(null);
        setMembers([]);
        setInvitations([]);
        setDocuments([]);
        setAuditLogs([]);
        setKeys([]);
      }
    });
    return unsubscribe;
  }, [bootstrapUser]);

  async function handleSignIn() {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign in with Google.');
    } finally {
      setSigningIn(false);
    }
  }

  async function handleSwitchOrg(nextOrgId: string) {
    if (!user) return;
    setActiveOrgId(nextOrgId);
    setSelectedDocId(null);
    await setDefaultUserOrg(user.uid, nextOrgId);
    await loadOrganizationData(user.uid, nextOrgId);
  }

  async function handleRefreshActiveOrg() {
    if (!user || !activeOrgId) return;
    await loadOrganizationData(user.uid, activeOrgId);
  }

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="text-sm font-medium text-slate-600 dark:text-slate-400">
          Initializing SignetVault…
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthLanding
        onSignIn={handleSignIn}
        signingIn={signingIn}
        authError={authError}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        initialVerifyCertId={verifyCertId}
      />
    );
  }

  if (workspaceLoading && !organization && memberships.length === 0) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="text-sm font-medium text-slate-600 dark:text-slate-400">
          Loading organization workspace…
        </div>
      </div>
    );
  }

  if (!organization || memberships.length === 0) {
    return (
      <OnboardingModal
        user={user}
        isFirstOrg={true}
        initialInviteCode={pendingInviteCode}
        onSuccess={async (newOrgId) => {
          setPendingInviteCode(undefined);
          await bootstrapUser(user, newOrgId);
        }}
      />
    );
  }

  const currentMember =
    members.find((m) => m.uid === user.uid) ?? {
      uid: user.uid,
      orgId: organization.id,
      displayName: user.displayName || user.email || 'Member',
      email: user.email || '',
      role: 'viewer' as const,
      permissions: {
        canCreateWorkflows: false,
        canSignDocuments: false,
        canVerifyDocuments: true,
        canManageTeam: false,
        canManageBilling: false,
      },
      department: 'General',
      status: 'active' as const,
      addedBy: user.uid,
    };

  const activeNavTitle =
    NAV_ITEMS.find((item) => item.id === navSection)?.label ?? 'Workspace';

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:static lg:flex ${
          mobileMenuOpen ? 'flex' : 'hidden'
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">
            SignetVault
          </span>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation"
            className="rounded p-1 text-slate-500 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-slate-200 p-4 dark:border-slate-800">
          <label className="block text-xs font-medium text-slate-500 dark:text-slate-400">
            Organization
          </label>
          <div className="mt-1.5 flex items-center gap-1.5">
            <select
              aria-label="Active organization"
              value={organization.id}
              onChange={(e) => void handleSwitchOrg(e.target.value)}
              className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            >
              {memberships.map((m) => (
                <option key={m.orgId} value={m.orgId}>
                  {m.orgName}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowOrgModal(true)}
              title="Create or join organization"
              aria-label="Create or join organization"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-2 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <Building2 className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              {organization.plan.charAt(0).toUpperCase() + organization.plan.slice(1)} · Role:{' '}
              {currentMember.role}
            </span>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = navSection === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setNavSection(id);
                  setMobileMenuOpen(false);
                }}
                className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4 space-y-3 dark:border-slate-800">
          <div className="min-w-0">
            <div className="truncate text-sm font-medium text-slate-900 dark:text-white">
              {currentMember.displayName}
            </div>
            <div className="truncate text-xs text-slate-500 dark:text-slate-400">
              {currentMember.email}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              {darkMode ? 'Light' : 'Dark'}
            </button>
            <button
              type="button"
              onClick={() => void signOut(auth)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-3.5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="rounded-md border border-slate-200 p-2 text-slate-600 lg:hidden dark:border-slate-700 dark:text-slate-300"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="truncate text-slate-500 dark:text-slate-400">
                {organization.name}
              </span>
              <span className="text-slate-300 dark:text-slate-700">/</span>
              <span className="truncate font-medium text-slate-900 dark:text-white">
                {activeNavTitle}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setNavSection('verify')}
              className="rounded-md border border-slate-300 px-3.5 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Verify Certificate
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
          {navSection === 'overview' && (
            <OverviewView
              organization={organization}
              currentMember={currentMember}
              members={members}
              documents={documents}
              auditLogs={auditLogs}
              keys={keys}
              onNavigate={setNavSection}
              onOpenDocument={(docId) => {
                setSelectedDocId(docId);
                setNavSection('workflows');
              }}
            />
          )}

          {navSection === 'workflows' && (
            <WorkflowsView
              user={user}
              organization={organization}
              currentMember={currentMember}
              members={members}
              documents={documents}
              keys={keys}
              selectedDocId={selectedDocId}
              onSelectDocId={setSelectedDocId}
              onRefresh={handleRefreshActiveOrg}
              onOpenVerifier={(certId) => {
                setVerifyCertId(certId);
                setNavSection('verify');
              }}
            />
          )}

          {navSection === 'verify' && (
            <div className="space-y-6">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                  Signature Verification Portal
                </h1>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                  Verify ECDSA P-256 digital signatures and SHA-256 document integrity against the registry or offline JSON certificates.
                </p>
              </div>
              <VerifyPortalView
                initialCertId={verifyCertId}
                activeOrgId={organization.id}
                activeMember={currentMember}
              />
            </div>
          )}

          {navSection === 'team' && (
            <TeamPermissionsView
              organization={organization}
              currentMember={currentMember}
              members={members}
              invitations={invitations}
              onRefresh={handleRefreshActiveOrg}
            />
          )}

          {navSection === 'billing' && (
            <BillingPlansView
              organization={organization}
              currentMember={currentMember}
              memberCount={members.length}
              onRefresh={handleRefreshActiveOrg}
            />
          )}

          {navSection === 'keys' && (
            <KeysView
              user={user}
              organization={organization}
              currentMember={currentMember}
              keys={keys}
              onRefresh={handleRefreshActiveOrg}
            />
          )}

          {navSection === 'audit' && (
            <AuditLogsView organization={organization} auditLogs={auditLogs} />
          )}
        </main>
      </div>

      {showOrgModal && (
        <OnboardingModal
          user={user}
          isFirstOrg={false}
          initialInviteCode={pendingInviteCode}
          onClose={() => setShowOrgModal(false)}
          onSuccess={async (newOrgId) => {
            setShowOrgModal(false);
            setPendingInviteCode(undefined);
            await bootstrapUser(user, newOrgId);
          }}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <WorkspaceShell />
    </ErrorBoundary>
  );
}
