import { NextResponse, type NextRequest } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { requireActiveUser } from "@/lib/server-auth";

export const runtime = "nodejs";

/**
 * Returns the signed-in user's own profile.
 *
 * The profile is read with the Admin SDK so the client does not depend on
 * Realtime Database rules or on the RTDB socket having completed its auth
 * handshake yet (which caused intermittent PERMISSION_DENIED on sign-in).
 */
export async function GET(request: NextRequest) {
  const auth = await requireActiveUser(request);
  if (!auth.ok) return auth.response;

  try {
    const snapshot = await adminDb.ref(`users/${auth.uid}`).get();
    if (!snapshot.exists()) {
      return NextResponse.json(
        { error: "User profile not found. Contact an administrator." },
        { status: 404 }
      );
    }

    const value = (snapshot.val() ?? {}) as {
      readonly displayName?: unknown;
      readonly email?: unknown;
      readonly role?: unknown;
      readonly status?: unknown;
    };

    return NextResponse.json({
      uid: auth.uid,
      displayName:
        typeof value.displayName === "string" ? value.displayName : "",
      email: typeof value.email === "string" ? value.email : "",
      role: auth.role,
      status: value.status === "inactive" ? "inactive" : "active",
    });
  } catch (error) {
    console.error("Failed to load current user profile:", error);
    return NextResponse.json(
      { error: "Failed to load profile." },
      { status: 500 }
    );
  }
}
