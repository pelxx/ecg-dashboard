"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ChevronDownIcon,
  ClipboardDocumentCheckIcon,
  PencilSquareIcon,
} from "@heroicons/react/24/outline";
import MedicalCard from "@/components/common/MedicalCard";
import ECGCanvas from "@/components/ecg/ECGCanvas";
import { ECG_LEADS } from "@/constants/ecg";
import {
  getRecording,
  saveRecordingInterpretation,
  type RecordingItem,
  type RecordingWithData,
} from "@/services/recording.service";
import { useAuth } from "@/hooks/useAuth";
import { formatDateTime, formatDuration } from "@/utils/time";
import { analyzeEcgSeries } from "@/utils/ecgAnalysis";
import { emptyLeadSeries, parseEcgRecordData } from "@/utils/ecgRecord";
import type { ReportDateFilter } from "./ReportsToolbar";

const DAY_MS = 24 * 60 * 60 * 1000;

const getDateFilterStart = (filter: ReportDateFilter): number | null => {
  const now = Date.now();

  if (filter === "today") {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    return start.getTime();
  }

  if (filter === "last7") return now - 7 * DAY_MS;
  if (filter === "last30") return now - 30 * DAY_MS;
  return null;
};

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

const roleLabel = (role?: string): string => {
  if (role === "doctor") return "Doctor";
  if (role === "master") return "Master";
  if (role === "nurse") return "Nurse";
  return "";
};

const getInitials = (name?: string): string => {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 2);
  const initials = words.map((word) => word[0]?.toUpperCase() ?? "").join("");
  return initials || "?";
};

