"use client";

import { memo, useState } from "react";
import MedicalCard from "@/components/common/MedicalCard";
import { MQTT_RESET_PUBLISH_ENABLED } from "@/constants/mqtt";
import { useRecordingStatus } from "@/hooks/useRecording";

type Props = {
  readonly deviceId: string;
  readonly onRecordToggle: (
    deviceId: string,
    shouldRecord: boolean
  ) => Promise<void>;
  readonly onManualSave: (deviceId: string) => Promise<void>;
  readonly onClearBuffer: (deviceId: string) => void;
  readonly onReconnectMQTT: () => void;
  readonly onResetDevice: (deviceId: string) => void;
  readonly canRecord: boolean;
  readonly canSaveSnapshot: boolean;
  readonly hasAssignment: boolean;
};

const ControlPanel = memo(function ControlPanel({
  deviceId,
  onRecordToggle,
  onManualSave,
  onClearBuffer,
  onReconnectMQTT,
  onResetDevice,
  canRecord,
  canSaveSnapshot,
  hasAssignment,
}: Props) {
  const { isRecording, loading } = useRecordingStatus(deviceId);
  const [processing, setProcessing] = useState(false);
  const [snapshotSaving, setSnapshotSaving] = useState(false);

  const handleRecordToggle = async () => {
    if (!canRecord) {
      alert("You do not have permission to record ECG.");
      return;
    }

    if (!isRecording && !hasAssignment) {
      alert("Assign a patient before recording.");
      return;
    }

    const shouldRecord = !isRecording;
    setProcessing(true);

    try {
      await onRecordToggle(deviceId, shouldRecord);
    } catch (error) {
      console.error("Failed to update recording status:", error);
      alert("Failed to update recording status.");
    } finally {
      setProcessing(false);
    }
  };

  const handleSnapshot = async () => {
    if (!canSaveSnapshot) {
      alert("You do not have permission to save snapshots.");
      return;
    }

    if (!hasAssignment) {
      alert("Assign a patient before saving a snapshot.");
      return;
    }

    setSnapshotSaving(true);
    try {
      await onManualSave(deviceId);
    } catch (error) {
      // The page-level handler already surfaces the message to the user.
      console.error("Failed to save snapshot:", error);
    } finally {
      setSnapshotSaving(false);
    }
  };

  const secondaryButton =
    "rounded-md border border-[var(--border)] bg-[var(--surface-secondary)] px-3 py-2 text-sm text-[var(--foreground)] transition-colors hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-50";
  return (
    <MedicalCard title="Control Panel">
      {loading ? (
        <p className="py-8 text-center text-sm text-[var(--text-secondary)]">
          Loading controls...
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleRecordToggle}
            disabled={processing || !canRecord || (!isRecording && !hasAssignment)}
            className={`rounded-md px-3 py-2 text-sm font-semibold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              isRecording
                ? "bg-[var(--danger)] hover:opacity-85"
                : "bg-[var(--success)] hover:opacity-85"
            }`}
          >
            {isRecording ? "Stop Recording" : "Start Recording"}
          </button>

          <button
            type="button"
            onClick={handleSnapshot}
            disabled={
              processing ||
              snapshotSaving ||
              isRecording ||
              !canSaveSnapshot ||
              !hasAssignment
            }
            className={`${secondaryButton} border-[var(--primary)] text-[var(--primary)]`}
          >
            {snapshotSaving ? "Saving..." : "Snapshot"}
          </button>

          <button
            type="button"
            onClick={() => onClearBuffer(deviceId)}
            className={secondaryButton}
          >
            Clear Buffer
          </button>

          <button
            type="button"
            onClick={onReconnectMQTT}
            className={`${secondaryButton} border-sky-500/40 text-sky-700 dark:text-sky-300`}
          >
            Reconnect MQTT
          </button>

          <button
            type="button"
            onClick={() => onResetDevice(deviceId)}
            disabled={!MQTT_RESET_PUBLISH_ENABLED}
            title={
              MQTT_RESET_PUBLISH_ENABLED
                ? "Reset device"
                : "Reset publishing is disabled until a restricted publisher account is configured."
            }
            className="col-span-2 rounded-md border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-3 py-2 text-sm text-[var(--danger)] transition-colors hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Reset Device
          </button>
          {!MQTT_RESET_PUBLISH_ENABLED && (
            <p className="col-span-2 text-center text-xs text-[var(--text-secondary)]">
              Reset publishing is disabled until a restricted publisher account
              is configured.
            </p>
          )}
        </div>
      )}
    </MedicalCard>
  );
});

export default ControlPanel;
