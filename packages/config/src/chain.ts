/**
 * SENT v2 — canonical Kinetiq Elysium (99901 / 99801) chain & address configuration.
 *
 * Single source of truth for chain IDs, Uniswap V4 canonical addresses, curated
 * quote/stock reward tokens, and deployed SENT v2 contract addresses.
 */

export const ELYSIUM_MAINNET_CHAIN_ID = 99901 as const;
export const ELYSIUM_TESTNET_CHAIN_ID = 99801 as const;

export const ELYSIUM_MAINNET_RPC = "https://rpc.elysium.kinetiq.xyz" as const;
export const ELYSIUM_TESTNET_RPC = "https://testnet-rpc.elysium.kinetiq.xyz" as const;

export const NATIVE_HYPE_ADDRESS = "0x0000000000000000000000000000000000000000" as const;
export const DEAD_ADDRESS = "0x000000000000000000000000000000000000dEaD" as const;
export const CREATE2_DEPLOYER = "0x4e59b44847b379578588920cA78FbF26c0B4956C" as const;

/** Verified canonical Uniswap V4 & infra addresses on Kinetiq Elysium Mainnet (99901). */
export const UNISWAP_V4_99901 = {
  poolManager: "0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1" as `0x${string}`,
  stateView: "0x27eD73aE0652fdCf71d6793412A7525f32bE9dfE" as `0x${string}`,
  quoter: "0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5" as `0x${string}`,
  positionManager: "0x1d1C51b9d07fD27d36412A2b66CC23D19Eb3E518" as `0x${string}`,
  universalRouter: "0x1B341FDD55d56F8E08409A2C25DDFad93Eb03C1a" as `0x${string}`,
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3" as `0x${string}`,
  multicall3: "0xcA11bde05977b3631167028862bE2a173976CA11" as `0x${string}`,
} as const;

export type AssetKind = "hype" | "stable" | "crypto" | "stock";

export interface CuratedQuoteAsset {
  readonly symbol: string;
  readonly name: string;
  readonly address: `0x${string}`;
  readonly decimals: number;
  readonly native: boolean;
  readonly kind: AssetKind;
  readonly quoteIs0StartTick: number;
  readonly curveSpan: number;
  readonly graduationTicks: number;
  readonly tickSpacing: number;
  /** True when a verified live 1-hop V4 pool against HYPE exists for Stocks Dividend auto-swaps. */
  readonly dividendRewardEnabled: boolean;
  /** HyperCore spot market identifier used for off-chain USD display pricing. */
  readonly hypercoreMarket: string | null;
}

export const CURATED_QUOTES_99901: readonly CuratedQuoteAsset[] = [
  {
    symbol: "HYPE",
    name: "Hyperliquid",
    address: NATIVE_HYPE_ADDRESS,
    decimals: 18,
    native: true,
    kind: "hype",
    quoteIs0StartTick: 169800,
    curveSpan: 200000,
    graduationTicks: 28200,
    tickSpacing: 200,
    dividendRewardEnabled: true,
    hypercoreMarket: "@107",
  },
  {
    symbol: "USDC",
    name: "Bridged USDC",
    address: "0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65",
    decimals: 6,
    native: false,
    kind: "stable",
    quoteIs0StartTick: 404400,
    curveSpan: 200000,
    graduationTicks: 28200,
    tickSpacing: 200,
    dividendRewardEnabled: true,
    hypercoreMarket: null,
  },
  {
    symbol: "KNTQ",
    name: "Kinetiq",
    address: "0xe45a355d9e9cAd2aD85F2d03E3eE3102A036acF0",
    decimals: 18,
    native: false,
    kind: "crypto",
    quoteIs0StartTick: 114200,
    curveSpan: 200000,
    graduationTicks: 28200,
    tickSpacing: 200,
    dividendRewardEnabled: true,
    hypercoreMarket: "@334",
  },
  {
    symbol: "wNVDAx",
    name: "NVIDIA xStock",
    address: "0x11265018bF2d5a99fb71EFaE73aD670203C1dF44",
    decimals: 18,
    native: false,
    kind: "stock",
    quoteIs0StartTick: 181200,
    curveSpan: 200000,
    graduationTicks: 28200,
    tickSpacing: 200,
    dividendRewardEnabled: true,
    hypercoreMarket: "@702",
  },
  {
    symbol: "wSPYx",
    name: "S&P 500 xStock",
    address: "0x437c847644ff22Cbcf0eA56896aA25504Aad93b4",
    decimals: 18,
    native: false,
    kind: "stock",
    quoteIs0StartTick: 194200,
    curveSpan: 200000,
    graduationTicks: 28200,
    tickSpacing: 200,
    dividendRewardEnabled: true,
    hypercoreMarket: "@703",
  },
  {
    symbol: "EQTSLA",
    name: "Tesla Tokenized Stock",
    address: "0x7559191F12413d122493Fe43dE6d0B4544C6579F",
    decimals: 8,
    native: false,
    kind: "stock",
    quoteIs0StartTick: 418400,
    curveSpan: 200000,
    graduationTicks: 28200,
    tickSpacing: 200,
    dividendRewardEnabled: true,
    hypercoreMarket: "@1156",
  },
  {
    symbol: "wQQQx",
    name: "Nasdaq 100 xStock",
    address: "0x9039Ebd84eE2a0e198EB265E692390762995872C",
    decimals: 18,
    native: false,
    kind: "stock",
    quoteIs0StartTick: 193000,
    curveSpan: 200000,
    graduationTicks: 28200,
    tickSpacing: 200,
    dividendRewardEnabled: false,
    hypercoreMarket: "@704",
  },
  {
    symbol: "EQSPCX",
    name: "SpaceX Tokenized Stock",
    address: "0x8264c91CedFE6CC078116083d5a3e198c16B1898",
    decimals: 8,
    native: false,
    kind: "stock",
    quoteIs0StartTick: 407200,
    curveSpan: 200000,
    graduationTicks: 28200,
    tickSpacing: 200,
    dividendRewardEnabled: false,
    hypercoreMarket: "@1163",
  },
] as const;

