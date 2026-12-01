/**
 * SENT v2 — clean PostgreSQL repository for Elysium (99901) Uniswap V4 projection.
 */

import { Database, Transaction, big, addr, hexBytes, toBytes } from "./client.ts";

export type Db = Database | Transaction;

export interface MarketRow {
  readonly poolId: `0x${string}`;
  readonly token: `0x${string}`;
  readonly vault: `0x${string}` | null;
  readonly creator: `0x${string}`;
  readonly quote: `0x${string}`;
  readonly quoteDecimals: number;
  readonly rewardToken: `0x${string}`;
  readonly tokenIs0: boolean;
  readonly name: string;
  readonly symbol: string;
  readonly metadataUri: string;
  readonly creatorFeePips: number;
  readonly protocolFeePips: number;
  readonly earlyBuyFeeStartPips: number;
  readonly earlyBuyFeeWindow: number;
  readonly feeLocked: boolean;
  readonly creatorBps: number;
  readonly buybackBurnBps: number;
  readonly holderBps: number;
  readonly startTick: number;
  readonly graduationTick: number;
  readonly currentTick: number;
  readonly graduated: boolean;
  readonly graduatedAt: number | null;
  readonly volumeQuote: bigint;
  readonly totalBurned: bigint;
  readonly totalDividends: bigint;
  readonly swapCount: number;
  readonly launchedAt: number;
  readonly launchedAtBlock: bigint;
  readonly lastBlock: bigint;
}

export interface SwapRow {
  readonly blockNumber: bigint;
  readonly logIndex: number;
  readonly txHash: `0x${string}`;
  readonly poolId: `0x${string}`;
  readonly sender: `0x${string}`;
  readonly isBuy: boolean;
  readonly quoteAmount: bigint;
  readonly tokenAmount: bigint;
  readonly protocolFee: bigint;
  readonly vaultFee: bigint;
  readonly tickAfter: number;
  readonly priceWad: bigint;
  readonly timestamp: number;
}

export interface VaultEventRow {
  readonly blockNumber: bigint;
  readonly logIndex: number;
  readonly txHash: `0x${string}`;
  readonly poolId: `0x${string}`;
  readonly kind: "FLUSH" | "BUYBACK_BURN" | "DIVIDENDS_STREAMED" | "DIVIDENDS_CLAIMED" | "CREATOR_CLAIMED";
  readonly actor: `0x${string}` | null;
  readonly asset: `0x${string}` | null;
  readonly amountA: bigint;
  readonly amountB: bigint;
  readonly timestamp: number;
}

export interface FlywheelQuoteTotals {
  readonly quote: `0x${string}`;
  readonly buybackQuote: bigint;
  readonly buybackSpentQuote?: bigint;
  readonly pendingBuybackQuote?: bigint;
  readonly marketingQuote: bigint;
  readonly treasuryQuote: bigint;
}

export interface FlywheelSummary {
  readonly totalSentBurned: bigint;
  readonly totalBuybackQuote: bigint;
  readonly totalMarketingQuote: bigint;
  readonly totalTreasuryQuote: bigint;
  readonly burnEvents: number;
  readonly byQuote?: readonly FlywheelQuoteTotals[];
}

// ---------------------------------------------------------------------------
// Cursor & Blocks
// ---------------------------------------------------------------------------

export async function getCursor(
  db: Db,
): Promise<{ lastBlock: bigint; lastHash: `0x${string}` | null } | null> {
  const row = await db.queryOne<{ last_processed_block: string; last_processed_hash: unknown }>(
    "SELECT last_processed_block, last_processed_hash FROM indexer_state WHERE id = 1",
  );
  if (row === null) return null;
  return {
    lastBlock: big(row.last_processed_block, "last_processed_block"),
    lastHash: row.last_processed_hash === null ? null : hexBytes(row.last_processed_hash, "last_hash"),
  };
}

export async function setCursor(db: Db, block: bigint, hash: string): Promise<void> {
  await db.query(
    `INSERT INTO indexer_state (id, last_processed_block, last_processed_hash, updated_at)
     VALUES (1, $1, $2, NOW())
     ON CONFLICT (id) DO UPDATE
     SET last_processed_block = EXCLUDED.last_processed_block,
         last_processed_hash = EXCLUDED.last_processed_hash,
         updated_at = NOW()`,
    [block.toString(), toBytes(hash)],
  );
}

