"use client";

import { useEffect, useMemo, useState } from "react";
import MedicalCard from "@/components/common/MedicalCard";
import ECGCanvas from "@/components/ecg/ECGCanvas";
import { ECG_LEADS } from "@/constants/ecg";
import {
  getRecording,
  type RecordingItem,
  type RecordingWithData,
} from "@/services/recording.service";
import { formatDateTime, formatDuration } from "@/utils/time";
import { analyzeEcgSeries } from "@/utils/ecgAnalysis";
import { emptyLeadSeries, parseEcgRecordData } from "@/utils/ecgRecord";

type Props = {
  readonly records: readonly RecordingItem[];
  readonly loading: boolean;
  readonly hasMore: boolean;
  readonly loadingMore: boolean;
  readonly onLoadMore: () => void;
};

const formatPatient = (record: RecordingItem): string =>
  record.patientId
    ? `${record.patientId}${record.patientName ? ` · ${record.patientName}` : ""}`
    : "Unknown patient (legacy)";

export default function AnalysisTab({
  records,
  loading,
  hasMore,
  loadingMore,
  onLoadMore,
}: Props) {
  const [selectedKey, setSelectedKey] = useState("");
  const [fullReport, setFullReport] = useState<RecordingWithData | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (records.length === 0) {
      setSelectedKey("");
      return;
    }

    if (!records.some((record) => record.key === selectedKey)) {
      setSelectedKey(records[0].key);
    }
  }, [records, selectedKey]);

  useEffect(() => {
    if (!selectedKey) {
      setFullReport(null);
      setError(null);
      setLoadingData(false);
      return;
    }

    let cancelled = false;
    setLoadingData(true);
    setError(null);

    getRecording(selectedKey)
      .then((recording) => {
        if (cancelled) return;

        if (!recording) {
          setError("Recording was not found.");
          setFullReport(null);
          return;
        }

        setFullReport(recording);
      })
      .catch((nextError: unknown) => {
        if (cancelled) return;
        setError(
          nextError instanceof Error
            ? nextError.message
            : "Failed to load recording."
        );
        setFullReport(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingData(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedKey]);

  const series = useMemo(
    () => (fullReport ? parseEcgRecordData(fullReport.data) : emptyLeadSeries),
    [fullReport]
  );

  const analysis = useMemo(() => analyzeEcgSeries(series), [series]);

  const hasSamples = ECG_LEADS.some((lead) => series[lead.key].length > 0);
  const detail = fullReport ?? records.find((record) => record.key === selectedKey) ?? null;

  return (
    <MedicalCard title="Record Analysis">
      <div className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <label className="block w-full max-w-xl text-sm text-[var(--foreground)]">
            <span className="mb-1 block text-[var(--text-secondary)]">
              Select recording
            </span>
            <select
              value={selectedKey}
              onChange={(event) => setSelectedKey(event.target.value)}
              disabled={loading || records.length === 0}
              className="field-input disabled:opacity-60"
            >
              {records.length === 0 && <option value="">No recordings yet</option>}
              {records.map((record) => (
                <option key={record.key} value={record.key}>
                  {formatPatient(record)} · {formatDateTime(record.createdAt)} ·{" "}
                  {record.deviceId}
                </option>
              ))}
            </select>
          </label>

          {hasMore && (
            <button
              type="button"
              onClick={onLoadMore}
              disabled={loadingMore}
              className="rounded-md border border-[var(--border)] bg-[var(--surface-secondary)] px-4 py-2 text-sm font-medium text-[var(--foreground)] transition-colors hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loadingMore ? "Loading more..." : "Load more recordings"}
            </button>
          )}
        </div>

        {loading && (
          <p className="py-6 text-center text-sm text-[var(--text-secondary)]">
            Loading recordings...
          </p>
        )}

        {!loading && records.length === 0 && (
          <p className="py-8 text-center text-sm text-[var(--text-secondary)]">
            No recordings yet. Recorded ECG sessions will appear here
            automatically.
          </p>
        )}

        {loadingData && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
              <div className="h-16 animate-pulse rounded-md bg-[var(--surface-secondary)]" />
              <div className="h-16 animate-pulse rounded-md bg-[var(--surface-secondary)]" />
              <div className="h-16 animate-pulse rounded-md bg-[var(--surface-secondary)]" />
              <div className="h-16 animate-pulse rounded-md bg-[var(--surface-secondary)]" />
            </div>
            <div className="h-72 animate-pulse rounded-md bg-[var(--surface-secondary)]" />
          </div>
        )}

        {!loadingData && error && (
          <p className="py-8 text-center text-sm text-[var(--danger)]">{error}</p>
        )}

        {!loadingData && !error && detail && (
          <>
            <div className="grid grid-cols-1 gap-3 text-sm md:grid-cols-2 lg:grid-cols-4">
              <Metric label="Patient" value={formatPatient(detail)} />
              <Metric label="Device ID" value={detail.deviceId} />
              <Metric
                label="Heart Rate (est.)"
                value={analysis.bpm ? `${analysis.bpm} BPM` : "--"}
              />
              <Metric
                label="Duration"
                value={formatDuration(
                  detail.durationMs ? detail.durationMs / 1000 : undefined
                )}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 text-sm md:grid-cols-3">
              <Metric
                label="Sample Rate"
                value={detail.sampleRateHz ? `${detail.sampleRateHz} Hz` : "--"}
              />
              <Metric
                label="Sample Count"
                value={detail.sampleCount ? String(detail.sampleCount) : "--"}
              />
              <Metric
                label="Detected Beats"
                value={String(analysis.peakCount)}
              />
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="border-b border-[var(--border)] text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-4 py-2 text-left font-medium">Lead</th>
                    <th className="px-4 py-2 text-right font-medium">Samples</th>
                    <th className="px-4 py-2 text-right font-medium">Min (mV)</th>
                    <th className="px-4 py-2 text-right font-medium">Max (mV)</th>
                    <th className="px-4 py-2 text-right font-medium">Avg (mV)</th>
                  </tr>
                </thead>
                <tbody>
                  {ECG_LEADS.map((lead) => {
                    const stats = analysis.perLead[lead.key];
                    return (
                      <tr
                        key={lead.key}
                        className="border-b border-[var(--border)]"
                      >
                        <td className="px-4 py-2 font-medium text-[var(--foreground)]">
                          {lead.label}
                        </td>
                        <td className="px-4 py-2 text-right text-[var(--foreground)]">
                          {stats.count}
                        </td>
                        <td className="px-4 py-2 text-right text-[var(--foreground)]">
                          {stats.min.toFixed(3)}
                        </td>
                        <td className="px-4 py-2 text-right text-[var(--foreground)]">
                          {stats.max.toFixed(3)}
                        </td>
                        <td className="px-4 py-2 text-right text-[var(--foreground)]">
                          {stats.avg.toFixed(3)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <p className="text-xs text-[var(--text-secondary)]">
              Heart rate is estimated from {analysis.bpmLead} using a simple
              peak detection. It is a reference value, not a diagnosis.
            </p>

            <div className="space-y-4">
              {hasSamples ? (
                ECG_LEADS.map((lead) => (
                  <ECGCanvas
                    key={lead.key}
                    data={series[lead.key]}
                    title={lead.label}
                    sampleRateHz={detail.sampleRateHz}
                    windowMs={5000}
                    autoScale
                    showGrid
                    pannable
                  />
                ))
              ) : (
                <div className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface-secondary)] p-10 text-center text-sm text-[var(--text-secondary)]">
                  No ECG samples are stored in this recording.
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </MedicalCard>
  );
}

function Metric({
  label,
  value,
}: {
  readonly label: string;
  readonly value: string;
}) {
  return (
    <div className="min-w-0 rounded-md border border-[var(--border)] bg-[var(--surface-secondary)] p-3">
      <p className="mb-1 text-xs text-[var(--text-secondary)]">{label}</p>
      <p className="break-words font-medium text-[var(--foreground)]">{value}</p>
    </div>
  );
}
