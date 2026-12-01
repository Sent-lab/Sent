/**
 * SENT v2 — worker entry point (candle aggregator + MEV-safe vault/flywheel keeper).
 */

import { Database } from "@sent/database";
import { chainEnv, databaseEnv, keeperEnv, loadAll } from "@sent/config/env";
import { createLogger } from "@sent/observability/logger";
import { serveOperations } from "@sent/observability/server";
import { createWorkerRegistry } from "./observability.ts";
import { registerHandlers } from "./jobs.ts";
import { JobRunner } from "./runner.ts";
import { runKeeperTick } from "./keeper.ts";

async function main(): Promise<void> {
  const { db: dbConfig, keeper } = loadAll({
    db: databaseEnv,
    keeper: keeperEnv,
  });

  const db = new Database(dbConfig);
  const log = createLogger({ service: "worker" });
  const runner = new JobRunner(db);
  for (const [kind, handler] of registerHandlers(db)) {
    runner.register(kind, handler);
  }
  const metrics = createWorkerRegistry({
    claimed: () => runner.metrics.claimed,
    succeeded: () => runner.metrics.succeeded,
    retried: () => runner.metrics.retried,
    deadLettered: () => runner.metrics.deadLettered,
    unknownKind: () => runner.metrics.unknownKind,
    handlerMs: () => runner.metrics.handlerMs,
    pending: () => 0,
    dead: () => 0,
  });

  const operations = await serveOperations({
    port: Number(process.env.WORKER_METRICS_PORT ?? 9103),
    registry: metrics,
    logger: log,
    liveness: () => ({ ok: true }),
  });

  // Optional MEV-safe auto-flush & $SENT buyback loop when chain addresses are configured
  let keeperTimer: NodeJS.Timeout | undefined;
  let keeperBusy = false;
  if (
    process.env.RPC_URL &&
    process.env.FACTORY_ADDRESS &&
    process.env.HOOK_ADDRESS &&
    process.env.PROTOCOL_FEE_VAULT_ADDRESS
  ) {
    const chain = chainEnv();
    keeperTimer = setInterval(() => {
      if (keeperBusy) return;
      keeperBusy = true;
      void runKeeperTick(
        db,
        {
          rpcUrl: chain.rpcUrl,
          chainId: chain.chainId,
          factory: chain.factory,
          hook: chain.hook,
          protocolFeeVault: chain.protocolFeeVault,
          router: chain.router,
          privateKey: keeper.privateKey,
          maxSlippageBps: keeper.maxSlippageBps,
          minFlushQuoteWei: keeper.minFlushQuoteWei,
          minFlushUsd: keeper.minFlushUsd,
        },
        log,
      )
        .catch((err: unknown) => {
          log.error("keeper_tick_failed", { error: err instanceof Error ? err.message : String(err) });
        })
        .finally(() => {
          keeperBusy = false;
        });
    }, keeper.pollIntervalMs);
  }

  // Drain jobs continuously instead of 1 job per 2s so launch-day volume never backlogs charts.
  void runner.start();

  const shutdown = async (): Promise<void> => {
    runner.stop();
    if (keeperTimer !== undefined) clearInterval(keeperTimer);
    await operations.close();
    await db.close();
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown());
  process.on("SIGINT", () => void shutdown());
  log.info("worker_started", { keeperActive: keeper.privateKey !== null });
}

main().catch((err: unknown) => {
  console.error(`[worker] fatal: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
