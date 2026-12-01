# SENT v2 Observability & Monitoring

Each backend service exposes structured JSON logs to `stdout` and an internal Prometheus metrics + liveness HTTP surface on its own non-public port.

---

## Service Health & Metrics Surfaces

| Service | Public Endpoint | Internal Ops Port | Health Check |
| :--- | :--- | :--- | :--- |
| **`api`** | `https://api.sentmarkets.com` | `8080` (HTTP) | `GET /health` -> `{"ok":true,"chainId":99901,"indexedBlock":"..."}` |
| **`realtime`** | `wss://ws.sentmarkets.com` | `9104` | `GET http://127.0.0.1:9104/healthz` & `/metrics` |
| **`indexer`** | Internal only | `9101` | `GET http://127.0.0.1:9101/healthz` & `/metrics` |
| **`worker`** | Internal only | `9103` | `GET http://127.0.0.1:9103/healthz` & `/metrics` |
| **`web`** | `https://sentmarkets.com` | `3000` / `$PORT` | `GET /healthz` |

> Public reverse proxies (Caddy / Railway) intentionally block `/metrics` from external internet traffic.

---

## Key Operational Signals

1. **Chain Freshness & Indexer Lag:**
   - Monitor `indexedBlock` from `GET /health` against Elysium head (~108ms block cadence).
   - WebSocket `hello` messages report `freshness.state` (`LIVE`, `SYNCING`, `DELAYED`, `STALE`) and `lagBlocks`.
2. **Worker Job Queue:**
   - Check `jobs` table for stuck `FAILED` rows (`SELECT kind, status, COUNT(*) FROM jobs GROUP BY 1, 2;`).
   - Monitor `keeperActive` log field when autonomous vault flushing (`KEEPER_PRIVATE_KEY`) is enabled.
3. **API Latency & Rate Limits:**
   - Fastify emits structured logs with request timing and status codes; any `429` responses indicate per-IP rate limiting is active.
   - Verify `/v1/prices` returns a recent `updatedAt` timestamp (refreshed every 30s from HyperCore `allMids`).
4. **Secret Redaction:**
   - `packages/observability` redacts any keys matching `private`, `secret`, `token`, or 32-byte opaque hex strings before writing structured log lines.
