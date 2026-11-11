"use client";

import mqtt, { type MqttClient } from "mqtt";
import {
  MQTT_BROKER_URL,
  MQTT_COMMAND_TOPIC_PATTERN,
  MQTT_MAX_PAYLOAD_BYTES,
  MQTT_PUBLISH_PASSWORD,
  MQTT_PUBLISH_USERNAME,
  MQTT_RESET_PUBLISH_ENABLED,
  MQTT_SUBSCRIBE_PASSWORD,
  MQTT_SUBSCRIBE_USERNAME,
} from "@/constants/mqtt";
import { parseMqttMessage, readJsonPayload } from "@/services/mqtt-parser";
import type { MQTTConnectionState, MQTTServiceOptions } from "@/types/mqtt";

const connectingState: MQTTConnectionState = {
  status: "connecting",
  connected: false,
  error: null,
};

const disconnectedState = (error: string): MQTTConnectionState => ({
  status: "disconnected",
  connected: false,
  error,
});

/**
 * Direct browser MQTT transport over secure WebSocket.
 *
 * The browser uses a dedicated subscribe-only broker account. Reset commands
 * use an optional separate publisher account and are disabled unless both the
 * account and the explicit enable flag are configured. Broker ACLs are the
 * security boundary; the application cannot enforce them.
 */
export class MQTTService {
  private client: MqttClient | null = null;
  private options: MQTTServiceOptions | null = null;

  connect(options: MQTTServiceOptions): void {
    this.cleanup();
    this.options = options;

    if (!options.brokerUrl) {
      options.onConnectionChange(
        disconnectedState("MQTT broker URL is not configured.")
      );
      return;
    }

    if (!MQTT_SUBSCRIBE_USERNAME || !MQTT_SUBSCRIBE_PASSWORD) {
      options.onConnectionChange(
        disconnectedState(
          "MQTT browser subscriber credentials are not configured."
        )
      );
      return;
    }

    options.onConnectionChange(connectingState);

    const client = mqtt.connect(options.brokerUrl, {
      username: MQTT_SUBSCRIBE_USERNAME,
      password: MQTT_SUBSCRIBE_PASSWORD,
      reconnectPeriod: 2000,
      connectTimeout: 8000,
      clean: true,
    });

    this.client = client;

    client.on("connect", () => {
      options.onConnectionChange({
        status: "connected",
        connected: true,
        error: null,
      });
      this.subscribe(options.topics, options);
    });

    client.on("reconnect", () => {
      options.onConnectionChange({
        status: "reconnecting",
        connected: false,
        error: null,
      });
    });

    client.on("close", () => {
      options.onConnectionChange({
        status: "disconnected",
        connected: false,
        error: null,
      });
    });

    client.on("error", (error) => {
      options.onConnectionChange(disconnectedState(error.message));
    });

    client.on("message", (topic, message) => {
      if (message.length > MQTT_MAX_PAYLOAD_BYTES) {
        options.onMessage({
          type: "invalid",
          topic,
          reason: "Payload too large",
        });
        return;
      }

      const payload = readJsonPayload(message.toString());
      if (!payload) {
        options.onMessage({
          type: "invalid",
          topic,
          reason: "Invalid JSON payload",
        });
        return;
      }

      options.onMessage(parseMqttMessage(topic, payload));
    });
  }

  reconnect(): void {
    const options = this.options;
    if (!options) return;
    this.disconnect();
    this.options = options;
    this.connect(options);
  }

  disconnect(): void {
    this.client?.end(true);
    this.client = null;
  }

  cleanup(): void {
    this.disconnect();
    this.options = null;
  }

  subscribe(topics: readonly string[], options: MQTTServiceOptions): void {
    const client = this.client;
    if (!client?.connected) return;

    for (const topic of topics) {
      client.subscribe(topic, { qos: 0 }, (error, granted) => {
        if (error) {
          options.onConnectionChange(
            disconnectedState(`MQTT subscription failed: ${error.message}`)
          );
          return;
        }

        const denied = granted?.some((item) => item.qos === 128) ?? false;
        if (denied) {
          options.onConnectionChange(
            disconnectedState(
              `MQTT subscription denied for topic ${topic}. Check the browser account ACL.`
            )
          );
        }
      });
    }
  }

  async publish(topic: string, payload: unknown): Promise<void> {
    if (!MQTT_RESET_PUBLISH_ENABLED) {
      throw new Error(
        "Reset publishing is disabled until a restricted publisher account is configured."
      );
    }

    if (!MQTT_COMMAND_TOPIC_PATTERN.test(topic)) {
      throw new Error("Invalid MQTT command topic.");
    }

    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new Error("Invalid MQTT command payload.");
    }

    const command = (payload as Record<string, unknown>).command;
    if (command !== "reset") {
      throw new Error("Unsupported MQTT command.");
    }

    const brokerUrl = this.options?.brokerUrl ?? MQTT_BROKER_URL;
    if (!brokerUrl) {
      throw new Error("MQTT broker URL is not configured.");
    }

    const publisher = mqtt.connect(brokerUrl, {
      username: MQTT_PUBLISH_USERNAME,
      password: MQTT_PUBLISH_PASSWORD,
      reconnectPeriod: 0,
      connectTimeout: 8000,
      clean: true,
    });

    await new Promise<void>((resolve, reject) => {
      let settled = false;

      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        publisher.removeAllListeners();
        publisher.end(true);
        if (error) reject(error);
        else resolve();
      };

      const timer = setTimeout(() => {
        finish(new Error("MQTT publish connection timed out."));
      }, 10000);

      publisher.once("connect", () => {
        publisher.publish(topic, JSON.stringify(payload), (error) => {
          finish(error ?? undefined);
        });
      });

      publisher.once("error", (error) => finish(error));
      publisher.once("close", () => {
        if (!settled) finish(new Error("MQTT publish connection closed."));
      });
    });
  }
}
