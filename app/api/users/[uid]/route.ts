import { NextResponse, type NextRequest } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebase-admin";
import { requireActiveUser } from "@/lib/server-auth";
import { isUserRole, type UserRole } from "@/lib/permissions";

export const runtime = "nodejs";

type UpdateUserBody = {
  readonly displayName?: unknown;
  readonly role?: unknown;
  readonly status?: unknown;
};

type TargetProfile = {
  readonly displayName?: unknown;
  readonly role?: unknown;
  readonly status?: unknown;
};

const getTrimmedString = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ uid: string }> }
) {
  const auth = await requireActiveUser(request, "editUsers");
  if (!auth.ok) return auth.response;

  const { uid } = await context.params;
  if (!uid?.trim()) {
    return NextResponse.json({ error: "Missing user id." }, { status: 400 });
  }

  let body: UpdateUserBody;
  try {
    body = (await request.json()) as UpdateUserBody;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const displayName =
    body.displayName === undefined ? undefined : getTrimmedString(body.displayName);
  const role = body.role;
  const status = body.status;

  if (displayName !== undefined && !displayName) {
    return NextResponse.json(
      { error: "Display name cannot be empty." },
      { status: 400 }
    );
  }

  if (role !== undefined && !isUserRole(role)) {
    return NextResponse.json({ error: "Invalid role." }, { status: 400 });
  }

  if (status !== undefined && status !== "active" && status !== "inactive") {
    return NextResponse.json({ error: "Invalid status." }, { status: 400 });
  }

  if (displayName === undefined && role === undefined && status === undefined) {
    return NextResponse.json(
      { error: "No supported fields were provided." },
      { status: 400 }
    );
  }

  try {
    const targetSnapshot = await adminDb.ref(`users/${uid}`).get();
    const target = targetSnapshot.val() as TargetProfile | null;

    if (!target) {
      return NextResponse.json({ error: "User profile not found." }, { status: 404 });
    }

    if (!isUserRole(target.role)) {
      return NextResponse.json(
        { error: "Target user has an invalid role." },
        { status: 409 }
      );
    }

    const targetRole: UserRole = target.role;
    const targetStatus = target.status === "inactive" ? "inactive" : "active";
    const nextRole: UserRole = role ?? targetRole;
    const nextStatus = status ?? targetStatus;

    if (uid === auth.uid) {
      if (status === "inactive") {
        return NextResponse.json(
          { error: "You cannot deactivate your own account." },
          { status: 400 }
        );
      }
      if (role !== undefined && role !== auth.role) {
        return NextResponse.json(
          { error: "You cannot change your own role." },
          { status: 400 }
        );
      }
    }

    const wasActiveMaster =
      targetRole === "master" && targetStatus === "active";
    const willBeActiveMaster = nextRole === "master" && nextStatus === "active";

    if (wasActiveMaster && !willBeActiveMaster) {
      const usersSnapshot = await adminDb.ref("users").get();
      const users = usersSnapshot.val() as Record<string, TargetProfile> | null;
      const activeMasters = Object.values(users ?? {}).filter(
        (user) => user?.role === "master" && user.status !== "inactive"
      ).length;

      if (activeMasters <= 1) {
        return NextResponse.json(
          { error: "Cannot deactivate or demote the last active master." },
          { status: 400 }
        );
      }
    }

    const dbChanges: Record<string, unknown> = { updatedAt: Date.now() };
    if (displayName !== undefined) dbChanges.displayName = displayName;
    if (role !== undefined) dbChanges.role = role;
    if (status !== undefined) dbChanges.status = status;

    const authChanges: { disabled?: boolean; displayName?: string } = {};
    if (status !== undefined) authChanges.disabled = status === "inactive";
    if (displayName !== undefined) authChanges.displayName = displayName;

    let previousAuth: Awaited<ReturnType<typeof adminAuth.getUser>> | null = null;

    if (Object.keys(authChanges).length > 0) {
      previousAuth = await adminAuth.getUser(uid);
      await adminAuth.updateUser(uid, authChanges);
    }

    try {
      await adminDb.ref(`users/${uid}`).update(dbChanges);
    } catch (error) {
      // Keep Firebase Authentication consistent if the database write fails.
      if (previousAuth) {
        await adminAuth
          .updateUser(uid, {
            disabled: previousAuth.disabled,
            displayName: previousAuth.displayName,
          })
          .catch(() => undefined);
      }
      throw error;
    }

    return NextResponse.json({ uid, ...dbChanges });
  } catch (error: unknown) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String(error.code)
        : "";

    if (code === "auth/user-not-found") {
      return NextResponse.json({ error: "User not found." }, { status: 404 });
    }

    console.error("Failed to update user:", error);
    return NextResponse.json(
      { error: "Failed to update user." },
      { status: 500 }
    );
  }
}
