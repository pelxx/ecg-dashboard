import { ECG_LEADS } from "@/constants/ecg";
import type { ECGDataPoint, ECGLeadKey, ECGLeadSeries } from "@/types/ecg";
import type { RawEcgRecordData } from "@/utils/csv";

export const emptyLeadSeries: ECGLeadSeries = {
  lead1: [],
  lead2: [],
  lead3: [],
};

/**
 * Rebuilds per-sample timestamps from each chunk's start time and interval.
 * Stored data does not carry a timestamp per sample.
 */
export const parseEcgRecordData = (data: RawEcgRecordData): ECGLeadSeries => {
  const nextSeries: Record<ECGLeadKey, ECGDataPoint[]> = {
    lead1: [],
    lead2: [],
    lead3: [],
  };

  const sortedTimestamps = Object.keys(data).sort(
    (first, second) => Number(first) - Number(second)
  );

  for (const timestamp of sortedTimestamps) {
    const chunk = data[timestamp];
    const startMillis = Number(timestamp);
    const sampleIntervalMs = chunk.sampleIntervalMs ?? chunk.interval ?? 4;

    if (!Number.isFinite(startMillis)) continue;

    for (const lead of ECG_LEADS) {
      const samples = chunk[lead.key] ?? [];

      for (let index = 0; index < samples.length; index += 1) {
        nextSeries[lead.key].push({
          timestamp: startMillis + index * sampleIntervalMs,
          value: samples[index],
        });
      }
    }
  }

  return nextSeries;
};
