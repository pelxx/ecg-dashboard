"use client";

import { memo, useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_ECG_WINDOW_MS,
  ECG_SAMPLE_RATE_HZ,
} from "@/constants/ecg";
import type { ECGDataPoint, ECGSensitivity } from "@/types/ecg";
import { normalizeEcgValue } from "@/utils/ecg";

type Props = {
  readonly data: readonly ECGDataPoint[];
  readonly title: string;
  readonly windowMs?: number;
  readonly sampleRateHz?: number;
  readonly sensitivity?: ECGSensitivity;
  readonly autoScale?: boolean;
  readonly frozen?: boolean;
  readonly showGrid?: boolean;
  readonly pannable?: boolean;
};

const gainForSensitivity = (sensitivity: ECGSensitivity): number => {
  if (sensitivity === "half") return 0.5;
  if (sensitivity === "double") return 2;
  return 1;
};

const STANDARD_Y_MIN_MV = -4;
const STANDARD_Y_MAX_MV = 8;
const STANDARD_Y_TICKS_MV = [-4, -2, 0, 2, 4, 6, 8] as const;

type YAxisScale = {
  readonly minMv: number;
  readonly maxMv: number;
  readonly ticks: readonly number[];
};

const ECGCanvas = memo(function ECGCanvas({
  data,
  title,
  windowMs = DEFAULT_ECG_WINDOW_MS,
  sampleRateHz = ECG_SAMPLE_RATE_HZ,
  sensitivity = "standard",
  autoScale = false,
  frozen = false,
  showGrid = true,
  pannable = false,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);
  const dataRef = useRef<readonly ECGDataPoint[]>(data);
  const viewEndRef = useRef<number | null>(null);
  const panRef = useRef<{
    readonly pointerId: number;
    readonly startX: number;
    readonly startViewEnd: number;
  } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const propsRef = useRef({
    windowMs,
    sampleRateHz,
    sensitivity,
    autoScale,
    frozen,
    showGrid,
    pannable,
    isDark:true
  });

  const scheduleDraw = useCallback(() => {
    if (rafRef.current !== null) return;

    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const canvas = canvasRef.current;
      const context = canvas?.getContext("2d", { alpha: false });
      if (!canvas || !context) return;
      drawECG(context, canvas, dataRef.current, {
        ...propsRef.current,
        viewEnd: viewEndRef.current,
      });
    });
  }, []);

  useEffect(() => {
    if (frozen) return;
    if (dataRef.current !== data) {
      // A new dataset (e.g. another recording) starts from the latest sample.
      viewEndRef.current = null;
      dataRef.current = data;
    }
    scheduleDraw();
  }, [data, frozen, scheduleDraw]);

  useEffect(() => {
    propsRef.current = {
      windowMs,
      sampleRateHz,
      sensitivity,
      autoScale,
      frozen,
      showGrid,
      pannable,
      isDark: document.documentElement.classList.contains("dark"),
    };
    scheduleDraw();
  }, [
    autoScale,
    frozen,
    pannable,
    sampleRateHz,
    scheduleDraw,
    sensitivity,
    showGrid,
    windowMs,
  ]);

  useEffect(() => {
    const observer = new MutationObserver(() => {
      propsRef.current = {
        ...propsRef.current,
        isDark: document.documentElement.classList.contains("dark"),
      };
      scheduleDraw();
    });

    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    return () => observer.disconnect();
  }, [scheduleDraw]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const width = Math.max(320, Math.floor(rect.width));
      const height = Math.max(180, Math.floor(rect.height));

      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      scheduleDraw();
    };

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    resize();

    return () => resizeObserver.disconnect();
  }, [scheduleDraw]);

  useEffect(
    () => () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    },
    []
  );

  const getEffectiveViewEnd = useCallback((): number => {
    const samples = dataRef.current;
    const lastTimestamp = samples[samples.length - 1]?.timestamp ?? Date.now();
    const firstTimestamp = samples[0]?.timestamp ?? lastTimestamp;
    const minEnd = firstTimestamp + propsRef.current.windowMs;
    const stored = viewEndRef.current ?? lastTimestamp;

    if (lastTimestamp <= minEnd) return lastTimestamp;
    return Math.min(Math.max(stored, minEnd), lastTimestamp);
  }, []);

  const getMsPerPixel = useCallback((): number => {
    const canvas = canvasRef.current;
    if (!canvas) return 1;
    // Left (72) and right (12) margins are in CSS pixels.
    const plotWidth = Math.max(1, canvas.clientWidth - 72 - 12);
    return propsRef.current.windowMs / plotWidth;
  }, []);

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!pannable) return;

    panRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startViewEnd: getEffectiveViewEnd(),
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsDragging(true);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;

    const deltaX = event.clientX - pan.startX;
    viewEndRef.current = pan.startViewEnd - deltaX * getMsPerPixel();
    scheduleDraw();
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!panRef.current) return;
    panRef.current = null;
    setIsDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleDoubleClick = () => {
    if (!pannable) return;
    viewEndRef.current = null;
    scheduleDraw();
  };

  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 transition-colors duration-200">
      <div className="mb-2 flex items-center justify-between gap-3">
        <p className="text-sm font-semibold text-[var(--success)]">
          {title}
        </p>
        <p className="text-xs text-[var(--text-secondary)]">
          {sampleRateHz} Hz / {(windowMs / 1000).toFixed(1)}s
          {pannable && " · drag to pan, double-click to reset"}
        </p>
      </div>
      <div ref={containerRef} className="h-56 w-full md:h-64">
        <canvas
          ref={canvasRef}
          className={`block rounded ${
            pannable ? (isDragging ? "cursor-grabbing" : "cursor-grab") : ""
          }`}
          style={pannable ? { touchAction: "none" } : undefined}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={handleDoubleClick}
        />
      </div>
    </div>
  );
});

