import { useEffect, useState, useCallback, useMemo } from "react";
import { supabase } from "../lib/supabaseClient";
import { type AppUser, type EmploymentStatus, type UserRole, type UserStatus } from "../services/types";
import { pushToast } from "./useToast";
import { fetchIpLocation, logActivity } from "../lib/apiService";
import { getDeviceIdentifier } from "../lib/deviceFingerprint";
import { dispatchNotificationSafe } from "../services/notifications/notificationService";
import {
  clearOfflineRiderTrust,
  createOfflineRiderTrustRecord,
  getOfflineRiderTrust,
  saveOfflineRiderTrust,
  validateOfflineRiderTrust,
  type OfflineRiderTrustFailure
} from '../lib/offlineRiderTrust';
import { logoutCurrentSessionLocally } from '../services/auth/authSecurity';
import { clearRiderSensitiveCache } from '../services/riders/riderCacheService';
import { getStaffAvatarSignedUrl } from '../services/users/userService';
import { isStaffRole } from '../lib/users/staffProfilePolicy';
import { syncForegroundTrackingAuthToken } from '../lib/foregroundTracking';
import type { PageKey } from '../components/common/sidebar/sidebarNavigation';

const STORAGE_KEY = "attenrider.session.v1";

export type Role = Extract<UserRole, "admin" | "hr" | "rider" | "payroll">;

export interface Session {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  riderId?: string;
  accountStatus: UserStatus;
  employmentStatus: EmploymentStatus;
  hubAccessScope: 'global' | 'assigned';
  employmentType?: string;
  isMainAdmin?: boolean;
  allowedModules?: PageKey[] | null;
}

const USER_SESSION_SELECT =
  "full_name, role, status, rider_id, employment_status, hub_access_scope, employment_type, is_main_admin, allowed_modules";

function normalizeAllowedModules(raw: unknown): PageKey[] | null {
  return Array.isArray(raw) ? (raw as PageKey[]) : null;
}

function sameAllowedModules(
  a: PageKey[] | null | undefined,
  b: PageKey[] | null | undefined,
): boolean {
  const normA = a ?? null;
  const normB = b ?? null;
  if (normA === normB) return true;
  if (!normA || !normB || normA.length !== normB.length) return false;
  return normA.every((value, index) => value === normB[index]);
}

export function isProfileLoginBlocked(profile: {
  role: string;
  status: string;
  employment_status: string;
}): boolean {
  return profile.employment_status === 'archived'
    || (profile.status === 'suspended' && profile.role !== 'rider');
}

function readSession(): Session | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Session;
    if (!parsed?.id || !parsed?.role) return null;
    return {
      ...parsed,
      accountStatus: parsed.accountStatus || 'active',
      employmentStatus: parsed.employmentStatus || 'active',
      hubAccessScope: parsed.hubAccessScope || 'assigned',
      employmentType: parsed.employmentType,
      isMainAdmin: Boolean(parsed.isMainAdmin),
      allowedModules: normalizeAllowedModules(parsed.allowedModules),
    };
  } catch {
    return null;
  }
}

function writeSession(s: Session | null) {
  if (typeof window === "undefined") return;
  if (s) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  else window.localStorage.removeItem(STORAGE_KEY);
}

function offlineAccessDescription(reason: OfflineRiderTrustFailure): string {
  if (reason === 'expired') return 'Offline authorization has expired. Connect to the internet to revalidate this device.';
  if (reason === 'device_mismatch') return 'This device does not match the rider account’s trusted device.';
  if (reason === 'identity_mismatch') return 'The cached rider account does not match this device’s offline authorization.';
  return 'Connect to the internet once to authorize this device for offline rider access.';
}

// Module-level listeners so all hook consumers stay in sync.
const listeners = new Set<(s: Session | null) => void>();
const readinessListeners = new Set<(ready: boolean) => void>();
let currentSession: Session | null = readSession();
let hasInitialized = false;
let authReady = false;
let isPasswordSignInPending = false;
let verifyingAuthUserId: string | null = null;
let permissionChannel: ReturnType<typeof supabase.channel> | null = null;
let permissionChannelUserId: string | null = null;
let permissionChannelRefCount = 0;
let authSubscription: { unsubscribe: () => void } | null = null;
let authSubscriptionRefCount = 0;
const staffAvatarCache = new Map<string, string | null>();
const staffAvatarInFlight = new Map<string, Promise<string | null>>();

