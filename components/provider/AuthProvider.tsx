"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { onIdTokenChanged, signOut, type User } from "firebase/auth";
import { get, ref } from "firebase/database";
import { auth, rtdb } from "@/lib/firebase";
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

export function AuthProvider({ children }: { readonly children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [role, setRole] = useState<UserRole | null>(null);
  const [permissions, setPermissions] = useState<PermissionSet | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const clearSession = () => {
      setUser(null);
      setProfile(null);
      setRole(null);
      setPermissions(null);
    };

    // onIdTokenChanged also fires when the ID token is refreshed, so the
    // account status is re-checked for long-lived sessions.
    const unsubscribe = onIdTokenChanged(auth, async (currentUser) => {
      if (!currentUser) {
        if (!active) return;
        clearSession();
        setError(null);
        setLoading(false);
        return;
      }

      try {
        const snapshot = await get(ref(rtdb, `users/${currentUser.uid}`));
        if (!active) return;

        if (!snapshot.exists()) {
          setError("User profile not found. Contact an administrator.");
          await signOut(auth);
          return;
        }

        const value = snapshot.val() as RawProfile | null;
        if (!value) {
          setError("User profile not found. Contact an administrator.");
          await signOut(auth);
          return;
        }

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
      } catch (nextError) {
        console.error("Failed to load user profile:", nextError);
        if (!active) return;
        setError("Unable to verify your account. Please try again.");
        setUser(currentUser);
        setProfile(null);
        setRole(null);
        setPermissions(null);
      } finally {
        if (active) setLoading(false);
      }
    });

    return () => {
      active = false;
      unsubscribe();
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
    throw new Error("useAuth must be used inside AuthProvider.");
  }
  return context;
};