function drawECG(
  context: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  data: readonly ECGDataPoint[],
  options: {
    readonly windowMs: number;
    readonly sampleRateHz: number;
    readonly sensitivity: ECGSensitivity;
    readonly autoScale: boolean;
    readonly frozen: boolean;
    readonly showGrid: boolean;
    readonly pannable: boolean;
    readonly viewEnd: number | null;
    readonly isDark: boolean;
  }
) {
  const width = canvas.width;
  const height = canvas.height;
  const dpr = window.devicePixelRatio || 1;
  // Leave enough room for negative auto-scale labels such as "-0.98 mV".
  const left = 72 * dpr;
  const right = 12 * dpr;
  const top = 10 * dpr;
  const bottom = 34 * dpr;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;

  context.fillStyle = options.isDark ? "#050806" : "#FFFFFF";
  context.fillRect(0, 0, width, height);

  if (options.showGrid) {
    drawGrid(context, width, height, left, right, top, bottom, dpr, options.isDark);
  }

  context.strokeStyle = options.isDark
    ? "rgba(110, 231, 183, 0.45)"
    : "rgba(22, 163, 74, 0.45)";
  context.lineWidth = dpr;
  context.beginPath();
  context.moveTo(left, top);
  context.lineTo(left, height - bottom);
  context.lineTo(width - right, height - bottom);
  context.stroke();

  const lastTimestamp = data[data.length - 1]?.timestamp ?? Date.now();
  const firstTimestamp = data[0]?.timestamp ?? lastTimestamp;
  const minEnd = firstTimestamp + options.windowMs;
  const requestedEnd = options.viewEnd ?? lastTimestamp;
  const endTime =
    lastTimestamp <= minEnd
      ? lastTimestamp
      : Math.min(Math.max(requestedEnd, minEnd), lastTimestamp);
  const startTime = endTime - options.windowMs;
  // Trust timestamps as wall-clock only when they look like epoch milliseconds.
  const useAbsoluteTime = (data[0]?.timestamp ?? 0) >= 1e12;
  const shouldAutoScale = options.autoScale || options.sensitivity === "auto";
  const yAxis = shouldAutoScale
    ? getAutoYAxisScale(data, startTime, endTime)
    : getFixedYAxisScale(gainForSensitivity(options.sensitivity));

  drawYAxisLabels(context, yAxis, left, top, plotHeight, dpr, options.isDark);

  if (data.length === 0) {
    drawEmptyState(context, width, height, dpr);
    return;
  }

  drawXAxisLabels(
    context,
    startTime,
    endTime,
    left,
    plotWidth,
    height,
    bottom,
    dpr,
    options.isDark,
    useAbsoluteTime
  );

  context.save();
  context.beginPath();
  context.rect(left, top, plotWidth, plotHeight);
  context.clip();
  context.beginPath();
  context.strokeStyle = options.isDark ? "#22f27a" : "#15803D";
  context.lineWidth = Math.max(1.4 * dpr, 1);
  context.lineJoin = "round";
  context.lineCap = "round";

  let firstVisibleIndex = 0;
  while (
    firstVisibleIndex < data.length &&
    data[firstVisibleIndex].timestamp < startTime
  ) {
    firstVisibleIndex += 1;
  }

  const visibleCount = data.length - firstVisibleIndex;
  const bucketCount = Math.max(1, Math.floor(plotWidth));

  if (visibleCount > bucketCount * 2) {
    // Downsample for display only. Stored samples are untouched.
    const minY = new Float64Array(bucketCount);
    const maxY = new Float64Array(bucketCount);
    minY.fill(Number.POSITIVE_INFINITY);
    maxY.fill(Number.NEGATIVE_INFINITY);

    for (let index = firstVisibleIndex; index < data.length; index += 1) {
      const point = data[index];
      const progress = (point.timestamp - startTime) / options.windowMs;
      const x = left + progress * plotWidth;
      const bucket = Math.min(
        bucketCount - 1,
        Math.max(0, Math.floor(((x - left) / plotWidth) * bucketCount))
      );
      const y = toCanvasY(
        normalizeEcgValue(point.value),
        yAxis,
        top,
        plotHeight
      );

      if (y < minY[bucket]) minY[bucket] = y;
      if (y > maxY[bucket]) maxY[bucket] = y;
    }

    let moved = false;
    for (let bucket = 0; bucket < bucketCount; bucket += 1) {
      if (!Number.isFinite(minY[bucket])) continue;

      const x = left + ((bucket + 0.5) / bucketCount) * plotWidth;
      if (!moved) {
        context.moveTo(x, minY[bucket]);
        moved = true;
      } else {
        context.lineTo(x, minY[bucket]);
      }
      context.lineTo(x, maxY[bucket]);
    }
  } else {
    let moved = false;
    for (let index = firstVisibleIndex; index < data.length; index += 1) {
      const point = data[index];
      const progress = (point.timestamp - startTime) / options.windowMs;
      const x = left + progress * plotWidth;
      const millivolts = normalizeEcgValue(point.value);
      const y = toCanvasY(millivolts, yAxis, top, plotHeight);

      if (!moved) {
        context.moveTo(x, y);
        moved = true;
      } else {
        context.lineTo(x, y);
      }
    }
  }
  context.stroke();

  const cursorProgress = ((endTime % options.windowMs) / options.windowMs);
  const cursorX = left + cursorProgress * plotWidth;
  const gradient = context.createLinearGradient(
  cursorX,
  0,
  cursorX + 44 * dpr,
  0
);

gradient.addColorStop(
  0,
  options.isDark
    ? "rgba(5, 8, 6, 0.92)"
    : "rgba(255, 255, 255, 0.92)"
);

gradient.addColorStop(
  1,
  options.isDark
    ? "rgba(5, 8, 6, 0)"
    : "rgba(255, 255, 255, 0)"
);
  context.fillStyle = gradient;
  context.fillRect(cursorX, top, 44 * dpr, plotHeight);
  context.restore();
}

