# SENT v2 Production Runbook (Kinetiq Elysium `99901`)

Single-host Docker topology defined in `infra/docker/docker-compose.public.yml`, running PostgreSQL 16, `indexer`, `api`, `realtime`, `worker` (candle aggregator + opt-in MEV-safe V4 keeper), Next.js `web`, and Caddy automatic HTTPS/WSS.

## Live Mainnet Contracts (`99901`, deployed at block `13307707`)

- `SentFactory`: `0xDceAAdD0783Fd9f2528b45F74f0F525ada41D8b7`
- `SentHook`: `0x2709627671f0E3E791e1296738b54f7e06046acc`
- `SentRouter`: `0x68cB326A82eEaf9C2bB0d17F8Bb44110A906CD7D`
- `ProtocolFeeVault`: `0x0B2cDEE782bBea1e812c50a23567C430F9067246`
- `SentVault` (EIP-1167 impl): `0xf6347859cC23ccdc8cDB5761E0CEC25A05B2102D`

## Before provisioning a host

Provision a Linux VM (2+ vCPU, 4 GB RAM, 40+ GB SSD) with Docker Engine + Docker Compose plugin and open inbound TCP `80`/`443` (plus UDP `443`). Point DNS A records for `WEB_DOMAIN`, `API_DOMAIN`, and `REALTIME_DOMAIN` to the host. Do not expose Postgres (`5432`) or internal metrics ports (`9101`, `9103`, `9104`) publicly.

For production traffic, set `RPC_URL` to a keyed Elysium `99901` endpoint (Conduit, Chainstack, GetBlock, or BlockPI) rather than the rate-limited public endpoint.

## Configure and start

Keep the runtime env file outside the repository:

```bash
mkdir -p /opt/sent
install -m 600 infra/deployment/.env.public.example /opt/sent/.env
```

Edit `/opt/sent/.env`:
- Generate `POSTGRES_PASSWORD` as 64 lowercase hex characters (`openssl rand -hex 32`).
- Set `WEB_DOMAIN`, `API_DOMAIN`, `REALTIME_DOMAIN`, and your keyed `RPC_URL`.
- Leave `KEEPER_PRIVATE_KEY` blank for watch-only startup; provision a dedicated low-balance keeper key (with `SentFactory.setKeeper` / `ProtocolFeeVault.setCoreAddresses` authorization) only when enabling automated MEV-safe vault flushes and `$SENT` buybacks.

Validate and boot the full stack:

```bash
docker compose --env-file /opt/sent/.env -f infra/docker/docker-compose.public.yml config --quiet
docker compose --env-file /opt/sent/.env -f infra/docker/docker-compose.public.yml up -d --build
docker compose --env-file /opt/sent/.env -f infra/docker/docker-compose.public.yml ps
```

## Verify and operate

- Check `https://$API_DOMAIN/health`, `https://$API_DOMAIN/v1/config`, `https://$API_DOMAIN/v1/flywheel`, and `https://$WEB_DOMAIN/healthz`.
- Verify indexer catch-up from block `13307707` inside the container:
  ```bash
  docker compose --env-file /opt/sent/.env -f infra/docker/docker-compose.public.yml \
    exec -T indexer wget -qO- http://127.0.0.1:9101/metrics | grep sent_indexer
  ```
- Back up PostgreSQL daily off-host (`infra/deployment/RECOVERY.md`). Because all tables are pure projections of chain logs, a fresh database can always be rebuilt by replaying from `START_BLOCK=13307707`.
