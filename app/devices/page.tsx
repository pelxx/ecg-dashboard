"use client";

import { Suspense, useCallback, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import ProtectedPage from "@/components/auth/ProtectedPage";
import AppShell from "@/components/layout/AppShell";
import DeviceListView from "@/components/dashboard/DeviceListView";
import DeviceMonitorView from "@/components/dashboard/DeviceMonitorView";
import { DEFAULT_LEAD_VISIBILITY } from "@/constants/ecg";
import { useAuth } from "@/hooks/useAuth";
import { useDevices, type DeviceCard } from "@/hooks/useDevices";
import { useRealtimeMQTT } from "@/components/realtime/MQTTProvider";
import type { DeviceTelemetry } from "@/types/device";
import type { ECGChartSettings, ECGLeadKey, ECGSensitivity } from "@/types/ecg";
import { saveSnapshot, type RecordingPatient } from "@/services/recording.service";
import type { PatientProfile } from "@/types/patient";

const toRecordingPatient = (assignment: PatientProfile): RecordingPatient => ({
  patientId: assignment.patientId,
  patientName: assignment.patientName,
  age: assignment.age,
  gender: assignment.gender,
});

function DevicesContent() {
  const router = useRouter();
  const params = useSearchParams();
  const selectedKey = params.get("key");
  

  const { permissions, loading: authLoading } = useAuth();
  const { devices, loading, error: deviceError } = useDevices();
  const [chartSettings, setChartSettings] = useState<ECGChartSettings>({
    windowMs: 5000,
    sensitivity: "standard",
    autoScale: false,
    frozen: false,
    showGrid: true,
    visibleLeads: DEFAULT_LEAD_VISIBILITY,
  });
  const [assignmentOpen, setAssignmentOpen] = useState(false);
  const [selectedDevice, setSelectedDevice] = useState<DeviceCard | null>(null);

  const {
    liveEcgData,
    liveBPM,
    lastDeviceActivity,
    connectionState,
    deviceStatuses,
    recordingStatuses,
    invalidPayloadCount,
    droppedPacketCount,
    deviceRebootCount,
    clearBuffer,
    reconnectMQTT,
    publish,
    getBufferSnapshot,
    startRecording,
    stopRecording,
  } = useRealtimeMQTT();

  const selectedPatient = useMemo(
    () => devices.find((device) => device.key === selectedKey),
    [devices, selectedKey]
  );
  

  const handleRecordToggle = useCallback(
  async (deviceId: string, shouldRecord: boolean) => {
    if (shouldRecord) {
      const device = devices.find((item) => item.deviceId === deviceId);
      if (!device?.assignment.patientId) {
        alert("Assign a patient before recording.");
        return;
      }

      await startRecording(deviceId, toRecordingPatient(device.assignment));
      return;
    }

    await stopRecording(deviceId);
  },
  [
    devices,
    startRecording,
    stopRecording,
  ]
);

const handleManualSave = useCallback(
  async (deviceId: string) => {
    const snapshot = getBufferSnapshot(deviceId);
    const isEmpty =
      !snapshot ||
      (snapshot.lead1.length === 0 &&
        snapshot.lead2.length === 0 &&
        snapshot.lead3.length === 0);

    if (isEmpty) {
      alert("Buffer is empty. Wait for live data before saving a snapshot.");
      return;
    }

    const device = devices.find((item) => item.deviceId === deviceId);
    if (!device?.assignment.patientId) {
      alert("Assign a patient before saving a snapshot.");
      return;
    }

    try {
      await saveSnapshot(
        deviceId,
        snapshot,
        toRecordingPatient(device.assignment)
      );
      alert("Snapshot saved successfully.");
    } catch (error) {
      console.error("Failed to save snapshot:", error);
      alert(
        error instanceof Error ? error.message : "Failed to save snapshot."
      );
    }
  },
  [devices, getBufferSnapshot]
);
  

  const handleResetDevice = useCallback(
    async (deviceId: string) => {
      try {
        await publish(`devices/${deviceId}/commands`, {
          command: "reset",
          requestedAt: Date.now(),
        });
      } catch (error) {
        console.error("Failed to publish reset command:", error);
        alert("Failed to send reset command to device.");
      }
    },
    [publish]
  );

  const openAssignmentModal = useCallback((device: DeviceCard | null) => {
    setSelectedDevice(device);
    setAssignmentOpen(true);
  }, []);

  const updateChartSettings = useCallback(
    <K extends keyof ECGChartSettings>(key: K, value: ECGChartSettings[K]) => {
      setChartSettings((previous) => ({ ...previous, [key]: value }));
    },
    []
  );

  const toggleLead = useCallback((lead: ECGLeadKey) => {
    setChartSettings((previous) => ({
      ...previous,
      visibleLeads: {
        ...previous.visibleLeads,
        [lead]: !previous.visibleLeads[lead],
      },
    }));
  }, []);

  if (authLoading || loading) {
    return (
      <div className="min-h-screen bg-black text-white flex items-center justify-center">
        Loading...
      </div>
    );
  }

  if (!selectedKey || !permissions?.viewECG) {
    return (
      <AppShell>
        <DeviceListView
          devices={devices}
          lastDeviceActivity={lastDeviceActivity}
          liveBPM={liveBPM}
          deviceError={deviceError}
          canManageAssignments={Boolean(permissions?.manageAssignments)}
          canViewECG={Boolean(permissions?.viewECG)}
          assignmentOpen={assignmentOpen}
          selectedDevice={selectedDevice}
          onOpenDevice={(deviceKey) => router.push(`/devices?key=${deviceKey}`)}
          onOpenAssignment={openAssignmentModal}
          onCloseAssignment={() => setAssignmentOpen(false)}
        />
      </AppShell>
    );
  }

  if (!selectedPatient) {
    return (
      <AppShell>
        <div className="p-6 text-white">Patient not found.</div>
      </AppShell>
    );
  }

  const mqttStatus = deviceStatuses[selectedKey];
  const telemetry: DeviceTelemetry = {
    ...selectedPatient.telemetry,
    ...mqttStatus,
    mqttConnected: connectionState.connected,
    lastSeen: mqttStatus?.lastSeen ?? lastDeviceActivity[selectedKey],
  };
  

  return (
    <AppShell>
      <DeviceMonitorView
        selectedKey={selectedKey}
        patient={selectedPatient}
        leads={liveEcgData[selectedKey]}
        bpm={liveBPM[selectedKey] || 0}
        isRecording={
          recordingStatuses[selectedKey]?.isRecording ?? selectedPatient.isRecording ?? false
        }
        telemetry={telemetry}
        lastActivityTimestamp={lastDeviceActivity[selectedKey] || null}
        connectionState={connectionState}
        invalidPayloadCount={invalidPayloadCount}
        droppedPacketCount={droppedPacketCount[selectedKey] ?? 0}
        deviceRebootCount={deviceRebootCount[selectedKey] ?? 0}
        chartSettings={chartSettings}
        permissions={permissions}
        onBack={() => router.push("/devices")}
        onRecordToggle={handleRecordToggle}
        onManualSave={handleManualSave}
        onClearBuffer={clearBuffer}
        onReconnectMQTT={reconnectMQTT}
        onResetDevice={handleResetDevice}
        onWindowChange={(value) => updateChartSettings("windowMs", value)}
        onSensitivityChange={(value: ECGSensitivity) =>
          updateChartSettings("sensitivity", value)
        }
        onAutoScaleChange={(value) => updateChartSettings("autoScale", value)}
        onFrozenChange={(value) => updateChartSettings("frozen", value)}
        onGridChange={(value) => updateChartSettings("showGrid", value)}
        onLeadToggle={toggleLead}
      />
    </AppShell>
  );
}

export default function DevicesPage() {
  return (
    <ProtectedPage permission="viewDevices">
      <Suspense
        fallback={
          <div className="min-h-screen bg-black text-white flex items-center justify-center">
            Loading...
          </div>
        }
      >
        <DevicesContent />
      </Suspense>
    </ProtectedPage>
  );
}
