import {
  ECG_SAMPLE_INTERVAL_MS,
  ECG_SAMPLE_RATE_HZ,
} from "@/constants/ecg";
import { MQTT_MAX_SAMPLES_PER_LEAD } from "@/constants/mqtt";
import type { ParsedECGPacket } from "@/types/ecg";
import type { MQTTDeviceStatus, MQTTMessageEvent } from "@/types/mqtt";
import { normalizeEpochMillis, toFiniteNumber } from "@/utils/ecg";

type MqttPayload = Readonly<Record<string, unknown>>;

const MAX_SAMPLE_INTERVAL_MS = 5000;

const isRecord = (value: unknown): value is MqttPayload =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const pickIntervalMs = (payload: MqttPayload): number => {
  const direct =
    toFiniteNumber(payload.sampleIntervalMs) ??
    toFiniteNumber(payload.intervalMs) ??
    toFiniteNumber(payload.interval);

  if (direct && direct > 0 && direct <= MAX_SAMPLE_INTERVAL_MS) return direct;

  const sampleRateHz = toFiniteNumber(payload.sampleRateHz);
  if (sampleRateHz && sampleRateHz > 0) {
    const interval = 1000 / sampleRateHz;
    if (interval > 0 && interval <= MAX_SAMPLE_INTERVAL_MS) return interval;
  }

  return ECG_SAMPLE_INTERVAL_MS;
};
const pickLeadArray = (raw: unknown): readonly number[] | null => {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > MQTT_MAX_SAMPLES_PER_LEAD) {
    return null;
  }

  const values: number[] = [];
  for (const value of raw) {
    const numeric = toFiniteNumber(value);
    if (numeric === null) return null;
    values.push(numeric);
  }
  return values;
};

export const readJsonPayload = (raw: string): MqttPayload | null => {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

export const parseEcgPayload = (
  deviceId: string,
  payload: MqttPayload,
  receivedAt = Date.now()
): ParsedECGPacket | null => {
  const startMillis = normalizeEpochMillis(
    payload.startMillis ?? payload.timestamp
  );

  if (startMillis === null) return null;

  const sampleIntervalMs = pickIntervalMs(payload);
  const sampleRateHz =
    toFiniteNumber(payload.sampleRateHz) ?? 1000 / sampleIntervalMs;
  const lead1 = pickLeadArray(payload.lead1);
  const lead2 = pickLeadArray(payload.lead2);
  const lead3 = pickLeadArray(payload.lead3);

  if (!lead1 || !lead2 || !lead3) return null;
  if (!Number.isFinite(sampleRateHz) || sampleRateHz <= 0) return null;

  return {
    deviceId,
    startMillis,
    sampleIntervalMs,
    sampleRateHz,
    lead1,
    lead2,
    lead3,
    bpm: toFiniteNumber(payload.bpm),
    chunkSeq: toFiniteNumber(payload.chunkSeq),
    receivedAt,
  };
};

export const parseDeviceStatusPayload = (
  deviceId: string,
  payload: MqttPayload,
  receivedAt = Date.now()
): MQTTDeviceStatus => ({
  deviceId,
  online: typeof payload.online === "boolean" ? payload.online : undefined,
  sampleRateHz: toFiniteNumber(payload.sampleRateHz) ?? undefined,
  uptimeSeconds: toFiniteNumber(payload.uptimeSeconds) ?? undefined,
  streaming: typeof payload.streaming === "boolean" ? payload.streaming : undefined,
  lastSeen: normalizeEpochMillis(payload.lastSeen) ?? receivedAt,
});

export const parseMqttMessage = (
  topic: string,
  rawPayload: unknown,
  receivedAt = Date.now()
): MQTTMessageEvent => {
  const parts = topic.split("/");

  if (parts.length !== 4) {
    return { type: "invalid", topic, reason: "Invalid MQTT topic" };
  }

  if (!isRecord(rawPayload)) {
    return { type: "invalid", topic, reason: "Invalid payload shape" };
  }

  const [namespace, root, topicDeviceId, event] = parts;

  if (namespace !== "ECG_TA") {
    return { type: "invalid", topic, reason: "Invalid namespace" };
  }

  const payloadDeviceId =
    typeof rawPayload.deviceId === "string" ? rawPayload.deviceId.trim() : "";
  const deviceId = payloadDeviceId || topicDeviceId;

  if (root === "ecg" && event === "realtime") {
    const packet = parseEcgPayload(deviceId, rawPayload, receivedAt);
    if (!packet) {
      return { type: "invalid", topic, reason: "Invalid ECG payload" };
    }

    if (
      packet.lead1.length === 0 &&
      packet.lead2.length === 0 &&
      packet.lead3.length === 0
    ) {
      return { type: "invalid", topic, reason: "Empty ECG payload" };
    }

    return { type: "ecg", packet };
  }

  if (root === "devices" && event === "status") {
    return {
      type: "status",
      status: parseDeviceStatusPayload(deviceId, rawPayload, receivedAt),
    };
  }

  return { type: "invalid", topic, reason: "Unsupported MQTT topic" };
};

export const createDefaultECGPoint = (): { timestamp: number; value: number } => ({
  timestamp: 0,
  value: 0,
});

export const getDefaultSampleRate = (): number => ECG_SAMPLE_RATE_HZ;
