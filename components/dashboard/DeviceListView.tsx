"use client";

import type { DeviceCard } from "@/types/device";
import { UserPlusIcon } from "@heroicons/react/24/outline";
import StatusBadge from "@/components/common/StatusBadge";
import AssignmentModal from "@/components/device/AssignmentModal";
import { DEVICE_OFFLINE_THRESHOLD_MS } from "@/constants/device";
import { formatTime } from "@/utils/time";
import {
  formatGender,
  PATIENT_UNASSIGNED_LABEL,
} from "@/utils/patient";

type Props = {
  readonly devices: readonly DeviceCard[];
  readonly lastDeviceActivity: Readonly<Record<string, number>>;
  readonly liveBPM: Readonly<Record<string, number>>;
  readonly deviceError: string | null;
  readonly canManageAssignments: boolean;
  readonly canViewECG: boolean;
  readonly assignmentOpen: boolean;
  readonly selectedDevice: DeviceCard | null;
  readonly onOpenDevice: (deviceKey: string) => void;
  readonly onOpenAssignment: (device: DeviceCard | null) => void;
  readonly onCloseAssignment: () => void;
};

export default function DeviceListView({
  devices,
  lastDeviceActivity,
  liveBPM,
  deviceError,
  canManageAssignments,
  canViewECG,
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
            Devices
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Device list and patient assignments.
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
            const patientId = device.assignment.patientId.trim();
            const patientName =
              device.nama &&
              device.nama !== "Belum ditugaskan" &&
              device.nama !== PATIENT_UNASSIGNED_LABEL
                ? device.nama
                : "";
            const subtitle = [patientName, device.deviceId]
              .filter(Boolean)
              .join(" · ");
            const ageGender = `${formatGender(device.jenis_kelamin)} · ${device.umur}`;
            const liveBpm = liveBPM[device.key];

            const identity = (
              <>
                <h2 className="truncate text-xl font-bold text-[var(--foreground)]">
                  {patientId || PATIENT_UNASSIGNED_LABEL}
                </h2>
                <p className="mt-0.5 truncate text-sm text-[var(--text-secondary)]">
                  {subtitle}
                </p>
              </>
            );

            return (
              <div
                key={device.key}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 transition-colors hover:border-[var(--primary)]"
              >
                <div className="flex items-start justify-between gap-3">
                  {canViewECG ? (
                    <button
                      type="button"
                      onClick={() => onOpenDevice(device.key)}
                      className="min-w-0 flex-1 rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
                    >
                      {identity}
                    </button>
                  ) : (
                    <div className="min-w-0 flex-1">{identity}</div>
                  )}

                  <StatusBadge
                    label={online ? "Online" : "Offline"}
                    tone={online ? "green" : "gray"}
                  />
                </div>

                <div className="mt-4 space-y-1.5 border-t border-dashed border-[var(--border)] pt-3 text-sm">
                  <div className="grid grid-cols-[88px_1fr] gap-3">
                    <span className="text-[var(--text-secondary)]">
                      Age / Gender
                    </span>
                    <span className="font-medium text-[var(--foreground)]">
                      {ageGender}
                    </span>
                  </div>
                  <div className="grid grid-cols-[88px_1fr] gap-3">
                    <span className="text-[var(--text-secondary)]">
                      Last seen
                    </span>
                    <span className="font-medium text-[var(--foreground)]">
                      {formatTime(activity)}
                    </span>
                  </div>
                  <div className="grid grid-cols-[88px_1fr] gap-3">
                    <span className="text-[var(--text-secondary)]">
                      Live BPM
                    </span>
                    <span className="font-medium text-[var(--foreground)]">
                      {liveBpm || "--"}
                    </span>
                  </div>
                </div>

                {(canViewECG || canManageAssignments) && (
                  <div
                    className={`mt-4 grid gap-2 ${
                      canViewECG && canManageAssignments
                        ? "grid-cols-2"
                        : "grid-cols-1"
                    }`}
                  >
                    {canViewECG && (
                      <button
                        type="button"
                        onClick={() => onOpenDevice(device.key)}
                        className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--surface-secondary)]"
                      >
                        Open Monitor
                      </button>
                    )}
                    {canManageAssignments && (
                      <button
                        type="button"
                        onClick={() => onOpenAssignment(device)}
                        className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--surface-secondary)]"
                      >
                        Edit Assignment
                      </button>
                    )}
                  </div>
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
