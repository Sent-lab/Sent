"use client";

/**
 * SENT v2 — Institutional TradingView Lightweight Charts candlestick terminal.
 *
 * Uses `lightweight-charts` v5 (canvas rendering + ResizeObserver) for razor-sharp
 * desktop & mobile typography, UTC time axis, crosshair OHLCV HUD, volume histogram,
 * Price / MC mode, and live $USD / Quote currency toggle.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import type { JSX } from "react";
import { formatUnits } from "viem";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineStyle,
  createChart,
  type CandlestickData,
  type HistogramData,
  type IChartApi,
  type ISeriesApi,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { TIMEFRAMES, inMode, type Candle, type PriceMode } from "../lib/chart-scale.ts";
import styles from "./Chart.module.css";

export type { Candle };
export { TIMEFRAMES };

export interface ChartProps {
  readonly candles: readonly Candle[];
  readonly quoteDecimals: number;
  readonly quoteSymbol: string;
  readonly quoteUsd?: number | null;
  readonly intervalSeconds: number;
  readonly onIntervalChange: (seconds: number) => void;
  readonly graduatedAtBucket?: number;
  readonly venue: "Curve" | "Pool";
  readonly loading?: boolean;
}

type CurrencyUnit = "USD" | "QUOTE";

function wadToFloat(raw: string): number {
  try {
    const n = Number(formatUnits(BigInt(raw), 18));
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function formatChartNumber(value: number, prefix = ""): string {
  if (!Number.isFinite(value) || value < 0) return "";
  if (value === 0) return `${prefix}0`;
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${prefix}${(value / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${prefix}${(value / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${prefix}${(value / 1_000).toFixed(2)}K`;
  if (abs >= 100) return `${prefix}${value.toFixed(2)}`;
  if (abs >= 1) return `${prefix}${value.toFixed(4)}`;
  if (abs >= 0.001) return `${prefix}${value.toFixed(6)}`;
  if (abs >= 0.000001) return `${prefix}${value.toFixed(8).replace(/0+$/, "")}`;
  return `${prefix}${value.toExponential(2)}`;
}

function formatVolumeCompact(raw: string, decimals: number): string {
  try {
    const num = Number(formatUnits(BigInt(raw), decimals));
    if (!Number.isFinite(num) || num <= 0) return "0";
    if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
    if (num >= 1_000) return `${(num / 1_000).toFixed(2)}K`;
    if (num >= 1) return num.toFixed(2);
    if (num >= 0.0001) return num.toFixed(4);
    return "<0.0001";
  } catch {
    return "0";
  }
}

function formatUtcBucket(bucketSec: number, intervalSeconds: number): string {
  const date = new Date(bucketSec * 1000);
  if (intervalSeconds >= 86_400) {
    return date.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  }
  return `${date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  })} ${date.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  })} UTC`;
}

export function Chart({
  candles,
  quoteDecimals,
  quoteSymbol,
  quoteUsd = null,
  intervalSeconds,
  onIntervalChange,
  venue,
  loading = false,
}: ChartProps): JSX.Element {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const lastIntervalRef = useRef<number>(intervalSeconds);
  const hadBarsRef = useRef<boolean>(false);

  const [mode, setMode] = useState<PriceMode>("PRICE");
  const [unit, setUnit] = useState<CurrencyUnit>(quoteUsd !== null && quoteUsd > 0 ? "USD" : "QUOTE");
  const [showVolume, setShowVolume] = useState(true);
  const [hoveredTime, setHoveredTime] = useState<number | null>(null);

  const effectiveUnit: CurrencyUnit = unit === "USD" && quoteUsd !== null && quoteUsd > 0 ? "USD" : "QUOTE";
  const multiplier = effectiveUnit === "USD" && quoteUsd !== null ? quoteUsd : 1;
  const valuePrefix = effectiveUnit === "USD" ? "$" : "";

  const candleByTime = useMemo(() => {
    const map = new Map<number, Candle>();
    for (const c of candles) map.set(c.t, c);
    return map;
  }, [candles]);

  const seriesData = useMemo(() => {
    const ohlc: CandlestickData<Time>[] = [];
    const vol: HistogramData<Time>[] = [];
    const seen = new Set<number>();

    const ordered = [...candles].sort((a, b) => a.t - b.t);
    for (const c of ordered) {
      if (seen.has(c.t)) continue;
      seen.add(c.t);

      const o = wadToFloat(inMode(BigInt(c.o), mode).toString()) * multiplier;
      const h = wadToFloat(inMode(BigInt(c.h), mode).toString()) * multiplier;
      const l = wadToFloat(inMode(BigInt(c.l), mode).toString()) * multiplier;
      const close = wadToFloat(inMode(BigInt(c.c), mode).toString()) * multiplier;
      if (o <= 0 || h <= 0 || l <= 0 || close <= 0) continue;

      const t = c.t as UTCTimestamp;
      ohlc.push({ time: t, open: o, high: h, low: l, close });

      const vNum = Number(formatUnits(BigInt(c.v), quoteDecimals));
      vol.push({
        time: t,
        value: Number.isFinite(vNum) ? vNum : 0,
        color: close >= o ? "rgba(52, 211, 153, 0.30)" : "rgba(251, 113, 133, 0.30)",
      });
    }
    return { ohlc, vol };
  }, [candles, mode, multiplier, quoteDecimals]);

  // Mount Lightweight Charts instance once and resize via ResizeObserver
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      width: el.clientWidth || 640,
      height: 360,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#8b96a6",
        fontFamily: "var(--font-mono), ui-monospace, monospace",
        fontSize: 11,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: "rgba(255, 255, 255, 0.045)", style: LineStyle.Solid },
        horzLines: { color: "rgba(255, 255, 255, 0.055)", style: LineStyle.Solid },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: "rgba(198, 246, 0, 0.45)",
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: "#141920",
        },
        horzLine: {
          color: "rgba(198, 246, 0, 0.45)",
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: "#141920",
        },
      },
      rightPriceScale: {
        borderColor: "rgba(255, 255, 255, 0.08)",
        scaleMargins: { top: 0.14, bottom: 0.22 },
      },
      timeScale: {
        borderColor: "rgba(255, 255, 255, 0.08)",
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 6,
        barSpacing: 12,
        minBarSpacing: 4,
      },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { axisPressedMouseMove: true, mouseWheel: true, pinch: true },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: "#34d399",
      downColor: "#fb7185",
      borderUpColor: "#34d399",
      borderDownColor: "#fb7185",
      wickUpColor: "#34d399",
      wickDownColor: "#fb7185",
      autoscaleInfoProvider: (original: () => { priceRange: { minValue: number; maxValue: number } } | null) => {
        const res = original();
        if (!res || !res.priceRange) return res;
        const { minValue, maxValue } = res.priceRange;
        // Pad flat single-bar launch candles so right-axis never collapses to duplicate labels
        if (minValue === maxValue && minValue > 0) {
          const pad = minValue * 0.05;
          return { priceRange: { minValue: Math.max(0, minValue - pad), maxValue: maxValue + pad } };
        }
        return res;
      },
      priceFormat: {
        type: "custom",
        minMove: 1e-12,
        formatter: (price: number) => formatChartNumber(price),
      },
    });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "volume",
    });
    chart.priceScale("volume").applyOptions({
      scaleMargins: { top: 0.78, bottom: 0 },
    });

    chart.subscribeCrosshairMove((param) => {
      if (typeof param.time === "number") {
        setHoveredTime(param.time);
      } else {
        setHoveredTime(null);
      }
    });

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volumeSeriesRef.current = volumeSeries;

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.floor(entry.contentRect.width);
      if (w > 0) chart.applyOptions({ width: w });
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
    };
  }, []);

  // Update axis formatter and magnitude-calibrated minMove when scale/unit/data changes
  useEffect(() => {
    const candleSeries = candleSeriesRef.current;
    const chart = chartRef.current;
    if (!candleSeries || !chart) return;
    const sample = seriesData.ohlc[seriesData.ohlc.length - 1]?.close ?? 0;
    const dynamicMinMove =
      sample > 0 && Number.isFinite(sample)
        ? Math.min(0.01, Math.max(1e-12, 10 ** Math.floor(Math.log10(sample) - 4)))
        : 1e-12;
    candleSeries.applyOptions({
      priceFormat: {
        type: "custom",
        minMove: dynamicMinMove,
        formatter: (price: number) => formatChartNumber(price, valuePrefix),
      },
    });
    chart.applyOptions({
      localization: {
        priceFormatter: (price: number) => formatChartNumber(price, valuePrefix),
      },
    });
  }, [valuePrefix, seriesData.ohlc]);

  // Reset hover crosshair on timeframe switch so HUD never goes blank
  useEffect(() => {
    setHoveredTime(null);
  }, [intervalSeconds]);

  // Push OHLCV series data cleanly; only refit viewport on timeframe switch or 0 -> >0 bars
  useEffect(() => {
    const candleSeries = candleSeriesRef.current;
    const volumeSeries = volumeSeriesRef.current;
    const chart = chartRef.current;
    if (!candleSeries || !volumeSeries || !chart) return;

    candleSeries.setData(seriesData.ohlc);
    volumeSeries.setData(showVolume ? seriesData.vol : []);
    const hasBars = seriesData.ohlc.length > 0;
    const intervalChanged = lastIntervalRef.current !== intervalSeconds;
    if (hasBars && (!hadBarsRef.current || intervalChanged)) {
      chart.timeScale().fitContent();
    }
    hadBarsRef.current = hasBars;
    lastIntervalRef.current = intervalSeconds;
  }, [seriesData, showVolume, intervalSeconds]);

  const latestValidCandle = useMemo(() => {
    const lastOhlc = seriesData.ohlc[seriesData.ohlc.length - 1];
    if (lastOhlc && typeof lastOhlc.time === "number") {
      return candleByTime.get(lastOhlc.time) ?? null;
    }
    return candles.length > 0 ? candles[candles.length - 1] ?? null : null;
  }, [seriesData.ohlc, candleByTime, candles]);

  const activeCandle =
    hoveredTime !== null
      ? candleByTime.get(hoveredTime) ?? latestValidCandle
      : latestValidCandle;

  const activeDisplay = useMemo(() => {
    if (!activeCandle) return null;
    const o = wadToFloat(inMode(BigInt(activeCandle.o), mode).toString()) * multiplier;
    const h = wadToFloat(inMode(BigInt(activeCandle.h), mode).toString()) * multiplier;
    const l = wadToFloat(inMode(BigInt(activeCandle.l), mode).toString()) * multiplier;
    const c = wadToFloat(inMode(BigInt(activeCandle.c), mode).toString()) * multiplier;
    const rising = c >= o;
    return {
      time: formatUtcBucket(activeCandle.t, intervalSeconds),
      o: formatChartNumber(o, valuePrefix),
      h: formatChartNumber(h, valuePrefix),
      l: formatChartNumber(l, valuePrefix),
      c: formatChartNumber(c, valuePrefix),
      v: `${formatVolumeCompact(activeCandle.v, quoteDecimals)} ${quoteSymbol}`,
      n: activeCandle.n,
      rising,
    };
  }, [activeCandle, mode, multiplier, valuePrefix, intervalSeconds, quoteDecimals, quoteSymbol]);

  return (
    <div className={styles.root}>
      <header className={styles.controls}>
        <div className={styles.timeframes} role="group" aria-label="Timeframe">
          {TIMEFRAMES.map((frame) => (
            <button
              key={frame.seconds}
              type="button"
              className={frame.seconds === intervalSeconds ? styles.frameActive : styles.frame}
              aria-pressed={frame.seconds === intervalSeconds}
              onClick={() => onIntervalChange(frame.seconds)}
            >
              {frame.label}
            </button>
          ))}
        </div>

        <div className={styles.tools}>
          <button
            type="button"
            className={styles.tool}
            aria-pressed={mode === "MCAP"}
            onClick={() => setMode((current) => (current === "PRICE" ? "MCAP" : "PRICE"))}
            title="Switch between Price and Market Cap"
          >
            {mode === "PRICE" ? "Price" : "MC"}
          </button>

          {quoteUsd !== null && quoteUsd > 0 && (
            <button
              type="button"
              className={styles.tool}
              aria-pressed={effectiveUnit === "USD"}
              onClick={() => setUnit((u) => (u === "USD" ? "QUOTE" : "USD"))}
              title="Toggle USD vs native quote denomination"
            >
              {effectiveUnit === "USD" ? "USD" : quoteSymbol}
            </button>
          )}

          <button
            type="button"
            className={styles.tool}
            aria-pressed={showVolume}
            onClick={() => setShowVolume((current) => !current)}
            title="Show or hide volume bars"
          >
            Vol
          </button>

          <button
            type="button"
            className={styles.tool}
            onClick={() => chartRef.current?.timeScale().fitContent()}
            title="Fit visible bars"
          >
            Fit
          </button>

          <span className={styles.venue}>{venue}</span>
        </div>
      </header>

      <div className={styles.plot}>
        <div
          ref={containerRef}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            opacity: seriesData.ohlc.length === 0 ? 0 : 1,
          }}
          aria-label={`${mode === "PRICE" ? "Price" : "Market cap"} candlestick chart (${effectiveUnit === "USD" ? "USD" : quoteSymbol})`}
        />

        {seriesData.ohlc.length === 0 && (
          <p className={styles.empty}>
            {loading
              ? "Loading candles…"
              : "No trades in this window yet. The first swap prints the first bar."}
          </p>
        )}

        {activeDisplay && (
          <div className={styles.hudBar} role="status" aria-live="off">
            <span className={styles.hudTime}>{activeDisplay.time}</span>
            <span className={styles.hudPair}>
              <span className={styles.hudKey}>{mode === "PRICE" ? "O" : "MC O"}</span>
              <span className="num">{activeDisplay.o}</span>
            </span>
            <span className={styles.hudPair}>
              <span className={styles.hudKey}>H</span>
              <span className="num">{activeDisplay.h}</span>
            </span>
            <span className={styles.hudPair}>
              <span className={styles.hudKey}>L</span>
              <span className="num">{activeDisplay.l}</span>
            </span>
            <span className={styles.hudPair}>
              <span className={styles.hudKey}>C</span>
              <span
                className="num"
                style={{ color: activeDisplay.rising ? "var(--up)" : "var(--down)", fontWeight: 700 }}
              >
                {activeDisplay.c}
              </span>
            </span>
            <span className={styles.hudPair}>
              <span className={styles.hudKey}>Vol</span>
              <span className="num">{activeDisplay.v}</span>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
