/**
 * SENT v2 — validated runtime environment loading for Elysium (99901 / 99801).
 */

import { ELYSIUM_MAINNET_CHAIN_ID } from "./chain.ts";

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

type Env = Record<string, string | undefined>;

function required(env: Env, key: string): string {
  const value = env[key];
  if (value === undefined || value.trim() === "") {
    throw new ConfigError(`${key} is required and was not set`);
  }
  return value.trim();
}

function optional(env: Env, key: string, fallback: string): string {
  const value = env[key];
  return value === undefined || value.trim() === "" ? fallback : value.trim();
}

function integer(env: Env, key: string, fallback: number): number {
  const raw = env[key];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = raw.trim();
  if (!/^-?\d+$/.test(value)) {
    throw new ConfigError(`${key} must be a whole number, got "${raw}"`);
  }
  return Number(value);
}

function boolean(env: Env, key: string, fallback: boolean): boolean {
  const raw = env[key];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = raw.trim().toLowerCase();
  if (value === "true") return true;
  if (value === "false") return false;
  throw new ConfigError(`${key} must be "true" or "false", got "${raw}"`);
}

function address(env: Env, key: string): `0x${string}` {
  const value = required(env, key);
  if (!/^0x[0-9a-fA-F]{40}$/.test(value)) {
    throw new ConfigError(`${key} must be a 20-byte hex address, got "${value}"`);
  }
  return value.toLowerCase() as `0x${string}`;
}

function optionalAddress(env: Env, key: string): `0x${string}` | null {
  const raw = env[key];
  if (raw === undefined || raw.trim() === "") return null;
  const value = raw.trim();
  if (!/^0x[0-9a-fA-F]{40}$/.test(value)) {
    throw new ConfigError(`${key} must be a 20-byte hex address, got "${value}"`);
  }
  return value.toLowerCase() as `0x${string}`;
}

function url(env: Env, key: string, fallback?: string): string {
  const value = fallback === undefined ? required(env, key) : optional(env, key, fallback);
  try {
    new URL(value);
  } catch {
    throw new ConfigError(`${key} must be a URL, got "${value}"`);
  }
  return value;
}

function origins(env: Env, key: string): readonly string[] {
  const raw = env[key];
  if (raw === undefined || raw.trim() === "") return [];
  return raw.split(",").map((entry) => {
    const value = entry.trim();
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      throw new ConfigError(`${key} entry "${value}" is not a URL`);
    }
    if (parsed.origin !== value) {
      throw new ConfigError(`${key} entry "${value}" must be a bare origin like "${parsed.origin}"`);
    }
    return value;
  });
}

export interface DatabaseEnv {
  readonly connectionString: string;
  readonly maxConnections: number;
  readonly statementTimeoutMs: number;
}

export interface ChainEnv {
  readonly rpcUrl: string;
  readonly chainId: number;
  readonly factory: `0x${string}`;
  readonly hook: `0x${string}`;
  readonly protocolFeeVault: `0x${string}`;
  readonly router: `0x${string}` | null;
  readonly startBlock: bigint;
  readonly confirmations: number;
}

export function databaseEnv(env: Env = process.env): DatabaseEnv {
  return {
    connectionString: required(env, "DATABASE_URL"),
    maxConnections: integer(env, "DATABASE_MAX_CONNECTIONS", 10),
    statementTimeoutMs: integer(env, "DATABASE_STATEMENT_TIMEOUT_MS", 15_000),
  };
}

export function chainEnv(env: Env = process.env): ChainEnv {
  const chainId = integer(env, "CHAIN_ID", ELYSIUM_MAINNET_CHAIN_ID);
  const startBlock = integer(env, "START_BLOCK", 0);
  if (startBlock < 0) throw new ConfigError(`START_BLOCK must not be negative, got ${startBlock}`);

  const confirmations = integer(env, "CONFIRMATIONS", 4);
  if (confirmations < 1) {
    throw new ConfigError(`CONFIRMATIONS must be at least 1, got ${confirmations}`);
  }

  return {
    rpcUrl: url(env, "RPC_URL"),
    chainId,
    factory: address(env, "FACTORY_ADDRESS"),
    hook: address(env, "HOOK_ADDRESS"),
    protocolFeeVault: address(env, "PROTOCOL_FEE_VAULT_ADDRESS"),
    router: optionalAddress(env, "ROUTER_ADDRESS"),
    startBlock: BigInt(startBlock),
    confirmations,
  };
}

