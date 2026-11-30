"use client";

/**
 * SENT v2 — global shared EIP-1193/EIP-6963 wallet store targeting Kinetiq Elysium (99901).
 */

import { useSyncExternalStore } from "react";
import { ELYSIUM_MAINNET_CHAIN_ID, ELYSIUM_MAINNET_RPC, ELYSIUM_TESTNET_CHAIN_ID, ELYSIUM_TESTNET_RPC } from "@sent/config";
import type { TransactionIntent } from "@sent/sdk";
import { discoverInjectedWallets, type Eip1193Provider } from "./injectedWallets.ts";

export const CHAIN_ID = Number(process.env.NEXT_PUBLIC_CHAIN_ID || ELYSIUM_MAINNET_CHAIN_ID);

export type ReceiptStatus = "confirmed" | "reverted" | "timeout";

export interface WalletSnapshot {
  readonly available: boolean;
  readonly address: `0x${string}` | null;
  readonly chainId: number | null;
  readonly wrongChain: boolean;
  readonly connecting: boolean;
  readonly error: string | null;
  readonly walletName: string | null;
}

const listeners = new Set<() => void>();
let activeProvider: Eip1193Provider | null = null;
let initPromise: Promise<void> | null = null;

let snapshot: WalletSnapshot = {
  available: false,
  address: null,
  chainId: null,
  wrongChain: false,
  connecting: false,
  error: null,
  walletName: null,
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

function initProvider(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (initPromise !== null) return initPromise;

  initPromise = (async () => {
    const wallets = await discoverInjectedWallets(window.ethereum as Eip1193Provider | undefined);
    const chosen = wallets.find((w) => w.name.toLowerCase().includes("metamask")) ?? wallets[0];
    if (!chosen) return;
    activeProvider = chosen.provider;
    emit({ available: true, walletName: chosen.name });

    try {
      const [accounts, rawChain] = await Promise.all([
        activeProvider.request({ method: "eth_accounts" }) as Promise<string[]>,
        activeProvider.request({ method: "eth_chainId" }) as Promise<string>,
      ]);
      const cid = parseChainId(rawChain);
      const addr = accounts?.[0] ? (accounts[0].toLowerCase() as `0x${string}`) : null;
      emit({ address: addr, chainId: cid, wrongChain: cid !== null && cid !== CHAIN_ID });
    } catch {
      // Ignore passive read errors on locked wallets
    }

    activeProvider.on?.("accountsChanged", (accs: unknown) => {
      const list = Array.isArray(accs) ? (accs as string[]) : [];
      emit({ address: list[0] ? (list[0].toLowerCase() as `0x${string}`) : null, error: null });
    });
    activeProvider.on?.("chainChanged", (raw: unknown) => {
      const cid = parseChainId(raw);
      emit({ chainId: cid, wrongChain: cid !== null && cid !== CHAIN_ID, error: null });
    });
  })();

  return initPromise;
}

async function connectWallet(): Promise<void> {
  await initProvider();
  if (!activeProvider) {
    emit({ error: "No EVM wallet detected. Install MetaMask or Rabby." });
    return;
  }
  emit({ connecting: true, error: null });
  try {
    const [accounts, rawChain] = await Promise.all([
      activeProvider.request({ method: "eth_requestAccounts" }) as Promise<string[]>,
      activeProvider.request({ method: "eth_chainId" }) as Promise<string>,
    ]);
    const cid = parseChainId(rawChain);
    const addr = accounts?.[0] ? (accounts[0].toLowerCase() as `0x${string}`) : null;
    emit({ address: addr, chainId: cid, wrongChain: cid !== null && cid !== CHAIN_ID, connecting: false });
  } catch (err) {
    emit({ connecting: false, error: err instanceof Error ? err.message : "Wallet connection rejected" });
  }
}

async function switchToChain(targetChainId: number = CHAIN_ID): Promise<void> {
  await initProvider();
  if (!activeProvider) return;
  const hexChainId = `0x${targetChainId.toString(16)}`;
  try {
    await activeProvider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hexChainId }] });
  } catch (err: unknown) {
    const code = typeof err === "object" && err !== null && "code" in err ? (err as { code?: number }).code : undefined;
    if (code === 4902) {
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
  if (!activeProvider) return "timeout";
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const receipt = (await activeProvider.request({
        method: "eth_getTransactionReceipt",
        params: [txHash],
      })) as { status?: string } | null;
      if (receipt !== null) {
        return receipt.status === "0x1" ? "confirmed" : "reverted";
      }
    } catch {
      // Transient RPC poll error — keep polling until deadline
    }
    await new Promise((r) => setTimeout(r, 400));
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
};

export function useWallet() {
  const state = useSyncExternalStore(subscribe, () => snapshot, () => SERVER_SNAPSHOT);
  return {
    ...state,
    connect: connectWallet,
    switchChain: () => switchToChain(CHAIN_ID),
    clearError: clearWalletError,
    sendIntent,
    waitForReceipt,
  };
}
