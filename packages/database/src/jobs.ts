/**
 * SENT — job queue and worker queries (§431).
 *
 * Split from `repository.ts` because these serve a different consumer. That file
 * is the projection's own read/write surface, used by the indexer and the API;
 * this one exists for background work that runs on its own schedule and answers
 * to nobody's request.
 *
 * Same rules apply: visible SQL, no ORM, and every quantity crosses the boundary
 * as a string rather than a JS number (§424).
 */

import { big, addr, toBytes } from "./client.ts";
import type { Db } from "./repository.ts";

// ---------------------------------------------------------------------------
// Queue
// ---------------------------------------------------------------------------

export type JobStatus = "PENDING" | "RUNNING" | "DONE" | "DEAD";

export interface JobRecord {
  readonly id: string;
  readonly kind: string;
  readonly payload: Record<string, unknown>;
  readonly attempts: number;
  readonly maxAttempts: number;
  readonly updatedAt?: number;
}

/**
 * Enqueue, keyed on the job's deterministic id.
 *
 * The conflict clause carries the whole idempotency story, and `DO NOTHING`
 * would be wrong. Deterministic ids mean a bucket that was already computed has
 * a row sitting at DONE — so a later trade landing in that same bucket would be
 * deduplicated against completed work and the candle would silently stay stale.
 *
 * So a DONE job is RE-ARMED: back to PENDING with its attempt count reset,
 * because this is new work that happens to have the same name. PENDING and
 * RUNNING rows are left alone, since the work is already scheduled or underway.
 *
 * DEAD rows are also left alone. Reviving one would quietly retry something that
 * already failed its way out of the queue, and the dead letter exists precisely
 * so that failure stays visible until someone looks at it.
 *
 * Returns whether the job is now scheduled as a result of this call.
 */
export async function enqueueJob(
  db: Db,
  job: {
    id: string;
    kind: string;
    payload: Record<string, unknown>;
    maxAttempts: number;
    runAfter: number;
  },
  now: number,
): Promise<boolean> {
  const rows = await db.query<{ id: string }>(
    `INSERT INTO jobs (id, kind, payload, status, attempts, max_attempts, run_after, created_at, updated_at)
     VALUES ($1,$2,$3,'PENDING',0,$4,$5,$6,$6)
     ON CONFLICT (id) DO UPDATE SET
       status = CASE WHEN jobs.status = 'DONE' THEN 'PENDING' ELSE jobs.status END,
       attempts = CASE WHEN jobs.status = 'DONE' THEN 0 ELSE jobs.attempts END,
       payload = EXCLUDED.payload,
       run_after = LEAST(jobs.run_after, EXCLUDED.run_after),
       updated_at = CASE
         WHEN jobs.status = 'RUNNING' THEN GREATEST(jobs.updated_at + 1, EXCLUDED.updated_at)
         ELSE EXCLUDED.updated_at
       END
     WHERE jobs.status IN ('DONE', 'RUNNING')
     RETURNING id`,
    [job.id, job.kind, JSON.stringify(job.payload), job.maxAttempts, job.runAfter, now],
  );
  return rows.length === 1;
}

/**
 * Claim one job for execution.
 *
 * `FOR UPDATE SKIP LOCKED` is load-bearing. Without it two workers reading the
 * same pending row would both run it; skipping locked rows lets the second
 * worker take the next job instead of blocking behind the first.
 */
export async function claimJob(db: Db, now: number): Promise<JobRecord | null> {
  const row = await db.queryOne<Record<string, unknown>>(
    `UPDATE jobs SET status = 'RUNNING', attempts = attempts + 1, updated_at = $1
     WHERE id = (
       SELECT id FROM jobs
       WHERE status = 'PENDING' AND run_after <= $1 AND attempts < max_attempts
       ORDER BY run_after, id
       FOR UPDATE SKIP LOCKED
       LIMIT 1
     )
     RETURNING id, kind, payload, attempts, max_attempts, updated_at`,
    [now],
  );
  if (row === null) return null;

  return {
    id: String(row.id),
    kind: String(row.kind),
    payload: (row.payload ?? {}) as Record<string, unknown>,
    attempts: Number(row.attempts),
    maxAttempts: Number(row.max_attempts),
    updatedAt: Number(big(row.updated_at, "updated_at")),
  };
}

