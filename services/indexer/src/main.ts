/**
 * SENT v2 — Elysium (99901 / 99801) indexer entry point.
 */

import { Database, loadMigrations } from "@sent/database";
import { chainEnv, databaseEnv, loadAll } from "@sent/config/env";
import { createLogger } from "@sent/observability/logger";
import { serveOperations } from "@sent/observability/server";
import { createIndexerRegistry } from "./observability.ts";
import { DEFAULT_CONFIG, Indexer } from "./ingest.ts";

async function main(): Promise<void> {
  const { db: dbConfig, chain } = loadAll({ db: databaseEnv, chain: chainEnv });
  const db = new Database(dbConfig);
  const log = createLogger({ service: "indexer" }).child({ chainId: chain.chainId });

  for (const m of loadMigrations()) {
    await db.query(m.sql);
  }
  log.info("migrations_ready");

  const indexer = new Indexer(db, {
    ...DEFAULT_CONFIG,
    rpcUrl: chain.rpcUrl,
    chainId: chain.chainId,
    factory: chain.factory,
    hook: chain.hook,
    protocolFeeVault: chain.protocolFeeVault,
    startBlock: chain.startBlock,
    confirmations: chain.confirmations,
  });

  const operations = await serveOperations({
    port: Number(process.env.INDEXER_METRICS_PORT ?? 9101),
    registry: createIndexerRegistry({
      headBlock: () => 0n,
      indexedBlock: () => 0n,
      connected: () => true,
      newestBlockTimestamp: () => null,
    }),
    logger: log,
    liveness: () => ({ ok: true }),
  });

  const shutdown = async (): Promise<void> => {
    indexer.stop();
    await operations.close();
    await db.close();
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown());
  process.on("SIGINT", () => void shutdown());

  await indexer.start();
}

main().catch((err: unknown) => {
  console.error(`[indexer] fatal: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
