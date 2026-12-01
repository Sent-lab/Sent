import { createPublicClient, http, type PublicClient } from "viem";
import {
  ELYSIUM_MAINNET_RPC,
  ELYSIUM_TESTNET_CHAIN_ID,
  ELYSIUM_TESTNET_RPC,
  UNISWAP_V4_99901,
} from "@sent/config";

const clients = new Map<number, PublicClient>();

/**
 * Shared singleton Elysium PublicClient with Multicall3 batching enabled.
 * Collapses parallel readContract calls into 1 HTTP eth_call so browser polling
 * never exhausts Elysium's public RPC rate limit or starves MetaMask signing.
 */
export function getElysiumPublicClient(chainId: number): PublicClient {
  const existing = clients.get(chainId);
  if (existing) return existing;
  const rpcUrl = chainId === ELYSIUM_TESTNET_CHAIN_ID ? ELYSIUM_TESTNET_RPC : ELYSIUM_MAINNET_RPC;
  const client = createPublicClient({
    transport: http(rpcUrl, { retryCount: 2, retryDelay: 400 }),
    batch: {
      multicall: {
        batchSize: 1024,
        wait: 32,
      },
    },
    chain: {
      id: chainId,
      name: chainId === ELYSIUM_TESTNET_CHAIN_ID ? "Kinetiq Elysium Testnet" : "Kinetiq Elysium",
      nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
      rpcUrls: { default: { http: [rpcUrl] } },
      contracts: {
        multicall3: { address: UNISWAP_V4_99901.multicall3 },
      },
    },
  });
  clients.set(chainId, client);
  return client;
}
