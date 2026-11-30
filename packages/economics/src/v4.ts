/**
 * SENT v2 — canonical Uniswap V4 tick, price, and graduation math (Elysium 99901).
 *
 * Exact parity with `SentFactory.sol` and `SentHook.sol`.
 */

export const TOTAL_SUPPLY_TOKENS = 1_000_000_000;
export const TOTAL_SUPPLY_WEI = 1_000_000_000n * 10n ** 18n;

/**
 * Compute price of 1 whole token denominated in whole quote units from a Uniswap V4 tick.
 *
 * When `tokenIs0 === false` (e.g. quote = HYPE `0x0`, token = currency1):
 *   pool ratio `amount1 / amount0` = token_wei / quote_wei = 1.0001^tick.
 *   Therefore `quote_per_token = 1.0001^(-tick) * 10^(18 - quoteDecimals)`.
 *
 * When `tokenIs0 === true` (token = currency0, quote = currency1):
 *   pool ratio `amount1 / amount0` = quote_wei / token_wei = 1.0001^tick.
 *   Therefore `quote_per_token = 1.0001^(tick) * 10^(18 - quoteDecimals)`.
 */
export function tickToPriceQuotePerToken(
  tick: number,
  quoteDecimals: number,
  tokenIs0: boolean,
): number {
  const signedTick = tokenIs0 ? tick : -tick;
  return Math.pow(1.0001, signedTick) * Math.pow(10, 18 - quoteDecimals);
}

/** Market cap denominated in whole quote units (price * 1B supply). */
export function tickToMarketCapQuote(
  tick: number,
  quoteDecimals: number,
  tokenIs0: boolean,
): number {
  return tickToPriceQuotePerToken(tick, quoteDecimals, tokenIs0) * TOTAL_SUPPLY_TOKENS;
}

/**
 * Graduation progress in basis points (`0..10000`) matching `SentHook.afterSwap`.
 *
 * - When `tokenIs0 === false`: buying moves tick DOWN from `startTick` toward `graduationTick`.
 * - When `tokenIs0 === true`: buying moves tick UP from `startTick` toward `graduationTick`.
 */
export function graduationProgressBps(
  currentTick: number,
  startTick: number,
  graduationTick: number,
  tokenIs0: boolean,
): number {
  const span = tokenIs0 ? graduationTick - startTick : startTick - graduationTick;
  if (span <= 0) return 0;
  const moved = tokenIs0 ? currentTick - startTick : startTick - currentTick;
  if (moved <= 0) return 0;
  if (moved >= span) return 10_000;
  return Math.floor((moved * 10_000) / span);
}

export function isGraduatedTick(
  currentTick: number,
  graduationTick: number,
  tokenIs0: boolean,
): boolean {
  return tokenIs0 ? currentTick >= graduationTick : currentTick <= graduationTick;
}

export interface DevBuyEstimate {
  readonly tokensOut: number;
  readonly supplyPct: number;
  readonly openingPriceQuote: number;
  readonly openingMcapQuote: number;
  readonly graduationMcapQuote: number;
  readonly postBuyPriceQuote: number;
  readonly postBuyMcapQuote: number;
  readonly priceImpactPct: number;
  readonly protocolFeeQuote: number;
  readonly devHoldWarning: boolean;
}

/**
 * Exact constant-liquidity Uniswap V4 single-sided Dev Buy estimate matching `SentFactory.launch`.
 *
 * Dev Buy is exempt from creator tax & anti-sniper fees; only `protocolFeePips` (0.40%) applies.
 */
export function estimateDevBuyOnV4(params: {
  readonly quoteIs0StartTick: number;
  readonly curveSpan: number;
  readonly graduationTicks: number;
  readonly quoteDecimals: number;
  readonly devBuyQuote: number;
  readonly protocolFeePips?: number;
}): DevBuyEstimate {
  const protocolFeePips = params.protocolFeePips ?? 4_000;
  const openingPriceQuote = tickToPriceQuotePerToken(params.quoteIs0StartTick, params.quoteDecimals, false);
  const openingMcapQuote = openingPriceQuote * TOTAL_SUPPLY_TOKENS;
  const graduationMcapQuote =
    tickToPriceQuotePerToken(params.quoteIs0StartTick - params.graduationTicks, params.quoteDecimals, false) *
    TOTAL_SUPPLY_TOKENS;

  if (!Number.isFinite(params.devBuyQuote) || params.devBuyQuote <= 0) {
    return {
      tokensOut: 0,
      supplyPct: 0,
      openingPriceQuote,
      openingMcapQuote,
      graduationMcapQuote,
      postBuyPriceQuote: openingPriceQuote,
      postBuyMcapQuote: openingMcapQuote,
      priceImpactPct: 0,
      protocolFeeQuote: 0,
      devHoldWarning: false,
    };
  }

  const sqrtStart = Math.sqrt(openingPriceQuote);
  const sqrtEnd = sqrtStart * Math.pow(1.0001, params.curveSpan / 2);
  const invSpan = 1 / sqrtStart - 1 / sqrtEnd;
  const liquidity = TOTAL_SUPPLY_TOKENS / invSpan;

  const protocolFeeQuote = (params.devBuyQuote * protocolFeePips) / 1_000_000;
  const netQuote = Math.max(0, params.devBuyQuote - protocolFeeQuote);

  const sqrtAfter = Math.min(sqrtEnd, sqrtStart + netQuote / liquidity);
  const tokensOut = Math.max(0, Math.min(TOTAL_SUPPLY_TOKENS, liquidity * (1 / sqrtStart - 1 / sqrtAfter)));
  const supplyPct = (tokensOut / TOTAL_SUPPLY_TOKENS) * 100;
  const postBuyPriceQuote = sqrtAfter * sqrtAfter;
  const postBuyMcapQuote = postBuyPriceQuote * TOTAL_SUPPLY_TOKENS;
  const priceImpactPct = openingPriceQuote > 0 ? ((postBuyPriceQuote - openingPriceQuote) / openingPriceQuote) * 100 : 0;

  return {
    tokensOut,
    supplyPct,
    openingPriceQuote,
    openingMcapQuote,
    graduationMcapQuote,
    postBuyPriceQuote,
    postBuyMcapQuote,
    priceImpactPct,
    protocolFeeQuote,
    devHoldWarning: supplyPct > 10,
  };
}
