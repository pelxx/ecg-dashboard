"use client";

import React, { memo } from "react";
import MedicalCard from "@/components/common/MedicalCard";
import StatusBadge from "@/components/common/StatusBadge";
import type { PatientProfile } from "@/types/patient";
import { getBpmTone } from "@/utils/ecg";
import {
  formatGender,
  PATIENT_UNASSIGNED_LABEL,
} from "@/utils/patient";

type Props = {
  readonly patient: PatientProfile;
  readonly deviceId: string;
  readonly bpm: number;
  readonly isRecording: boolean;
};

const PatientInfo = memo(function PatientInfo({
  patient,
  deviceId,
  bpm,
  isRecording,
}: Props) {
  const patientId = patient.patientId.trim();
  const patientName =
    patient.patientName &&
    patient.patientName !== "Belum ditugaskan" &&
    patient.patientName !== PATIENT_UNASSIGNED_LABEL
      ? patient.patientName
      : "";
  const rows = [
    ["Device ID", deviceId],
    ["Age", Number.isFinite(patient.age) ? `${patient.age} years` : "--"],
    ["Gender", formatGender(patient.gender)],
  ] as const;

  return (
    <MedicalCard
      title="Patient Information"
      action={
        <StatusBadge
          label={isRecording ? "Recording" : "Idle"}
          tone={isRecording ? "red" : "gray"}
        />
      }
    >
      <div className="mb-4">
        <p className="text-lg font-semibold text-[var(--foreground)]">
          {patientId || PATIENT_UNASSIGNED_LABEL}
        </p>
        {patientName ? (
          <p className="text-xs text-[var(--text-secondary)]">
            {patientName}
          </p>
        ) : null}
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        {rows.map(([label, value]) => (
          <React.Fragment key={label}>
            <dt className="text-[var(--text-secondary)]">{label}</dt>
            <dd className="min-w-0 truncate text-right text-[var(--foreground)]">
              {value}
            </dd>
          </React.Fragment>
        ))}
      </dl>

      <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[var(--border)] pt-4">
        <div>
          <p className="text-xs text-[var(--text-secondary)]">
            Current BPM
          </p>
          <p className={`text-4xl font-bold ${getBpmTone(bpm)}`}>
            {bpm > 0 ? bpm : "--"}
            <span className="ml-2 text-base font-normal text-[var(--text-secondary)]">
              BPM
            </span>
          </p>
        </div>
      </div>
    </MedicalCard>
  );
});

export default PatientInfo;