export interface ApiEnv {
  readonly port: number;
  readonly host: string;
  readonly refreshIntervalMs: number;
  readonly allowedOrigins: readonly string[];
  readonly trustProxy: boolean;
}

export function apiEnv(env: Env = process.env): ApiEnv {
  return {
    port: integer(env, "API_PORT", integer(env, "PORT", 8080)),
    host: optional(env, "API_HOST", "0.0.0.0"),
    refreshIntervalMs: integer(env, "API_REFRESH_INTERVAL_MS", 2_000),
    allowedOrigins: origins(env, "API_ALLOWED_ORIGINS"),
    trustProxy: boolean(env, "API_TRUST_PROXY", false),
  };
}

export interface RealtimeEnv {
  readonly port: number;
  readonly host: string;
  readonly replayCapacity: number;
  readonly heartbeatMs: number;
  readonly flushMs: number;
}

export function realtimeEnv(env: Env = process.env): RealtimeEnv {
  return {
    port: integer(env, "REALTIME_PORT", integer(env, "PORT", 8081)),
    host: optional(env, "REALTIME_HOST", "0.0.0.0"),
    replayCapacity: integer(env, "REALTIME_REPLAY_CAPACITY", 8_192),
    heartbeatMs: integer(env, "REALTIME_HEARTBEAT_MS", 30_000),
    flushMs: integer(env, "REALTIME_FLUSH_MS", 50),
  };
}

export interface KeeperEnv {
  readonly pollIntervalMs: number;
  readonly privateKey: `0x${string}` | null;
  readonly maxSlippageBps: number;
  readonly minFlushQuoteWei: bigint;
  readonly minFlushUsd: number;
}

export function keeperEnv(env: Env = process.env): KeeperEnv {
  const raw = env.KEEPER_PRIVATE_KEY;
  let privateKey: `0x${string}` | null = null;
  if (raw !== undefined && raw !== "") {
    if (!/^0x[0-9a-fA-F]{64}$/.test(raw)) {
      throw new ConfigError("KEEPER_PRIVATE_KEY must be 0x followed by 64 hex characters");
    }
    privateKey = raw as `0x${string}`;
  }
  const maxSlippageBps = integer(env, "KEEPER_MAX_SLIPPAGE_BPS", 150);
  if (maxSlippageBps < 1 || maxSlippageBps > 2000) {
    throw new ConfigError(`KEEPER_MAX_SLIPPAGE_BPS must be 1..2000, got ${maxSlippageBps}`);
  }
  const rawUsd = env.KEEPER_MIN_FLUSH_USD;
  const minFlushUsd = rawUsd === undefined || rawUsd === "" ? 5 : Number(rawUsd);
  if (!Number.isFinite(minFlushUsd) || minFlushUsd < 0) {
    throw new ConfigError(`KEEPER_MIN_FLUSH_USD must be a non-negative number, got ${rawUsd}`);
  }
  return {
    pollIntervalMs: integer(env, "KEEPER_POLL_INTERVAL_MS", 10_000),
    privateKey,
    maxSlippageBps,
    minFlushQuoteWei: BigInt(optional(env, "KEEPER_MIN_FLUSH_QUOTE_WEI", "10000000000000000")), // 0.01 fallback (18-dec)
    minFlushUsd,
  };
}

export function loadAll<T extends Record<string, () => unknown>>(
  loaders: T,
): { [K in keyof T]: ReturnType<T[K]> } {
  const result: Record<string, unknown> = {};
  const problems: string[] = [];

  for (const [name, load] of Object.entries(loaders)) {
    try {
      result[name] = load();
    } catch (error) {
      problems.push(error instanceof ConfigError ? error.message : String(error));
    }
  }

  if (problems.length > 0) {
    throw new ConfigError(`configuration is incomplete:\n  - ${problems.join("\n  - ")}`);
  }

  return result as { [K in keyof T]: ReturnType<T[K]> };
}
