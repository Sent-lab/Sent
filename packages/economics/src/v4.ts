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
