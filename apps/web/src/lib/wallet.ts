"use client";

/**
 * SENT v2 — global shared EIP-1193/EIP-6963 wallet store targeting Kinetiq Elysium (99901).
 *
 * Supports multi-wallet EIP-6963 discovery (Rabby, MetaMask, OKX, Coinbase, Rainbow, etc.),
 * explicit wallet selection without silently hijacking MetaMask, persistent preference,
 * and clean disconnect / switch flows.
 */

import { useSyncExternalStore } from "react";
import {
  ELYSIUM_MAINNET_CHAIN_ID,
  ELYSIUM_MAINNET_RPC,
  ELYSIUM_TESTNET_CHAIN_ID,
  ELYSIUM_TESTNET_RPC,
} from "@sent/config";
import type { TransactionIntent } from "@sent/sdk";
import {
  discoverInjectedWallets,
  type DiscoveredWallet,
  type Eip1193Provider,
} from "./injectedWallets.ts";
import { getElysiumPublicClient } from "./rpc.ts";

export const CHAIN_ID = Number(process.env.NEXT_PUBLIC_CHAIN_ID || ELYSIUM_MAINNET_CHAIN_ID);

export type ReceiptStatus = "confirmed" | "reverted" | "timeout";

/** Extracts readable messages from MetaMask/EIP-1193 plain error objects (not instanceof Error). */
export function formatWalletError(err: unknown, fallback = "Transaction failed"): string {
  if (err === null || err === undefined) return fallback;
  if (typeof err === "string" && err.trim()) return err.trim();
  if (typeof err === "object") {
    const e = err as {
      code?: unknown;
      shortMessage?: unknown;
      message?: unknown;
      data?: { message?: unknown; originalError?: { message?: unknown } };
    };
    if (e.code === 4001) return "Rejected in wallet.";
    if (e.code === -32002) return "Wallet request already pending — open MetaMask to confirm.";
    const nested =
      typeof e.data?.originalError?.message === "string"
        ? e.data.originalError.message
        : typeof e.data?.message === "string"
          ? e.data.message
          : typeof e.shortMessage === "string"
            ? e.shortMessage
            : typeof e.message === "string"
              ? e.message
              : "";
    if (nested) {
      const lower = nested.toLowerCase();
      if (lower.includes("rate limit") || lower.includes("429")) {
        return "Elysium RPC rate limit hit — wait 2s and click Confirm & Sign again.";
      }
      if (lower.includes("nonce too low")) {
        return "Wallet nonce out of sync — retry in 1s.";
      }
      if (lower.includes("user rejected") || lower.includes("user denied")) {
        return "Rejected in wallet.";
      }
      return nested.length > 180 ? `${nested.slice(0, 180)}…` : nested;
    }
  }
  return fallback;
}

export interface WalletOption {
  readonly id: string;
  readonly name: string;
  readonly icon?: string;
  readonly rdns?: string;
}

export interface WalletSnapshot {
  readonly available: boolean;
  readonly address: `0x${string}` | null;
  readonly chainId: number | null;
  readonly wrongChain: boolean;
  readonly connecting: boolean;
  readonly error: string | null;
  readonly walletName: string | null;
  readonly walletId: string | null;
  readonly wallets: readonly WalletOption[];
}

const PREF_KEY = "sent.walletPreference";
const DISCONNECTED_KEY = "sent.walletDisconnected";

const listeners = new Set<() => void>();
let discovered: readonly DiscoveredWallet[] = [];
let activeProvider: Eip1193Provider | null = null;
let initPromise: Promise<void> | null = null;

let accountsHandler: ((accs: unknown) => void) | null = null;
let chainHandler: ((raw: unknown) => void) | null = null;

let snapshot: WalletSnapshot = {
  available: false,
  address: null,
  chainId: null,
  wrongChain: false,
  connecting: false,
  error: null,
  walletName: null,
  walletId: null,
  wallets: [],
};

function emit(patch: Partial<WalletSnapshot>): void {
  snapshot = { ...snapshot, ...patch };
  for (const l of listeners) l();
}

function parseChainId(hex: unknown): number | null {
  if (typeof hex !== "string") return null;
  const n = Number.parseInt(hex, 16);
  return Number.isFinite(n) ? n : null;
}