export async function completeJob(
  db: Db,
  id: string,
  now: number,
  claimedUpdatedAt?: number,
): Promise<void> {
  if (claimedUpdatedAt !== undefined) {
    // If new work arrived while RUNNING, enqueueJob bumped updated_at above claimedUpdatedAt:
    // re-arm to PENDING so the bucket recomputes with the newly ingested trades.
    await db.query(
      `UPDATE jobs
       SET status = CASE WHEN updated_at > $3 THEN 'PENDING' ELSE 'DONE' END,
           attempts = CASE WHEN updated_at > $3 THEN 0 ELSE attempts END,
           last_error = NULL,
           updated_at = GREATEST(updated_at, $2)
       WHERE id = $1`,
      [id, now, claimedUpdatedAt],
    );
    return;
  }
  await db.query(
    "UPDATE jobs SET status = 'DONE', last_error = NULL, updated_at = $2 WHERE id = $1",
    [id, now],
  );
}

/**
 * Record a failure — back to PENDING with backoff, or DEAD once out of attempts.
 *
 * The error is stored either way. A job that retried three times and then
 * succeeded still leaves behind the reason it needed to.
 */
export async function failJob(
  db: Db,
  id: string,
  error: string,
  retryAt: number | null,
  now: number,
): Promise<JobStatus> {
  const status: JobStatus = retryAt === null ? "DEAD" : "PENDING";

  await db.query(
    `UPDATE jobs SET status = $2, last_error = $3,
       run_after = COALESCE($4, run_after), updated_at = $5
     WHERE id = $1`,
    [id, status, error.slice(0, 2000), retryAt, now],
  );

  return status;
}

/** Dead letters, newest first — the queue's error visibility surface (§431). */
export async function listDeadJobs(
  db: Db,
  limit: number,
): Promise<{ id: string; kind: string; attempts: number; lastError: string | null }[]> {
  const rows = await db.query<Record<string, unknown>>(
    `SELECT id, kind, attempts, last_error FROM jobs
     WHERE status = 'DEAD' ORDER BY updated_at DESC LIMIT $1`,
    [Math.max(1, Math.min(Math.trunc(limit) || 1, 500))],
  );

  return rows.map((r) => ({
    id: String(r.id),
    kind: String(r.kind),
    attempts: Number(r.attempts),
    lastError: r.last_error === null ? null : String(r.last_error),
  }));
}

export async function countJobsByStatus(db: Db): Promise<Record<JobStatus, number>> {
  const rows = await db.query<{ status: string; count: string }>(
    "SELECT status, COUNT(*)::TEXT AS count FROM jobs GROUP BY status",
  );

  const counts: Record<JobStatus, number> = { PENDING: 0, RUNNING: 0, DONE: 0, DEAD: 0 };
  for (const row of rows) counts[row.status as JobStatus] = Number(row.count);
  return counts;
}

// ---------------------------------------------------------------------------
// Candles
// ---------------------------------------------------------------------------

export interface TradePoint {
  readonly timestamp: number;
  readonly priceAfter: bigint;
  readonly notional: bigint;
}

export async function listTradesInRange(
  db: Db,
  poolId: string,
  fromTimestamp: number,
  toTimestamp: number,
): Promise<TradePoint[]> {
  const rows = await db.query<Record<string, unknown>>(
    `SELECT timestamp, price_wad, quote_amount FROM swaps
     WHERE pool_id = $1 AND timestamp >= $2 AND timestamp < $3
     ORDER BY block_number, log_index`,
    [toBytes(poolId), fromTimestamp, toTimestamp],
  );

  return rows.map((r) => ({
    timestamp: Number(big(r.timestamp, "timestamp")),
    priceAfter: big(r.price_wad, "price_wad"),
    notional: big(r.quote_amount, "quote_amount"),
  }));
}

