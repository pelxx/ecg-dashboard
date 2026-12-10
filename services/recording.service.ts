import {
  equalTo,
  get,
  limitToLast,
  onValue,
  orderByChild,
  push,
  query,
  ref,
  remove,
  set,
  update,
} from "firebase/database";
import { auth, rtdb } from "@/lib/firebase";
import type { ECGDataPoint } from "@/types/ecg";
import type { RawEcgRecordData } from "@/utils/csv";

export interface RecordingPatient {
  readonly patientId: string;
  readonly patientName: string;
  readonly age: number;
  readonly gender: string;
}

export interface RecordingItem {
  readonly key: string;
  readonly createdAt: number;
  readonly note: string;
  readonly deviceId: string;
  readonly patientId?: string;
  readonly patientName?: string;
  readonly patientAge?: number;
  readonly patientGender?: string;
  readonly durationMs?: number;
  readonly sampleCount?: number;
  readonly sampleRateHz?: number;
}

export interface RecordingSession {
  readonly key: string;
  readonly deviceId: string;
  readonly createdAt: number;
}

export interface RecordingChunk {
  readonly startMillis: number;
  readonly sampleIntervalMs: number;
  readonly lead1: readonly ECGDataPoint[];
  readonly lead2: readonly ECGDataPoint[];
  readonly lead3: readonly ECGDataPoint[];
}

export interface RecordingSummary {
  readonly startMillis: number;
  readonly endMillis: number;
  readonly sampleCount: number;
  readonly sampleIntervalMs: number | null;
}

export interface DeviceRecordingStatus {
  readonly isRecording: boolean;
  readonly recordKey?: string;
}

type RawRecording = {
  readonly createdAt?: unknown;
  readonly note?: unknown;
  readonly deviceId?: unknown;
  readonly patientId?: unknown;
  readonly patientName?: unknown;
  readonly patientNameLower?: unknown;
  readonly patientAge?: unknown;
  readonly patientGender?: unknown;
  readonly durationMs?: unknown;
  readonly sampleCount?: unknown;
  readonly sampleRateHz?: unknown;
};
type RawDeviceRecordingStatus = {
  readonly isRecording?: unknown;
  readonly recordingKey?: unknown;
};
type LeadPoints = Pick<RecordingChunk, "lead1" | "lead2" | "lead3">;

export type RecordingWithData = RecordingItem & {
  readonly data: RawEcgRecordData;
};

const getTiming = (points: LeadPoints): RecordingSummary | null => {
  const leads = [points.lead1, points.lead2, points.lead3];
  let startMillis = Number.POSITIVE_INFINITY;
  let endMillis = Number.NEGATIVE_INFINITY;
  let sampleIntervalMs = Number.POSITIVE_INFINITY;

  for (const lead of leads) {
    const firstPoint = lead[0];
    const lastPoint = lead[lead.length - 1];
    if (!firstPoint || !lastPoint) continue;

    startMillis = Math.min(startMillis, firstPoint.timestamp);
    endMillis = Math.max(endMillis, lastPoint.timestamp);
    if (lead.length > 1) {
      const interval = lead[1].timestamp - firstPoint.timestamp;
      if (interval > 0) sampleIntervalMs = Math.min(sampleIntervalMs, interval);
    }
  }

  if (!Number.isFinite(startMillis) || !Number.isFinite(endMillis)) return null;
  return {
    startMillis,
    endMillis,
    sampleIntervalMs: Number.isFinite(sampleIntervalMs) ? sampleIntervalMs : null,
    sampleCount: Math.max(
      points.lead1.length,
      points.lead2.length,
      points.lead3.length
    ),
  };
};

const toRawChunk = (chunk: RecordingChunk): RawEcgRecordData[string] => ({
  lead1: chunk.lead1.map((point) => point.value),
  lead2: chunk.lead2.map((point) => point.value),
  lead3: chunk.lead3.map((point) => point.value),
  sampleIntervalMs: chunk.sampleIntervalMs,
});

const toFiniteTimestamp = (value: unknown): number => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
};

const toOptionalNumber = (value: unknown): number | undefined => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
};

/**
 * Projects record metadata explicitly. This prevents the full `data`
 * waveform subtree from being retained in the Reports/DataLogger list state.
 */
