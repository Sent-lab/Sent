/**
 * SENT v2 — API entry point.
 */

import { Database } from "@sent/database";
import { apiEnv, chainEnv, databaseEnv, loadAll } from "@sent/config/env";
import { createServer } from "./server.ts";

async function main(): Promise<void> {
  const { db: dbConfig, chain, api } = loadAll({
    db: databaseEnv,
    chain: chainEnv,
    api: apiEnv,
  });

  const db = new Database(dbConfig);
  const app = await createServer(db, {
    port: api.port,
    host: api.host,
    chainId: chain.chainId,
    factory: chain.factory,
    hook: chain.hook,
    router: chain.router,
    protocolFeeVault: chain.protocolFeeVault,
    allowedOrigins: api.allowedOrigins,
    trustProxy: api.trustProxy,
  });

  await app.listen({ port: api.port, host: api.host });
  console.info(`[api] listening on ${api.host}:${api.port} (chainId=${chain.chainId})`);

  const shutdown = async (): Promise<void> => {
    await app.close();
    await db.close();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown());
  process.on("SIGINT", () => void shutdown());
}

main().catch((err: unknown) => {
  console.error(`[api] fatal: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