function drawGrid(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  left: number,
  right: number,
  top: number,
  bottom: number,
  dpr: number,
  isDark: boolean,
) {
  // Tampilan grid ECG: kotak kecil dan besar
  const small = 10 * dpr;
  const large = small * 5;

  const plotRight = width - right;
  const plotBottom = height - bottom;

  // Garis grid kecil
  context.lineWidth = Math.max(0.5 * dpr, 0.5);
  context.strokeStyle = isDark
  ? "rgba(220, 80, 100, 0.14)"
  : "rgba(220, 80, 100, 0.22)";

  for (let x = left; x <= plotRight; x += small) {
    context.beginPath();
    context.moveTo(x, top);
    context.lineTo(x, plotBottom);
    context.stroke();
  }

  for (let y = top; y <= plotBottom; y += small) {
    context.beginPath();
    context.moveTo(left, y);
    context.lineTo(plotRight, y);
    context.stroke();
  }

  // Garis grid besar setiap 5 kotak kecil
  context.lineWidth = Math.max(0.9 * dpr, 0.9);
  context.strokeStyle = isDark
  ? "rgba(220, 80, 100, 0.30)"
  : "rgba(220, 80, 100, 0.40)";

  for (let x = left; x <= plotRight; x += large) {
    context.beginPath();
    context.moveTo(x, top);
    context.lineTo(x, plotBottom);
    context.stroke();
  }

  for (let y = top; y <= plotBottom; y += large) {
    context.beginPath();
    context.moveTo(left, y);
    context.lineTo(plotRight, y);
    context.stroke();
  }
}