const normalizeRecording = (key: string, value: RawRecording): RecordingItem => ({
  key,
  createdAt: toFiniteTimestamp(value.createdAt),
  note:
    typeof value.note === "string" && value.note.trim()
      ? value.note
      : "ECG Recording",
  deviceId:
    typeof value.deviceId === "string" && value.deviceId.trim()
      ? value.deviceId
      : "unknown",
  patientId:
    typeof value.patientId === "string" && value.patientId.trim()
      ? value.patientId
      : undefined,
  patientName:
    typeof value.patientName === "string" && value.patientName.trim()
      ? value.patientName
      : undefined,
  patientAge: toOptionalNumber(value.patientAge),
  patientGender:
    typeof value.patientGender === "string" ? value.patientGender : undefined,
  durationMs: toOptionalNumber(value.durationMs),
  sampleCount: toOptionalNumber(value.sampleCount),
  sampleRateHz: toOptionalNumber(value.sampleRateHz),
});

const mapRecordings = (data: Record<string, RawRecording>): RecordingItem[] =>
  Object.entries(data)
    .map(([key, value]) => normalizeRecording(key, value ?? {}))
    .sort((a, b) => b.createdAt - a.createdAt);

export const subscribeDeviceRecordings = (
  deviceId: string,
  onRecords: (records: readonly RecordingItem[]) => void,
  onError?: (error: Error) => void
): (() => void) => {
  const recordsRef = ref(rtdb, "records");
  const deviceQuery = query(recordsRef, orderByChild("deviceId"), equalTo(deviceId));
  return onValue(
    deviceQuery,
    (snapshot) => onRecords(mapRecordings((snapshot.val() || {}) as Record<string, RawRecording>)),
    (error) => onError?.(error)
  );
};

export const subscribeAllRecordings = (
  onRecords: (records: readonly RecordingItem[]) => void,
  onError?: (error: Error) => void,
  limit = 0
): (() => void) => {
  const recordsRef = ref(rtdb, "records");
  const target =
    limit > 0
      ? query(recordsRef, orderByChild("createdAt"), limitToLast(limit))
      : recordsRef;

  return onValue(
    target,
    (snapshot) => onRecords(mapRecordings((snapshot.val() || {}) as Record<string, RawRecording>)),
    (error) => onError?.(error)
  );
};

export const subscribeRecordingStatus = (
  deviceId: string,
  onStatus: (isRecording: boolean) => void,
  onError?: (error: Error) => void
): (() => void) => {
  const recordingRef = ref(rtdb, `devices/${deviceId}/isRecording`);
  return onValue(
    recordingRef,
    (snapshot) => onStatus(snapshot.val() === true),
    (error) => onError?.(error)
  );
};

export const subscribeRecordingStatuses = (
  onStatuses: (statuses: Readonly<Record<string, DeviceRecordingStatus>>) => void,
  onError?: (error: Error) => void
): (() => void) => {
  const devicesRef = ref(rtdb, "devices");
  return onValue(
    devicesRef,
    (snapshot) => {
      const devices = (snapshot.val() || {}) as Record<string, RawDeviceRecordingStatus>;
      onStatuses(
        Object.fromEntries(
          Object.entries(devices).map(([deviceId, device]) => [
            deviceId,
            {
              isRecording: device.isRecording === true,
              recordKey:
                typeof device.recordingKey === "string" && device.recordingKey
                  ? device.recordingKey
                  : undefined,
            },
          ])
        )
      );
    },
    (error) => onError?.(error)
  );
};

export const setRecordingStatus = async (
  deviceId: string,
  isRecording: boolean
): Promise<void> => {
  await update(ref(rtdb, `devices/${deviceId}`), {
    isRecording,
    ...(isRecording ? {} : { recordingKey: "" }),
  });
};

const toPatientSnapshot = (patient: RecordingPatient) => ({
  patientId: patient.patientId,
  patientName: patient.patientName,
  patientNameLower: patient.patientName.toLowerCase(),
  patientAge: patient.age,
  patientGender: patient.gender,
});