function clearActiveSessionState(endingSession: Session | null = currentSession) {
  const hadSession = currentSession !== null;
  currentSession = null;
  writeSession(null);
  void clearOfflineRiderTrust();
  if (endingSession?.role === 'rider') {
    void clearRiderSensitiveCache(endingSession.id, endingSession.riderId);
  }
  if (endingSession?.id) {
    staffAvatarCache.delete(endingSession.id);
    staffAvatarInFlight.delete(endingSession.id);
  }
  if (hadSession) {
    emit();
  }
}

async function resolveSharedStaffAvatar(userId: string, forceRefresh = false): Promise<string | null> {
  const legacyAvatar = typeof window !== 'undefined' ? window.localStorage.getItem(`custom_avatar_${userId}`) : null;
  if (!forceRefresh && staffAvatarCache.has(userId)) {
    return staffAvatarCache.get(userId) || legacyAvatar;
  }
  let pending = staffAvatarInFlight.get(userId);
  if (!pending || forceRefresh) {
    pending = getStaffAvatarSignedUrl(userId)
      .then((signedAvatar) => {
        const resolved = signedAvatar || legacyAvatar;
        staffAvatarCache.set(userId, resolved);
        return resolved;
      })
      .catch((error) => {
        console.warn('Unable to refresh private staff profile photo:', error);
        return legacyAvatar;
      })
      .finally(() => {
        staffAvatarInFlight.delete(userId);
      });
    staffAvatarInFlight.set(userId, pending);
  }
  return pending;
}

function emit() {
  listeners.forEach((l) => l(currentSession));
}

function isSameSession(a: Session | null, b: Session | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.id === b.id
    && a.email === b.email
    && a.fullName === b.fullName
    && a.role === b.role
    && a.riderId === b.riderId
    && a.accountStatus === b.accountStatus
    && a.employmentStatus === b.employmentStatus
    && a.hubAccessScope === b.hubAccessScope
    && a.employmentType === b.employmentType
    && Boolean(a.isMainAdmin) === Boolean(b.isMainAdmin)
    && sameAllowedModules(a.allowedModules, b.allowedModules)
  );
}

interface UserSessionProfileRow {
  full_name: string;
  role: string;
  status: string;
  rider_id: string | null;
  employment_status: string;
  hub_access_scope: string;
  employment_type?: string | null;
  is_main_admin?: boolean | null;
  allowed_modules?: unknown;
}

function buildSessionFromProfile(
  id: string,
  email: string,
  profile: UserSessionProfileRow,
  fallbackEmploymentType?: string,
): Session {
  return {
    id,
    email,
    fullName: profile.full_name,
    role: profile.role as Role,
    riderId: profile.rider_id || undefined,
    accountStatus: profile.status as UserStatus,
    employmentStatus: profile.employment_status as EmploymentStatus,
    hubAccessScope: profile.hub_access_scope as 'global' | 'assigned',
    employmentType: profile.employment_type || fallbackEmploymentType || undefined,
    isMainAdmin: Boolean(profile.is_main_admin),
    allowedModules: normalizeAllowedModules(profile.allowed_modules),
  };
}

function applySession(next: Session | null) {
  if (isSameSession(currentSession, next)) {
    writeSession(next);
    return;
  }
  currentSession = next;
  writeSession(next);
  emit();
}

function markAuthReady() {
  authReady = true;
  readinessListeners.forEach((listener) => listener(true));
}

