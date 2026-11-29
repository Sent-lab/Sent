/**
 * SENT v2 — pure deterministic event projection for Elysium (99901) Uniswap V4 markets.
 */

import { graduationProgressBps, tickToMarketCapQuote, tickToPriceQuotePerToken } from "@sent/economics";

export interface ProjectedMarket {
  readonly poolId: `0x${string}`;
  readonly token: `0x${string}`;
  readonly vault: `0x${string}` | null;
  readonly creator: `0x${string}`;
  readonly quote: `0x${string}`;
  readonly quoteDecimals: number;
  readonly rewardToken: `0x${string}`;
  readonly tokenIs0: boolean;
  readonly name: string;
  readonly symbol: string;
  creatorFeePips: number;
  feeLocked: boolean;
  readonly creatorBps: number;
  readonly buybackBurnBps: number;
  readonly holderBps: number;
  readonly startTick: number;
  readonly graduationTick: number;
  currentTick: number;
  graduated: boolean;
  volumeQuote: bigint;
  totalBurned: bigint;
  totalDividends: bigint;
  swapCount: number;
}

export interface ProjectionState {
  readonly markets: Map<string, ProjectedMarket>;
  totalSentBurned: bigint;
}

export function createProjectionState(): ProjectionState {
  return { markets: new Map(), totalSentBurned: 0n };
}

export type DomainEvent =
  | {
      kind: "TokenLaunched";
      poolId: `0x${string}`;
      token: `0x${string}`;
      vault: `0x${string}` | null;
      creator: `0x${string}`;
      quote: `0x${string}`;
      quoteDecimals: number;
      rewardToken: `0x${string}`;
      tokenIs0: boolean;
      name: string;
      symbol: string;
      creatorFeePips: number;
      creatorBps: number;
      buybackBurnBps: number;
      holderBps: number;
      startTick: number;
      graduationTick: number;
    }
  | { kind: "HookSwap"; poolId: `0x${string}`; quoteAmount: bigint; tickAfter: number }
  | { kind: "Graduated"; poolId: `0x${string}`; tick: number }
  | { kind: "CreatorFeeLowered"; poolId: `0x${string}`; newFeePips: number }
  | { kind: "CreatorFeeLocked"; poolId: `0x${string}` }
  | { kind: "BuybackBurned"; poolId: `0x${string}`; tokensBurned: bigint }
  | { kind: "DividendsStreamed"; poolId: `0x${string}`; amount: bigint }
  | { kind: "ProtocolSentBurned"; sentBurned: bigint };

export function applyEvent(state: ProjectionState, ev: DomainEvent): void {
  switch (ev.kind) {
    case "TokenLaunched":
      state.markets.set(ev.poolId.toLowerCase(), {
        ...ev,
        feeLocked: false,
        currentTick: ev.startTick,
        graduated: false,
        volumeQuote: 0n,
        totalBurned: 0n,
        totalDividends: 0n,
        swapCount: 0,
      });
      return;
    case "HookSwap": {
      const m = state.markets.get(ev.poolId.toLowerCase());
      if (!m) return;
      m.currentTick = ev.tickAfter;
      m.volumeQuote += ev.quoteAmount;
      m.swapCount += 1;
      return;
    }
    case "Graduated": {
      const m = state.markets.get(ev.poolId.toLowerCase());
      if (!m) return;
      m.graduated = true;
      m.currentTick = ev.tick;
      return;
    }
    case "CreatorFeeLowered": {
      const m = state.markets.get(ev.poolId.toLowerCase());
      if (m) m.creatorFeePips = ev.newFeePips;
      return;
    }
    case "CreatorFeeLocked": {
      const m = state.markets.get(ev.poolId.toLowerCase());
      if (m) m.feeLocked = true;
      return;
    }
    case "BuybackBurned": {
      const m = state.markets.get(ev.poolId.toLowerCase());
      if (m) m.totalBurned += ev.tokensBurned;
      return;
    }
    case "DividendsStreamed": {
      const m = state.markets.get(ev.poolId.toLowerCase());
      if (m) m.totalDividends += ev.amount;
      return;
    }
    case "ProtocolSentBurned":
      state.totalSentBurned += ev.sentBurned;
      return;
  }
}

export function deriveMarketMetrics(m: ProjectedMarket): {
  priceQuote: number;
  marketCapQuote: number;
  graduationBps: number;
} {
  return {
    priceQuote: tickToPriceQuotePerToken(m.currentTick, m.quoteDecimals, m.tokenIs0),
    marketCapQuote: tickToMarketCapQuote(m.currentTick, m.quoteDecimals, m.tokenIs0),
    graduationBps: m.graduated
      ? 10_000
      : graduationProgressBps(m.currentTick, m.startTick, m.graduationTick, m.tokenIs0),
  };
}
