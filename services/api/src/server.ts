/**
 * SENT v2 — Fastify HTTP API server for Kinetiq Elysium (99901 / 99801).
 */

import Fastify, { type FastifyInstance } from "fastify";
import {
  Database,
  getCursor,
  getFlywheelSummary,
  getLatestBlockInfo,
  getMarketByTokenOrPool,
  listCandles,
  listMarkets,
  listSwaps,
  listSwapsInBlockRange,
  listVaultEvents,
} from "@sent/database";
import { createLogger } from "@sent/observability/logger";
import { RateLimiter, READ_LIMIT, clientKey } from "./ratelimit.ts";
import {
  buildConfigResponse,
  buildMarketMetadataJson,
  buildTokenList,
  decodeMarketImage,
  formatCandleView,
  formatDexScreenerAsset,
  formatDexScreenerPair,
  formatDexScreenerSwapEvent,
  formatFlywheelView,
  formatSwapView,
  formatVaultEventView,
  getLiveAssetPrices,
  toMarketView,
} from "./handlers.ts";

export interface ServerConfig {
  readonly port: number;
  readonly host: string;
  readonly chainId: number;
  readonly factory: `0x${string}`;
  readonly hook: `0x${string}`;
  readonly router: `0x${string}` | null;
  readonly protocolFeeVault: `0x${string}`;
  readonly allowedOrigins: readonly string[];
  readonly trustProxy?: boolean;
}

const VALID_FILTERS = new Set(["all", "new", "graduated", "stocks_dividend"]);
const VALID_SORTS = new Set(["new", "volume"]);
const VALID_INTERVALS = new Set([60, 300, 900, 3600, 14400, 86400]);

