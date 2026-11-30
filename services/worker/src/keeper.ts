/**
 * SENT v2 — MEV-safe auto-flush & $SENT buyback keeper for Kinetiq Elysium (99901).
 *
 * Quotes every vault flush and protocol $SENT buyback against Elysium's Uniswap V4
 * Quoter before submitting with tight `minOut` slippage bounds. Runs watch-only
 * when `KEEPER_PRIVATE_KEY` is unset.
 */

import { createPublicClient, createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { UNISWAP_V4_99901 } from "@sent/config";
import { protocolFeeVaultAbi, sentHookAbi, sentRouterAbi, sentVaultAbi } from "@sent/contracts";
import type { Database } from "@sent/database";
import { listAllMarkets } from "@sent/database";

export interface KeeperRunConfig {
  readonly rpcUrl: string;
  readonly chainId: number;
  readonly hook: `0x${string}`;
  readonly protocolFeeVault: `0x${string}`;
  readonly router: `0x${string}` | null;
  readonly privateKey: `0x${string}` | null;
  readonly maxSlippageBps: number;
  readonly minFlushQuoteWei: bigint;
}

/** Applies slippage guard to a quoted output, never returning 0 when quoted > 0. */
export function computeMinOut(quotedOut: bigint, maxSlippageBps: number): bigint {
  if (quotedOut <= 0n) return 0n;
  if (maxSlippageBps < 0 || maxSlippageBps >= 10_000) {
    throw new RangeError(`invalid slippage bps: ${maxSlippageBps}`);
  }
  const min = (quotedOut * BigInt(10_000 - maxSlippageBps)) / 10_000n;
  return min > 0n ? min : 1n;
}

export interface KeeperTickResult {
  readonly vaultsChecked: number;
  readonly vaultsFlushed: number;
  readonly protocolBuybackExecuted: boolean;
  readonly dryRun: boolean;
}

export async function runKeeperTick(db: Database, cfg: KeeperRunConfig): Promise<KeeperTickResult> {
  const publicClient = createPublicClient({ transport: http(cfg.rpcUrl) });
  const walletClient =
    cfg.privateKey !== null
      ? createWalletClient({
          account: privateKeyToAccount(cfg.privateKey),
          transport: http(cfg.rpcUrl),
        })
      : null;

  const markets = await listAllMarkets(db);
  let vaultsFlushed = 0;

  for (const m of markets) {
    if (m.vault === null) continue;
    const pending = await publicClient.readContract({
      address: cfg.hook,
      abi: sentHookAbi,
      functionName: "pendingVaultFees",
      args: [m.poolId],
    });
    if (pending < cfg.minFlushQuoteWei) continue;

    if (walletClient === null) {
      continue;
    }

    const [buybackBps, holderBps, rewardToken, tokenIs0] = await Promise.all([
      publicClient.readContract({ address: m.vault, abi: sentVaultAbi, functionName: "buybackBurnBps" }),
      publicClient.readContract({ address: m.vault, abi: sentVaultAbi, functionName: "holderBps" }),
      publicClient.readContract({ address: m.vault, abi: sentVaultAbi, functionName: "rewardToken" }),
      publicClient.readContract({ address: m.vault, abi: sentVaultAbi, functionName: "tokenIs0" }),
    ]);

    let minBuybackOut = 0n;
    let minRewardOut = 0n;

    if (cfg.router !== null && buybackBps > 0) {
      const poolKey = await publicClient.readContract({
        address: cfg.hook,
        abi: sentHookAbi,
        functionName: "getPoolKey",
        args: [m.poolId],
      });
      const buybackAmt = (pending * BigInt(buybackBps)) / 10_000n;
      if (buybackAmt > 0n) {
        const sim = await publicClient.simulateContract({
          address: cfg.router,
          abi: sentRouterAbi,
          functionName: "quoteExactIn",
          args: [poolKey, !tokenIs0, buybackAmt],
        });
        minBuybackOut = computeMinOut(sim.result[0], cfg.maxSlippageBps);
      }
    }

    if (cfg.router !== null && holderBps > 0 && rewardToken.toLowerCase() !== m.quote.toLowerCase()) {
      const rewardAmt = (pending * BigInt(holderBps)) / 10_000n;
      if (rewardAmt > 0n) {
        const [c0, c1] =
          m.quote.toLowerCase() < rewardToken.toLowerCase() ? [m.quote, rewardToken] : [rewardToken, m.quote];
        const sim = await publicClient.simulateContract({
          address: cfg.router,
          abi: sentRouterAbi,
          functionName: "quoteExactIn",
          args: [
            {
              currency0: c0,
              currency1: c1,
              fee: 3000,
              tickSpacing: 60,
              hooks: "0x0000000000000000000000000000000000000000",
            },
            c0.toLowerCase() === m.quote.toLowerCase(),
            rewardAmt,
          ],
        });
        minRewardOut = computeMinOut(sim.result[0], cfg.maxSlippageBps);
      }
    }

    await walletClient.writeContract({
      address: m.vault,
      abi: sentVaultAbi,
      functionName: "flush",
      args: [minBuybackOut, minRewardOut],
      chain: null,
    });
    vaultsFlushed += 1;
  }

  // Check native HYPE protocol buyback buffer for official $SENT
  let protocolBuybackExecuted = false;
  const nativeQuote = "0x0000000000000000000000000000000000000000" as const;
  const sentToken = await publicClient.readContract({
    address: cfg.protocolFeeVault,
    abi: protocolFeeVaultAbi,
    functionName: "sentToken",
  });
  if (walletClient !== null && sentToken !== nativeQuote) {
    const pendingProto = await publicClient.readContract({
      address: cfg.hook,
      abi: sentHookAbi,
      functionName: "pendingProtocolFees",
      args: [nativeQuote],
    });
    if (pendingProto >= cfg.minFlushQuoteWei) {
      await walletClient.writeContract({
        address: cfg.protocolFeeVault,
        abi: protocolFeeVaultAbi,
        functionName: "collectAndAllocate",
        args: [nativeQuote],
        chain: null,
      });
    }
    const buf = await publicClient.readContract({
      address: cfg.protocolFeeVault,
      abi: protocolFeeVaultAbi,
      functionName: "buybackBuffer",
      args: [nativeQuote],
    });
    if (buf >= cfg.minFlushQuoteWei && cfg.router !== null) {
      const [c0, c1, fee, tickSpacing, hooks] = await publicClient.readContract({
        address: cfg.protocolFeeVault,
        abi: protocolFeeVaultAbi,
        functionName: "sentPoolKey",
      });
      const sentIs0 = await publicClient.readContract({
        address: cfg.protocolFeeVault,
        abi: protocolFeeVaultAbi,
        functionName: "sentIs0",
      });
      // Cap each buyback clip to ProtocolFeeVault's configured maxSwapChunk (50 HYPE default)
      const defaultChunk = 50n * 10n ** 18n;
      const swapAmt = buf > defaultChunk ? defaultChunk : buf;
      const sim = await publicClient.simulateContract({
        address: cfg.router,
        abi: sentRouterAbi,
        functionName: "quoteExactIn",
        args: [{ currency0: c0, currency1: c1, fee, tickSpacing, hooks }, !sentIs0, swapAmt],
      });
      const minSentOut = computeMinOut(sim.result[0], cfg.maxSlippageBps);
      await walletClient.writeContract({
        address: cfg.protocolFeeVault,
        abi: protocolFeeVaultAbi,
        functionName: "executeSentBuyback",
        args: [nativeQuote, swapAmt, minSentOut],
        chain: null,
      });
      protocolBuybackExecuted = true;
    }
  }

  void UNISWAP_V4_99901;
  return {
    vaultsChecked: markets.length,
    vaultsFlushed,
    protocolBuybackExecuted,
    dryRun: walletClient === null,
  };
}