async function logUnauthorizedAttempt(params: {
  email: string;
  provider: string;
  reason: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const { error: rpcErr } = await supabase.rpc('log_unauthorized_auth_attempt', {
    p_email: params.email,
    p_provider: params.provider,
    p_reason: params.reason,
    p_metadata: params.metadata || {},
  });
  if (rpcErr) console.warn('[Auth] Failed to log unauthorized attempt:', rpcErr);
}

async function verifyRiderDeviceOrSignOut(params: {
  authUserId: string;
  riderId: string | null | undefined;
  riderName: string;
  logDeniedAttempt: boolean;
}): Promise<{ allowed: true } | { allowed: false; title: string; error: string }> {
  try {
    const deviceId = await getDeviceIdentifier();
    const { data: devCheck, error: devErr } = await supabase.rpc("validate_and_register_device", {
      p_device_uuid: deviceId.deviceUuid,
      p_fingerprint_hash: deviceId.fingerprintHash,
      p_device_name: deviceId.deviceName,
      p_platform: deviceId.platform,
      p_user_agent: deviceId.userAgent,
      p_ip: null,
    });

    if (devErr) {
      console.error("[Auth] Device validation RPC error:", devErr);
      await supabase.auth.signOut().catch(() => undefined);
      clearActiveSessionState(currentSession);
      return {
        allowed: false,
        title: "Device Verification Failed",
        error: `Device validation service unavailable. (${devErr.message})`,
      };
    }

    const result = devCheck as {
      allowed: boolean;
      reason?: string;
      registered_device_name?: string;
      registered_at?: string;
    } | null;

    if (result && !result.allowed) {
      const regDevice = result.registered_device_name || "another registered device";
      const regDate = result.registered_at ? ` (registered ${new Date(result.registered_at).toLocaleDateString()})` : "";

      if (params.logDeniedAttempt) {
        const loc = await Promise.race([
          fetchIpLocation(),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 800)),
        ]).catch(() => null);

        const locInfo = loc ? ` from ${loc.city}, ${loc.region} (IP: ${loc.ip}, ISP: ${loc.org})` : "";

        await logActivity({
          userId: params.authUserId,
          riderId: params.riderId || undefined,
          eventType: "unauthorized_device_access",
          description: `Unauthorized device login attempt for Rider "${params.riderName}" blocked on ${deviceId.deviceName} (${deviceId.platform})${locInfo}`,
          metadata: {
            attempted_device_uuid: deviceId.deviceUuid,
            attempted_device_name: deviceId.deviceName,
            attempted_platform: deviceId.platform,
            registered_device_name: regDevice,
            ip: loc?.ip,
            city: loc?.city,
            region: loc?.region,
            country: loc?.country_name,
            org: loc?.org,
          },
        });

        await dispatchNotificationSafe({
          category: "account",
          priority: "high",
          type: "system",
          title: "Unauthorized Device Access Blocked",
          message: `Blocked login attempt for rider ${params.riderName} from unauthorized device (${deviceId.deviceName}). Bound to ${regDevice}.`,
          riderId: params.riderId || undefined,
          actionLink: "/audit_logs",
          targetRoles: ["hr", "admin"],
        });
      }

      await supabase.auth.signOut().catch(() => undefined);
      clearActiveSessionState(currentSession);

      return {
        allowed: false,
        title: "Device Access Revoked",
        error: params.logDeniedAttempt
          ? `Device Lock Active: This rider account is actively bound to ${regDevice}${regDate}. Logins from untrusted devices are blocked. Contact HR or Admin to request a device reset/transfer.`
          : `This rider account is locked to ${regDevice}. Please contact HR/Admin.`,
      };
    }

    if (params.riderId) {
      await saveOfflineRiderTrust(createOfflineRiderTrustRecord(
        { authUserId: params.authUserId, riderId: params.riderId },
        deviceId.fingerprintHash,
      ));
    } else {
      await clearOfflineRiderTrust();
    }

    return { allowed: true };
  } catch (devCheckError) {
    console.error("[Auth] Unexpected device check error:", devCheckError);
    await supabase.auth.signOut().catch(() => undefined);
    clearActiveSessionState(currentSession);
    return {
      allowed: false,
      title: "Device Verification Failed",
      error: "Failed to verify device authorization. Please try again.",
    };
  }
}