export const STOCK_REWARDS_99901 = CURATED_QUOTES_99901.filter((a) => a.dividendRewardEnabled);

export function findCuratedAsset(address: string): CuratedQuoteAsset | undefined {
  const lower = address.toLowerCase();
  return CURATED_QUOTES_99901.find((a) => a.address.toLowerCase() === lower);
}

/** Core protocol constants mirrored from Solidity contracts. */
export const PROTOCOL_CONSTANTS = {
  totalSupplyWei: 1_000_000_000n * 10n ** 18n,
  feeDenominator: 1_000_000,
  bpsDenominator: 10_000,
  defaultProtocolFeePips: 4_000, // 0.40%
  maxCreatorFeePips: 100_000, // 10.00%
  maxEarlyBuyFeePips: 950_000, // 95.00%
  maxEarlyBuyWindowSec: 1_800, // 30m
  dividendStreamDurationSec: 3_600, // 1h
  protocolBuybackBps: 5_000, // 50%
  protocolMarketingBps: 3_000, // 30%
  protocolTreasuryBps: 2_000, // 20%
  graduationTicks: 28_200,
  launchFeeWei: 0n,
} as const;

export interface SentDeployment {
  readonly chainId: number;
  readonly factory: `0x${string}` | null;
  readonly hook: `0x${string}` | null;
  readonly router: `0x${string}` | null;
  readonly protocolFeeVault: `0x${string}` | null;
  readonly vaultImplementation: `0x${string}` | null;
  readonly sentToken: `0x${string}` | null;
}

/** Live SENT v2 deployments (Elysium 99901 deployed at blocks 13,307,707..13,307,849). */
export const SENT_DEPLOYMENTS: Record<number, SentDeployment> = {
  [ELYSIUM_MAINNET_CHAIN_ID]: {
    chainId: ELYSIUM_MAINNET_CHAIN_ID,
    factory: "0xDceAAdD0783Fd9f2528b45F74f0F525ada41D8b7",
    hook: "0x2709627671f0E3E791e1296738b54f7e06046acc",
    router: "0x68cB326A82eEaf9C2bB0d17F8Bb44110A906CD7D",
    protocolFeeVault: "0x0B2cDEE782bBea1e812c50a23567C430F9067246",
    vaultImplementation: "0xf6347859cC23ccdc8cDB5761E0CEC25A05B2102D",
    sentToken: "0xe9cc9A411c17596d5e0565928e0150dB1e60BaA3",
  },
  [ELYSIUM_TESTNET_CHAIN_ID]: {
    chainId: ELYSIUM_TESTNET_CHAIN_ID,
    factory: null,
    hook: null,
    router: null,
    protocolFeeVault: null,
    vaultImplementation: null,
    sentToken: null,
  },
};

export const RELAY_BRIDGE_URL = "https://relay.link/bridge/elysium" as const;
