"use client";

import { useMemo, useState } from "react";
import { useReports } from "@/hooks/useReports";
import { useAuth } from "@/hooks/useAuth";
import ReportsToolbar, {
  type ReportDateFilter,
  type ReportSortOrder,
} from "./ReportsToolbar";
import ReportsTable from "./ReportsTable";
import ReportDetailModal from "./ReportDetailModal";
import MedicalCard from "@/components/common/MedicalCard";
import {
  deleteRecording,
  type RecordingItem,
} from "@/services/recording.service";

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

export default function ReportsView() {
  const {
    records,
    loading,
    loadingMore,
    error,
    hasMore,
    loadMore,
    retry,
  } = useReports();
  const { permissions } = useAuth();
  const canDelete = Boolean(permissions?.deleteRecordings);
  const canDownload = Boolean(permissions?.downloadRecordings);

  const [selectedReport, setSelectedReport] =
    useState<RecordingItem | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [dateFilter, setDateFilter] = useState<ReportDateFilter>("all");
  const [sortOrder, setSortOrder] = useState<ReportSortOrder>("newest");
  const [deletingKey, setDeletingKey] = useState<string | null>(null);

  const visibleRecords = useMemo(() => {
    const normalizedSearch = searchTerm.trim().toLowerCase();
    const filterStart = getDateFilterStart(dateFilter);

    return records
      .filter((record) => {
        const matchesSearch =
          normalizedSearch.length === 0 ||
          record.deviceId.toLowerCase().includes(normalizedSearch) ||
          record.note.toLowerCase().includes(normalizedSearch);

        if (!matchesSearch) return false;
        if (filterStart === null) return true;

        return record.createdAt >= filterStart;
      })
      .slice()
      .sort((first, second) => {
        const direction = sortOrder === "newest" ? -1 : 1;
        return direction * (first.createdAt - second.createdAt);
      });
  }, [dateFilter, records, searchTerm, sortOrder]);

  const handleDelete = async (report: RecordingItem) => {
    if (!canDelete) {
      alert("You do not have permission to delete recordings.");
      return;
    }

    if (
      !window.confirm(
        `Delete recording from ${report.deviceId}? This cannot be undone.`
      )
    ) {
      return;
    }

    setDeletingKey(report.key);

    try {
      await deleteRecording(report.key);

      if (selectedReport?.key === report.key) {
        setSelectedReport(null);
      }
    } catch (nextError) {
      console.error("Failed to delete recording:", nextError);
      alert("Failed to delete recording.");
    } finally {
      setDeletingKey(null);
    }
  };

  if (loading) {
    return (
      <section className="space-y-5 p-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--foreground)]">
            ECG Reports
          </h1>

          <p className="text-sm text-[var(--text-secondary)]">
            Recording history and exported ECG data.
          </p>
        </div>

        <MedicalCard title="Reports">
          <div className="space-y-3 py-4">
            <div className="h-8 w-48 animate-pulse rounded-md bg-[var(--surface-secondary)]" />
            <div className="h-12 animate-pulse rounded-md bg-[var(--surface-secondary)]" />
            <div className="h-12 animate-pulse rounded-md bg-[var(--surface-secondary)]" />
            <div className="h-12 animate-pulse rounded-md bg-[var(--surface-secondary)]" />
          </div>
        </MedicalCard>
      </section>
    );
  }

  if (error) {
    return (
      <section className="space-y-5 p-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--foreground)]">
            ECG Reports
          </h1>

          <p className="text-sm text-[var(--text-secondary)]">
            Recording history and exported ECG data.
          </p>
        </div>

        <MedicalCard title="Reports Error">
          <div className="space-y-4 py-12 text-center text-sm text-[var(--danger)]">
            <p>{error}</p>
            <button
              type="button"
              onClick={retry}
              className="rounded-md border border-[var(--border)] bg-[var(--surface-secondary)] px-4 py-2 text-sm font-medium text-[var(--foreground)] transition-colors hover:opacity-80"
            >
              Retry
            </button>
          </div>
        </MedicalCard>
      </section>
    );
  }

  return (
    <section className="space-y-5 p-6">
      <div>
        <h1 className="text-2xl font-bold text-[var(--foreground)]">
          ECG Reports
        </h1>

        <p className="text-sm text-[var(--text-secondary)]">
          Recording history and exported ECG data.
        </p>
      </div>

      <ReportsToolbar
        totalReports={records.length}
        visibleReports={visibleRecords.length}
        searchTerm={searchTerm}
        dateFilter={dateFilter}
        sortOrder={sortOrder}
        onSearchChange={setSearchTerm}
        onDateFilterChange={setDateFilter}
        onSortOrderChange={setSortOrder}
      />

      <ReportsTable
        reports={visibleRecords}
        emptyMessage={
          records.length === 0
            ? "No recordings yet. Recorded ECG sessions will appear here automatically."
            : "No recordings match your search or filter."
        }
        onView={(report) => setSelectedReport(report)}
        onDelete={handleDelete}
        deletingKey={deletingKey}
        canDelete={canDelete}
      />

      {hasMore && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={loadMore}
            disabled={loadingMore}
            className="rounded-md border border-[var(--border)] bg-[var(--surface-secondary)] px-4 py-2 text-sm font-medium text-[var(--foreground)] transition-colors hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loadingMore ? "Loading more..." : "Load more recordings"}
          </button>
        </div>
      )}

      <ReportDetailModal
        report={selectedReport}
        open={selectedReport !== null}
        onClose={() => setSelectedReport(null)}
        onDelete={handleDelete}
        deleting={deletingKey === selectedReport?.key}
        canDelete={canDelete}
        canDownload={canDownload}
      />
    </section>
  );
}