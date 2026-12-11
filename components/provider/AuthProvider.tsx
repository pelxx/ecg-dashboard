"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { onIdTokenChanged, signOut, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import {
  getPermissions,
  isUserRole,
  type PermissionSet,
  type UserRole,
} from "@/lib/permissions";

export type AccountStatus = "active" | "inactive";

export type UserProfile = {
  uid: string;
  displayName: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
};

type RawProfile = {
  readonly displayName?: unknown;
  readonly email?: unknown;
  readonly role?: unknown;
  readonly status?: unknown;
};

export type AuthContextValue = {
  readonly user: User | null;
  readonly profile: UserProfile | null;
  readonly role: UserRole | null;
  readonly permissions: PermissionSet | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly authenticated: boolean;
};

const AuthContext = createContext<AuthContextValue | null>(null);

const PROFILE_FETCH_ATTEMPTS = 3;

const delay = (ms: number) =>
  new Promise<void>((resolve) => window.setTimeout(resolve, ms));

type LoadProfileResult =
  | { readonly ok: true; readonly profile: RawProfile }
  | { readonly ok: false; readonly status: number; readonly error: string };

/**
 * Loads the signed-in user's profile through the Next.js API route, which
 * reads it with the Admin SDK. This deliberately avoids reading
 * `users/{uid}` directly from the browser: the Realtime Database socket can
 * briefly report `auth == null` right after sign-in, which made the rules
 * intermittently reject the profile read.
 */
const loadProfile = async (user: User): Promise<LoadProfileResult> => {
  let token: string;
  try {
    token = await user.getIdToken();
  } catch {
    return {
      ok: false,
      status: 401,
      error: "Session expired. Please sign in again.",
    };
  }

  let lastError = "Failed to load profile.";

  for (let attempt = 0; attempt < PROFILE_FETCH_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch("/api/me", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const data = (await response.json().catch(() => null)) as
        | (RawProfile & { readonly error?: unknown })
        | null;

      if (response.ok) {
        return { ok: true, profile: data ?? {} };
      }

      if (response.status >= 500 && attempt < PROFILE_FETCH_ATTEMPTS - 1) {
        lastError = "The server is temporarily unavailable.";
        await delay(200 * (attempt + 1));
        continue;
      }

      return {
        ok: false,
        status: response.status,
        error:
          typeof data?.error === "string"
            ? data.error
            : "Failed to load profile.",
      };
    } catch (error) {
      lastError = error instanceof Error ? error.message : "Network error.";
      if (attempt === PROFILE_FETCH_ATTEMPTS - 1) break;
      await delay(200 * (attempt + 1));
    }
  }

  return { ok: false, status: 0, error: lastError };
};

export function AuthProvider({ children }: { readonly children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [role, setRole] = useState<UserRole | null>(null);
  const [permissions, setPermissions] = useState<PermissionSet | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let cancelled = false;
    let latestRequest = 0;
    let unsubscribe: (() => void) | null = null;

    const clearSession = () => {
      setUser(null);
      setProfile(null);
      setRole(null);
      setPermissions(null);
    };

    // onIdTokenChanged also fires when the ID token is refreshed, so the
    // account status is re-checked for long-lived sessions.
    const handleUser = async (currentUser: User | null) => {
      const requestId = ++latestRequest;

      if (!currentUser) {
        if (!active || requestId !== latestRequest) return;
        clearSession();
        setError(null);
        setLoading(false);
        return;
      }

      const result = await loadProfile(currentUser);
      if (!active || requestId !== latestRequest) return;

      try {
        if (!result.ok) {
          setUser(currentUser);
          setProfile(null);
          setRole(null);
          setPermissions(null);

          if (
            result.status === 401 ||
            result.status === 403 ||
            result.status === 404
          ) {
            setError(result.error);
            await signOut(auth);
            return;
          }

          setError("Unable to verify your account. Please try again.");
          return;
        }

        const value = result.profile;

        if (value.status === "inactive") {
          setError("This account has been deactivated.");
          await signOut(auth);
          return;
        }

        if (!isUserRole(value.role)) {
          setError("User profile has no valid role. Contact an administrator.");
          setUser(currentUser);
          setProfile(null);
          setRole(null);
          setPermissions(null);
          return;
        }

        const resolvedRole = value.role;
        setError(null);
        setUser(currentUser);
        setRole(resolvedRole);
        setPermissions(getPermissions(resolvedRole));
        setProfile({
          uid: currentUser.uid,
          displayName:
            typeof value.displayName === "string" && value.displayName.trim()
              ? value.displayName
              : currentUser.displayName ?? currentUser.email ?? "User",
          email:
            typeof value.email === "string" && value.email
              ? value.email
              : currentUser.email ?? "",
          role: resolvedRole,
          status: "active",
        });
      } finally {
        if (active && requestId === latestRequest) setLoading(false);
      }
    };

    // Wait until Firebase has finished restoring any persisted session before
    // subscribing. Subscribing earlier can deliver a transient `null` that
    // looks like a sign-out and would bounce a still-signed-in user back to
    // the login page (the "GET /api/me 200 then GET /" redirect loop).
    void auth
      .authStateReady()
      .then(() => {
        if (cancelled) return;
        unsubscribe = onIdTokenChanged(auth, handleUser);
      })
      .catch((error) => {
        console.error("Failed to initialize auth state:", error);
        if (cancelled) return;
        unsubscribe = onIdTokenChanged(auth, handleUser);
      });

    return () => {
      cancelled = true;
      active = false;
      unsubscribe?.();
    };
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        role,
        permissions,
        loading,
        error,
        authenticated: !!user,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = (): AuthContextValue => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return context;
};
