/**
 * SENT — realtime entry point.
 *
 * The gateway needs chain state to report freshness honestly (§87, §211), and it
 * has no chain connection of its own. It reads the indexed height from the
 * projection instead — which is the correct source anyway: the number a client
 * needs is how far behind the DATA is, not how far behind this process is.
 */

import { Database, getCursor, EventListener } from "@sent/database";
import { createLogger } from "@sent/observability/logger";
import { serveOperations } from "@sent/observability/server";
import { chainEnv, databaseEnv, realtimeEnv, loadAll } from "@sent/config/env";
import { createPublicClient, http } from "viem";

import { channelKey, type ServerMessage } from "@sent/realtime";

import { RealtimeServer } from "./server.ts";

async function main(): Promise<void> {
  const { db: dbConfig, chain, realtime } = loadAll({
    db: databaseEnv,
    chain: chainEnv,
    realtime: realtimeEnv,
  });

  const db = new Database(dbConfig);
  const client = createPublicClient({ transport: http(chain.rpcUrl) });

  const server = new RealtimeServer({
    port: realtime.port,
    host: realtime.host,
    chainId: chain.chainId,
    replayCapacity: realtime.replayCapacity,
    heartbeatMs: realtime.heartbeatMs,
    flushMs: realtime.flushMs,
  });

  server.start();

  const log = createLogger({ service: "realtime" }).child({ chainId: chain.chainId });

  /*
   * §437's scrape and liveness surface, on its own port.
   *
   * Not on the WebSocket port: an upgrade handler that also answers plain GETs
   * is a surface where a scrape and a handshake share a code path, and the two
   * have very different exposure. A monitoring system should never be one
   * malformed request away from the socket server.
   */
  const operations = await serveOperations({
    port: Number(process.env.REALTIME_METRICS_PORT ?? 9104),
    registry: server.metrics,
    logger: log,
    // The socket server is either listening or the process is dead. Reporting
    // unhealthy because the chain is unreachable would restart a gateway that
    // is correctly serving RECONNECTING to its clients.
    liveness: () => ({ ok: true }),
  });

  /*
   * Subscribe to the indexer's published events.
   *
   * The indexer NOTIFYs inside the transaction that writes each event, so a
   * message can never arrive here describing rows that were rolled back — and
   * nothing is announced for a block that never committed.
   *
   * This is delivery, not authority (§138). A client that misses messages while
   * this service is down reconnects with `sinceBlock`, and the gateway either
   * replays from its buffer or refuses and marks the session degraded.
   */
  const listener = new EventListener(dbConfig.connectionString, (payload) => {
    const event = payload as {
      type?: string;
      market?: string;
      account?: string;
      blockNumber?: string;
      rollbackTo?: string;
    };

    if (event.type === "reorg" && typeof event.rollbackTo === "string" && /^\d+$/.test(event.rollbackTo)) {
      server.handleReorg(BigInt(event.rollbackTo));
      return;
    }

    if (typeof event.type !== "string" || typeof event.market !== "string") {
      console.warn("[realtime] ignoring an event with no type or market");
      return;
    }

    // The block travels with the message so a reconnecting client can ask to
    // resume from exactly where it stopped.
    const blockNumber = typeof event.blockNumber === "string" && /^\d+$/.test(event.blockNumber)
      ? BigInt(event.blockNumber)
      : 0n;

    server.broadcast({
      // The gateway keys retention on the channel string, so it is built with
      // the shared helper rather than formatted here — two spellings of the same
      // channel would silently deliver to nobody.
      channel: channelKey({ kind: "market", market: event.market.toLowerCase() }),
      blockNumber,
      message: payload as ServerMessage,
    });

    if (event.type === "launch") {
      server.broadcast({
        channel: channelKey({ kind: "explore" }),
        blockNumber,
        message: payload as ServerMessage,
      });
    }

    /*
     * Account-scoped delivery (§512).
     *
     * The `account` channel existed in the Channel union and nothing ever
     * broadcast to it — a client could subscribe and wait forever. A claim is
     * the case that matters: it changes what ONE wallet can withdraw, and that
     * wallet is usually not watching the market page at the time.
     *
     * Sent as a second delivery rather than instead: the market page shows
     * claims as they happen, and the two audiences are different.
     */
    if (typeof event.account === "string") {
      server.broadcast({
        channel: channelKey({ kind: "account", account: event.account.toLowerCase() }),
        blockNumber,
        message: payload as ServerMessage,
      });
    }
  });

  await listener.start();

  // Polled rather than pushed. A socket that reported LIVE because this process
  // is up, while the indexer is minutes behind, is the exact lie §211 forbids.
  const refresh = setInterval(() => {
    void (async () => {
      try {
        const [head, cursor] = await Promise.all([
          client.getBlockNumber(),
          getCursor(db),
        ]);
        server.setChainState(head, cursor?.lastBlock ?? 0n, true);
      } catch {
        const fallback = await getCursor(db).then((c) => c?.lastBlock ?? 0n).catch(() => 0n);
        server.setChainState(0n, fallback, false);
      }
    })();
  }, 2_000);

  const shutdown = async (signal: string): Promise<void> => {
    console.info(`[realtime] ${signal} received, closing ${server.connectionCount} connection(s)`);
    clearInterval(refresh);
    await listener.stop();
    await operations.close();
    await server.stop();
    await db.close();
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  console.info(`[realtime] listening on ${realtime.host}:${realtime.port}`);
}

main().catch((error: unknown) => {
  console.error(
    `[realtime] failed to start: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exit(1);
});
