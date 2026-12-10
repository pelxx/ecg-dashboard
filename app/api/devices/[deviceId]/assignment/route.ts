import { NextResponse, type NextRequest } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { requireActiveUser } from "@/lib/server-auth";
import { isValidPatientId, normalizePatientId } from "@/utils/patient";

export const runtime = "nodejs";

const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const GENDER_VALUES = ["Laki-laki", "Perempuan"];
const MAX_NAME_LENGTH = 100;

type AssignmentBody = {
  readonly patientId?: unknown;
  readonly patientName?: unknown;
  readonly age?: unknown;
  readonly gender?: unknown;
  readonly doctor?: unknown;
};

type StoredDevice = {
  readonly isRecording?: unknown;
  readonly assignment?: {
    readonly patientId?: unknown;
    readonly admissionDate?: unknown;
  };
};

const getTrimmedString = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";

const errorResponse = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

const readDevice = async (deviceId: string): Promise<StoredDevice | null> => {
  const snapshot = await adminDb.ref(`devices/${deviceId}`).get();
  return snapshot.val() as StoredDevice | null;
};

const getStoredPatientId = (device: StoredDevice | null): string =>
  normalizePatientId(getTrimmedString(device?.assignment?.patientId));

const isRecording = (device: StoredDevice | null): boolean =>
  device?.isRecording === true;

const isPatientIdUsedByOtherDevice = async (
  patientId: string,
  deviceId: string
): Promise<boolean> => {
  const snapshot = await adminDb.ref("devices").get();
  const devices = (snapshot.val() ?? {}) as Record<string, StoredDevice | null>;

  return Object.entries(devices).some(
    ([otherDeviceId, device]) =>
      otherDeviceId !== deviceId && getStoredPatientId(device) === patientId
  );
};

const claimPatientId = async (
  patientId: string,
  deviceId: string
): Promise<boolean> => {
  const result = await adminDb
    .ref(`patientIndex/${patientId}`)
    .transaction((owner: unknown) =>
      owner === null || owner === undefined || owner === deviceId
        ? deviceId
        : undefined
    );
  return result.committed;
};

const releasePatientId = async (
  patientId: string,
  deviceId: string
): Promise<void> => {
  await adminDb
    .ref(`patientIndex/${patientId}`)
    .transaction((owner: unknown) => (owner === deviceId ? null : owner));
};

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ deviceId: string }> }
) {
  const auth = await requireActiveUser(request, "manageAssignments");
  if (!auth.ok) return auth.response;

  const { deviceId } = await context.params;
  if (!DEVICE_ID_PATTERN.test(deviceId ?? "")) {
    return errorResponse("Invalid device ID.", 400);
  }

  let body: AssignmentBody;
  try {
    body = (await request.json()) as AssignmentBody;
  } catch {
    return errorResponse("Invalid request body.", 400);
  }

  const patientId = normalizePatientId(getTrimmedString(body.patientId));
  if (!isValidPatientId(patientId)) {
    return errorResponse(
      "Patient ID is required: 1-32 letters, numbers, or hyphens.",
      400
    );
  }

  const patientName = getTrimmedString(body.patientName);
  if (!patientName || patientName.length > MAX_NAME_LENGTH) {
    return errorResponse("Patient name is required (max 100 characters).", 400);
  }

  const age = body.age;
  if (typeof age !== "number" || !Number.isInteger(age) || age < 0 || age > 150) {
    return errorResponse("Age must be a whole number between 0 and 150.", 400);
  }

  const gender = body.gender;
  if (typeof gender !== "string" || !GENDER_VALUES.includes(gender)) {
    return errorResponse("Invalid gender.", 400);
  }

  const doctor = getTrimmedString(body.doctor);

  try {
    const device = await readDevice(deviceId);

    if (isRecording(device)) {
      return errorResponse("Stop recording before changing the assignment.", 409);
    }

    const previousPatientId = getStoredPatientId(device);

    if (await isPatientIdUsedByOtherDevice(patientId, deviceId)) {
      return errorResponse("Patient ID is already used by another device.", 409);
    }

    const claimed = await claimPatientId(patientId, deviceId);
    if (!claimed) {
      return errorResponse("Patient ID is already used by another device.", 409);
    }

    const admissionDate =
      typeof device?.assignment?.admissionDate === "number"
        ? device.assignment.admissionDate
        : Date.now();

    const assignment = {
      patientId,
      patientName,
      age,
      gender,
      admissionDate,
      ...(doctor ? { doctor } : {}),
    };

    try {
      await adminDb.ref(`devices/${deviceId}`).update({
        assignment,
        updatedAt: Date.now(),
      });
    } catch (error) {
      if (previousPatientId !== patientId) {
        await releasePatientId(patientId, deviceId).catch(() => undefined);
      }
      throw error;
    }

    if (previousPatientId && previousPatientId !== patientId) {
      await releasePatientId(previousPatientId, deviceId);
    }

    return NextResponse.json({ deviceId, assignment });
  } catch (error) {
    console.error("Failed to save device assignment:", error);
    return errorResponse("Failed to save assignment.", 500);
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ deviceId: string }> }
) {
  const auth = await requireActiveUser(request, "manageAssignments");
  if (!auth.ok) return auth.response;

  const { deviceId } = await context.params;
  if (!DEVICE_ID_PATTERN.test(deviceId ?? "")) {
    return errorResponse("Invalid device ID.", 400);
  }

  try {
    const device = await readDevice(deviceId);

    if (isRecording(device)) {
      return errorResponse("Stop recording before removing the assignment.", 409);
    }

    const previousPatientId = getStoredPatientId(device);

    await adminDb.ref(`devices/${deviceId}/assignment`).remove();
    await adminDb.ref(`devices/${deviceId}`).update({ updatedAt: Date.now() });

    if (previousPatientId) {
      await releasePatientId(previousPatientId, deviceId);
    }

    return NextResponse.json({ deviceId, removed: true });
  } catch (error) {
    console.error("Failed to remove device assignment:", error);
    return errorResponse("Failed to remove assignment.", 500);
  }
}
