# SENT v2 HTTP & WebSocket API

Canonical public interface for **SENT** on **Kinetiq Elysium Mainnet (`chainId: 99901`)**.

- **REST Base URL:** `https://api.sentmarkets.com`
- **WebSocket URL:** `wss://ws.sentmarkets.com`
- **Numeric Precision:** Token balances, wei quantities, and `priceWad` fields are serialized as exact base-10 integer strings to prevent JavaScript `2^53` precision loss.

---

## REST Endpoints

### `GET /health`
Returns service liveness and the latest indexed Elysium block height.

```json
{
  "ok": true,
  "chainId": 99901,
  "indexedBlock": "13497957"
}
```

### `GET /v1/config`
Returns canonical chain parameters, deployed Elysium `99901` contract addresses (`SentFactory`, `SentHook`, `SentRouter`, `ProtocolFeeVault`), curated launch quotes (`HYPE`, `KNTQ`, `USDC`, `wNVDAx`, `wSPYx`, `EQTSLA`, `wQQQx`, `EQSPCX`), and dividend reward assets.

### `GET /v1/prices`
Returns live spot USD mid-prices for curated Elysium quote and tokenized stock assets (cached for 30s server-side).

```json
{
  "updatedAt": 1796019649,
  "byAddress": { "0x0000000000000000000000000000000000000000": 66.57 },
  "bySymbol": { "HYPE": 66.57, "KNTQ": 0.248, "USDC": 1, "wNVDAx": 150.52 }
}
```

### `GET /v1/markets`
Lists indexed Uniswap V4 markets launched through `SentFactory`.

Query parameters:
- `filter`: `all` | `new` | `graduated` | `stocks_dividend` (default `all`)
- `sort`: `new` | `volume` (default `new`)
- `limit`: `1..100` (default `50`)

### `GET /v1/markets/:id`
Returns a single market by token address (`0x...`, 20 bytes) or Uniswap V4 `poolId` (`0x...`, 32 bytes), including tax configuration, `SentVault` split basis points, graduation progress, spot price, market cap, volume, total burned, and dividends streamed.

### `GET /v1/markets/:id/candles`
Returns integer-precision OHLCV candles aggregated by `services/worker`.

Query parameters:
- `interval`: `60` | `300` | `900` | `3600` | `14400` | `86400` (seconds; default `300`)
- `limit`: `1..500` (default `200`)

### `GET /v1/markets/:id/swaps`
Returns recent verified on-chain V4 swaps (`BUY` / `SELL`, `quoteAmount`, `tokenAmount`, `protocolFee`, `vaultFee`, `priceWad`, `sender`, `txHash`, `blockNumber`, `timestamp`).

Query parameters:
- `limit`: `1..200` (default `50`)

### `GET /v1/markets/:id/events`
Returns verified `SentVault` fee distributions, buyback-and-burn executions, and dividend payout events for a market.

Query parameters:
- `limit`: `1..200` (default `60`)

### `GET /v1/markets/:id/image`
Serves the token's binary avatar (`image/webp`, `image/png`, `image/jpeg`, `image/gif`) decoded from on-chain `metadataUri` with `Cache-Control: public, max-age=86400, immutable` (or `302` redirect for `https://` / `ipfs://` assets). Designed for GMGN, DexScreener, Telegram trading bots, and OpenGraph social cards.

### `GET /v1/markets/:id/metadata`
Returns standard ERC-20 / screener token metadata JSON (`name`, `symbol`, `decimals`, `address`, `chainId`, `description`, `image`, `logoURI`, `external_url`, and `extensions` for socials, vault, and dividend asset).

### `GET /v1/tokenlist.json`
Returns a standard Uniswap TokenList v1 JSON containing all indexed SENT Elysium (`99901`) launches and their canonical HTTPS `logoURI` endpoints.

### DexScreener Adapter Endpoints (`/v1/dexscreener/*`)
Public read endpoints matching the DexScreener Custom DEX Adapter specification:
- `GET /v1/dexscreener/latest-block`
- `GET /v1/dexscreener/asset?id=<tokenAddress>`
- `GET /v1/dexscreener/pair?id=<poolId|tokenAddress>`
- `GET /v1/dexscreener/events?fromBlock=<n>&toBlock=<m>` (max 2,000 blocks per query)

### `GET /v1/flywheel`
Returns live `ProtocolFeeVault` accounting across the `50 / 30 / 20` split (`totalSentBurned`, burn count, per-quote breakdown `byQuote[]`, and aggregate buffers).

---

## WebSocket Gateway (`wss://ws.sentmarkets.com`)

On connection, the gateway sends an immediate `hello` envelope reporting chain freshness:

```json
{
  "type": "hello",
  "sessionId": "s1",
  "chainId": 99901,
  "freshness": {
    "state": "LIVE",
    "headBlock": "13497957",
    "lagBlocks": 0,
    "serverTime": 1796019649
  },
  "protocol": 1
}
```

### Subscribing to Channels
Send JSON frames to subscribe to market or account feeds:

```json
{ "type": "subscribe", "channel": { "kind": "market", "market": "0x<poolId>" } }
```

Events are pushed directly from transactional PostgreSQL `LISTEN/NOTIFY` emitted atomically inside the indexer commit transaction.

---

## Rate Limiting & CORS

- Public read endpoints enforce per-IP token-bucket rate limits (honoring `X-Forwarded-For` when `API_TRUST_PROXY=true`).
- Cross-origin requests are restricted to explicit bare origins configured in `API_ALLOWED_ORIGINS`.
- Internal Prometheus metrics are served on separate non-public ports (`9101`–`9104`) and are never exposed on public API domains.
