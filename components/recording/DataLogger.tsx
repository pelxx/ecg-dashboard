"use client";

import { memo, useMemo, useState } from "react";
import {
  ArrowDownTrayIcon,
  ArrowPathIcon,
  TrashIcon,
} from "@heroicons/react/24/solid";
import MedicalCard from "@/components/common/MedicalCard";
import {
  convertEcgRecordToCsv,
  triggerTextDownload,
} from "@/utils/csv";
import { formatDateTime, formatDuration } from "@/utils/time";
import { useRecordings } from "@/hooks/useRecording";
import type { RecordingItem } from "@/services/recording.service";

type Props = {
  readonly deviceId: string;
  readonly canDownload: boolean;
  readonly canDelete: boolean;
};

type SortKey = "createdAt" | "durationMs" | "sampleCount";
type FilterKey = "all" | "snapshots" | "recordings";

const DataLogger = memo(function DataLogger({
  deviceId,
  canDownload,
  canDelete,
}: Props) {
  const { records, loading, error, deleteRecording, getRecordingData } =
    useRecordings(deviceId);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("createdAt");
  const [filter, setFilter] = useState<FilterKey>("all");

  const visibleRecords = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();

    return records
      .filter((record) => {
        const note = record.note?.toLowerCase() ?? "";
        const matchesSearch =
          normalizedSearch.length === 0 ||
          note.includes(normalizedSearch) ||
          record.key.toLowerCase().includes(normalizedSearch);

        if (!matchesSearch) return false;
        if (filter === "snapshots") return note.includes("snapshot");
        if (filter === "recordings") return !note.includes("snapshot");
        return true;
      })
      .slice()
      .sort((a, b) => (b[sortKey] ?? 0) - (a[sortKey] ?? 0));
  }, [filter, records, search, sortKey]);

  const handleDelete = async (recordKey: string) => {
    if (!canDelete) {
      alert("You do not have permission to delete recordings.");
      return;
    }

    if (!window.confirm("Delete this recording permanently?")) return;

    try {
      await deleteRecording(recordKey);
    } catch (nextError) {
      console.error("Failed to delete recording:", nextError);
      alert("Failed to delete recording.");
    }
  };

  const handleDownload = async (
    record: RecordingItem,
    format: "csv" | "json"
  ) => {
    if (!canDownload) {
      alert("You do not have permission to download recordings.");
      return;
    }

    setDownloading(record.key);
    try {
      const rawData = await getRecordingData(record.key);
      if (!rawData) {
        alert("No ECG data in this recording.");
        return;
      }

      const fileBase = `ECG_${deviceId}_${record.createdAt}`;
      if (format === "csv") {
        triggerTextDownload(
          convertEcgRecordToCsv(rawData),
          `${fileBase}.csv`,
          "text/csv;charset=utf-8;"
        );
      } else {
        triggerTextDownload(
          JSON.stringify(rawData, null, 2),
          `${fileBase}.json`,
          "application/json;charset=utf-8;"
        );
      }
    } catch (nextError) {
      console.error("Failed to download recording:", nextError);
      alert("Failed to download data.");
    } finally {
      setDownloading(null);
    }
  };

  return (
    <MedicalCard title="Data Logger">
      <div className="mb-3 grid grid-cols-1 gap-2 md:grid-cols-[1fr_auto_auto]">
        <input
          name="recordSearch"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search records"
          aria-label="Search records"
          autoComplete="off"
          className="field-input"
        />

        <select
          name="recordFilter"
          value={filter}
          onChange={(event) => setFilter(event.target.value as FilterKey)}
          aria-label="Filter records"
          className="field-input"
        >
          <option value="all">All</option>
          <option value="recordings">Recordings</option>
          <option value="snapshots">Snapshots</option>
        </select>

        <select
          name="recordSort"
          value={sortKey}
          onChange={(event) => setSortKey(event.target.value as SortKey)}
          aria-label="Sort records"
          className="field-input"
        >
          <option value="createdAt">Created Date</option>
          <option value="durationMs">Duration</option>
          <option value="sampleCount">Sample Count</option>
        </select>
      </div>

      <div className="max-h-80 overflow-y-auto pr-2">
        {loading && (
          <p className="py-4 text-sm text-[var(--text-secondary)]">
            Loading recordings...
          </p>
        )}

        {error && (
          <p className="py-4 text-sm text-[var(--danger)]">{error}</p>
        )}

        {!loading && visibleRecords.length === 0 && (
          <p className="py-8 text-center text-sm text-[var(--text-secondary)]">
            No recordings for this patient yet.
          </p>
        )}

        {!loading && visibleRecords.length > 0 && (
          <ul className="space-y-2">
            {visibleRecords.map((record) => (
              <li
                key={record.key}
                className="rounded-md border border-[var(--border)] bg-[var(--surface-secondary)] p-3 transition-colors"
              >
                <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[var(--foreground)]">
                      {record.note || "ECG Recording"}
                    </p>

                    <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">
                      {record.patientId
                        ? `Patient ${record.patientId}${record.patientName ? ` · ${record.patientName}` : ""}`
                        : "Unknown patient (legacy)"}
                    </p>

                    <dl className="mt-2 grid grid-cols-2 gap-x-5 gap-y-1 text-xs md:grid-cols-4">
                      <Metric
                        label="Created"
                        value={formatDateTime(record.createdAt)}
                      />
                      <Metric
                        label="Duration"
                        value={formatDuration(
                          record.durationMs
                            ? record.durationMs / 1000
                            : undefined
                        )}
                      />
                      <Metric
                        label="Samples"
                        value={
                          record.sampleCount
                            ? String(record.sampleCount)
                            : "--"
                        }
                      />
                      <Metric
                        label="Rate"
                        value={
                          record.sampleRateHz
                            ? `${record.sampleRateHz} Hz`
                            : "--"
                        }
                      />
                    </dl>
                  </div>

                  <div className="flex shrink-0 flex-wrap gap-2">
                    <IconButton
                      label="Download CSV"
                      disabled={downloading === record.key || !canDownload}
                      onClick={() => handleDownload(record, "csv")}
                      busy={downloading === record.key}
                    />
                    <button
                      type="button"
                      onClick={() => handleDownload(record, "json")}
                      disabled={downloading === record.key || !canDownload}
                      className="rounded-md bg-[var(--primary)] px-3 py-2 text-xs text-white transition-opacity hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      JSON
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(record.key)}
                      disabled={downloading === record.key || !canDelete}
                      className="rounded-md bg-[var(--danger)] p-2 text-white transition-opacity hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-50"
                      aria-label="Delete"
                      title="Delete"
                    >
                      <TrashIcon className="h-5 w-5" />
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </MedicalCard>
  );
});

function Metric({
  label,
  value,
}: {
  readonly label: string;
  readonly value: string;
}) {
  return (
    <div>
      <dt className="text-[var(--text-secondary)]">{label}</dt>
      <dd className="truncate text-[var(--foreground)]">{value}</dd>
    </div>
  );
}

function IconButton({
  label,
  disabled,
  busy,
  onClick,
}: {
  readonly label: string;
  readonly disabled: boolean;
  readonly busy: boolean;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="rounded-md bg-[var(--success)] p-2 text-white transition-opacity hover:opacity-85 disabled:cursor-not-allowed disabled:opacity-50"
      aria-label={label}
      title={label}
    >
      {busy ? (
        <ArrowPathIcon className="h-5 w-5 animate-spin" />
      ) : (
        <ArrowDownTrayIcon className="h-5 w-5" />
      )}
    </button>
  );
}

export default DataLogger;
