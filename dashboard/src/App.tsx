import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, Component } from 'react';
import { Sidebar, type PageKey } from './components/common/Sidebar';
import { Topbar } from './components/common/Topbar';
import { DashboardSkeleton } from './components/common/DashboardSkeleton';
import { AdminDashboard } from './pages/AdminDashboard';
import { HRDashboard } from './pages/HRDashboard';
import { Login } from './pages/Login';
import { RiderDashboard } from './pages/RiderDashboard';
import { RiderTopNav, type RiderPageKey } from './components/rider/RiderTopNav';
import { useAuth } from './hooks/useAuth';
import { supabase } from './lib/supabaseClient';
import { useRiderZone } from './context/RiderZoneContext';
import { useHub } from './context/HubContext';

import { useNotifications } from './hooks/useNotifications';
import { useRiderSignOut } from './hooks/useRiderSignOut';
import { AnimatePresence, motion } from 'framer-motion';
import { HelpSupportModal, type HelpTab } from './components/common/HelpSupportModal';
import { initSyncEngine, startSyncEngine, stopSyncEngine } from './lib/sync/SyncEngine';
import { PAGE_TRANSITION_VARIANTS } from './lib/motion';
import { PasswordRecovery } from './components/auth/PasswordRecovery';
import { MfaChallenge } from './components/auth/MfaChallenge';
import { getCurrentAuthSessionIdentity, getMfaState, subscribeToOtherSessionLogout } from './services/auth/authSecurity';
import { isPasswordRecoveryUrl } from './lib/authRecoveryRoute';
import { isNativePlatform, initializeNativeShell } from './lib/nativeShell';
import { initNativeNotifications } from './lib/nativeNotifications';
import { checkDeviceSecurity, type DeviceSecurityCheckResult } from './lib/deviceSecurity';
import { DeveloperOptionsBlocker } from './components/security/DeveloperOptionsBlocker';
import { subscribeToMockLocationAlert } from './lib/foregroundTracking';
import { triggerErrorHaptic } from './lib/nativeHaptics';
import { pushToast } from './hooks/useToast';
import {
  isPageAllowed,
  normalizePageKey,
  resolveSafePage,
} from './lib/users/modulePermissions';

const VALID_RIDER_PAGES = new Set<RiderPageKey>([
  'dashboard',
  'attendance',
  'schedule',
  'leave_absence',
  'monitoring',
  'parcels',
  'payouts',
  'profile',
  'notifications',
]);