async function verifyAndApplyAuthenticatedUser(authUser: {
  id: string;
  email?: string | null;
  app_metadata?: { provider?: string };
}): Promise<void> {
  if (isPasswordSignInPending || verifyingAuthUserId === authUser.id || currentSession?.id === authUser.id) {
    return;
  }
  verifyingAuthUserId = authUser.id;
  try {
    const { data: profile, error } = await supabase
      .from("users")
      .select(USER_SESSION_SELECT)
      .eq("id", authUser.id)
      .single();

    if (isPasswordSignInPending || currentSession?.id === authUser.id) {
      return;
    }

    if (error || !profile) {
      const attemptedEmail = authUser.email || 'unknown';
      await logUnauthorizedAttempt({
        email: attemptedEmail,
        provider: authUser.app_metadata?.provider || 'oauth',
        reason: 'Account not found in company registry',
        metadata: { auth_user_id: authUser.id },
      });

      await supabase.auth.signOut().catch(() => undefined);
      clearActiveSessionState(currentSession);
      pushToast({
        title: "Access Denied",
        description: `The email "${attemptedEmail}" is not registered in the system.`,
        tone: "error",
      });
      return;
    }

    if (isProfileLoginBlocked(profile)) {
      const attemptedEmail = authUser.email || 'unknown';
      await logUnauthorizedAttempt({
        email: attemptedEmail,
        provider: authUser.app_metadata?.provider || 'oauth',
        reason: profile.employment_status === 'archived' ? 'Employment archived' : 'Account suspended',
        metadata: { auth_user_id: authUser.id, role: profile.role },
      });

      await supabase.auth.signOut().catch(() => undefined);
      clearActiveSessionState(currentSession);
      pushToast({
        title: "Access Denied",
        description: profile.employment_status === 'archived'
          ? "This employment record is archived. Contact HR or Admin."
          : "This account is suspended.",
        tone: "error",
      });
      return;
    }

    if (profile.role === "rider") {
      const deviceResult = await verifyRiderDeviceOrSignOut({
        authUserId: authUser.id,
        riderId: profile.rider_id,
        riderName: profile.full_name || authUser.email || "Rider",
        logDeniedAttempt: true,
      });
      if (!deviceResult.allowed) {
        pushToast({
          title: deviceResult.title,
          description: deviceResult.error,
          tone: "error",
        });
        return;
      }
    }

    const next = buildSessionFromProfile(authUser.id, authUser.email ?? "", profile);
    applySession(next);
    markAuthReady();

    supabase.rpc("update_my_last_login").then(({ error: stampErr }) => {
      if (stampErr) {
        console.error("[Auth] Failed to update session last login timestamp:", stampErr);
      }
    });
  } finally {
    if (verifyingAuthUserId === authUser.id) {
      verifyingAuthUserId = null;
    }
  }
}

async function reconcileCurrentSession(authUser: { id: string; email?: string | null }): Promise<void> {
  if (!currentSession || currentSession.id !== authUser.id) return;

  const { data: profile, error } = await supabase
    .from('users')
    .select(USER_SESSION_SELECT)
    .eq('id', authUser.id)
    .single();

  if (error || !profile) return;
  if (isProfileLoginBlocked(profile)) {
    await supabase.auth.signOut().catch(() => undefined);
    clearActiveSessionState(currentSession);
    return;
  }

  const next = buildSessionFromProfile(authUser.id, authUser.email ?? currentSession.email, profile);
  if (!currentSession || currentSession.id !== authUser.id) return;
  applySession(next);
}

// Listen for profile updates to keep session synchronized with database in real-time
if (typeof window !== "undefined") {
  window.addEventListener("profile-updated", async () => {
    if (!currentSession) return;
    try {
      const { data: profile, error } = await supabase
        .from("users")
        .select(USER_SESSION_SELECT)
        .eq("id", currentSession.id)
        .single();

      if (!error && profile) {
        const { data: { session: supabaseSession } } = await supabase.auth.getSession();
        const next = buildSessionFromProfile(
          currentSession.id,
          supabaseSession?.user?.email ?? currentSession.email,
          profile,
          currentSession.employmentType,
        );
        applySession(next);
      }
    } catch (err) {
      console.error("Error refreshing session on profile-updated:", err);
    }
  });
}

export interface SignInResult {
  ok: boolean;
  error?: string;
}

