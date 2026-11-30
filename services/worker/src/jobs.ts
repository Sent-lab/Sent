/**
 * SENT v2 — worker job handlers (candles & block-gap audit on Elysium 99901).
 */

import {
  Database,
  listTradesInRange,
  priceBefore,
  upsertCandles,
  findBlockGaps,
  getCursor,
} from "@sent/database";

import { aggregate, bucketWindow } from "./candles.ts";
import { JOB_KINDS } from "./schedule.ts";
import { logLine, type JobHandler } from "./runner.ts";

function requireString(payload: Record<string, unknown>, key: string): string {
  const value = payload[key];
  if (typeof value !== "string") throw new TypeError(`job payload: "${key}" must be string`);
  return value;
}

function requireNumber(payload: Record<string, unknown>, key: string): number {
  const value = payload[key];
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new TypeError(`job payload: "${key}" must be integer`);
  }
  return value;
}

export function candleHandler(db: Database): JobHandler {
  return async (payload) => {
    const poolId = requireString(payload, "market");
    const interval = requireNumber(payload, "intervalSeconds");
    const bucket = requireNumber(payload, "bucket");
    const { from, to } = bucketWindow(bucket, interval);

    const [trades, carry] = await Promise.all([
      listTradesInRange(db, poolId, from, to),
      priceBefore(db, poolId, from),
    ]);
    if (trades.length === 0) return;

    const candles = aggregate(trades, interval, carry);
    await upsertCandles(db, poolId, candles);
  };
}

export function gapCheckHandler(db: Database): JobHandler {
  return async () => {
    const cursor = await getCursor(db);
    if (cursor === null || cursor.lastBlock < 10n) return;
    const from = cursor.lastBlock > 10_000n ? cursor.lastBlock - 10_000n : 1n;
    const gaps = await findBlockGaps(db, from, cursor.lastBlock, 20);
    if (gaps.length > 0 && gaps[0] !== undefined) {
      console.warn(logLine({ level: "warn", event: "block_gaps_detected", count: gaps.length, first: gaps[0].toString() }));
    }
  };
}

export function registerHandlers(db: Database): Map<string, JobHandler> {
  // Holder balances are queried live on-chain via Multicall3; acknowledge reconciliation jobs cleanly.
  const noopAck: JobHandler = async () => {};
  return new Map<string, JobHandler>([
    [JOB_KINDS.CANDLES, candleHandler(db)],
    [JOB_KINDS.HEALTH_RECONCILIATION, gapCheckHandler(db)],
    [JOB_KINDS.HOLDER_RECONCILIATION, noopAck],
    [JOB_KINDS.ANALYTICS_ROLLUP, noopAck],
  ]);
}