export async function createServer(db: Database, config: ServerConfig): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  const log = createLogger({ service: "api" }).child({ chainId: config.chainId });
  const limiter = new RateLimiter(READ_LIMIT);
  const allowed = new Set(config.allowedOrigins);

  app.addHook("onRequest", async (req, reply) => {
    const origin = req.headers.origin;
    if (origin && allowed.has(origin)) {
      reply.header("Access-Control-Allow-Origin", origin);
      reply.header("Vary", "Origin");
      reply.header("Access-Control-Allow-Methods", "GET,OPTIONS");
      reply.header("Access-Control-Allow-Headers", "Content-Type");
    }
    if (req.method === "OPTIONS") {
      return reply.status(204).send();
    }

    const key = clientKey(
      req.ip,
      config.trustProxy === true ? (req.headers["x-forwarded-for"] as string | undefined) : undefined,
      config.trustProxy === true,
    );
    const verdict = limiter.take(key, Date.now());
    if (!verdict.allowed) {
      return reply.status(429).send({ error: "RATE_LIMITED", retryAfterSeconds: verdict.retryAfter });
    }
  });

  app.get("/health", async (_req, reply) => {
    const healthy = await db.healthy();
    if (!healthy) {
      return reply.status(503).send({ ok: false, chainId: config.chainId, error: "DB_UNAVAILABLE" });
    }
    const cursor = await getCursor(db).catch(() => null);
    return {
      ok: true,
      chainId: config.chainId,
      indexedBlock: cursor?.lastBlock.toString() ?? "0",
    };
  });

  app.get("/v1/config", async () => buildConfigResponse(config));

  app.get("/v1/prices", async () => getLiveAssetPrices());

  app.get("/v1/markets", async (req) => {
    const q = (req.query ?? {}) as Record<string, string | undefined>;
    const filter = VALID_FILTERS.has(q.filter ?? "")
      ? (q.filter as "all" | "new" | "graduated" | "stocks_dividend")
      : "all";
    const sort = VALID_SORTS.has(q.sort ?? "") ? (q.sort as "new" | "volume") : "new";
    const limit = Math.max(1, Math.min(Number(q.limit ?? 100) || 100, 500));
    const rows = await listMarkets(db, { filter, sort, limit });
    return { markets: rows.map(toMarketView) };
  });

  app.get("/v1/markets/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!/^0x[0-9a-fA-F]{40}$|^0x[0-9a-fA-F]{64}$/.test(id)) {
      return reply.status(400).send({ error: "INVALID_MARKET_ID" });
    }
    const row = await getMarketByTokenOrPool(db, id);
    if (row === null) return reply.status(404).send({ error: "MARKET_NOT_FOUND" });
    return { market: toMarketView(row) };
  });

  app.get("/v1/markets/:id/swaps", async (req, reply) => {
    const { id } = req.params as { id: string };
    const row = /^0x[0-9a-fA-F]{40}$|^0x[0-9a-fA-F]{64}$/.test(id)
      ? await getMarketByTokenOrPool(db, id)
      : null;
    if (row === null) return reply.status(404).send({ error: "MARKET_NOT_FOUND" });
    const q = (req.query ?? {}) as Record<string, string | undefined>;
    const limit = Math.max(1, Math.min(Number(q.limit ?? 80) || 80, 500));
    const swaps = await listSwaps(db, row.poolId, limit);
    return { swaps: swaps.map(formatSwapView) };
  });

  app.get("/v1/markets/:id/candles", async (req, reply) => {
    const { id } = req.params as { id: string };
    const row = /^0x[0-9a-fA-F]{40}$|^0x[0-9a-fA-F]{64}$/.test(id)
      ? await getMarketByTokenOrPool(db, id)
      : null;
    if (row === null) return reply.status(404).send({ error: "MARKET_NOT_FOUND" });
    const q = (req.query ?? {}) as Record<string, string | undefined>;
    const interval = Number(q.interval ?? 60);
    const intervalS = VALID_INTERVALS.has(interval) ? interval : 60;
    const limit = Math.max(1, Math.min(Number(q.limit ?? 300) || 300, 1000));
    const candles = await listCandles(db, row.poolId, intervalS, limit);
    return { candles: candles.map(formatCandleView) };
  });

  app.get("/v1/markets/:id/events", async (req, reply) => {
    const { id } = req.params as { id: string };
    const row = /^0x[0-9a-fA-F]{40}$|^0x[0-9a-fA-F]{64}$/.test(id)
      ? await getMarketByTokenOrPool(db, id)
      : null;
    if (row === null) return reply.status(404).send({ error: "MARKET_NOT_FOUND" });
    const q = (req.query ?? {}) as Record<string, string | undefined>;
    const limit = Math.max(1, Math.min(Number(q.limit ?? 60) || 60, 250));
    const events = await listVaultEvents(db, row.poolId, limit);
    return { events: events.map(formatVaultEventView) };
  });

  const resolvePublicBaseUrl = (req: { headers: Record<string, string | string[] | undefined> }): string => {
    const rawHost = Array.isArray(req.headers.host) ? req.headers.host[0] : req.headers.host;
    if (!rawHost) return "https://api.sentmarkets.com";
    if (rawHost.startsWith("localhost") || rawHost.startsWith("127.0.0.1")) {
      return `http://${rawHost}`;
    }
    const rawProto = Array.isArray(req.headers["x-forwarded-proto"])
      ? req.headers["x-forwarded-proto"][0]
      : req.headers["x-forwarded-proto"];
    const proto = rawProto === "http" ? "http" : "https";
    return `${proto}://${rawHost}`;
  };

  app.get("/v1/markets/:id/image", async (req, reply) => {
    const { id } = req.params as { id: string };
    const row = /^0x[0-9a-fA-F]{40}$|^0x[0-9a-fA-F]{64}$/.test(id)
      ? await getMarketByTokenOrPool(db, id)
      : null;
    if (row === null) return reply.status(404).send({ error: "MARKET_NOT_FOUND" });
    const decoded = decodeMarketImage(row.metadataUri);
    if (decoded === null) return reply.status(404).send({ error: "IMAGE_NOT_FOUND" });
    reply.header("Access-Control-Allow-Origin", "*");
    reply.header("Cross-Origin-Resource-Policy", "cross-origin");
    if (decoded.kind === "redirect") {
      return reply.redirect(decoded.url, 302);
    }
    reply.header("Content-Type", decoded.contentType);
    reply.header("Cache-Control", "public, max-age=86400, immutable");
    return reply.send(decoded.body);
  });

  app.get("/v1/markets/:id/metadata", async (req, reply) => {
    const { id } = req.params as { id: string };
    const row = /^0x[0-9a-fA-F]{40}$|^0x[0-9a-fA-F]{64}$/.test(id)
      ? await getMarketByTokenOrPool(db, id)
      : null;
    if (row === null) return reply.status(404).send({ error: "MARKET_NOT_FOUND" });
    reply.header("Access-Control-Allow-Origin", "*");
    reply.header("Cache-Control", "public, max-age=300");
    return buildMarketMetadataJson(row, config.chainId, resolvePublicBaseUrl(req));
  });

  app.get("/v1/tokenlist.json", async (req, reply) => {
    const rows = await listMarkets(db, { filter: "all", sort: "new", limit: 500 });
    reply.header("Access-Control-Allow-Origin", "*");
    reply.header("Cache-Control", "public, max-age=60");
    return buildTokenList(rows, config.chainId, resolvePublicBaseUrl(req));
  });

  app.get("/v1/dexscreener/latest-block", async (_req, reply) => {
    const latest = await getLatestBlockInfo(db);
    reply.header("Access-Control-Allow-Origin", "*");
    return {
      block: {
        blockNumber: latest ? Number(latest.blockNumber) : 0,
        blockTimestamp: latest ? latest.blockTimestamp : Math.floor(Date.now() / 1000),
      },
    };
  });

  app.get("/v1/dexscreener/asset", async (req, reply) => {
    const q = (req.query ?? {}) as Record<string, string | undefined>;
    const id = q.id ?? "";
    if (!/^0x[0-9a-fA-F]{40}$/.test(id)) {
      return reply.status(400).send({ error: "INVALID_ASSET_ID" });
    }
    const market = await getMarketByTokenOrPool(db, id);
    const asset = formatDexScreenerAsset(id, market);
    if (asset === null) return reply.status(404).send({ error: "ASSET_NOT_FOUND" });
    reply.header("Access-Control-Allow-Origin", "*");
    return asset;
  });

  app.get("/v1/dexscreener/pair", async (req, reply) => {
    const q = (req.query ?? {}) as Record<string, string | undefined>;
    const id = q.id ?? "";
    if (!/^0x[0-9a-fA-F]{40}$|^0x[0-9a-fA-F]{64}$/.test(id)) {
      return reply.status(400).send({ error: "INVALID_PAIR_ID" });
    }
    const market = await getMarketByTokenOrPool(db, id);
    if (market === null) return reply.status(404).send({ error: "PAIR_NOT_FOUND" });
    reply.header("Access-Control-Allow-Origin", "*");
    return formatDexScreenerPair(market, config.factory);
  });

  app.get("/v1/dexscreener/events", async (req, reply) => {
    const q = (req.query ?? {}) as Record<string, string | undefined>;
    const rawFrom = q.fromBlock;
    const rawTo = q.toBlock;
    if (!rawFrom || !rawTo || !/^\d+$/.test(rawFrom) || !/^\d+$/.test(rawTo)) {
      return reply.status(400).send({ error: "INVALID_BLOCK_RANGE" });
    }
    const fromBlock = BigInt(rawFrom);
    const toBlock = BigInt(rawTo);
    if (toBlock < fromBlock || toBlock - fromBlock > 2_000n) {
      return reply.status(400).send({ error: "BLOCK_RANGE_TOO_LARGE", maxBlocks: 2000 });
    }
    const swaps = await listSwapsInBlockRange(db, fromBlock, toBlock, 2000);
    reply.header("Access-Control-Allow-Origin", "*");
    return { events: swaps.map(formatDexScreenerSwapEvent) };
  });

  app.get("/v1/flywheel", async () => {
    const summary = await getFlywheelSummary(db);
    return formatFlywheelView(summary);
  });

  log.info("api_routes_registered");
  return app;
}
