import type { ECGDataPoint, ECGLeadKey, ECGLeadSeries } from "@/types/ecg";

export type LeadStats = {
  readonly count: number;
  readonly min: number;
  readonly max: number;
  readonly avg: number;
};

export type EcgAnalysis = {
  readonly perLead: Record<ECGLeadKey, LeadStats>;
  readonly bpm: number | null;
  readonly bpmLead: ECGLeadKey;
  readonly peakCount: number;
};

const LEAD_KEYS: readonly ECGLeadKey[] = ["lead1", "lead2", "lead3"];
const MIN_PEAK_DISTANCE_MS = 250;

const roundTo = (value: number, digits = 3): number => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

const getLeadStats = (points: readonly ECGDataPoint[]): LeadStats => {
  if (points.length === 0) {
    return { count: 0, min: 0, max: 0, avg: 0 };
  }

  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let sum = 0;

  for (const point of points) {
    if (point.value < min) min = point.value;
    if (point.value > max) max = point.value;
    sum += point.value;
  }

  return {
    count: points.length,
    min: roundTo(min),
    max: roundTo(max),
    avg: roundTo(sum / points.length),
  };
};

/**
 * Lightweight R-peak detection for a stored lead.
 * Uses an amplitude threshold and a refractory distance between peaks,
 * then derives BPM from the median RR interval.
 */
const detectPeaks = (points: readonly ECGDataPoint[]): number[] => {
  if (points.length < 3) return [];

  let sum = 0;
  for (const point of points) sum += point.value;
  const mean = sum / points.length;

  let variance = 0;
  for (const point of points) {
    variance += (point.value - mean) ** 2;
  }
  const std = Math.sqrt(variance / points.length);

  const threshold = mean + std * 0.8;
  const peaks: { timestamp: number; value: number }[] = [];

  for (let index = 1; index < points.length - 1; index += 1) {
    const current = points[index];
    const previous = points[index - 1];
    const next = points[index + 1];

    if (
      current.value > threshold &&
      current.value >= previous.value &&
      current.value > next.value
    ) {
      const lastPeak = peaks[peaks.length - 1];
      if (
        !lastPeak ||
        current.timestamp - lastPeak.timestamp >= MIN_PEAK_DISTANCE_MS
      ) {
        peaks.push(current);
      }
    }
  }

  return peaks.map((peak) => peak.timestamp);
};

const pickBpmLead = (series: ECGLeadSeries): ECGLeadKey => {
  if (series.lead2.length > 0) return "lead2";
  if (series.lead1.length > 0) return "lead1";
  return "lead3";
};

const computeBpm = (peakTimestamps: readonly number[]): number | null => {
  if (peakTimestamps.length < 2) return null;

  const rrIntervals: number[] = [];
  for (let index = 1; index < peakTimestamps.length; index += 1) {
    const interval = peakTimestamps[index] - peakTimestamps[index - 1];
    if (interval > 0) rrIntervals.push(interval);
  }

  if (rrIntervals.length === 0) return null;

  rrIntervals.sort((first, second) => first - second);
  const median = rrIntervals[Math.floor(rrIntervals.length / 2)];
  const bpm = 60000 / median;

  if (!Number.isFinite(bpm) || bpm < 20 || bpm > 300) return null;
  return Math.round(bpm);
};

export const analyzeEcgSeries = (series: ECGLeadSeries): EcgAnalysis => {
  const perLead = {
    lead1: getLeadStats(series.lead1),
    lead2: getLeadStats(series.lead2),
    lead3: getLeadStats(series.lead3),
  } as Record<ECGLeadKey, LeadStats>;

  const bpmLead = pickBpmLead(series);
  const peakTimestamps = detectPeaks(series[bpmLead]);

  return {
    perLead,
    bpm: computeBpm(peakTimestamps),
    bpmLead,
    peakCount: peakTimestamps.length,
  };
};

export const leadKeys = LEAD_KEYS;