export async function recordBlock(
  db: Db,
  block: { number: bigint; hash: string; parentHash: string; timestamp: number },
): Promise<void> {
  await db.query(
    `INSERT INTO blocks (number, hash, parent_hash, timestamp)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (number) DO UPDATE
     SET hash = EXCLUDED.hash, parent_hash = EXCLUDED.parent_hash, timestamp = EXCLUDED.timestamp`,
    [block.number.toString(), toBytes(block.hash), toBytes(block.parentHash), block.timestamp],
  );
}

export async function rollbackTo(db: Db, safeBlock: bigint): Promise<void> {
  const b = safeBlock.toString();
  await db.query("DELETE FROM swaps WHERE block_number > $1", [b]);
  await db.query("DELETE FROM vault_events WHERE block_number > $1", [b]);
  await db.query("DELETE FROM protocol_flywheel_events WHERE block_number > $1", [b]);
  await db.query("DELETE FROM markets WHERE launched_at_block > $1", [b]);
  await db.query("DELETE FROM blocks WHERE number > $1", [b]);
  // Recompute remaining market aggregates from surviving swaps & vault_events
  await db.query(
    `UPDATE markets m
     SET volume_quote = COALESCE((SELECT SUM(s.quote_amount) FROM swaps s WHERE s.pool_id = m.pool_id), 0),
         swap_count = COALESCE((SELECT COUNT(*)::INT FROM swaps s WHERE s.pool_id = m.pool_id), 0),
         current_tick = COALESCE((SELECT s.tick_after FROM swaps s WHERE s.pool_id = m.pool_id ORDER BY s.block_number DESC, s.log_index DESC LIMIT 1), m.start_tick),
         total_burned = COALESCE((SELECT SUM(v.amount_b) FROM vault_events v WHERE v.pool_id = m.pool_id AND v.kind = 'BUYBACK_BURN'), 0),
         total_dividends = COALESCE((SELECT SUM(v.amount_a) FROM vault_events v WHERE v.pool_id = m.pool_id AND v.kind = 'DIVIDENDS_STREAMED'), 0),
         last_block = LEAST(m.last_block, $1::BIGINT)`,
    [b],
  );
}

// ---------------------------------------------------------------------------
// Markets & Swaps
// ---------------------------------------------------------------------------

export async function insertMarket(db: Db, m: MarketRow): Promise<void> {
  await db.query(
    `INSERT INTO markets (
       pool_id, token, vault, creator, quote, quote_decimals, reward_token, token_is_0,
       name, symbol, metadata_uri, creator_fee_pips, protocol_fee_pips,
       early_buy_fee_start_pips, early_buy_fee_window, fee_locked,
       creator_bps, buyback_burn_bps, holder_bps,
       start_tick, graduation_tick, current_tick, graduated, graduated_at,
       volume_quote, total_burned, total_dividends, swap_count,
       launched_at, launched_at_block, last_block
     ) VALUES (
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,
       $20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31
     ) ON CONFLICT (pool_id) DO NOTHING`,
    [
      toBytes(m.poolId),
      toBytes(m.token),
      m.vault === null ? null : toBytes(m.vault),
      toBytes(m.creator),
      toBytes(m.quote),
      m.quoteDecimals,
      toBytes(m.rewardToken),
      m.tokenIs0,
      m.name,
      m.symbol,
      m.metadataUri,
      m.creatorFeePips,
      m.protocolFeePips,
      m.earlyBuyFeeStartPips,
      m.earlyBuyFeeWindow,
      m.feeLocked,
      m.creatorBps,
      m.buybackBurnBps,
      m.holderBps,
      m.startTick,
      m.graduationTick,
      m.currentTick,
      m.graduated,
      m.graduatedAt,
      m.volumeQuote.toString(),
      m.totalBurned.toString(),
      m.totalDividends.toString(),
      m.swapCount,
      m.launchedAt,
      m.launchedAtBlock.toString(),
      m.lastBlock.toString(),
    ],
  );
}