const pageVariants = PAGE_TRANSITION_VARIANTS;
const RiderAttendance = lazy(() => import('./pages/RiderAttendance').then((module) => ({ default: module.RiderAttendance })));
const RiderMonitoring = lazy(() => import('./pages/RiderMonitoring').then((module) => ({ default: module.RiderMonitoring })));
const RiderProfile = lazy(() => import('./pages/RiderProfile').then((module) => ({ default: module.RiderProfile })));
const RiderSchedule = lazy(() => import('./pages/RiderSchedule').then((module) => ({ default: module.RiderSchedule })));
const RiderLeaveAbsence = lazy(() => import('./pages/RiderLeaveAbsence').then((module) => ({ default: module.RiderLeaveAbsence })));
const RiderParcels = lazy(() => import('./pages/RiderParcels').then((module) => ({ default: module.RiderParcels })));
const RiderPayouts = lazy(() => import('./pages/RiderPayouts').then((module) => ({ default: module.RiderPayouts })));
const LiveMonitoring = lazy(() => import('./pages/LiveMonitoring').then((module) => ({ default: module.LiveMonitoring })));
const Geofence = lazy(() => import('./pages/Geofence').then((module) => ({ default: module.Geofence })));
const Attendance = lazy(() => import('./pages/Attendance').then((module) => ({ default: module.Attendance })));
const Reports = lazy(() => import('./pages/Reports').then((module) => ({ default: module.Reports })));
const Users = lazy(() => import('./pages/Users').then((module) => ({ default: module.Users })));
const ReviewsModeration = lazy(() => import('./pages/ReviewsModeration').then((module) => ({ default: module.ReviewsModeration })));
const AuditLogs = lazy(() => import('./pages/AuditLogs').then((module) => ({ default: module.AuditLogs })));
const PayrollDashboard = lazy(() => import('./pages/PayrollDashboard').then((module) => ({ default: module.PayrollDashboard })));
const PayrollComputation = lazy(() => import('./pages/PayrollComputation').then((module) => ({ default: module.PayrollComputation })));
const PayrollReports = lazy(() => import('./pages/PayrollReports').then((module) => ({ default: module.PayrollReports })));
const DailyParcelEntry = lazy(() => import('./pages/DailyParcelEntry').then((module) => ({ default: module.DailyParcelEntry })));
const FMSDailyImport = lazy(() => import('./pages/FMSDailyImport').then((module) => ({ default: module.FMSDailyImport })));
const ParcelHistory = lazy(() => import('./pages/ParcelHistory').then((module) => ({ default: module.ParcelHistory })));
const PayrollHistory = lazy(() => import('./pages/PayrollHistory').then((module) => ({ default: module.PayrollHistory })));
const Settings = lazy(() => import('./pages/Settings').then((module) => ({ default: module.Settings })));
const HubManagement = lazy(() => import('./pages/HubManagement').then((module) => ({ default: module.HubManagement })));
const RiderAssignments = lazy(() => import('./pages/RiderAssignments').then((module) => ({ default: module.RiderAssignments })));
const RiderScheduling = lazy(() => import('./pages/RiderScheduling').then((module) => ({ default: module.RiderScheduling })));
const LeaveAbsence = lazy(() => import('./pages/LeaveAbsence').then((module) => ({ default: module.LeaveAbsence })));
const AttendancePolicy = lazy(() => import('./pages/AttendancePolicy').then((module) => ({ default: module.AttendancePolicy })));
const ParcelRates = lazy(() => import('./pages/ParcelRates').then((module) => ({ default: module.ParcelRates })));
const PayrollAdjustments = lazy(() => import('./pages/PayrollAdjustments').then((module) => ({ default: module.PayrollAdjustments })));
const NotificationCenter = lazy(() => import('./pages/NotificationCenter').then((module) => ({ default: module.NotificationCenter })));
class ErrorBoundary extends Component<{ children: React.ReactNode }, { hasError: boolean; error: unknown }> {
  state: { hasError: boolean; error: unknown } = { hasError: false, error: null };
  static getDerivedStateFromError(error: unknown) {
    return { hasError: true, error };
  }
  componentDidCatch(error: unknown, errorInfo: unknown) {
    console.error("ErrorBoundary caught an error", error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="p-6 max-w-2xl mx-auto my-10 bg-red-50 border border-red-200 rounded-xl shadow-lg text-red-950 font-sans">
          <h2 className="text-lg font-bold flex items-center gap-2 mb-2 text-red-800">
            <span className="w-2.5 h-2.5 rounded-full bg-red-600" />
            This section could not be displayed
          </h2>
          <p className="text-sm text-red-700 mb-4 font-medium">
            Your data was not changed. Reload the dashboard and try again. If the problem continues, contact an administrator.
          </p>
          <button
            onClick={() => window.location.reload()}
            className="mt-4 px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-sm font-medium transition shadow-sm"
          >
            Reload Dashboard
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

import { NotFound } from './pages/NotFound';

export function App() {
  // Check for 404 path before any other rendering
  const isNotFound = typeof window !== 'undefined' && 
    window.location.pathname !== '/' && 
    window.location.pathname !== '' && 
    window.location.pathname !== '/index.html';

  const { session, isReady: isAuthReady, user, signOut, signOutLocally } = useAuth();
  const { isReady: isHubReady, workspaceKey } = useHub();
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(() => {
    if (typeof window === 'undefined') return false;
    return isPasswordRecoveryUrl(window.location);
  });
  const [mfaChecking, setMfaChecking] = useState(false);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [mfaError, setMfaError] = useState<string | null>(null);
  const [mfaSettledSessionId, setMfaSettledSessionId] = useState<string | null>(null);
  const latestMfaRequest = useRef(0);
  const getInitialPage = (): PageKey => {
    if (typeof window !== 'undefined') {
      const paramPage = new URLSearchParams(window.location.search).get('page');
      if (paramPage) {
        return normalizePageKey(paramPage);
      }
      const hash = window.location.hash.replace('#/', '').replace('#', '');
      if (hash) {
        return normalizePageKey(hash);
      }
    }
    return 'dashboard';
  };

  const getInitialRiderPage = (): RiderPageKey => {
    if (typeof window !== 'undefined') {
      const hash = window.location.hash.replace('#/', '').replace('#', '');
      if (hash && VALID_RIDER_PAGES.has(hash as RiderPageKey)) {
        return hash as RiderPageKey;
      }
    }
    return 'dashboard';
  };

  const [currentPage, setCurrentPage] = useState<PageKey>(getInitialPage());
  const [riderPage, setRiderPage] = useState<RiderPageKey>(getInitialRiderPage());
  const lastDeniedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!session || session.role === 'rider') return;
    const dashRole = session.role as 'admin' | 'hr' | 'payroll';

    const enforceUrlOrState = (requested: PageKey | string, notifyOnDeny: boolean) => {
      const normalized = normalizePageKey(requested);
      const allowed = isPageAllowed({
        role: dashRole,
        page: normalized,
        isMainAdmin: session.isMainAdmin,
        allowedModules: session.allowedModules,
      });
      const fallback = resolveSafePage({
        role: dashRole,
        requestedPage: normalized,
        isMainAdmin: session.isMainAdmin,
        allowedModules: session.allowedModules,
      });
      if (!allowed) {
        setCurrentPage(fallback);
        if (typeof window !== 'undefined') {
          const params = new URLSearchParams(window.location.search);
          if (params.has('page') || window.location.hash) {
            params.delete('page');
            const nextSearch = params.toString();
            const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}#/${fallback}`;
            window.history.replaceState(null, '', nextUrl);
          }
        }
        const denialToken = `${session.id}:${normalized}`;
        if (notifyOnDeny && lastDeniedKeyRef.current !== denialToken) {
          lastDeniedKeyRef.current = denialToken;
          pushToast({
            title: 'Access restricted',
            description: 'You do not have permission to access this module.',
            tone: 'warning',
          });
        }
      }
    };

    enforceUrlOrState(currentPage, currentPage !== 'dashboard');

    const handleHashChange = () => {
      const hash = window.location.hash.replace('#/', '').replace('#', '');
      if (!hash) return;
      const target = normalizePageKey(hash);
      if (
        isPageAllowed({
          role: dashRole,
          page: target,
          isMainAdmin: session.isMainAdmin,
          allowedModules: session.allowedModules,
        })
      ) {
        setCurrentPage(target);
      } else {
        enforceUrlOrState(target, true);
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [session, currentPage]);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpTab, setHelpTab] = useState<HelpTab>('guide');
  const [securityStatus, setSecurityStatus] = useState<DeviceSecurityCheckResult | null>(null);

  const evaluateDeviceSecurity = useCallback(async () => {
    if (!isNativePlatform()) return;
    const res = await checkDeviceSecurity();
    setSecurityStatus(res);
  }, []);

  useEffect(() => {
    if (!isNativePlatform()) return;
    void evaluateDeviceSecurity();

    const handleFocus = () => void evaluateDeviceSecurity();
    window.addEventListener('focus', handleFocus);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') void evaluateDeviceSecurity();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [evaluateDeviceSecurity]);

  useEffect(() => {
    let active = true;
    let cleanup: (() => void) | undefined;
    void subscribeToMockLocationAlert((event) => {
      void triggerErrorHaptic();
      pushToast({
        title: 'Mock GPS Detected',
        description: `Fake location (${event.lat.toFixed(4)}, ${event.lng.toFixed(4)}) discarded to protect dispatch integrity.`,
        tone: 'error',
      });
    }).then((unsub) => {
      if (!unsub) return;
      if (active) cleanup = unsub;
      else unsub();
    });

    return () => {
      active = false;
      cleanup?.();
    };
  }, []);

  const { riders: allRiders, zones: allZones } = useRiderZone();
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);

  const { requestSignOut: handleRiderSignOut, warningModal: riderWarningModal } = useRiderSignOut({
    riderId: session?.riderId ?? undefined,
    userId: user?.id,
    onSignOut: signOut
  });

  const refreshMfaGate = useCallback(async ({ blocking = false }: { blocking?: boolean } = {}) => {
    const sessionId = session?.id ?? null;
    const isRider = session?.role === 'rider';
    const requestId = ++latestMfaRequest.current;
    if (!sessionId || isPasswordRecovery) {
      setMfaRequired(false);
      setMfaChecking(false);
      setMfaError(null);
      setMfaSettledSessionId(sessionId);
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setMfaRequired(false);
      setMfaChecking(false);
      setMfaError(isRider ? null : 'Internet connection required to verify account security.');
      setMfaSettledSessionId(sessionId);
      return;
    }
    if (blocking) setMfaChecking(true);
    setMfaError(null);
    try {
      const state = await getMfaState();
      if (requestId !== latestMfaRequest.current) return;
      setMfaRequired(state.requiresChallenge);
    } catch (error: unknown) {
      if (requestId !== latestMfaRequest.current) return;
      setMfaRequired(false);
      setMfaError(error instanceof Error ? error.message : 'Unable to verify account security.');
    } finally {
      if (requestId === latestMfaRequest.current) {
        setMfaSettledSessionId(sessionId);
        setMfaChecking(false);
      }
    }
  }, [isPasswordRecovery, session?.id, session?.role]);

  useEffect(() => {
    if (!isAuthReady) return;
    void refreshMfaGate({ blocking: true });
  }, [isAuthReady, refreshMfaGate]);

  useEffect(() => {
    if (!isAuthReady || !session?.id || isPasswordRecovery) return;
    const sessionId = session.id;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, authSession) => {
      if (
        !authSession?.user
        || authSession.user.id !== sessionId
        || !['SIGNED_IN', 'TOKEN_REFRESHED', 'USER_UPDATED', 'MFA_CHALLENGE_VERIFIED'].includes(event)
      ) return;
      setTimeout(() => {
        void refreshMfaGate();
      }, 0);
    });
    return () => subscription.unsubscribe();
  }, [isAuthReady, isPasswordRecovery, refreshMfaGate, session?.id]);

