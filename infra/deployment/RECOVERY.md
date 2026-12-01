# SENT v2 Operations & Recovery Runbook

Recovery procedures for the **SENT** production stack on **Kinetiq Elysium Mainnet (`chainId: 99901`)**.

---

## Architectural Authority Boundary

PostgreSQL is a **derived projection** of Elysium on-chain state (`SentFactory`, `SentHook`, `SentVault`, `ProtocolFeeVault`).  
If the database ever disagrees with the chain, the chain is authoritative and PostgreSQL can be rebuilt cleanly from `START_BLOCK=13307707` without affecting user funds or locked liquidity.

---

## 1. Indexer Lag or RPC Rate Limiting

**Symptoms:** `/health` shows `indexedBlock` lagging behind Elysium head, or indexer logs report `Rate Limit Exceeded`.

**Recovery:**
1. Verify RPC connectivity and head block height:
   ```bash
   curl -s https://api.sentmarkets.com/health
   ```
2. The indexer automatically backs off and retries adaptive log chunks (`eth_getLogs`).
3. Under sustained public traffic, switch `RPC_URL` from the shared public endpoint to a dedicated Conduit Elysium RPC key across `indexer`, `api`, and `realtime`.

---

## 2. Candle Backfill / Worker Recovery

**Symptoms:** Swaps appear in `/v1/markets/:id/swaps` but candles are missing for one or more intervals.

**Recovery:**
Reset pending/completed candle jobs in PostgreSQL so `services/worker` recomputes all 6 intervals (`60`, `300`, `900`, `3600`, `14400`, `86400`) idempotently:

```sql
UPDATE jobs
SET status = 'PENDING', attempts = 0, run_after = 0, last_error = NULL
WHERE kind = 'candles';
```

Verify populated rows:

```sql
SELECT interval_s, COUNT(*) FROM candles GROUP BY interval_s ORDER BY interval_s;
```

---

## 3. Clean Projection Reindex from Block `13307707`

If a deep reorg or schema reset requires rebuilding all indexed tables from scratch:

1. Pause `indexer` (or `background` runner).
2. Truncate projection tables (keep `schema_migrations`):
   ```sql
   TRUNCATE TABLE vault_events, candles, swaps, markets, jobs, indexer_cursor RESTART IDENTITY CASCADE;
   ```
3. Restart `indexer` with `START_BLOCK=13307707`. Migrations verify automatically and the indexer replays all launches, swaps, and vault events deterministically.

---

## 4. Realtime WebSocket Reconnects

- `services/realtime` listens on PostgreSQL channel `sent_events` and polls chain head every 2s to emit honest `LIVE / SYNCING / DELAYED / STALE` freshness envelopes.
- If Postgres restarts, restart `realtime` to re-establish the `LISTEN` connection and confirm handshake:
  ```bash
  node -e "const ws=new WebSocket('wss://ws.sentmarkets.com'); ws.onmessage=e=>{console.log(e.data); ws.close();}"
  ```

---

## 5. Emergency Contract Controls

- **LP Lock:** Irreversible at the hook level (`SentHook.beforeRemoveLiquidity` always reverts). No admin key can withdraw pool liquidity.
- **Token Tax:** Creators can only lower swap tax or permanently lock it (`lockFee()`). Tax can never be raised post-launch.
- **ProtocolFeeVault Split / Keeper:** Owner-controlled via `ProtocolFeeVault` (`setSplitBps`, `setKeeper`, `setSentTokenAndPool`). Use a multisig / hardware wallet for production owner operations.