export async function priceBefore(
  db: Db,
  poolId: string,
  timestamp: number,
): Promise<bigint | null> {
  const row = await db.queryOne<Record<string, unknown>>(
    `SELECT price_wad FROM swaps
     WHERE pool_id = $1 AND timestamp < $2
     ORDER BY block_number DESC, log_index DESC LIMIT 1`,
    [toBytes(poolId), timestamp],
  );
  return row === null ? null : big(row.price_wad, "price_wad");
}

export async function upsertCandles(
  db: Db,
  poolId: string,
  candles: readonly {
    intervalSeconds: number;
    bucket: number;
    open: bigint;
    high: bigint;
    low: bigint;
    close: bigint;
    volume: bigint;
    tradeCount: number;
  }[],
): Promise<void> {
  for (const c of candles) {
    await db.query(
      `INSERT INTO candles (pool_id, interval_s, bucket, open, high, low, close, volume, trade_count)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (pool_id, interval_s, bucket) DO UPDATE SET
         open = EXCLUDED.open, high = EXCLUDED.high, low = EXCLUDED.low,
         close = EXCLUDED.close, volume = EXCLUDED.volume,
         trade_count = EXCLUDED.trade_count`,
      [
        toBytes(poolId),
        c.intervalSeconds,
        c.bucket,
        c.open.toString(),
        c.high.toString(),
        c.low.toString(),
        c.close.toString(),
        c.volume.toString(),
        c.tradeCount,
      ],
    );
  }
}

export interface CandleRow {
  readonly bucket: number;
  readonly open: bigint;
  readonly high: bigint;
  readonly low: bigint;
  readonly close: bigint;
  readonly volume: bigint;
  readonly tradeCount: number;
}

export async function listCandles(
  db: Db,
  poolId: string,
  intervalSeconds: number,
  limit: number,
): Promise<CandleRow[]> {
  const rows = await db.query<Record<string, unknown>>(
    `SELECT bucket, open, high, low, close, volume, trade_count
     FROM candles
     WHERE pool_id = $1 AND interval_s = $2
     ORDER BY bucket DESC
     LIMIT $3`,
    [toBytes(poolId), intervalSeconds, Math.max(1, Math.min(Math.trunc(limit) || 1, 1000))],
  );

  return rows
    .map((r) => ({
      bucket: Number(big(r.bucket, "bucket")),
      open: big(r.open, "open"),
      high: big(r.high, "high"),
      low: big(r.low, "low"),
      close: big(r.close, "close"),
      volume: big(r.volume, "volume"),
      tradeCount: Number(r.trade_count),
    }))
    .reverse();
}

export async function findBlockGaps(
  db: Db,
  fromBlock: bigint,
  toBlock: bigint,
  limit: number,
): Promise<bigint[]> {
  const rows = await db.query<{ missing: string }>(
    `SELECT n::TEXT AS missing
     FROM generate_series($1::BIGINT, $2::BIGINT) AS n
     WHERE NOT EXISTS (SELECT 1 FROM blocks b WHERE b.number = n)
     ORDER BY n LIMIT $3`,
    [fromBlock.toString(), toBlock.toString(), Math.max(1, Math.trunc(limit) || 1)],
  );
  return rows.map((r) => big(r.missing, "missing_block"));
}

export async function listAllMarkets(
  db: Db,
): Promise<{ poolId: `0x${string}`; vault: `0x${string}` | null; quote: `0x${string}`; launchedAt: number }[]> {
  const rows = await db.query<Record<string, unknown>>(
    "SELECT pool_id, vault, quote, launched_at FROM markets ORDER BY launched_at DESC",
  );
  return rows.map((r) => ({
    poolId: `0x${Buffer.from(r.pool_id as Uint8Array).toString("hex")}` as `0x${string}`,
    vault: r.vault === null ? null : addr(r.vault, "vault"),
    quote: addr(r.quote, "quote"),
    launchedAt: Number(big(r.launched_at, "launched_at")),
  }));
}