export async function insertSwap(db: Db, s: SwapRow): Promise<void> {
  const inserted = await db.query<{ block_number: string }>(
    `INSERT INTO swaps (
       block_number, log_index, tx_hash, pool_id, sender, is_buy,
       quote_amount, token_amount, protocol_fee, vault_fee, tick_after, price_wad, timestamp
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     ON CONFLICT (block_number, log_index) DO NOTHING
     RETURNING block_number`,
    [
      s.blockNumber.toString(),
      s.logIndex,
      toBytes(s.txHash),
      toBytes(s.poolId),
      toBytes(s.sender),
      s.isBuy,
      s.quoteAmount.toString(),
      s.tokenAmount.toString(),
      s.protocolFee.toString(),
      s.vaultFee.toString(),
      s.tickAfter,
      s.priceWad.toString(),
      s.timestamp,
    ],
  );

  if (inserted.length === 1) {
    await db.query(
      `UPDATE markets
       SET current_tick = $2,
           volume_quote = volume_quote + $3::NUMERIC,
           swap_count = swap_count + 1,
           last_block = GREATEST(last_block, $4::BIGINT)
       WHERE pool_id = $1`,
      [toBytes(s.poolId), s.tickAfter, s.quoteAmount.toString(), s.blockNumber.toString()],
    );
  }
}

export async function markGraduated(
  db: Db,
  poolId: string,
  tick: number,
  timestamp: number,
  blockNumber: bigint,
): Promise<void> {
  await db.query(
    `UPDATE markets
     SET graduated = TRUE, current_tick = $2, graduated_at = COALESCE(graduated_at, $3), last_block = GREATEST(last_block, $4::BIGINT)
     WHERE pool_id = $1`,
    [toBytes(poolId), tick, timestamp, blockNumber.toString()],
  );
}

export async function updateCreatorFee(
  db: Db,
  poolId: string,
  newFeePips: number,
  locked?: boolean,
): Promise<void> {
  if (locked === true) {
    await db.query("UPDATE markets SET fee_locked = TRUE WHERE pool_id = $1", [toBytes(poolId)]);
  } else {
    await db.query("UPDATE markets SET creator_fee_pips = $2 WHERE pool_id = $1", [toBytes(poolId), newFeePips]);
  }
}

export async function updatePoolCreator(db: Db, poolId: string, newCreator: string): Promise<void> {
  await db.query("UPDATE markets SET creator = $2 WHERE pool_id = $1", [toBytes(poolId), toBytes(newCreator)]);
}

export async function insertVaultEvent(
  db: Db,
  e: {
    blockNumber: bigint;
    logIndex: number;
    txHash: string;
    poolId: string;
    kind: "FLUSH" | "BUYBACK_BURN" | "DIVIDENDS_STREAMED" | "DIVIDENDS_CLAIMED" | "CREATOR_CLAIMED";
    actor?: string | null;
    asset?: string | null;
    amountA: bigint;
    amountB: bigint;
    timestamp: number;
  },
): Promise<void> {
  const inserted = await db.query<{ block_number: string }>(
    `INSERT INTO vault_events (block_number, log_index, tx_hash, pool_id, kind, actor, asset, amount_a, amount_b, timestamp)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     ON CONFLICT (block_number, log_index) DO NOTHING
     RETURNING block_number`,
    [
      e.blockNumber.toString(),
      e.logIndex,
      toBytes(e.txHash),
      toBytes(e.poolId),
      e.kind,
      e.actor ? toBytes(e.actor) : null,
      e.asset ? toBytes(e.asset) : null,
      e.amountA.toString(),
      e.amountB.toString(),
      e.timestamp,
    ],
  );
  if (inserted.length === 1) {
    if (e.kind === "BUYBACK_BURN") {
      await db.query("UPDATE markets SET total_burned = total_burned + $2::NUMERIC WHERE pool_id = $1", [
        toBytes(e.poolId),
        e.amountB.toString(),
      ]);
    } else if (e.kind === "DIVIDENDS_STREAMED") {
      await db.query("UPDATE markets SET total_dividends = total_dividends + $2::NUMERIC WHERE pool_id = $1", [
        toBytes(e.poolId),
        e.amountA.toString(),
      ]);
    }
  }
}

