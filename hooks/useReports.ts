"use client";

import { useCallback, useEffect, useState } from "react";
import {
  subscribeAllRecordings,
  type RecordingItem,
} from "@/services/recording.service";

export const REPORT_PAGE_SIZE = 50;

export function useReports(pageSize = REPORT_PAGE_SIZE) {
  const [records, setRecords] = useState<RecordingItem[]>([]);
  const [limit, setLimit] = useState(pageSize);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    const unsubscribe = subscribeAllRecordings(
      (items) => {
        setRecords([...items]);
        setLoading(false);
        setLoadingMore(false);
        setError(null);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
        setLoadingMore(false);
      },
      limit
    );

    return unsubscribe;
  }, [limit, retryToken]);

  const loadMore = useCallback(() => {
    setLoadingMore(true);
    setLimit((current) => current + pageSize);
  }, [pageSize]);

  const retry = useCallback(() => {
    setError(null);
    setLoading(true);
    setRetryToken((current) => current + 1);
  }, []);

  return {
    records,
    loading,
    loadingMore,
    error,
    hasMore: records.length >= limit,
    loadMore,
    retry,
  };
}
