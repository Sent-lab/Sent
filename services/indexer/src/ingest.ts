/**
 * SENT v2 — Kinetiq Elysium (99901 / 99801) block & event ingestion.
 *
 * Calibrated for Elysium's ~108 ms Arbitrum Nitro blocks (~800k blocks/day):
 * batches 2,000 blocks per getLogs query with adaptive chunk halving on RPC
 * rate limits (-32017) or 10k-log caps, atomic cursor advance per range, and
 * transactional pg_notify fan-out to realtime WebSocket clients.
 */

import { createPublicClient, decodeEventLog, http, type Log, type PublicClient } from "viem";
import { findCuratedAsset, NATIVE_HYPE_ADDRESS } from "@sent/config";
import { protocolFeeVaultAbi, sentFactoryAbi, sentHookAbi, sentVaultAbi } from "@sent/contracts";
import {
  Database,
  enqueueJob,
  getCursor,
  insertFlywheelEvent,
  insertMarket,
  insertSwap,
  insertVaultEvent,
  markGraduated,
  publish,
  recordBlock,
  rollbackTo,
  setCursor,
  updateCreatorFee,
} from "@sent/database";
import { tickToPriceQuotePerToken } from "@sent/economics";
import { scheduleForRange } from "@sent/worker";
import { createLogger, type Logger } from "@sent/observability/logger";
import { ChainTracker, type BlockRef } from "./reorg.ts";

export interface IndexerConfig {
  readonly rpcUrl: string;
  readonly chainId: number;
  readonly factory: `0x${string}`;
  readonly hook: `0x${string}`;
  readonly protocolFeeVault: `0x${string}`;
  readonly startBlock: bigint;
  readonly batchSize: bigint;
  readonly confirmations: number;
  readonly pollIntervalMs: number;
  readonly reorgDepth: number;
}

export const DEFAULT_CONFIG: Omit<
  IndexerConfig,
  "rpcUrl" | "chainId" | "factory" | "hook" | "protocolFeeVault" | "startBlock"
> = {
  batchSize: 2_000n,
  confirmations: 4,
  pollIntervalMs: 2_000,
  reorgDepth: 128,
};

function priceToWad(price: number): bigint {
  if (!Number.isFinite(price) || price <= 0) return 0n;
  return BigInt(Math.round(price * 1e18));
}

/**
 * Orders a log batch so SentFactory logs (`TokenLaunched`) always process before
 * SentHook / Vault logs within the same batch. In atomic launch + Dev Buy txs,
 * `SentHook.HookSwap` emits at a lower logIndex than `SentFactory.TokenLaunched`;
 * processing factory logs first satisfies `swaps_pool_id_fkey` and populates `marketMeta`.
 */
export function orderLogsForIngestion<T extends { readonly address: string }>(
  logs: readonly T[],
  factoryAddress: string,
): T[] {
  const factoryLower = factoryAddress.toLowerCase();
  const factoryLogs: T[] = [];
  const otherLogs: T[] = [];
  for (const log of logs) {
    if (log.address.toLowerCase() === factoryLower) {
      factoryLogs.push(log);
    } else {
      otherLogs.push(log);
    }
  }
  return [...factoryLogs, ...otherLogs];
}

export class Indexer {
  private readonly db: Database;
  private readonly config: IndexerConfig;
  private readonly client: PublicClient;
  private readonly tracker: ChainTracker;
  private readonly log: Logger;
  private readonly vaults = new Set<string>();
  private readonly marketMeta = new Map<string, { quoteDecimals: number; tokenIs0: boolean }>();
  private currentBatchSize: bigint;
  private running = false;
  private _headBlock = 0n;
  private _indexedBlock = 0n;
  private _connected = false;
  private _newestBlockTimestamp: number | null = null;

  get headBlock(): bigint { return this._headBlock; }
  get indexedBlock(): bigint { return this._indexedBlock; }
  get connected(): boolean { return this._connected; }
  get newestBlockTimestamp(): number | null { return this._newestBlockTimestamp; }

  constructor(db: Database, config: IndexerConfig) {
    this.db = db;
    this.config = config;
    this.currentBatchSize = config.batchSize;
    this.client = createPublicClient({ transport: http(config.rpcUrl) });
    this.tracker = new ChainTracker(config.reorgDepth);
    this.log = createLogger({ service: "indexer" }).child({ chainId: config.chainId });
  }

