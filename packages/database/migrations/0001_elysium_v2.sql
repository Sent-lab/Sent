-- SENT v2 — Kinetiq Elysium (99901 / 99801) Uniswap V4 projection schema.
-- Every table is derived from on-chain events and can be rebuilt by replaying logs.

CREATE TABLE IF NOT EXISTS indexer_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  last_processed_block BIGINT NOT NULL,
  last_processed_hash BYTEA,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS blocks (
  number BIGINT PRIMARY KEY,
  hash BYTEA NOT NULL,
  parent_hash BYTEA NOT NULL,
  timestamp BIGINT NOT NULL,
  finalized BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS markets (
  pool_id BYTEA PRIMARY KEY,
  token BYTEA NOT NULL UNIQUE,
  vault BYTEA,
  creator BYTEA NOT NULL,
  quote BYTEA NOT NULL,
  quote_decimals SMALLINT NOT NULL DEFAULT 18,
  reward_token BYTEA NOT NULL,
  token_is_0 BOOLEAN NOT NULL,
  name TEXT NOT NULL,
  symbol TEXT NOT NULL,
  metadata_uri TEXT NOT NULL DEFAULT '',
  creator_fee_pips INTEGER NOT NULL,
  protocol_fee_pips INTEGER NOT NULL DEFAULT 4000,
  early_buy_fee_start_pips INTEGER NOT NULL DEFAULT 0,
  early_buy_fee_window INTEGER NOT NULL DEFAULT 0,
  fee_locked BOOLEAN NOT NULL DEFAULT FALSE,
  creator_bps SMALLINT NOT NULL DEFAULT 0,
  buyback_burn_bps SMALLINT NOT NULL DEFAULT 0,
  holder_bps SMALLINT NOT NULL DEFAULT 0,
  start_tick INTEGER NOT NULL,
  graduation_tick INTEGER NOT NULL,
  current_tick INTEGER NOT NULL,
  graduated BOOLEAN NOT NULL DEFAULT FALSE,
  graduated_at BIGINT,
  volume_quote NUMERIC(78, 0) NOT NULL DEFAULT 0,
  total_burned NUMERIC(78, 0) NOT NULL DEFAULT 0,
  total_dividends NUMERIC(78, 0) NOT NULL DEFAULT 0,
  swap_count INTEGER NOT NULL DEFAULT 0,
  launched_at BIGINT NOT NULL,
  launched_at_block BIGINT NOT NULL,
  last_block BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_markets_launched ON markets (launched_at DESC);
CREATE INDEX IF NOT EXISTS idx_markets_volume ON markets (volume_quote DESC);
CREATE INDEX IF NOT EXISTS idx_markets_graduated ON markets (graduated, launched_at DESC);
CREATE INDEX IF NOT EXISTS idx_markets_holder_bps ON markets (holder_bps DESC) WHERE holder_bps > 0;

CREATE TABLE IF NOT EXISTS swaps (
  block_number BIGINT NOT NULL,
  log_index INTEGER NOT NULL,
  tx_hash BYTEA NOT NULL,
  pool_id BYTEA NOT NULL REFERENCES markets (pool_id) ON DELETE CASCADE,
  sender BYTEA NOT NULL,
  is_buy BOOLEAN NOT NULL,
  quote_amount NUMERIC(78, 0) NOT NULL,
  token_amount NUMERIC(78, 0) NOT NULL,
  protocol_fee NUMERIC(78, 0) NOT NULL,
  vault_fee NUMERIC(78, 0) NOT NULL,
  tick_after INTEGER NOT NULL,
  price_wad NUMERIC(78, 0) NOT NULL,
  timestamp BIGINT NOT NULL,
  PRIMARY KEY (block_number, log_index)
);

CREATE INDEX IF NOT EXISTS idx_swaps_pool_time ON swaps (pool_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_swaps_sender ON swaps (sender, timestamp DESC);

CREATE TABLE IF NOT EXISTS vault_events (
  block_number BIGINT NOT NULL,
  log_index INTEGER NOT NULL,
  tx_hash BYTEA NOT NULL,
  pool_id BYTEA NOT NULL REFERENCES markets (pool_id) ON DELETE CASCADE,
  kind TEXT NOT NULL, -- 'FLUSH' | 'BUYBACK_BURN' | 'DIVIDENDS_STREAMED' | 'DIVIDENDS_CLAIMED' | 'CREATOR_CLAIMED'
  actor BYTEA,
  asset BYTEA,
  amount_a NUMERIC(78, 0) NOT NULL DEFAULT 0,
  amount_b NUMERIC(78, 0) NOT NULL DEFAULT 0,
  timestamp BIGINT NOT NULL,
  PRIMARY KEY (block_number, log_index)
);

CREATE INDEX IF NOT EXISTS idx_vault_events_pool ON vault_events (pool_id, timestamp DESC);

CREATE TABLE IF NOT EXISTS protocol_flywheel_events (
  block_number BIGINT NOT NULL,
  log_index INTEGER NOT NULL,
  tx_hash BYTEA NOT NULL,
  kind TEXT NOT NULL, -- 'ALLOCATED' | 'SENT_BURNED' | 'MARKETING_WITHDRAWN' | 'TREASURY_WITHDRAWN'
  quote BYTEA NOT NULL,
  amount_a NUMERIC(78, 0) NOT NULL DEFAULT 0,
  amount_b NUMERIC(78, 0) NOT NULL DEFAULT 0,
  amount_c NUMERIC(78, 0) NOT NULL DEFAULT 0,
  timestamp BIGINT NOT NULL,
  PRIMARY KEY (block_number, log_index)
);

CREATE INDEX IF NOT EXISTS idx_flywheel_time ON protocol_flywheel_events (timestamp DESC);

CREATE TABLE IF NOT EXISTS candles (
  pool_id BYTEA NOT NULL REFERENCES markets (pool_id) ON DELETE CASCADE,
  interval_s INTEGER NOT NULL,
  bucket BIGINT NOT NULL,
  open NUMERIC(78, 0) NOT NULL,
  high NUMERIC(78, 0) NOT NULL,
  low NUMERIC(78, 0) NOT NULL,
  close NUMERIC(78, 0) NOT NULL,
  volume NUMERIC(78, 0) NOT NULL,
  trade_count INTEGER NOT NULL,
  PRIMARY KEY (pool_id, interval_s, bucket)
);

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'PENDING',
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  run_after BIGINT NOT NULL,
  last_error TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_jobs_pending ON jobs (status, run_after) WHERE status = 'PENDING';
