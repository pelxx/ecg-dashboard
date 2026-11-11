import "server-only";

import { NextResponse, type NextRequest } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebase-admin";
import {
  hasPermission,
  isUserRole,
  type PermissionKey,
  type UserRole,
} from "@/lib/permissions";

export type AuthenticatedUser = {
  readonly ok: true;
  readonly uid: string;
  readonly role: UserRole;
  readonly expiresAt: number;
};

export type AuthenticationFailure = {
  readonly ok: false;
  readonly response: NextResponse;
};

const unauthorized = (message: string): AuthenticationFailure => ({
  ok: false,
  response: NextResponse.json({ error: message }, { status: 401 }),
});

const forbidden = (message: string): AuthenticationFailure => ({
  ok: false,
  response: NextResponse.json({ error: message }, { status: 403 }),
});

const getBearerToken = (request: NextRequest): string | null => {
  const header = request.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const token = header.slice("Bearer ".length).trim();
  return token || null;
};


export const requireActiveUser = async (
  request: NextRequest,
  permission?: PermissionKey
): Promise<AuthenticatedUser | AuthenticationFailure> => {
  const token = getBearerToken(request);
  if (!token) return unauthorized("Missing authorization token.");

  let decodedToken: Awaited<ReturnType<typeof adminAuth.verifyIdToken>>;
  try {
    decodedToken = await adminAuth.verifyIdToken(token);
  } catch (error: unknown) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String(error.code)
        : "";

    if (
      code === "auth/id-token-expired" ||
      code === "auth/argument-error" ||
      code === "auth/id-token-revoked" ||
      code === "auth/user-disabled" ||
      code === "auth/user-not-found"
    ) {
      return unauthorized("Invalid or expired authorization token.");
    }

    console.error("Failed to verify Firebase ID token:", error);
    return unauthorized("Invalid authorization token.");
  }

  let profile: { role?: unknown; status?: unknown } | null;
  try {
    const snapshot = await adminDb.ref(`users/${decodedToken.uid}`).get();
    profile = snapshot.val() as { role?: unknown; status?: unknown } | null;
  } catch (error: unknown) {
    console.error("Failed to load user profile:", error);
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Unable to verify user profile." },
        { status: 503 }
      ),
    };
  }

  if (!profile || !isUserRole(profile.role)) {
    return forbidden("User profile is missing or has an invalid role.");
  }

  if (profile.status === "inactive") {
    return forbidden("Account is inactive.");
  }

  if (permission && !hasPermission(profile.role, permission)) {
    return forbidden("Insufficient permissions.");
  }

  return {
    ok: true,
    uid: decodedToken.uid,
    role: profile.role,
    expiresAt: decodedToken.exp ? decodedToken.exp * 1000 : Date.now() + 300000,
  };
};