export function useAuth() {
  const [session, setSession] = useState<Session | null>(currentSession);
  const [isReady, setIsReady] = useState(authReady);
  const [customAvatar, setCustomAvatar] = useState<string | null>(null);

  useEffect(() => {
    if (!session?.id) {
      setCustomAvatar(null);
      return;
    }
    let active = true;
    const loadAvatar = async (forceRefresh = false) => {
      const legacyAvatar = localStorage.getItem(`custom_avatar_${session.id}`);
      if (!isStaffRole(session.role)) {
        if (active) setCustomAvatar(legacyAvatar);
        return;
      }
      const resolved = await resolveSharedStaffAvatar(session.id, forceRefresh);
      if (active) setCustomAvatar(resolved);
    };

    void loadAvatar(false);
    const handleAvatarUpdate = () => void loadAvatar(true);

    window.addEventListener("avatar-updated", handleAvatarUpdate);
    window.addEventListener("storage", handleAvatarUpdate);
    return () => {
      active = false;
      window.removeEventListener("avatar-updated", handleAvatarUpdate);
      window.removeEventListener("storage", handleAvatarUpdate);
    };
  }, [session?.id, session?.role]);

  useEffect(() => {
    const listener = (s: Session | null) => setSession(s);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    const listener = (ready: boolean) => setIsReady(ready);
    readinessListeners.add(listener);
    return () => {
      readinessListeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    const sessionId = session?.id ?? null;
    if (!sessionId || session?.role === "rider" || typeof supabase.channel !== "function") {
      return;
    }

    if (permissionChannel && permissionChannelUserId !== sessionId) {
      supabase.removeChannel?.(permissionChannel);
      permissionChannel = null;
      permissionChannelUserId = null;
      permissionChannelRefCount = 0;
    }

    if (!permissionChannel) {
      const channel = supabase.channel(`user-permissions-${sessionId}`);
      channel
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "users", filter: `id=eq.${sessionId}` },
          (payload: { new?: Record<string, unknown> }) => {
            if (!currentSession || currentSession.id !== sessionId) return;
            const row = payload.new;
            if (!row || typeof row.role !== "string" || typeof row.status !== "string" || typeof row.employment_status !== "string") {
              return;
            }
            const profileRow: UserSessionProfileRow = {
              full_name: typeof row.full_name === "string" ? row.full_name : currentSession.fullName,
              role: row.role,
              status: row.status,
              rider_id: typeof row.rider_id === "string" || row.rider_id === null ? row.rider_id : currentSession.riderId ?? null,
              employment_status: row.employment_status,
              hub_access_scope: typeof row.hub_access_scope === "string" ? row.hub_access_scope : currentSession.hubAccessScope,
              employment_type: typeof row.employment_type === "string" || row.employment_type === null ? row.employment_type : currentSession.employmentType ?? null,
              is_main_admin: typeof row.is_main_admin === "boolean" ? row.is_main_admin : currentSession.isMainAdmin,
              allowed_modules: row.allowed_modules,
            };
            if (isProfileLoginBlocked(profileRow)) {
              void supabase.auth.signOut().catch(() => undefined);
              clearActiveSessionState(currentSession);
              return;
            }
            const next = buildSessionFromProfile(
              currentSession.id,
              currentSession.email,
              profileRow,
              currentSession.employmentType,
            );
            applySession(next);
          },
        )
        .subscribe();
      permissionChannel = channel;
      permissionChannelUserId = sessionId;
    }
    permissionChannelRefCount += 1;

    return () => {
      permissionChannelRefCount = Math.max(0, permissionChannelRefCount - 1);
      if (permissionChannelRefCount === 0 && permissionChannel) {
        const ch = permissionChannel;
        permissionChannel = null;
        permissionChannelUserId = null;
        supabase.removeChannel?.(ch);
      }
    };
  }, [session?.id, session?.role]);

  // Background revalidation on startup/refresh with Offline Device Gatekeeping
  useEffect(() => {
    async function initializeAuth() {
      if (hasInitialized) return;
      hasInitialized = true;
      try {
        const isOnline = typeof navigator !== "undefined" ? navigator.onLine : true;

        // If app is started OFFLINE, perform local device trust validation
        if (!isOnline && currentSession?.role === "rider") {
          const offlineSession = currentSession;
          let deniedReason: OfflineRiderTrustFailure | null = null;
          try {
            if (!offlineSession.riderId) {
              deniedReason = 'identity_mismatch';
            } else {
              const trust = await getOfflineRiderTrust();
              const currentDeviceId = await getDeviceIdentifier();
              const validation = validateOfflineRiderTrust(
                { authUserId: offlineSession.id, riderId: offlineSession.riderId },
                trust,
                currentDeviceId.fingerprintHash
              );
              if (!validation.allowed) deniedReason = validation.reason;
            }
          } catch (error) {
            console.warn('[Auth] Offline rider trust validation failed:', error);
            deniedReason = 'missing';
          }

          if (deniedReason) {
            console.warn(`[Auth] Offline rider access denied: ${deniedReason}.`);
            clearActiveSessionState(offlineSession);
            pushToast({
              title: 'Offline Access Denied',
              description: offlineAccessDescription(deniedReason),
              tone: 'error'
            });
            return;
          }

          // Valid, unexpired rider/device trust: proceed with the cached session.
          return;
        }

        const {
          data: { session: supabaseSession },
        } = await supabase.auth.getSession();

        if (!supabaseSession?.user) {
          clearActiveSessionState(currentSession);
          return;
        }

        // Fetch latest profile status & details
        const { data: profile, error } = await supabase
          .from("users")
          .select(USER_SESSION_SELECT)
          .eq("id", supabaseSession.user.id)
          .single();

        if (error || !profile) {
          const attemptedEmail = supabaseSession.user.email || 'unknown';
          await logUnauthorizedAttempt({
            email: attemptedEmail,
            provider: supabaseSession.user.app_metadata?.provider || 'oauth',
            reason: 'Account not found in company registry',
            metadata: { auth_user_id: supabaseSession.user.id },
          });

          await supabase.auth.signOut().catch(() => undefined);
          clearActiveSessionState(currentSession);
          pushToast({
            title: "Access Denied",
            description: `The email "${attemptedEmail}" is not registered in the system.`,
            tone: "error",
          });
          return;
        }

        if (isProfileLoginBlocked(profile)) {
          const attemptedEmail = supabaseSession.user.email || 'unknown';
          await logUnauthorizedAttempt({
            email: attemptedEmail,
            provider: supabaseSession.user.app_metadata?.provider || 'oauth',
            reason: profile.employment_status === 'archived' ? 'Employment archived' : 'Account suspended',
            metadata: { auth_user_id: supabaseSession.user.id, role: profile.role },
          });

          await supabase.auth.signOut().catch(() => undefined);
          clearActiveSessionState(currentSession);
          pushToast({
            title: "Access Denied",
            description: profile.employment_status === 'archived'
              ? "This employment record is archived. Contact HR or Admin."
              : "This account is suspended.",
            tone: "error",
          });
          return;
        }

        // Rider trusted device revalidation on startup (fail closed when online)
        if (profile.role === "rider") {
          const deviceResult = await verifyRiderDeviceOrSignOut({
            authUserId: supabaseSession.user.id,
            riderId: profile.rider_id,
            riderName: profile.full_name || supabaseSession.user.email || "Rider",
            logDeniedAttempt: false,
          });
          if (!deviceResult.allowed) {
            pushToast({
              title: deviceResult.title,
              description: deviceResult.error,
              tone: "error",
            });
            return;
          }
        }

        const next = buildSessionFromProfile(
          supabaseSession.user.id,
          supabaseSession.user.email ?? "",
          profile,
        );
        applySession(next);

        // Safely record user active session timestamp
        supabase.rpc("update_my_last_login").then(({ error: stampErr }) => {
          if (stampErr) {
            console.error("[Auth] Failed to update session last login timestamp:", stampErr);
          }
        });
      } catch (err) {
        console.error("Auth initialization error:", err);
      } finally {
        markAuthReady();
      }
    }

    void initializeAuth();

    if (!authSubscription) {
      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange(async (event, sbSession) => {
        if (event === "SIGNED_OUT" || !sbSession) {
          clearActiveSessionState(currentSession);
        } else {
          if ((event === "TOKEN_REFRESHED" || event === "SIGNED_IN") && sbSession.access_token && currentSession?.role === "rider") {
            void syncForegroundTrackingAuthToken(sbSession.access_token);
          }
          if (event === "SIGNED_IN" && !isPasswordSignInPending && (!currentSession || currentSession.id !== sbSession.user.id)) {
            setTimeout(() => {
              void verifyAndApplyAuthenticatedUser(sbSession.user).catch((error) => {
                console.error('Unable to verify authenticated user:', error);
              });
            }, 0);
          } else if (event !== "INITIAL_SESSION") {
            setTimeout(() => {
              void reconcileCurrentSession(sbSession.user).catch((error) => {
                console.error('Unable to reconcile authenticated profile:', error);
              });
            }, 0);
          }
        }
      });
      authSubscription = subscription;
    }
    authSubscriptionRefCount += 1;

    return () => {
      authSubscriptionRefCount = Math.max(0, authSubscriptionRefCount - 1);
      if (authSubscriptionRefCount === 0 && authSubscription) {
        authSubscription.unsubscribe();
        authSubscription = null;
      }
    };
  }, []);

  // Adapt the user profile to match the legacy AppUser interface required by components
  const user = useMemo<AppUser | null>(() => {
    if (!session) return null;
    return {
      id: session.id,
      name: session.fullName,
      avatar: customAvatar || `https://api.dicebear.com/7.x/adventurer/svg?seed=${encodeURIComponent(session.fullName)}`,
      email: session.email,
      role: session.role,
      zoneId: null,
      status: session.accountStatus,
      employmentStatus: session.employmentStatus,
      employmentType: session.employmentType || null,
      lastLogin: Date.now(),
    };
  }, [session, customAvatar]);

  const signIn = useCallback(
    async (email: string, password: string): Promise<SignInResult> => {
      isPasswordSignInPending = true;
      try {
        const { data: authData, error: authError } =
          await supabase.auth.signInWithPassword({
            email: email.trim(),
            password,
          });

        if (authError || !authData.user) {
          return {
            ok: false,
            error: authError?.message || "Invalid login credentials.",
          };
        }

        const { data: profile, error: profileError } = await supabase
          .from("users")
          .select(USER_SESSION_SELECT)
          .eq("id", authData.user.id)
          .single();

        if (profileError || !profile) {
          const userId = authData.user.id;
          await supabase.auth.signOut();
          return {
            ok: false,
            error: `User profile not found in database. (UUID: ${userId})`,
          };
        }

        if (profile.employment_status === 'archived') {
          await supabase.auth.signOut();
          return { ok: false, error: "This employment record is archived. Contact HR or Admin if this should be restored." };
        }

        if (profile.status === "suspended" && profile.role !== 'rider') {
          await supabase.auth.signOut();
          return { ok: false, error: "This account is suspended." };
        }

        // Validate Trusted Device for Rider accounts
        if (profile.role === "rider") {
          const deviceResult = await verifyRiderDeviceOrSignOut({
            authUserId: authData.user.id,
            riderId: profile.rider_id,
            riderName: profile.full_name || email,
            logDeniedAttempt: true,
          });
          if (!deviceResult.allowed) {
            return { ok: false, error: deviceResult.error };
          }
        }

        const next = buildSessionFromProfile(
          authData.user.id,
          authData.user.email ?? "",
          profile,
        );

        applySession(next);
        markAuthReady();

        // Record user login timestamp in database
        const { error: loginStampErr } = await supabase.rpc("update_my_last_login");
        if (loginStampErr) {
          console.error("[Auth] Failed to update login timestamp:", loginStampErr);
        }

        // Record user IP & Location in activity_logs database table asynchronously
        fetchIpLocation().then((loc) => {
          const locationDesc = loc 
            ? `${loc.city}, ${loc.region}, ${loc.country_name} (IP: ${loc.ip}, ISP: ${loc.org})`
            : "Unknown Location";
          logActivity({
            userId: authData.user.id,
            eventType: "login",
            description: `User signed in from ${locationDesc}`,
            metadata: loc ? { ip: loc.ip, city: loc.city, region: loc.region, country: loc.country_name, org: loc.org } : {}
          });
        });

        return { ok: true };
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "An unexpected error occurred during login.";
        return {
          ok: false,
          error: message,
        };
      } finally {
        isPasswordSignInPending = false;
      }
    },
    [],
  );

  const signOut = useCallback(async () => {
    const endingSession = currentSession;
    try {
      await supabase.auth.signOut();
    } catch (err) {
      console.warn("SignOut warning:", err);
    }
    clearActiveSessionState(endingSession);
    pushToast({
      title: "Signed out",
      description: "You have been logged out successfully.",
      tone: "info"
    });
  }, []);

  const signOutLocally = useCallback(async () => {
    const endingSession = currentSession;
    try {
      await logoutCurrentSessionLocally();
    } catch (err) {
      console.warn('Local sign-out warning:', err);
    }
    clearActiveSessionState(endingSession);
    pushToast({
      title: 'Session ended',
      description: 'This session was logged out from another signed-in device.',
      tone: 'info'
    });
  }, []);

  const state = {
    session,
    isReady,
    user,
    signIn,
    signOut,
    signOutLocally,
  };

  return state;
}