function getFixedYAxisScale(gain: number): YAxisScale {
  return {
    minMv: STANDARD_Y_MIN_MV / gain,
    maxMv: STANDARD_Y_MAX_MV / gain,
    ticks: STANDARD_Y_TICKS_MV.map((tick) => tick / gain),
  };
}

function getAutoYAxisScale(
  data: readonly ECGDataPoint[],
  startTime: number,
  endTime: number
): YAxisScale {
  let minMv = Number.POSITIVE_INFINITY;
  let maxMv = Number.NEGATIVE_INFINITY;

  for (let index = data.length - 1; index >= 0; index -= 1) {
    const point = data[index];
    if (point.timestamp < startTime) break;
    if (point.timestamp > endTime) continue;

    const millivolts = normalizeEcgValue(point.value);
    minMv = Math.min(minMv, millivolts);
    maxMv = Math.max(maxMv, millivolts);
  }

  if (!Number.isFinite(minMv) || !Number.isFinite(maxMv)) {
    return getFixedYAxisScale(1);
  }

  const span = maxMv - minMv;
  const padding = span > 0 ? span * 0.1 : Math.max(Math.abs(maxMv) * 0.1, 0.5);
  const paddedMin = minMv - padding;
  const paddedMax = maxMv + padding;

  return {
    minMv: paddedMin,
    maxMv: paddedMax,
    ticks: Array.from(
      { length: 5 },
      (_, index) => paddedMin + ((paddedMax - paddedMin) * index) / 4
    ),
  };
}

function toCanvasY(
  millivolts: number,
  yAxis: YAxisScale,
  top: number,
  plotHeight: number
): number {
  const progress = (yAxis.maxMv - millivolts) / (yAxis.maxMv - yAxis.minMv);
  return top + progress * plotHeight;
}

function drawYAxisLabels(
  context: CanvasRenderingContext2D,
  yAxis: YAxisScale,
  left: number,
  top: number,
  plotHeight: number,
  dpr: number,
  isDark: boolean
) {
  context.fillStyle = isDark ? "#86efac" : "#166534";
  context.font = `${12 * dpr}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  context.textBaseline = "middle";
  context.textAlign = "right";

  for (const tick of yAxis.ticks) {
    const y = toCanvasY(tick, yAxis, top, plotHeight);
    context.fillText(`${formatMillivolts(tick)} mV`, left - 8 * dpr, y);
  }
}

function drawXAxisLabels(
  context: CanvasRenderingContext2D,
  startTime: number,
  endTime: number,
  left: number,
  plotWidth: number,
  height: number,
  bottom: number,
  dpr: number,
  isDark: boolean,
  useAbsoluteTime: boolean
) {
  const tickCount = plotWidth < 480 * dpr ? 3 : 5;
  const baseline = height - bottom + 8 * dpr;
  const axisY = height - bottom;

  context.fillStyle = isDark ? "#86efac" : "#166534";
  context.font = `${11 * dpr}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  context.textBaseline = "top";
  context.strokeStyle = isDark
    ? "rgba(110, 231, 183, 0.45)"
    : "rgba(22, 163, 74, 0.45)";
  context.lineWidth = Math.max(0.5 * dpr, 0.5);

  for (let index = 0; index < tickCount; index += 1) {
    const ratio = index / (tickCount - 1);
    const x = left + ratio * plotWidth;
    const timestamp = startTime + ratio * (endTime - startTime);

    context.beginPath();
    context.moveTo(x, axisY);
    context.lineTo(x, axisY + 4 * dpr);
    context.stroke();

    context.textAlign =
      index === 0 ? "left" : index === tickCount - 1 ? "right" : "center";
    context.fillText(
      formatTimeTick(timestamp, startTime, useAbsoluteTime),
      x,
      baseline
    );
  }
}

function formatTimeTick(
  timestamp: number,
  startTime: number,
  useAbsoluteTime: boolean
): string {
  if (useAbsoluteTime) {
    return new Date(timestamp).toLocaleTimeString("id-ID", {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  }

  return `${((timestamp - startTime) / 1000).toFixed(1)}s`;
}

function formatMillivolts(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

function drawEmptyState(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  dpr: number
) {
  context.fillStyle = "#64748b";
  context.font = `${13 * dpr}px Arial, sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText("Waiting for ECG signal", width / 2, height / 2);
}

export default ECGCanvas;