  async start(): Promise<void> {
    this.running = true;
    await this.hydrateKnownVaults();

    while (this.running) {
      let hasMore = false;
      try {
        hasMore = await this.tick();
        this._connected = true;
      } catch (err) {
        this._connected = false;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes("-32017") || msg.toLowerCase().includes("limit")) {
          this.currentBatchSize = this.currentBatchSize > 100n ? this.currentBatchSize / 2n : 50n;
        }
        this.log.error("indexer_tick_error", { error: msg, batchSize: this.currentBatchSize.toString() });
      }
      if (this.running) {
        await new Promise((r) => setTimeout(r, hasMore ? 250 : this.config.pollIntervalMs));
      }
    }
  }

  stop(): void {
    this.running = false;
  }

  private async hydrateKnownVaults(): Promise<void> {
    const rows = await this.db.query<{ pool_id: Uint8Array; vault: Uint8Array | null; quote_decimals: number; token_is_0: boolean }>(
      "SELECT pool_id, vault, quote_decimals, token_is_0 FROM markets",
    );
    for (const r of rows) {
      const pid = `0x${Buffer.from(r.pool_id).toString("hex")}`.toLowerCase();
      this.marketMeta.set(pid, { quoteDecimals: Number(r.quote_decimals), tokenIs0: Boolean(r.token_is_0) });
      if (r.vault !== null) {
        this.vaults.add(`0x${Buffer.from(r.vault).toString("hex")}`.toLowerCase());
      }
    }
  }

  async tick(): Promise<boolean> {
    const head = await this.client.getBlockNumber();
    this._headBlock = head;
    const safeHead = head > BigInt(this.config.confirmations) ? head - BigInt(this.config.confirmations) : 0n;
    const cursor = await getCursor(this.db);
    if (cursor !== null) this._indexedBlock = cursor.lastBlock;
    const nextFrom = cursor === null ? this.config.startBlock : cursor.lastBlock + 1n;
    if (nextFrom > safeHead) return false;

    const toBlock =
      nextFrom + this.currentBatchSize - 1n < safeHead ? nextFrom + this.currentBatchSize - 1n : safeHead;

    const [firstBlock, lastBlock] = await Promise.all([
      this.client.getBlock({ blockNumber: nextFrom }),
      toBlock === nextFrom ? Promise.resolve(null) : this.client.getBlock({ blockNumber: toBlock }),
    ]);
    const endBlock = lastBlock ?? firstBlock;

    const tipRef: BlockRef = {
      number: endBlock.number,
      hash: endBlock.hash,
      parentHash: endBlock.parentHash,
    };
    const decision = this.tracker.inspect(tipRef);
    if (decision.action === "reorg") {
      await this.db.transaction(async (tx) => {
        await rollbackTo(tx, decision.rollbackTo);
        await setCursor(tx, decision.rollbackTo, "0x" + "00".repeat(32));
      });
      this.tracker.commit(decision.block);
      this.log.warn("reorg_rolled_back", { rollbackTo: decision.rollbackTo.toString() });
      return true;
    }

    const addresses: `0x${string}`[] = [
      this.config.factory,
      this.config.hook,
      this.config.protocolFeeVault,
      ...([...this.vaults] as `0x${string}`[]),
    ];

    const logs = await this.client.getLogs({
      address: addresses,
      fromBlock: nextFrom,
      toBlock,
    });

    const firstTs = Number(firstBlock.timestamp);
    const lastTs = Number(endBlock.timestamp);
    const touchedPools = new Set<string>();

    await this.db.transaction(async (tx) => {
      await recordBlock(tx, {
        number: endBlock.number,
        hash: endBlock.hash,
        parentHash: endBlock.parentHash,
        timestamp: lastTs,
      });

      const orderedLogs = orderLogsForIngestion(logs, this.config.factory);
      for (const log of orderedLogs) {
        const poolTouched = await this.processLog(tx, log, lastTs);
        if (poolTouched) touchedPools.add(poolTouched);
      }

      // Schedule candle aggregation across the ACTUAL [firstTs, lastTs] range
      for (const poolId of touchedPools) {
        await scheduleForRange(tx, poolId, firstTs, lastTs, endBlock.number, lastTs);
      }

      await setCursor(tx, endBlock.number, endBlock.hash);
    });
    if (decision.action === "append") this.tracker.commit(decision.block);
    this._indexedBlock = endBlock.number;
    this._newestBlockTimestamp = lastTs;

    // Gradually restore batch size after clean fetch
    if (this.currentBatchSize < this.config.batchSize) {
      const doubled = this.currentBatchSize * 2n;
      this.currentBatchSize = doubled > this.config.batchSize ? this.config.batchSize : doubled;
    }
    return toBlock < safeHead;
  }

  private async processLog(tx: Parameters<Parameters<Database["transaction"]>[0]>[0], log: Log, ts: number): Promise<string | null> {
    const addrLower = log.address.toLowerCase();
    const blockNumber = log.blockNumber ?? 0n;
    const logIndex = log.logIndex ?? 0;
    const txHash = (log.transactionHash ?? ("0x" + "00".repeat(32))) as `0x${string}`;

    if (addrLower === this.config.factory.toLowerCase()) {
      const dec = tryDecode(sentFactoryAbi, log);
      if (dec?.eventName === "TokenLaunched") {
        const a = dec.args as {
          token: `0x${string}`;
          vault: `0x${string}`;
          poolId: `0x${string}`;
          creator: `0x${string}`;
          quote: `0x${string}`;
          rewardToken: `0x${string}`;
          creatorFeePips: number;
          earlyBuyFeeStartPips: number;
          earlyBuyFeeWindow: number;
          creatorBps: number;
          buybackBurnBps: number;
          holderBps: number;
          startTick: number;
          graduationTick: number;
          name: string;
          symbol: string;
          metadataUri: string;
        };
        const quoteMeta = findCuratedAsset(a.quote);
        const quoteDecimals = quoteMeta?.decimals ?? 18;
        const tokenIs0 = a.token.toLowerCase() < a.quote.toLowerCase();
        const vault = a.vault.toLowerCase() === NATIVE_HYPE_ADDRESS ? null : a.vault;
        if (vault !== null) this.vaults.add(vault.toLowerCase());
        this.marketMeta.set(a.poolId.toLowerCase(), { quoteDecimals, tokenIs0 });

        await insertMarket(tx, {
          poolId: a.poolId,
          token: a.token,
          vault,
          creator: a.creator,
          quote: a.quote,
          quoteDecimals,
          rewardToken: a.rewardToken,
          tokenIs0,
          name: a.name,
          symbol: a.symbol,
          metadataUri: a.metadataUri,
          creatorFeePips: Number(a.creatorFeePips),
          protocolFeePips: 4000,
          earlyBuyFeeStartPips: Number(a.earlyBuyFeeStartPips),
          earlyBuyFeeWindow: Number(a.earlyBuyFeeWindow),
          feeLocked: false,
          creatorBps: Number(a.creatorBps),
          buybackBurnBps: Number(a.buybackBurnBps),
          holderBps: Number(a.holderBps),
          startTick: Number(a.startTick),
          graduationTick: Number(a.graduationTick),
          currentTick: Number(a.startTick),
          graduated: false,
          graduatedAt: null,
          volumeQuote: 0n,
          totalBurned: 0n,
          totalDividends: 0n,
          swapCount: 0,
          launchedAt: ts,
          launchedAtBlock: blockNumber,
          lastBlock: blockNumber,
        });
        await publish(tx, { type: "launch", market: a.poolId, token: a.token, symbol: a.symbol, blockNumber });
        return a.poolId.toLowerCase();
      }
      return null;
    }

    if (addrLower === this.config.hook.toLowerCase()) {
      const dec = tryDecode(sentHookAbi, log);
      if (!dec) return null;
      if (dec.eventName === "HookSwap") {
        const a = dec.args as {
          poolId: `0x${string}`;
          sender: `0x${string}`;
          isBuy: boolean;
          quoteAmount: bigint;
          tokenAmount: bigint;
          protocolFee: bigint;
          vaultFee: bigint;
          tickAfter: number;
        };
        const meta = this.marketMeta.get(a.poolId.toLowerCase()) ?? { quoteDecimals: 18, tokenIs0: false };
        const price = tickToPriceQuotePerToken(Number(a.tickAfter), meta.quoteDecimals, meta.tokenIs0);
        const priceWad = priceToWad(price);
        await insertSwap(tx, {
          blockNumber,
          logIndex,
          txHash,
          poolId: a.poolId,
          sender: a.sender,
          isBuy: a.isBuy,
          quoteAmount: a.quoteAmount,
          tokenAmount: a.tokenAmount,
          protocolFee: a.protocolFee,
          vaultFee: a.vaultFee,
          tickAfter: Number(a.tickAfter),
          priceWad,
          timestamp: ts,
        });
        await publish(tx, {
          type: "trade",
          market: a.poolId,
          side: a.isBuy ? "BUY" : "SELL",
          txHash,
          trader: a.sender,
          notional: a.quoteAmount.toString(),
          tokens: a.tokenAmount.toString(),
          platformFee: a.protocolFee.toString(),
          creatorFee: a.vaultFee.toString(),
          coreFee: (a.protocolFee + a.vaultFee).toString(),
          stockback: "0",
          priceAfter: priceWad.toString(),
          distributedAfter: "0",
          quoteAmount: a.quoteAmount.toString(),
          tokenAmount: a.tokenAmount.toString(),
          tickAfter: Number(a.tickAfter),
          blockNumber: blockNumber.toString(),
          timestamp: ts,
        });
        return a.poolId.toLowerCase();
      }
      if (dec.eventName === "Graduated") {
        const a = dec.args as { poolId: `0x${string}`; tick: number; timestamp: bigint };
        await markGraduated(tx, a.poolId, Number(a.tick), Number(a.timestamp), blockNumber);
        await publish(tx, { type: "graduated", market: a.poolId, tick: Number(a.tick), blockNumber });
        return a.poolId.toLowerCase();
      }
      if (dec.eventName === "CreatorFeeLowered") {
        const a = dec.args as { poolId: `0x${string}`; newFeePips: number };
        await updateCreatorFee(tx, a.poolId, Number(a.newFeePips));
      }
      if (dec.eventName === "CreatorFeeLocked") {
        const a = dec.args as { poolId: `0x${string}` };
        await updateCreatorFee(tx, a.poolId, 0, true);
      }
      return null;
    }

    if (addrLower === this.config.protocolFeeVault.toLowerCase()) {
      const dec = tryDecode(protocolFeeVaultAbi, log);
      if (!dec) return null;
      if (dec.eventName === "ProtocolFeesAllocated") {
        const a = dec.args as {
          quote: `0x${string}`;
          buybackAdded: bigint;
          marketingAdded: bigint;
          treasuryAdded: bigint;
        };
        await insertFlywheelEvent(tx, {
          blockNumber,
          logIndex,
          txHash,
          kind: "ALLOCATED",
          quote: a.quote,
          amountA: a.buybackAdded,
          amountB: a.marketingAdded,
          amountC: a.treasuryAdded,
          timestamp: ts,
        });
      } else if (dec.eventName === "ProtocolSentBurned") {
        const a = dec.args as { quote: `0x${string}`; quoteSpent: bigint; sentBurned: bigint };
        await insertFlywheelEvent(tx, {
          blockNumber,
          logIndex,
          txHash,
          kind: "SENT_BURNED",
          quote: a.quote,
          amountA: a.quoteSpent,
          amountB: a.sentBurned,
          amountC: 0n,
          timestamp: ts,
        });
      }
      return null;
    }

    if (this.vaults.has(addrLower)) {
      const dec = tryDecode(sentVaultAbi, log);
      if (!dec) return null;
      if (dec.eventName === "BuybackBurned") {
        const a = dec.args as { poolId: `0x${string}`; quoteSpent: bigint; tokensBurned: bigint };
        await insertVaultEvent(tx, {
          blockNumber,
          logIndex,
          txHash,
          poolId: a.poolId,
          kind: "BUYBACK_BURN",
          amountA: a.quoteSpent,
          amountB: a.tokensBurned,
          timestamp: ts,
        });
      } else if (dec.eventName === "DividendsStreamed") {
        const a = dec.args as { poolId: `0x${string}`; rewardToken: `0x${string}`; amount: bigint; periodFinish: bigint };
        await insertVaultEvent(tx, {
          blockNumber,
          logIndex,
          txHash,
          poolId: a.poolId,
          kind: "DIVIDENDS_STREAMED",
          asset: a.rewardToken,
          amountA: a.amount,
          amountB: a.periodFinish,
          timestamp: ts,
        });
      } else if (dec.eventName === "DividendsClaimed") {
        const a = dec.args as { poolId: `0x${string}`; account: `0x${string}`; rewardToken: `0x${string}`; amount: bigint };
        await insertVaultEvent(tx, {
          blockNumber,
          logIndex,
          txHash,
          poolId: a.poolId,
          kind: "DIVIDENDS_CLAIMED",
          actor: a.account,
          asset: a.rewardToken,
          amountA: a.amount,
          amountB: 0n,
          timestamp: ts,
        });
      } else if (dec.eventName === "CreatorFeesClaimed") {
        const a = dec.args as { poolId: `0x${string}`; recipient: `0x${string}`; amount: bigint };
        await insertVaultEvent(tx, {
          blockNumber,
          logIndex,
          txHash,
          poolId: a.poolId,
          kind: "CREATOR_CLAIMED",
          actor: a.recipient,
          amountA: a.amount,
          amountB: 0n,
          timestamp: ts,
        });
      }
    }
    return null;
  }
}

function tryDecode(abi: readonly unknown[], log: Log): { eventName: string; args: unknown } | null {
  try {
    return decodeEventLog({
      abi: abi as never,
      data: log.data,
      topics: log.topics,
    }) as { eventName: string; args: unknown };
  } catch {
    return null;
  }
}