function readStorage(key: string): string | null {
  try {
    return typeof window !== "undefined" ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeStorage(key: string, val: string | null): void {
  try {
    if (typeof window === "undefined") return;
    if (val === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, val);
  } catch {
    // Ignore storage restrictions
  }
}

function detachProviderListeners(): void {
  if (!activeProvider) return;
  if (accountsHandler) {
    activeProvider.removeListener?.("accountsChanged", accountsHandler as (...args: never[]) => void);
    accountsHandler = null;
  }
  if (chainHandler) {
    activeProvider.removeListener?.("chainChanged", chainHandler as (...args: never[]) => void);
    chainHandler = null;
  }
}

function bindProvider(wallet: DiscoveredWallet): void {
  if (activeProvider === wallet.provider && snapshot.walletId === wallet.id) return;
  detachProviderListeners();
  activeProvider = wallet.provider;

  accountsHandler = (accs: unknown) => {
    if (readStorage(DISCONNECTED_KEY) === "1") return;
    const list = Array.isArray(accs) ? (accs as string[]) : [];
    const nextAddr = list[0] ? (list[0].toLowerCase() as `0x${string}`) : null;
    if (nextAddr === null) writeStorage(DISCONNECTED_KEY, "1");
    emit({ address: nextAddr, error: null });
  };
  chainHandler = (raw: unknown) => {
    if (readStorage(DISCONNECTED_KEY) === "1") return;
    const cid = parseChainId(raw);
    emit({ chainId: cid, wrongChain: cid !== null && cid !== CHAIN_ID, error: null });
  };

  activeProvider.on?.("accountsChanged", accountsHandler as (...args: never[]) => void);
  activeProvider.on?.("chainChanged", chainHandler as (...args: never[]) => void);
  emit({ available: true, walletName: wallet.name, walletId: wallet.id });
}

function toWalletOptions(list: readonly DiscoveredWallet[]): WalletOption[] {
  return list.map((w) => ({
    id: w.id,
    name: w.name,
    ...(w.icon ? { icon: w.icon } : {}),
    ...(w.rdns ? { rdns: w.rdns } : {}),
  }));
}

function initProvider(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (initPromise !== null) return initPromise;

  initPromise = (async () => {
    const wallets = await discoverInjectedWallets(window.ethereum as Eip1193Provider | undefined);
    discovered = wallets;
    emit({ available: wallets.length > 0, wallets: toWalletOptions(wallets) });
    if (wallets.length === 0) return;

    const preferred = readStorage(PREF_KEY);
    const chosen =
      (preferred
        ? wallets.find(
            (w) =>
              w.id === preferred ||
              w.rdns === preferred ||
              w.name.toLowerCase() === preferred.toLowerCase(),
          )
        : undefined) ?? wallets[0]!;

    bindProvider(chosen);

    if (readStorage(DISCONNECTED_KEY) === "1") return;

    try {
      const [accounts, rawChain] = await Promise.all([
        chosen.provider.request({ method: "eth_accounts" }) as Promise<string[]>,
        chosen.provider.request({ method: "eth_chainId" }) as Promise<string>,
      ]);
      const cid = parseChainId(rawChain);
      const addr = accounts?.[0] ? (accounts[0].toLowerCase() as `0x${string}`) : null;
      emit({ address: addr, chainId: cid, wrongChain: cid !== null && cid !== CHAIN_ID });
    } catch {
      // Ignore passive read errors on locked wallets
    }
  })();

  return initPromise;
}

async function connectWallet(walletId?: string): Promise<void> {
  await initProvider();
  const target = walletId
    ? discovered.find((w) => w.id === walletId)
    : discovered.find((w) => w.id === snapshot.walletId) ?? discovered[0];

  if (!target) {
    emit({ error: "No EVM wallet detected. Install Rabby, MetaMask, or OKX Wallet." });
    return;
  }

  bindProvider(target);
  writeStorage(PREF_KEY, target.rdns ?? target.id);
  writeStorage(DISCONNECTED_KEY, null);

  emit({ connecting: true, error: null });
  try {
    const [accounts, rawChain] = await Promise.all([
      target.provider.request({ method: "eth_requestAccounts" }) as Promise<string[]>,
      target.provider.request({ method: "eth_chainId" }) as Promise<string>,
    ]);
    const cid = parseChainId(rawChain);
    const addr = accounts?.[0] ? (accounts[0].toLowerCase() as `0x${string}`) : null;
    emit({
      address: addr,
      chainId: cid,
      wrongChain: cid !== null && cid !== CHAIN_ID,
      connecting: false,
    });
  } catch (err) {
    emit({
      connecting: false,
      error: formatWalletError(err, "Wallet connection rejected"),
    });
  }
}

function disconnectWallet(): void {
  writeStorage(DISCONNECTED_KEY, "1");
  detachProviderListeners();
  activeProvider = null;
  emit({
    address: null,
    chainId: null,
    wrongChain: false,
    connecting: false,
    error: null,
  });
}

async function switchToChain(targetChainId: number = CHAIN_ID): Promise<void> {
  await initProvider();
  if (!activeProvider) return;
  const hexChainId = `0x${targetChainId.toString(16)}`;
  try {
    await activeProvider.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: hexChainId }],
    });
  } catch (err: unknown) {
    const errObj = typeof err === "object" && err !== null ? (err as {
      code?: unknown;
      data?: { originalError?: { code?: unknown } };
    }) : null;
    const code = errObj?.code ?? errObj?.data?.originalError?.code;
    if (code === 4902 || code === "4902") {
      const isTestnet = targetChainId === ELYSIUM_TESTNET_CHAIN_ID;
      await activeProvider.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: hexChainId,
            chainName: isTestnet ? "Kinetiq Elysium Testnet" : "Kinetiq Elysium",
            nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
            rpcUrls: [isTestnet ? ELYSIUM_TESTNET_RPC : ELYSIUM_MAINNET_RPC],
            blockExplorerUrls: ["https://elysium.kinetiq.xyz/explorer"],
          },
        ],
      });
    } else {
      throw err;
    }
  }
}