export default function AnalysisTab({
  records,
  loading,
  hasMore,
  loadingMore,
  onLoadMore,
}: Props) {
  const [selectedKey, setSelectedKey] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [dateFilter, setDateFilter] = useState<ReportDateFilter>("all");
  const [fullReport, setFullReport] = useState<RecordingWithData | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [interpretationDraft, setInterpretationDraft] = useState("");
  const [savingInterpretation, setSavingInterpretation] = useState(false);
  const [interpretationError, setInterpretationError] = useState<string | null>(
    null
  );
  const [interpretationMessage, setInterpretationMessage] = useState<
    string | null
  >(null);
  const { permissions } = useAuth();
  const canInterpret = Boolean(permissions?.editInterpretation);

  const filteredRecords = useMemo(() => {
    const normalizedSearch = searchTerm.trim().toLowerCase();
    const filterStart = getDateFilterStart(dateFilter);

    return records.filter((record) => {
      const patientId = record.patientId?.toLowerCase() ?? "";
      const patientName = record.patientName?.toLowerCase() ?? "";
      const matchesSearch =
        normalizedSearch.length === 0 ||
        patientId === normalizedSearch ||
        patientName.startsWith(normalizedSearch);

      if (!matchesSearch) return false;
      if (filterStart === null) return true;

      return record.createdAt >= filterStart;
    });
  }, [dateFilter, records, searchTerm]);

  useEffect(() => {
    if (filteredRecords.length === 0) {
      setSelectedKey("");
      return;
    }

    if (!filteredRecords.some((record) => record.key === selectedKey)) {
      setSelectedKey(filteredRecords[0].key);
    }
  }, [filteredRecords, selectedKey]);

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

  useEffect(() => {
    setInterpretationDraft(fullReport?.interpretation ?? "");
    setInterpretationError(null);
  }, [fullReport?.key, fullReport?.interpretation]);

  useEffect(() => {
    setInterpretationMessage(null);
    setInterpretationError(null);
  }, [selectedKey]);

  const hasSamples = ECG_LEADS.some((lead) => series[lead.key].length > 0);
  const detail = fullReport ?? records.find((record) => record.key === selectedKey) ?? null;
  const savedInterpretation = detail?.interpretation ?? "";
  const interpretationDirty =
    interpretationDraft.trim() !== savedInterpretation.trim();

  const handleSaveInterpretation = async () => {
    if (!selectedKey || savingInterpretation) return;

    setSavingInterpretation(true);
    setInterpretationError(null);
    setInterpretationMessage(null);

    try {
      const result = await saveRecordingInterpretation(
        selectedKey,
        interpretationDraft
      );

      setFullReport((previous) =>
        previous && previous.key === selectedKey
          ? {
              ...previous,
              interpretation: result.interpretation || undefined,
              interpretationBy: result.interpretationBy,
              interpretationByRole: result.interpretationByRole,
              interpretationAt: result.interpretationAt,
            }
          : previous
      );
      setInterpretationMessage("Interpretation saved.");
    } catch (nextError: unknown) {
      setInterpretationError(
        nextError instanceof Error
          ? nextError.message
          : "Failed to save interpretation."
      );
    } finally {
      setSavingInterpretation(false);
    }
  };

  const handleResetInterpretation = () => {
    setInterpretationDraft(savedInterpretation);
    setInterpretationError(null);
    setInterpretationMessage(null);
  };

  return (
    <MedicalCard title="Record Analysis">
      <div className="space-y-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="grid w-full gap-3 sm:grid-cols-3 lg:max-w-4xl">
            <label className="block text-sm text-[var(--foreground)]">
              <span className="mb-1 block text-[var(--text-secondary)]">
                Search patient
              </span>
              <input
                type="text"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder="Patient ID (exact) or name (prefix)"
                aria-label="Search analysis recordings"
                autoComplete="off"
                className="field-input"
              />
            </label>

            <label className="block text-sm text-[var(--foreground)]">
              <span className="mb-1 block text-[var(--text-secondary)]">
                Date
              </span>
              <select
                value={dateFilter}
                onChange={(event) =>
                  setDateFilter(event.target.value as ReportDateFilter)
                }
                className="field-input"
                aria-label="Filter analysis by date"
              >
                <option value="all">All</option>
                <option value="today">Today</option>
                <option value="last7">Last 7 Days</option>
                <option value="last30">Last 30 Days</option>
              </select>
            </label>

            <label className="block text-sm text-[var(--foreground)]">
              <span className="mb-1 block text-[var(--text-secondary)]">
                Select recording
              </span>
              <select
                value={selectedKey}
                onChange={(event) => setSelectedKey(event.target.value)}
                disabled={loading || filteredRecords.length === 0}
                className="field-input disabled:opacity-60"
              >
                {filteredRecords.length === 0 && (
                  <option value="">No matching recordings</option>
                )}
                {filteredRecords.map((record) => (
                  <option key={record.key} value={record.key}>
                    {formatPatient(record)} · {formatDateTime(record.createdAt)} ·{" "}
                    {record.deviceId}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {hasMore && (
            <button
              type="button"
              onClick={onLoadMore}
              disabled={loadingMore}
              className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--surface-secondary)] px-4 py-2 text-sm font-medium text-[var(--foreground)] transition-colors hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ChevronDownIcon className="h-4 w-4" />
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

        {!loading && records.length > 0 && filteredRecords.length === 0 && (
          <p className="py-8 text-center text-sm text-[var(--text-secondary)]">
            No recordings match your search or date filter.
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

            <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)]">
              <div className="flex items-start gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-4 py-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--primary)] text-white">
                  {detail.interpretation ? (
                    <span className="text-xs font-bold">
                      {getInitials(detail.interpretationBy)}
                    </span>
                  ) : (
                    <ClipboardDocumentCheckIcon className="h-5 w-5" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-[var(--foreground)]">
                      Clinical Interpretation
                    </h3>
                    {detail.interpretation &&
                    roleLabel(detail.interpretationByRole) ? (
                      <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                        {roleLabel(detail.interpretationByRole)}
                      </span>
                    ) : null}
                  </div>
                  {detail.interpretation ? (
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      Last edited by{" "}
                      <span className="font-semibold text-[var(--foreground)]">
                        {detail.interpretationBy ?? "Unknown"}
                      </span>
                      {detail.interpretationAt
                        ? ` · ${formatDateTime(detail.interpretationAt)}`
                        : ""}
                    </p>
                  ) : (
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      No interpretation yet.
                    </p>
                  )}
                </div>
              </div>

              <div className="p-4">
                {canInterpret ? (
                  <div className="space-y-3">
                    <textarea
                      value={interpretationDraft}
                      onChange={(event) =>
                        setInterpretationDraft(event.target.value)
                      }
                      rows={5}
                      maxLength={1000}
                      disabled={savingInterpretation}
                      placeholder="Write the doctor's clinical findings and conclusion for this recording..."
                      className="field-input min-h-[7rem] w-full resize-y leading-relaxed disabled:opacity-60"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p
                        className={`text-xs ${
                          interpretationError
                            ? "text-[var(--danger)]"
                            : "text-[var(--text-secondary)]"
                        }`}
                      >
                        {interpretationError ??
                          interpretationMessage ??
                          "Clinical findings and conclusion for this recording."}
                      </p>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-[var(--text-secondary)]">
                          {interpretationDraft.length}/1000
                        </span>
                        {interpretationDirty ? (
                          <button
                            type="button"
                            onClick={handleResetInterpretation}
                            disabled={savingInterpretation}
                            className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-medium text-[var(--foreground)] transition-colors hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            Cancel
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={handleSaveInterpretation}
                          disabled={!interpretationDirty || savingInterpretation}
                          className="inline-flex items-center gap-2 rounded-md bg-[var(--primary)] px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <PencilSquareIcon className="h-4 w-4" />
                          {savingInterpretation ? "Saving..." : "Save interpretation"}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : detail.interpretation ? (
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--foreground)]">
                    {detail.interpretation}
                  </p>
                ) : (
                  <p className="text-sm text-[var(--text-secondary)]">
                    A doctor has not added an interpretation for this recording
                    yet.
                  </p>
                )}
              </div>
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
