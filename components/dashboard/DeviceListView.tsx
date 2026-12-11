"use client";

import type { DeviceCard } from "@/types/device";
import { UserPlusIcon } from "@heroicons/react/24/outline";
import StatusBadge from "@/components/common/StatusBadge";
import AssignmentModal from "@/components/device/AssignmentModal";
import { DEVICE_OFFLINE_THRESHOLD_MS } from "@/constants/device";

const formatGender = (value: string): string => {
  if (value === "Laki-laki") return "Male";
  if (value === "Perempuan") return "Female";
  return value || "--";
};

type Props = {
  readonly devices: readonly DeviceCard[];
  readonly lastDeviceActivity: Readonly<Record<string, number>>;
  readonly deviceError: string | null;
  readonly canManageAssignments: boolean;
  readonly assignmentOpen: boolean;
  readonly selectedDevice: DeviceCard | null;
  readonly onOpenDevice: (deviceKey: string) => void;
  readonly onOpenAssignment: (device: DeviceCard | null) => void;
  readonly onCloseAssignment: () => void;
};

export default function DeviceListView({
  devices,
  lastDeviceActivity,
  deviceError,
  canManageAssignments,
  assignmentOpen,
  selectedDevice,
  onOpenDevice,
  onOpenAssignment,
  onCloseAssignment,
}: Props) {
  return (
    <section className="p-6 text-[var(--foreground)]">
      <div className="mb-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-3xl font-bold text-[var(--foreground)]">
            Patient List
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Select a patient to open the realtime ECG monitor.
          </p>
        </div>

        {canManageAssignments && (
          <button
            type="button"
            onClick={() => onOpenAssignment(null)}
            className="inline-flex w-fit items-center gap-2 rounded-md bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-85"
          >
            <UserPlusIcon className="h-4 w-4" />
            Create Assignment
          </button>
        )}
      </div>

      {deviceError && (
        <div className="mb-4 rounded-md border border-red-500/30 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-400/10 dark:text-red-300">
          Firebase unavailable: {deviceError}
        </div>
      )}

      {devices.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface)] p-10 text-center">
          <p className="text-base font-semibold text-[var(--foreground)]">
            No devices yet
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm text-[var(--text-secondary)]">
            Devices will appear here after sending telemetry to the broker.
            {canManageAssignments
              ? " Use Create Assignment to add a patient."
              : ""}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {devices.map((device) => {
            const activity = lastDeviceActivity[device.key] ?? device.lastSeen;
            const online = Boolean(
              activity &&
                Date.now() - activity < DEVICE_OFFLINE_THRESHOLD_MS
            );

            return (
              <div
                key={device.key}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 transition-colors hover:border-[var(--primary)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => onOpenDevice(device.key)}
                    className="min-w-0 flex-1 rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
                  >
                    <h2 className="truncate text-lg font-semibold text-[var(--foreground)]">
                      {device.nama === "Belum ditugaskan"
                        ? "Unassigned"
                        : device.nama}
                    </h2>
                    <p className="text-sm text-[var(--text-secondary)]">
                      {formatGender(device.jenis_kelamin)} - {device.umur} years
                    </p>
                    <p className="mt-2 font-mono text-xs text-[var(--text-secondary)]">
                      {device.deviceId}
                    </p>
                  </button>

                  <StatusBadge
                    label={online ? "Online" : "Offline"}
                    tone={online ? "green" : "gray"}
                  />
                </div>

                {canManageAssignments && (
                  <button
                    type="button"
                    onClick={() => onOpenAssignment(device)}
                    className="mt-4 inline-block rounded-md border border-[var(--border)] px-3 py-1 text-xs text-[var(--primary)] transition-colors hover:bg-[var(--surface-secondary)]"
                  >
                    Edit
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      <AssignmentModal
        open={assignmentOpen}
        device={selectedDevice}
        onClose={onCloseAssignment}
      />
    </section>
  );
}