  useEffect(() => {
    if (!session?.id) return;
    const channel = supabase
      .channel(`account-status-${session.id}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'users', filter: `id=eq.${session.id}` },
        (payload) => {
          const updated = payload.new as { status?: string; employment_status?: string };
          if (updated.employment_status === 'archived' || (updated.status === 'suspended' && session.role !== 'rider')) {
            void signOut();
          } else {
            window.dispatchEvent(new Event('profile-updated'));
          }
        }
      )
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [session?.id, session?.role, signOut]);

  useEffect(() => {
    if (!session?.id || isPasswordRecovery) return;
    let active = true;
    let unsubscribe: (() => void) | undefined;

    void getCurrentAuthSessionIdentity()
      .then((identity) => {
        if (!active || identity.userId !== session.id) return undefined;
        return subscribeToOtherSessionLogout(identity, () => void signOutLocally());
      })
      .then((cleanup) => {
        if (!cleanup) return;
        if (active) unsubscribe = cleanup;
        else cleanup();
      })
      .catch((error) => console.error('Session-control subscription failed:', error));

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [isPasswordRecovery, session?.id, signOutLocally]);

  const mobileNavOpenRef = useRef(mobileNavOpen);
  mobileNavOpenRef.current = mobileNavOpen;
  const helpOpenRef = useRef(helpOpen);
  helpOpenRef.current = helpOpen;

  // Initialize native shell (hardware back button, status bar, splash screen, notifications) when running in Capacitor
  useEffect(() => {
    let active = true;
    let cleanup: (() => void) | undefined;
    void initNativeNotifications();
    void initializeNativeShell({
      onHardwareBack: () => {
        // If mobile navigation drawer is open, close it first
        if (mobileNavOpenRef.current) {
          setMobileNavOpen(false);
          return true;
        }
        // If help modal is open, close it
        if (helpOpenRef.current) {
          setHelpOpen(false);
          return true;
        }
        return false;
      },
    }).then((c) => {
      if (!c) return;
      if (active) cleanup = c;
      else c();
    });

    return () => {
      active = false;
      cleanup?.();
    };
  }, []);

  // Attach passive listeners, then activate replay only after rider identity is verified.
  useEffect(() => {
    initSyncEngine();
    if (!isAuthReady || session?.role !== 'rider' || !session.riderId) {
      stopSyncEngine();
      return;
    }

    void startSyncEngine({
      authUserId: session.id,
      riderId: session.riderId
    }).catch((err) => {
      console.error('[SyncEngine] Failed to start authenticated synchronization:', err);
    });

    return () => stopSyncEngine();
  }, [isAuthReady, session?.id, session?.riderId, session?.role]);

  // Sync state changes to URL hash
  useEffect(() => {
    if (isPasswordRecovery) return;
    if (!session) {
      if (typeof window !== 'undefined' && window.location.hash) {
        window.history.replaceState(null, '', window.location.pathname);
      }
      return;
    }
    const role = session.role;
    const page = role === 'rider' ? riderPage : currentPage;
    if (page && typeof window !== 'undefined') {
      const currentHash = window.location.hash.replace('#/', '').replace('#', '');
      if (currentHash !== page) {
        window.location.hash = page;
      }
    }
  }, [currentPage, isPasswordRecovery, riderPage, session]);

  // Listen for hash changes on rider navigation (staff hash changes are guarded above)
  useEffect(() => {
    if (isPasswordRecovery || session?.role !== 'rider') return;
    const handleHashChange = () => {
      const hash = window.location.hash.replace('#/', '').replace('#', '');
      if (!hash) return;
      setRiderPage((prev) => (prev !== hash ? (hash as RiderPageKey) : prev));
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [isPasswordRecovery, session]);

  // Riders and zones are now loaded globally via RiderZoneContext

  // Real-time Presence Tracking for the logged-in user
  useEffect(() => {
    if (!session?.id) return;

    const channel = supabase.channel('online-users');

    channel
      .on('presence', { event: 'sync' }, () => {
        const presenceState = channel.presenceState();
        const activeIds = Object.values(presenceState)
          .flatMap((presencePresences: Record<string, unknown>[]) =>
            presencePresences.flatMap((p: Record<string, unknown>) => [p.user_id as string, p.rider_id as string])
          )
          .filter(Boolean) as string[];
        
        setOnlineUserIds(Array.from(new Set(activeIds)));
      })
      .subscribe(async (status: string) => {
        if (status === 'SUBSCRIBED') {
          await channel.track({
            user_id: session.id,
            rider_id: session.riderId,
            online_at: new Date().toISOString()
          });
        }
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [session?.id]);


  const role = session?.role;
  const { notifications, unreadCount, badgeCounts, markAsRead, markAllAsRead } =
    useNotifications();

  const sidebarBadgeCounts = useMemo(() => ({
    attendance: badgeCounts?.attendance ?? 0,
    monitoring: badgeCounts?.monitoring ?? 0,
  } as Partial<Record<PageKey, number>>), [badgeCounts]);

  // If route is 404
  if (isNotFound) {
    return <NotFound />;
  }

  // If running on native device and Developer Options is detected
  if (isNativePlatform() && securityStatus?.blocked) {
    return (
      <DeveloperOptionsBlocker
        onRecheck={evaluateDeviceSecurity}
      />
    );
  }

  if (isPasswordRecovery) {
    return <PasswordRecovery onReturnToLogin={() => {
      window.history.replaceState(null, '', window.location.pathname);
      setIsPasswordRecovery(false);
    }} />;
  }

  if (session && (!isAuthReady || mfaSettledSessionId !== session.id || mfaChecking)) {
    return <div className="min-h-screen grid place-items-center bg-panel-bg text-sm text-muted-foreground">Verifying account security…</div>;
  }

  if (session && session.role !== 'rider' && !isHubReady) {
    return <div className="min-h-screen grid place-items-center bg-panel-bg text-sm text-muted-foreground">Loading hub workspace…</div>;
  }

  if (session && mfaError) {
    return <div className="min-h-screen grid place-items-center bg-panel-bg p-6"><div className="max-w-sm rounded-xl border border-red-200 bg-white p-6 text-center shadow-sm"><h1 className="font-semibold text-red-800">Security verification unavailable</h1><p className="mt-2 text-sm text-muted-foreground">{mfaError}</p><div className="mt-4 flex justify-center gap-2"><button type="button" onClick={() => void refreshMfaGate({ blocking: true })} className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-white">Retry</button><button type="button" onClick={signOut} className="rounded-lg border border-border px-4 py-2 text-xs font-semibold">Sign out</button></div></div></div>;
  }

  if (session && mfaRequired) {
    return <MfaChallenge onVerified={() => void refreshMfaGate()} onSignOut={signOut} />;
  }

  // Unauthenticated — show login
  if (!session || !user) {
    return <Login />;
  }
  // Rider role — dedicated top-nav layout (no sidebar)
  if (role === 'rider') {
    const riderId = session.riderId;
    if (!riderId) {
      return (
        <div className="min-h-screen grid place-items-center bg-panel-bg p-6">
          <div className="max-w-md rounded-xl border border-red-200 bg-white p-6 text-center shadow-sm">
            <h1 className="text-lg font-semibold text-red-800">Rider profile not linked</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              This account has no canonical rider ID. Contact HR or an administrator before recording attendance.
            </p>
            <button
              type="button"
              onClick={signOut}
              className="mt-4 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white"
            >
              Sign out
            </button>
          </div>
        </div>
      );
    }
    const rider = allRiders.find((r) => r.id === riderId) || { name: user.name, avatar: user.avatar, zoneId: null };
    const zone = allZones.find((z) => z.id === rider.zoneId);
    const zoneName = zone?.name || 'Zamboanga City';
    return (
      <div className="rider-shell min-h-screen bg-panel-bg text-foreground font-[Geist,sans-serif] flex flex-col">
        <RiderTopNav
          current={riderPage}
          onNavigate={setRiderPage}
          user={{
            name: rider.name,
            avatar: rider.avatar,
            zoneName: zoneName
          }}
          notifications={notifications}
          unreadCount={unreadCount}
          onMarkAsRead={markAsRead}
          onMarkAllAsRead={markAllAsRead}
          onSignOut={handleRiderSignOut} />

        <main className="flex min-w-0 flex-1 flex-col">
          <AnimatePresence mode="wait">
            <motion.div
                key={riderPage}
                variants={pageVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="w-full flex-1"
              >
                <Suspense fallback={<DashboardSkeleton page={riderPage} role="rider" />}>
                  {riderPage === 'dashboard' && (
                    <RiderDashboard
                      userId={user.id}
                      riderId={riderId}
                      restricted={user.status === 'suspended'}
                      onOpenParcels={() => setRiderPage('parcels')}
                    />
                  )}
                  {riderPage === 'attendance' &&
                    <RiderAttendance userId={user.id} riderId={riderId} onBack={() => setRiderPage('dashboard')} />
                  }
                  {riderPage === 'monitoring' &&
                    <RiderMonitoring
                      userId={user.id}
                      riderId={riderId}
                      restricted={user.status === 'suspended'}
                      onBack={() => setRiderPage('dashboard')} />
                  }
                  {riderPage === 'schedule' &&
                    <RiderSchedule userId={user.id} riderId={riderId} />
                  }
                  {riderPage === 'leave_absence' &&
                    <RiderLeaveAbsence userId={user.id} riderId={riderId} employmentType={user.employmentType} />
                  }
                  {riderPage === 'parcels' &&
                    <RiderParcels
                      userId={user.id}
                      riderId={riderId}
                      onOpenPayouts={() => setRiderPage('payouts')}
                    />
                  }
                  {riderPage === 'payouts' &&
                    <RiderPayouts userId={user.id} riderId={riderId} restricted={user.status === 'suspended'} />
                  }
                  {riderPage === 'notifications' && (
                    <NotificationCenter onNavigate={(p) => {
                      const key = p.replace('/rider/', '').replace('/', '') as RiderPageKey;
                      if (key === 'dashboard' || key === 'attendance' || key === 'schedule' || key === 'leave_absence' || key === 'monitoring' || key === 'parcels' || key === 'payouts' || key === 'profile' || key === 'notifications') {
                        setRiderPage(key);
                      }
                    }} />
                  )}
                  {riderPage === 'profile' &&
                    <RiderProfile
                      userId={user.id}
                      riderId={riderId}
                      restricted={user.status === 'suspended'}
                      onBack={() => setRiderPage('dashboard')}
                      onSignOut={handleRiderSignOut} />
                  }
                </Suspense>
            </motion.div>
          </AnimatePresence>
        </main>
        {riderWarningModal}
      </div>);

  }
  // Past this point: role is 'admin' | 'hr' | 'payroll'.
  // Mobile Native Gate: If running in Capacitor native app, block non-rider roles
  if (isNativePlatform()) {
    return (
      <div className="min-h-screen grid place-items-center bg-panel-bg p-6 text-foreground font-[Geist,sans-serif]">
        <div className="max-w-md rounded-2xl border border-primary/20 bg-white p-6 sm:p-8 text-center shadow-lg space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-primary/10 text-primary mx-auto flex items-center justify-center font-bold text-xl">
            🛵
          </div>
          <div>
            <h1 className="text-lg font-bold text-foreground">Rider Mobile App Only</h1>
            <p className="mt-2 text-xs text-muted-foreground leading-relaxed">
              This mobile application is exclusively built for delivery riders. Administrative, HR, and Payroll dashboards must be accessed via web browser.
            </p>
          </div>
          <button
            type="button"
            onClick={signOut}
            className="w-full h-10 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold transition cursor-pointer"
          >
            Sign Out of Mobile App
          </button>
        </div>
      </div>
    );
  }

  const dashRole = role as 'admin' | 'hr' | 'payroll';
  const safePage = resolveSafePage({
    role: dashRole,
    requestedPage: currentPage,
    isMainAdmin: session?.isMainAdmin,
    allowedModules: session?.allowedModules,
  });

  function navigateWithGuard(requested: PageKey) {
    const normalized = normalizePageKey(requested);
    if (
      !isPageAllowed({
        role: dashRole,
        page: normalized,
        isMainAdmin: session?.isMainAdmin,
        allowedModules: session?.allowedModules,
      })
    ) {
      pushToast({
        title: 'Access restricted',
        description: 'This module is not enabled for your account.',
        tone: 'warning',
      });
      setCurrentPage(safePage);
      setMobileNavOpen(false);
      return;
    }
    setCurrentPage(normalized);
    setMobileNavOpen(false);
  }

  function handleHrNavigate(
    page: 'monitoring' | 'attendance' | 'reports',
    _params?: Record<string, string>) {
    navigateWithGuard(page);
  }
  function handleNavigate(p: PageKey) {
    navigateWithGuard(p);
  }

  function handleManageAssignment(riderId: string) {
    if (
      !isPageAllowed({
        role: dashRole,
        page: 'rider_assignments',
        isMainAdmin: session?.isMainAdmin,
        allowedModules: session?.allowedModules,
      })
    ) {
      pushToast({
        title: 'Access restricted',
        description: 'Rider Assignments is not enabled for your account.',
        tone: 'warning',
      });
      return;
    }
    window.sessionStorage.setItem('mkb.assignment.focus', riderId);
    navigateWithGuard('rider_assignments');
  }


  return (
    <div className="min-h-screen bg-panel-bg text-foreground font-[Geist,sans-serif] flex">
      <Sidebar
        current={safePage}
        onNavigate={handleNavigate}
        role={dashRole}
        allowedModules={session?.allowedModules}
        isMainAdmin={session?.isMainAdmin}
        user={{
          name: user.name,
          email: user.email,
          avatar: user.avatar
        }}
        onSignOut={signOut}
        isMobileOpen={mobileNavOpen}
        onMobileClose={() => setMobileNavOpen(false)}
        onOpenHelp={(tab) => {
          setHelpTab(tab);
          setHelpOpen(true);
        }}
        badgeCounts={sidebarBadgeCounts} />

      <div className="flex-1 min-w-0 flex flex-col">
        <Topbar
          page={safePage}
          notifications={notifications}
          unreadCount={unreadCount}
          onMarkAsRead={markAsRead}
          onMarkAllAsRead={markAllAsRead}
          role={dashRole}
          allowedModules={session?.allowedModules}
          isMainAdmin={session?.isMainAdmin}
          onMenuClick={() => setMobileNavOpen(true)}
          onNavigate={handleNavigate} />

        <main className="flex min-w-0 flex-1">
          <AnimatePresence mode="wait">
            <Suspense fallback={<DashboardSkeleton page={safePage} role={dashRole} />}>
              <motion.div
                key={`${safePage}:${workspaceKey}`}
                variants={pageVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="dashboard-workspace h-full"
              >
                {safePage === 'settings' && <Settings />}
                {safePage === 'attendance_policy' && <AttendancePolicy role={dashRole} />}
                {safePage === 'parcel_rates' && <ParcelRates role={dashRole} />}
                {safePage === 'payroll_adjustments' && <PayrollAdjustments role={dashRole} />}
                {safePage === 'notifications' && <NotificationCenter onNavigate={(p) => handleNavigate(p.replace(/^\//, '').replace(/-/g, '_') as PageKey)} />}
                {role === 'admin' &&
                  <>
                    {safePage === 'dashboard' &&
                      <AdminDashboard
                        onNavigate={(p) => handleNavigate(p as PageKey)} />
                    }
                    {safePage === 'monitoring' && <LiveMonitoring onlineUserIds={onlineUserIds} />}
                    {safePage === 'geofence' && <Geofence />}
                    {safePage === 'hubs' && <HubManagement />}
                    {safePage === 'attendance' && <Attendance />}
                    {safePage === 'reports' && <ErrorBoundary><Reports /></ErrorBoundary>}
                    {safePage === 'users' && <Users onlineUserIds={onlineUserIds} onManageAssignment={handleManageAssignment} />}
                    {safePage === 'rider_assignments' && <RiderAssignments />}
                    {safePage === 'rider_scheduling' && <RiderScheduling />}
                    {safePage === 'leave_absence' && <LeaveAbsence />}
                    {safePage === 'reviews' && <ReviewsModeration />}
                    {safePage === 'payroll' && <ErrorBoundary><PayrollDashboard role={dashRole} onNavigate={handleNavigate} /></ErrorBoundary>}
                    {safePage === 'payroll_history' && <PayrollHistory role={dashRole} onNavigate={handleNavigate} />}
                    {safePage === 'audit_logs' && <AuditLogs />}
                    {safePage === 'fms_import' && <FMSDailyImport />}
                    {safePage === 'daily_parcels' && <DailyParcelEntry />}
                    {safePage === 'parcel_history' && <ParcelHistory />}
                  </>
                }
                {role === 'hr' &&
                  <>
                    {safePage === 'dashboard' &&
                      <HRDashboard onNavigate={handleHrNavigate} />
                    }
                    {safePage === 'monitoring' && <LiveMonitoring onlineUserIds={onlineUserIds} />}
                    {safePage === 'attendance' && <Attendance />}
                    {safePage === 'reports' && <ErrorBoundary><Reports /></ErrorBoundary>}
                    {safePage === 'reviews' && <ReviewsModeration />}
                    {safePage === 'users' && <Users onlineUserIds={onlineUserIds} onManageAssignment={handleManageAssignment} />}
                    {safePage === 'rider_assignments' && <RiderAssignments />}
                    {safePage === 'rider_scheduling' && <RiderScheduling />}
                    {safePage === 'leave_absence' && <LeaveAbsence />}
                    {safePage === 'payroll' && <ErrorBoundary><PayrollDashboard role={dashRole} onNavigate={handleNavigate} /></ErrorBoundary>}
                    {safePage === 'payroll_history' && <PayrollHistory role={dashRole} onNavigate={handleNavigate} />}
                    {safePage === 'audit_logs' && <AuditLogs />}
                    {safePage === 'fms_import' && <FMSDailyImport />}
                    {safePage === 'daily_parcels' && <DailyParcelEntry />}
                    {safePage === 'parcel_history' && <ParcelHistory />}
                  </>
                }
                {role === 'payroll' &&
                  <>
                    {safePage === 'dashboard' && <ErrorBoundary><PayrollDashboard role={dashRole} onNavigate={handleNavigate} /></ErrorBoundary>}
                    {safePage === 'computation' && <PayrollComputation />}
                    {safePage === 'payroll_history' && <PayrollHistory role={dashRole} onNavigate={handleNavigate} />}
                    {safePage === 'reports' && <PayrollReports />}
                    {safePage === 'parcel_history' && <ParcelHistory />}
                  </>
                }
              </motion.div>
            </Suspense>
          </AnimatePresence>
        </main>
      </div>
      <HelpSupportModal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        defaultTab={helpTab}
        currentUser={{ id: session.id, name: session.fullName, role: session.role }}
      />
    </div>);

}
