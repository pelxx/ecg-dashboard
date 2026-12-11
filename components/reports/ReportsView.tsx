"use client";

import { useMemo, useState } from "react";
import { ChartBarIcon, ChevronDownIcon, ClockIcon, ArrowPathIcon } from "@heroicons/react/24/outline";
import { useReports } from "@/hooks/useReports";
import { useAuth } from "@/hooks/useAuth";
import ReportsToolbar, {
  type ReportDateFilter,
  type ReportSortOrder,
} from "./ReportsToolbar";
import ReportsTable from "./ReportsTable";
import ReportDetailModal from "./ReportDetailModal";
import AnalysisTab from "./AnalysisTab";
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
  const [activeTab, setActiveTab] = useState<"history" | "analysis">("history");

  const visibleRecords = useMemo(() => {
    const normalizedSearch = searchTerm.trim().toLowerCase();
    const filterStart = getDateFilterStart(dateFilter);

    return records
      .filter((record) => {
        const patientId = record.patientId?.toLowerCase() ?? "";
        const patientName = record.patientName?.toLowerCase() ?? "";
        const matchesSearch =
          normalizedSearch.length === 0 ||
          patientId === normalizedSearch ||
          patientName.startsWith(normalizedSearch);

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
              className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--surface-secondary)] px-4 py-2 text-sm font-medium text-[var(--foreground)] transition-colors hover:opacity-80"
            >
              <ArrowPathIcon className="h-4 w-4" />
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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Reports sections"
          className="inline-flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-secondary)] p-1"
        >
          {(
            [
              { key: "history", label: "History", icon: ClockIcon },
              { key: "analysis", label: "Analysis", icon: ChartBarIcon },
            ] as const
          ).map((tab) => {
            const isActive = activeTab === tab.key;
            const Icon = tab.icon;

            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                  isActive
                    ? "bg-[var(--primary)] text-white shadow-sm"
                    : "text-[var(--text-secondary)] hover:bg-[var(--surface)] hover:text-[var(--foreground)]"
                }`}
              >
                <Icon className="h-4 w-4" />
                {tab.label}
                {tab.key === "history" && records.length > 0 ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      isActive
                        ? "bg-white/20 text-white"
                        : "bg-[var(--surface)] text-[var(--text-secondary)]"
                    }`}
                  >
                    {records.length}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <p className="text-xs text-[var(--text-secondary)]">
          {activeTab === "history"
            ? "Browse, search, and export recorded sessions."
            : "Inspect waveforms, metrics, and clinical interpretation."}
        </p>
      </div>

      {activeTab === "history" ? (
        <>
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
                className="inline-flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--surface-secondary)] px-4 py-2 text-sm font-medium text-[var(--foreground)] transition-colors hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ChevronDownIcon className="h-4 w-4" />
                {loadingMore ? "Loading more..." : "Load more recordings"}
              </button>
            </div>
          )}
        </>
      ) : (
        <AnalysisTab
          records={records}
          loading={loading}
          hasMore={hasMore}
          loadingMore={loadingMore}
          onLoadMore={loadMore}
        />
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