export async function insertFlywheelEvent(
  db: Db,
  e: {
    blockNumber: bigint;
    logIndex: number;
    txHash: string;
    kind: "ALLOCATED" | "SENT_BURNED" | "MARKETING_WITHDRAWN" | "TREASURY_WITHDRAWN";
    quote: string;
    amountA: bigint;
    amountB: bigint;
    amountC: bigint;
    timestamp: number;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO protocol_flywheel_events (block_number, log_index, tx_hash, kind, quote, amount_a, amount_b, amount_c, timestamp)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (block_number, log_index) DO NOTHING`,
    [
      e.blockNumber.toString(),
      e.logIndex,
      toBytes(e.txHash),
      e.kind,
      toBytes(e.quote),
      e.amountA.toString(),
      e.amountB.toString(),
      e.amountC.toString(),
      e.timestamp,
    ],
  );
}

function mapMarket(r: Record<string, unknown>): MarketRow {
  return {
    poolId: hexBytes(r.pool_id, "pool_id"),
    token: addr(r.token, "token"),
    vault: r.vault === null ? null : addr(r.vault, "vault"),
    creator: addr(r.creator, "creator"),
    quote: addr(r.quote, "quote"),
    quoteDecimals: Number(r.quote_decimals),
    rewardToken: addr(r.reward_token, "reward_token"),
    tokenIs0: Boolean(r.token_is_0),
    name: String(r.name),
    symbol: String(r.symbol),
    metadataUri: String(r.metadata_uri ?? ""),
    creatorFeePips: Number(r.creator_fee_pips),
    protocolFeePips: Number(r.protocol_fee_pips),
    earlyBuyFeeStartPips: Number(r.early_buy_fee_start_pips),
    earlyBuyFeeWindow: Number(r.early_buy_fee_window),
    feeLocked: Boolean(r.fee_locked),
    creatorBps: Number(r.creator_bps),
    buybackBurnBps: Number(r.buyback_burn_bps),
    holderBps: Number(r.holder_bps),
    startTick: Number(r.start_tick),
    graduationTick: Number(r.graduation_tick),
    currentTick: Number(r.current_tick),
    graduated: Boolean(r.graduated),
    graduatedAt: r.graduated_at === null ? null : Number(big(r.graduated_at, "graduated_at")),
    volumeQuote: big(r.volume_quote, "volume_quote"),
    totalBurned: big(r.total_burned, "total_burned"),
    totalDividends: big(r.total_dividends, "total_dividends"),
    swapCount: Number(r.swap_count),
    launchedAt: Number(big(r.launched_at, "launched_at")),
    launchedAtBlock: big(r.launched_at_block, "launched_at_block"),
    lastBlock: big(r.last_block, "last_block"),
  };
}

export async function listMarkets(
  db: Db,
  opts: { filter?: "all" | "new" | "graduated" | "stocks_dividend"; sort?: "new" | "volume"; limit?: number } = {},
): Promise<MarketRow[]> {
  const where: string[] = [];
  if (opts.filter === "graduated") where.push("graduated = TRUE");
  if (opts.filter === "stocks_dividend") where.push("holder_bps > 0");
  const clause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const order =
    opts.sort === "volume"
      ? "(volume_quote / POWER(10::NUMERIC, quote_decimals)) DESC, launched_at DESC"
      : "launched_at DESC";
  const limit = Math.max(1, Math.min(Math.trunc(opts.limit ?? 100) || 100, 500));

  const rows = await db.query<Record<string, unknown>>(
    `SELECT * FROM markets ${clause} ORDER BY ${order} LIMIT $1`,
    [limit],
  );
  return rows.map(mapMarket);
}

export async function getMarketByTokenOrPool(db: Db, idOrToken: string): Promise<MarketRow | null> {
  const bytes = toBytes(idOrToken);
  const col = bytes.length === 32 ? "pool_id" : "token";
  const row = await db.queryOne<Record<string, unknown>>(`SELECT * FROM markets WHERE ${col} = $1`, [bytes]);
  return row === null ? null : mapMarket(row);
}

export async function listSwaps(db: Db, poolId: string, limit = 80): Promise<SwapRow[]> {
  const rows = await db.query<Record<string, unknown>>(
    `SELECT * FROM swaps WHERE pool_id = $1 ORDER BY block_number DESC, log_index DESC LIMIT $2`,
    [toBytes(poolId), Math.max(1, Math.min(Math.trunc(limit) || 80, 500))],
  );
  return rows.map((r) => ({
    blockNumber: big(r.block_number, "block_number"),
    logIndex: Number(r.log_index),
    txHash: hexBytes(r.tx_hash, "tx_hash"),
    poolId: hexBytes(r.pool_id, "pool_id"),
    sender: addr(r.sender, "sender"),
    isBuy: Boolean(r.is_buy),
    quoteAmount: big(r.quote_amount, "quote_amount"),
    tokenAmount: big(r.token_amount, "token_amount"),
    protocolFee: big(r.protocol_fee, "protocol_fee"),
    vaultFee: big(r.vault_fee, "vault_fee"),
    tickAfter: Number(r.tick_after),
    priceWad: big(r.price_wad, "price_wad"),
    timestamp: Number(big(r.timestamp, "timestamp")),
  }));
}

export interface DexScreenerSwapRow {
  readonly blockNumber: bigint;
  readonly logIndex: number;
  readonly txHash: `0x${string}`;
  readonly poolId: `0x${string}`;
  readonly token: `0x${string}`;
  readonly quote: `0x${string}`;
  readonly quoteDecimals: number;
  readonly tokenIs0: boolean;
  readonly sender: `0x${string}`;
  readonly isBuy: boolean;
  readonly quoteAmount: bigint;
  readonly tokenAmount: bigint;
  readonly priceWad: bigint;
  readonly timestamp: number;
}

export async function getLatestBlockInfo(
  db: Db,
): Promise<{ readonly blockNumber: bigint; readonly blockTimestamp: number } | null> {
  const row = await db.queryOne<Record<string, unknown>>(
    "SELECT number, timestamp FROM blocks ORDER BY number DESC LIMIT 1",
  );
  if (row !== null) {
    return {
      blockNumber: big(row.number, "number"),
      blockTimestamp: Number(big(row.timestamp, "timestamp")),
    };
  }
  const cursor = await getCursor(db);
  if (cursor === null) return null;
  return {
    blockNumber: cursor.lastBlock,
    blockTimestamp: Math.floor(Date.now() / 1000),
  };
}

export async function listSwapsInBlockRange(
  db: Db,
  fromBlock: bigint,
  toBlock: bigint,
  limit = 1000,
): Promise<DexScreenerSwapRow[]> {
  const rows = await db.query<Record<string, unknown>>(
    `SELECT
       s.block_number, s.log_index, s.tx_hash, s.pool_id, s.sender,
       s.is_buy, s.quote_amount, s.token_amount, s.price_wad, s.timestamp,
       m.token, m.quote, m.quote_decimals, m.token_is_0
     FROM swaps s
     INNER JOIN markets m ON m.pool_id = s.pool_id
     WHERE s.block_number >= $1 AND s.block_number <= $2
     ORDER BY s.block_number ASC, s.log_index ASC
     LIMIT $3`,
    [fromBlock.toString(), toBlock.toString(), Math.max(1, Math.min(Math.trunc(limit) || 1000, 2000))],
  );
  return rows.map((r) => ({
    blockNumber: big(r.block_number, "block_number"),
    logIndex: Number(r.log_index),
    txHash: hexBytes(r.tx_hash, "tx_hash"),
    poolId: hexBytes(r.pool_id, "pool_id"),
    token: addr(r.token, "token"),
    quote: addr(r.quote, "quote"),
    quoteDecimals: Number(r.quote_decimals),
    tokenIs0: Boolean(r.token_is_0),
    sender: addr(r.sender, "sender"),
    isBuy: Boolean(r.is_buy),
    quoteAmount: big(r.quote_amount, "quote_amount"),
    tokenAmount: big(r.token_amount, "token_amount"),
    priceWad: big(r.price_wad, "price_wad"),
    timestamp: Number(big(r.timestamp, "timestamp")),
  }));
}

export async function listVaultEvents(db: Db, poolId: string, limit = 60): Promise<VaultEventRow[]> {
  const rows = await db.query<Record<string, unknown>>(
    `SELECT * FROM vault_events WHERE pool_id = $1 ORDER BY block_number DESC, log_index DESC LIMIT $2`,
    [toBytes(poolId), Math.max(1, Math.min(Math.trunc(limit) || 60, 250))],
  );
  return rows.map((r) => ({
    blockNumber: big(r.block_number, "block_number"),
    logIndex: Number(r.log_index),
    txHash: hexBytes(r.tx_hash, "tx_hash"),
    poolId: hexBytes(r.pool_id, "pool_id"),
    kind: String(r.kind) as VaultEventRow["kind"],
    actor: r.actor === null ? null : addr(r.actor, "actor"),
    asset: r.asset === null ? null : addr(r.asset, "asset"),
    amountA: big(r.amount_a, "amount_a"),
    amountB: big(r.amount_b, "amount_b"),
    timestamp: Number(big(r.timestamp, "timestamp")),
  }));
}

export async function getFlywheelSummary(db: Db, sentTokenAddress?: string | null): Promise<FlywheelSummary> {
  const [row, byQuoteRows, sentVaultRow] = await Promise.all([
    db.queryOne<Record<string, unknown>>(
      `SELECT
         COALESCE(SUM(CASE WHEN kind = 'SENT_BURNED' THEN amount_b ELSE 0 END), 0)::TEXT AS total_sent_burned,
         COALESCE(SUM(CASE WHEN kind = 'ALLOCATED' THEN amount_a ELSE 0 END), 0)::TEXT AS total_buyback_quote,
         COALESCE(SUM(CASE WHEN kind = 'ALLOCATED' THEN amount_b ELSE 0 END), 0)::TEXT AS total_marketing_quote,
         COALESCE(SUM(CASE WHEN kind = 'ALLOCATED' THEN amount_c ELSE 0 END), 0)::TEXT AS total_treasury_quote,
         COUNT(*) FILTER (WHERE kind = 'SENT_BURNED')::TEXT AS burn_events
       FROM protocol_flywheel_events`,
    ),
    db.query<Record<string, unknown>>(
      `SELECT
         quote,
         COALESCE(SUM(CASE WHEN kind = 'ALLOCATED' THEN amount_a ELSE 0 END), 0)::TEXT AS buyback_quote,
         COALESCE(SUM(CASE WHEN kind = 'SENT_BURNED' THEN amount_a ELSE 0 END), 0)::TEXT AS buyback_spent_quote,
         COALESCE(SUM(CASE WHEN kind = 'ALLOCATED' THEN amount_b ELSE 0 END), 0)::TEXT AS marketing_quote,
         COALESCE(SUM(CASE WHEN kind = 'ALLOCATED' THEN amount_c ELSE 0 END), 0)::TEXT AS treasury_quote
       FROM protocol_flywheel_events
       WHERE kind IN ('ALLOCATED', 'SENT_BURNED')
       GROUP BY quote
       ORDER BY quote ASC`,
    ),
    sentTokenAddress
      ? db.queryOne<Record<string, unknown>>(
          `SELECT
             COALESCE(m.total_burned, 0)::TEXT AS vault_sent_burned,
             COALESCE((SELECT COUNT(*) FROM vault_events v WHERE v.pool_id = m.pool_id AND v.kind = 'BUYBACK_BURN'), 0)::TEXT AS vault_burn_events
           FROM markets m
           WHERE m.token = $1`,
          [toBytes(sentTokenAddress)],
        )
      : Promise.resolve(null),
  ]);
  const byQuote: FlywheelQuoteTotals[] = byQuoteRows.map((r) => {
    const buybackQuote = big(r.buyback_quote, "buyback_quote");
    const buybackSpentQuote = big(r.buyback_spent_quote, "buyback_spent_quote");
    return {
      quote: addr(r.quote, "quote"),
      buybackQuote,
      buybackSpentQuote,
      pendingBuybackQuote: buybackQuote > buybackSpentQuote ? buybackQuote - buybackSpentQuote : 0n,
      marketingQuote: big(r.marketing_quote, "marketing_quote"),
      treasuryQuote: big(r.treasury_quote, "treasury_quote"),
    };
  });
  const vaultBurned = sentVaultRow ? big(sentVaultRow.vault_sent_burned, "vault_sent_burned") : 0n;
  const vaultBurnEvents = sentVaultRow ? Number(sentVaultRow.vault_burn_events) : 0;
  if (row === null) {
    return {
      totalSentBurned: vaultBurned,
      totalBuybackQuote: 0n,
      totalMarketingQuote: 0n,
      totalTreasuryQuote: 0n,
      burnEvents: vaultBurnEvents,
      byQuote,
    };
  }
  return {
    totalSentBurned: big(row.total_sent_burned, "total_sent_burned") + vaultBurned,
    totalBuybackQuote: big(row.total_buyback_quote, "total_buyback_quote"),
    totalMarketingQuote: big(row.total_marketing_quote, "total_marketing_quote"),
    totalTreasuryQuote: big(row.total_treasury_quote, "total_treasury_quote"),
    burnEvents: Number(row.burn_events) + vaultBurnEvents,
    byQuote,
  };
}