export const createRecordingSession = async (
  deviceId: string,
  patient: RecordingPatient
): Promise<RecordingSession> => {
  const recordRef = push(ref(rtdb, "records"));
  if (!recordRef.key) throw new Error("Failed to create recording.");

  const session: RecordingSession = { key: recordRef.key, deviceId, createdAt: Date.now() };

  // Write to each path directly. A multi-path update at the database root is
  // rejected by the rules, which deny writes at "/".
  await set(ref(rtdb, `records/${session.key}`), {
    createdAt: session.createdAt,
    note: "ECG Recording",
    deviceId,
    ...toPatientSnapshot(patient),
    durationMs: 0,
    sampleCount: 0,
    data: {},
  });

  try {
    await update(ref(rtdb, `devices/${deviceId}`), {
      isRecording: true,
      recordingKey: session.key,
    });
  } catch (error) {
    await remove(ref(rtdb, `records/${session.key}`)).catch(() => undefined);
    throw error;
  }

  return session;
};

export const appendRecordingChunk = async (
  session: RecordingSession,
  chunk: RecordingChunk
): Promise<void> => {
  const timing = getTiming(chunk);
  if (!timing || timing.sampleCount === 0) return;

  await update(ref(rtdb, `records/${session.key}`), {
    [`data/${Math.round(chunk.startMillis)}`]: toRawChunk(chunk),
    updatedAt: Date.now(),
  });
};

export const finishRecordingSession = async (
  session: RecordingSession,
  summary: RecordingSummary | null
): Promise<void> => {
  const durationMs = summary?.sampleIntervalMs
    ? Math.max(0, summary.endMillis - summary.startMillis + summary.sampleIntervalMs)
    : 0;
  await update(ref(rtdb, `records/${session.key}`), {
    durationMs,
    sampleCount: summary?.sampleCount ?? 0,
    sampleRateHz: summary?.sampleIntervalMs
      ? 1000 / summary.sampleIntervalMs
      : null,
    updatedAt: Date.now(),
  });

  await update(ref(rtdb, `devices/${session.deviceId}`), {
    isRecording: false,
    // Empty string instead of null so the existing recordingKey validation
    // (newData.isString()) accepts the write without a rules redeploy.
    recordingKey: "",
  });
};

export const deleteRecording = async (recordKey: string): Promise<void> => {
  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    throw new Error("Authentication session is not available.");
  }

  const response = await fetch(`/api/records/${encodeURIComponent(recordKey)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!response.ok) {
    const result = (await response.json().catch(() => null)) as
      | { error?: string }
      | null;
    throw new Error(result?.error ?? "Failed to delete recording.");
  }
};

export const getRecordingData = async (recordKey: string): Promise<RawEcgRecordData | null> => {
  const snapshot = await get(ref(rtdb, `records/${recordKey}/data`));
  return snapshot.exists() ? (snapshot.val() as RawEcgRecordData) : null;
};

export const getRecording = async (recordKey: string): Promise<RecordingWithData | null> => {
  const snapshot = await get(ref(rtdb, `records/${recordKey}`));
  if (!snapshot.exists()) return null;

  const value = snapshot.val() as RawRecording & { readonly data?: RawEcgRecordData };
  return {
    ...normalizeRecording(recordKey, value),
    data: value.data ?? {},
  };
};

export const saveSnapshot = async (
  deviceId: string,
  snapshot: LeadPoints,
  patient: RecordingPatient
): Promise<void> => {
  const timing = getTiming(snapshot);
  if (!timing || timing.sampleIntervalMs === null) {
    throw new Error("Cannot infer the snapshot sample interval.");
  }

  const recordRef = push(ref(rtdb, "records"));
  if (!recordRef.key) throw new Error("Failed to create snapshot record.");

  const chunk: RecordingChunk = {
    startMillis: timing.startMillis,
    sampleIntervalMs: timing.sampleIntervalMs,
    ...snapshot,
  };
  await set(recordRef, {
    createdAt: Date.now(),
    note: "Manual Snapshot",
    deviceId,
    ...toPatientSnapshot(patient),
    durationMs: Math.max(0, timing.endMillis - timing.startMillis + timing.sampleIntervalMs),
    sampleRateHz: 1000 / timing.sampleIntervalMs,
    sampleCount: timing.sampleCount,
    data: { [String(Math.round(timing.startMillis))]: toRawChunk(chunk) },
  });
};

export const saveRecording = async (
  deviceId: string,
  recording: LeadPoints & { readonly startTime: number },
  patient: RecordingPatient
): Promise<void> => {
  await saveSnapshot(deviceId, recording, patient);
};