function clearWalletError(): void {
  if (snapshot.error !== null) emit({ error: null });
}

async function sendIntent(intent: TransactionIntent): Promise<`0x${string}`> {
  await initProvider();
  if (!activeProvider || !snapshot.address) {
    throw new Error("Connect your wallet first.");
  }
  const currentChain = parseChainId(await activeProvider.request({ method: "eth_chainId" }));
  if (currentChain !== intent.tx.chainId) {
    await switchToChain(intent.tx.chainId);
    const verifiedChain = parseChainId(await activeProvider.request({ method: "eth_chainId" }));
    if (verifiedChain !== intent.tx.chainId) {
      throw new Error(`Please switch your wallet to Elysium (${intent.tx.chainId}) to sign.`);
    }
  }
  const txHash = (await activeProvider.request({
    method: "eth_sendTransaction",
    params: [
      {
        from: snapshot.address,
        to: intent.tx.to,
        data: intent.tx.data,
        value: `0x${intent.tx.value.toString(16)}`,
      },
    ],
  })) as `0x${string}`;
  return txHash;
}

async function waitForReceipt(txHash: `0x${string}`, timeoutMs = 30_000): Promise<ReceiptStatus> {
  const publicClient = getElysiumPublicClient(CHAIN_ID);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (activeProvider) {
      try {
        const receipt = (await activeProvider.request({
          method: "eth_getTransactionReceipt",
          params: [txHash],
        })) as { status?: string } | null;
        if (receipt !== null) {
          return receipt.status === "0x1" ? "confirmed" : "reverted";
        }
      } catch {
        // Fallback to public RPC below
      }
    }
    try {
      const receipt = await publicClient.getTransactionReceipt({ hash: txHash });
      return receipt.status === "success" ? "confirmed" : "reverted";
    } catch {
      // Receipt not yet mined or transient RPC error — keep polling until deadline
    }
    await new Promise((r) => setTimeout(r, 1_200));
  }
  return "timeout";
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  void initProvider();
  return () => listeners.delete(listener);
}

const SERVER_SNAPSHOT: WalletSnapshot = {
  available: false,
  address: null,
  chainId: null,
  wrongChain: false,
  connecting: false,
  error: null,
  walletName: null,
  walletId: null,
  wallets: [],
};

export function useWallet() {
  const state = useSyncExternalStore(subscribe, () => snapshot, () => SERVER_SNAPSHOT);
  return {
    ...state,
    connect: connectWallet,
    disconnect: disconnectWallet,
    switchChain: () => switchToChain(CHAIN_ID),
    clearError: clearWalletError,
    sendIntent,
    waitForReceipt,
  };
}
