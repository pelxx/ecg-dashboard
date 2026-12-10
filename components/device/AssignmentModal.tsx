"use client";

import { useEffect, useState } from "react";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { removeDeviceAssignment, saveDeviceAssignment } from "@/services/device.service";
import type { DeviceCard } from "@/types/device";
import type { PatientProfile } from "@/types/patient";
import { isValidPatientId, normalizePatientId } from "@/utils/patient";

type Props = {
  readonly open: boolean;
  readonly device?: DeviceCard | null;
  readonly onClose: () => void;
};

const GENDER_OPTIONS = [
  { value: "Laki-laki", label: "Male" },
  { value: "Perempuan", label: "Female" },
] as const;

export default function AssignmentModal({ open, device, onClose }: Props) {
  const [deviceId, setDeviceId] = useState("");
  const [patientId, setPatientId] = useState("");
  const [patientName, setPatientName] = useState("");
  const [age, setAge] = useState<number | "">("");
  const [gender, setGender] = useState("Laki-laki");
  const [doctor, setDoctor] = useState("");
  const [saving, setSaving] = useState(false);
  const dialogRef = useDialogFocus<HTMLDivElement>(open, onClose);

  useEffect(() => {
    if (!open) return;

    const assignment = device?.assignment;
    setDeviceId(device?.deviceId ?? "");
    setPatientId(assignment?.patientId ?? "");
    setPatientName(assignment?.patientName ?? "");
    setAge(assignment?.age || "");
    setGender(
      assignment?.gender === "Male"
        ? "Laki-laki"
        : assignment?.gender === "Female"
          ? "Perempuan"
          : assignment?.gender || "Laki-laki"
    );
    setDoctor(assignment?.doctor ?? "");
  }, [device, open]);

  if (!open) return null;

  const locked = Boolean(device?.isRecording);

  const handleSave = async () => {
    if (locked) return;
    const normalizedDeviceId = deviceId.trim();
    const normalizedPatientId = normalizePatientId(patientId);
    if (!normalizedDeviceId || !patientName.trim() || age === "") {
      alert("Please fill in Device ID, patient name, and age.");
      return;
    }

    if (!isValidPatientId(normalizedPatientId)) {
      alert("Patient ID is required: 1-32 letters, numbers, or hyphens.");
      return;
    }

    const assignment: PatientProfile = {
      patientId: normalizedPatientId,
      patientName: patientName.trim(),
      age: Number(age),
      gender,
      doctor: doctor.trim() || undefined,
      admissionDate: device?.assignment.admissionDate ?? Date.now(),
    };

    setSaving(true);
    try {
      await saveDeviceAssignment(normalizedDeviceId, assignment);
      onClose();
    } catch (error) {
      console.error("Failed to save assignment:", error);
      alert("Failed to save assignment.");
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    if (!device?.deviceId || locked) return;
    if (!confirm("Remove assignment from this device?")) return;

    setSaving(true);
    try {
      await removeDeviceAssignment(device.deviceId);
      onClose();
    } catch (error) {
      console.error("Failed to remove assignment:", error);
      alert("Failed to remove assignment.");
    } finally {
      setSaving(false);
    }
  };


return (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="assignment-modal-title"
      tabIndex={-1}
      className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 text-[var(--foreground)] shadow-2xl"
    >
      <h3
        id="assignment-modal-title"
        className="mb-4 text-lg font-semibold text-[var(--foreground)]"
      >
        {device ? "Edit Assignment" : "Create Assignment"}
      </h3>

      {locked && (
        <p className="mb-3 rounded-md border border-[var(--border)] bg-[var(--surface-secondary)] px-3 py-2 text-sm text-[var(--text-secondary)]">
          Recording is in progress. Stop recording before changing the assignment.
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Field label="Device ID">
          <input
            name="deviceId"
            value={deviceId}
            disabled={Boolean(device)}
            onChange={(event) => setDeviceId(event.target.value)}
            className="field-input disabled:opacity-60"
            placeholder="device001"
          />
        </Field>

        <Field label="Patient ID">
          <input
            name="patientId"
            value={patientId}
            disabled={locked}
            onChange={(event) => setPatientId(event.target.value)}
            className="field-input disabled:opacity-60"
            placeholder="P-001"
          />
        </Field>

        <Field label="Name">
          <input
            name="patientName"
            value={patientName}
            onChange={(event) => setPatientName(event.target.value)}
            className="field-input"
            placeholder="Patient name"
          />
        </Field>

        <Field label="Age">
          <input
            name="age"
            type="number"
            min={0}
            value={age}
            onChange={(event) =>
              setAge(event.target.value === "" ? "" : Number(event.target.value))
            }
            className="field-input"
            placeholder="Age"
          />
        </Field>

        <Field label="Gender">
          <div className="flex gap-2">
            {GENDER_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setGender(option.value)}
                className={`rounded-md border px-3 py-2 text-sm transition-colors ${
                  gender === option.value
                    ? "border-[var(--primary)] bg-[var(--primary)] text-white"
                    : "border-[var(--border)] bg-[var(--surface-secondary)] text-[var(--foreground)] hover:opacity-80"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </Field>

        <Field label="Doctor">
          <input
            name="doctor"
            value={doctor}
            onChange={(event) => setDoctor(event.target.value)}
            className="field-input"
            placeholder="Doctor"
          />
        </Field>
      </div>

      <div className="mt-5 flex justify-between gap-2">
        <div>
          {device && (
            <button
              type="button"
              onClick={handleRemove}
              disabled={saving || locked}
              className="rounded-md bg-[var(--danger)] px-4 py-2 text-white transition-opacity hover:opacity-85 disabled:opacity-50"
            >
              Remove
            </button>
          )}
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-[var(--border)] bg-[var(--surface-secondary)] px-4 py-2 text-sm text-[var(--foreground)] transition-colors hover:opacity-80"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={handleSave}
            disabled={saving || locked}
            className="rounded-md bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-85 disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      </div>
    </div>
  </div>
);

}


function Field({
  label,
  children,
}: {
  readonly label: string;
  readonly children: React.ReactNode;
}) {
  return (
    <label className="block text-sm text-[var(--foreground)]">
      <span className="mb-1 block text-[var(--text-secondary)]">
        {label}
      </span>
      {children}
    </label>
  );
}

