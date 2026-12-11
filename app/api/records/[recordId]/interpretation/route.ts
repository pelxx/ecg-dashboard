import { NextResponse, type NextRequest } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { requireActiveUser } from "@/lib/server-auth";

export const runtime = "nodejs";

const RECORD_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_INTERPRETATION_LENGTH = 1000;

type InterpretationBody = {
  readonly interpretation?: unknown;
};

const errorResponse = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ recordId: string }> }
) {
  const auth = await requireActiveUser(request, "editInterpretation");
  if (!auth.ok) return auth.response;

  const { recordId } = await context.params;
  if (!RECORD_ID_PATTERN.test(recordId ?? "")) {
    return errorResponse("Invalid record ID.", 400);
  }

  let body: InterpretationBody;
  try {
    body = (await request.json()) as InterpretationBody;
  } catch {
    return errorResponse("Invalid request body.", 400);
  }

  if (typeof body.interpretation !== "string") {
    return errorResponse("Interpretation must be text.", 400);
  }

  const interpretation = body.interpretation.trim();
  if (interpretation.length > MAX_INTERPRETATION_LENGTH) {
    return errorResponse(
      `Interpretation must be at most ${MAX_INTERPRETATION_LENGTH} characters.`,
      400
    );
  }

  try {
    const recordSnapshot = await adminDb.ref(`records/${recordId}`).get();
    if (!recordSnapshot.exists()) {
      return errorResponse("Recording was not found.", 404);
    }

    const profileSnapshot = await adminDb
      .ref(`users/${auth.uid}`)
      .get();
    const profile = (profileSnapshot.val() ?? {}) as {
      readonly displayName?: unknown;
      readonly email?: unknown;
      readonly role?: unknown;
    };
    const displayName =
      typeof profile.displayName === "string" && profile.displayName.trim()
        ? profile.displayName.trim()
        : typeof profile.email === "string" && profile.email.trim()
          ? profile.email.trim()
          : auth.uid;
    const role = typeof profile.role === "string" ? profile.role : "";

    if (!interpretation) {
      await adminDb.ref(`records/${recordId}`).update({
        interpretation: null,
        interpretationBy: null,
        interpretationByRole: null,
        interpretationAt: null,
        updatedAt: Date.now(),
      });
      return NextResponse.json({ recordId, interpretation: "" });
    }

    const interpretationAt = Date.now();
    await adminDb.ref(`records/${recordId}`).update({
      interpretation,
      interpretationBy: displayName,
      interpretationByRole: role,
      interpretationAt,
      updatedAt: Date.now(),
    });

    return NextResponse.json({
      recordId,
      interpretation,
      interpretationBy: displayName,
      interpretationByRole: role,
      interpretationAt,
    });
  } catch (error) {
    console.error("Failed to save interpretation:", error);
    return errorResponse("Failed to save interpretation.", 500);
  }
}
