/**
 * MQTT configuration for the direct browser-to-broker connection.
 *
 * Security model:
 * - The browser uses a dedicated subscribe-only account. Its ACL must allow
 *   only the ECG realtime and device status topics below.
 * - Reset publishing uses a separate account whose ACL must allow publishing
 *   only to devices/{deviceId}/commands.
 * - Never place ESP32 credentials or other privileged broker credentials in
 *   NEXT_PUBLIC_* variables.
 *
 * Browser-visible credentials are inherently accessible to users. The broker
 * ACL is the security boundary; the application cannot enforce broker ACLs.
 */
export const MQTT_BROKER_URL =
  process.env.NEXT_PUBLIC_MQTT_BROKER_URL ??
  process.env.NEXT_PUBLIC_MQTT_BROKER ??
  "";

export const MQTT_SUBSCRIBE_USERNAME =
  process.env.NEXT_PUBLIC_MQTT_SUBSCRIBE_USERNAME ?? "";

export const MQTT_SUBSCRIBE_PASSWORD =
  process.env.NEXT_PUBLIC_MQTT_SUBSCRIBE_PASSWORD ?? "";

/**
 * Optional dedicated reset-command publisher account. Do not reuse the ESP32
 * or subscriber account here. The account should be restricted to publishing
 * only to devices/{deviceId}/commands.
 */
export const MQTT_PUBLISH_USERNAME =
  process.env.NEXT_PUBLIC_MQTT_PUBLISH_USERNAME ?? "";

export const MQTT_PUBLISH_PASSWORD =
  process.env.NEXT_PUBLIC_MQTT_PUBLISH_PASSWORD ?? "";

/**
 * Reset publishing is disabled by default. Enable it only after the broker
 * account has been verified to have a strictly limited publish ACL.
 */
export const MQTT_RESET_PUBLISH_ENABLED =
  process.env.NEXT_PUBLIC_MQTT_RESET_PUBLISH_ENABLED === "true" &&
  Boolean(MQTT_PUBLISH_USERNAME && MQTT_PUBLISH_PASSWORD);

export const MQTT_TOPICS = [
  "ECG_TA/ecg/+/realtime",
  "ECG_TA/devices/+/status",
] as const;

export const MQTT_COMMAND_TOPIC_PATTERN = /^devices\/[^/]+\/commands$/;

/** Upper bound for a single MQTT payload. */
export const MQTT_MAX_PAYLOAD_BYTES = 256 * 1024;

/** Maximum samples accepted per lead in one packet. */
export const MQTT_MAX_SAMPLES_PER_LEAD = 16384;

/** Maximum number of device buffers kept in browser memory. */
export const MQTT_MAX_TRACKED_DEVICES = 64;
