"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent, JSX, KeyboardEvent } from "react";
import { createPublicClient, erc20Abi, formatUnits, http, parseUnits, stringToHex } from "viem";
import {
  CURATED_QUOTES_99901,
  ELYSIUM_MAINNET_RPC,
  ELYSIUM_TESTNET_CHAIN_ID,
  ELYSIUM_TESTNET_RPC,
  NATIVE_HYPE_ADDRESS,
  RELAY_BRIDGE_URL,
  STOCK_REWARDS_99901,
  type CuratedQuoteAsset,
} from "@sent/config";
import { estimateDevBuyOnV4 } from "@sent/economics";
import { buildApproveIntent, buildLaunchIntent, type TransactionIntent } from "@sent/sdk";
import {
  fallbackAppConfig,
  formatUsdCompact,
  resolveUsdPrice,
  type AppConfig,
  type PriceSnapshot,
} from "../lib/api.ts";
import { truncateHash } from "../lib/format.ts";
import { encodeTokenMetadata } from "../lib/metadata.ts";
import { useWallet } from "../lib/wallet.ts";
import { ReviewCalldataModal } from "./ReviewCalldataModal.tsx";

interface Props {
  readonly config?: AppConfig;
  readonly prices?: PriceSnapshot;
  readonly initialPreset?: string;
  readonly initialReward?: string;
}

const EXPLORER_TX_BASE = "https://elysium.kinetiq.xyz/explorer/tx";
const UTF8_ENCODER = new TextEncoder();
const HYPE_GAS_RESERVE_WEI = parseUnits("0.02", 18);
const MAX_CREATOR_WALLETS = 5;
const EVM_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

interface CreatorWalletRow {
  readonly id: number;
  readonly address: string;
  readonly sharePct: string;
}

function generateFreshSalt(): string {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const buf = new Uint32Array(2);
    crypto.getRandomValues(buf);
    const hex = `${buf[0]!.toString(36)}${buf[1]!.toString(36)}`.toUpperCase().slice(0, 8);
    return `SENT-${hex}`;
  }
  return `SENT-${Date.now().toString(36).toUpperCase()}`;
}

function utf8ByteLength(value: string): number {
  return UTF8_ENCODER.encode(value).length;
}

function clampUtf8Bytes(value: string, maxBytes: number): string {
  if (utf8ByteLength(value) <= maxBytes) return value;
  let out = "";
  for (const ch of value) {
    if (utf8ByteLength(out + ch) > maxBytes) break;
    out += ch;
  }
  return out;
}

const TWO_HOP_HUB_SYMBOLS = new Set(["HYPE", "USDC", "KNTQ"]);

function getAllowedRewards(quote: CuratedQuoteAsset): readonly CuratedQuoteAsset[] {
  // HYPE, USDC, and KNTQ have live 1-hop & 2-hop routes to all enabled stock/crypto rewards on SentFactory
  if (quote.address.toLowerCase() === NATIVE_HYPE_ADDRESS || TWO_HOP_HUB_SYMBOLS.has(quote.symbol)) {
    return STOCK_REWARDS_99901;
  }
  if (quote.dividendRewardEnabled) {
    const hubs = CURATED_QUOTES_99901.filter((a) => TWO_HOP_HUB_SYMBOLS.has(a.symbol));
    return [quote, ...hubs];
  }
  return [quote];
}

function parseDevBuyAmount(
  raw: string,
  decimals: number,
  symbol: string,
): { readonly ok: true; readonly value: bigint } | { readonly ok: false; readonly error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: 0n };
  if (!/^\d+(\.\d+)?$/.test(trimmed)) {
    return { ok: false, error: "Initial Dev Buy must be a non-negative number." };
  }
  const dotIdx = trimmed.indexOf(".");
  if (dotIdx !== -1 && trimmed.length - dotIdx - 1 > decimals) {
    return { ok: false, error: `${symbol} supports at most ${decimals} decimal places.` };
  }
  try {
    const wei = parseUnits(trimmed, decimals);
    if (wei < 0n) return { ok: false, error: "Initial Dev Buy cannot be negative." };
    return { ok: true, value: wei };
  } catch {
    return { ok: false, error: "Invalid Initial Dev Buy amount." };
  }
}

type RewardStyleId = "stock_dividend" | "deflationary" | "creator_focus" | "fair_launch";

interface RewardStyleOption {
  readonly id: RewardStyleId;
  readonly name: string;
  readonly badge?: string;
  readonly summary: string;
  readonly taxPct: number;
  readonly creatorPct: number;
  readonly burnPct: number;
  readonly holderPct: number;
  readonly rewardSymbol: string;
}

const REWARD_STYLES: readonly RewardStyleOption[] = [
  {
    id: "stock_dividend",
    name: "Stock Dividends",
    badge: "Recommended",
    summary: "5% tax · 50% Stock Rewards · 30% Burn · 20% Creator",
    taxPct: 5,
    creatorPct: 20,
    burnPct: 30,
    holderPct: 50,
    rewardSymbol: "wNVDAx",
  },
  {
    id: "deflationary",
    name: "Buyback & Burn",
    summary: "3% tax · 70% Burn · 30% Creator",
    taxPct: 3,
    creatorPct: 30,
    burnPct: 70,
    holderPct: 0,
    rewardSymbol: "wNVDAx",
  },
  {
    id: "creator_focus",
    name: "Creator Focus",
    summary: "3% tax · 70% Creator · 30% Burn",
    taxPct: 3,
    creatorPct: 70,
    burnPct: 30,
    holderPct: 0,
    rewardSymbol: "wNVDAx",
  },
  {
    id: "fair_launch",
    name: "Fair Launch",
    summary: "0% tax · Pure V4 pool",
    taxPct: 0,
    creatorPct: 0,
    burnPct: 0,
    holderPct: 0,
    rewardSymbol: "HYPE",
  },
] as const;

const ANTI_SNIPER_WINDOWS = [
  { minutes: 0, label: "Off" },
  { minutes: 5, label: "5m" },
  { minutes: 15, label: "15m" },
  { minutes: 30, label: "30m" },
] as const;

const ACCEPTED_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
]);
const MAX_RAW_IMAGE_BYTES = 10 * 1024 * 1024;
const TARGET_AVATAR_PX = 160;

interface BootConfig {
  readonly styleId: RewardStyleId | null;
  readonly taxPct: number;
  readonly antiSniperMin: number;
  readonly antiSniperStartPct: number;
  readonly creatorPct: number;
  readonly burnPct: number;
  readonly holderPct: number;
  readonly rewardSymbol: string;
  readonly openAdvanced: boolean;
}

function resolveBootConfig(initialPreset?: string, initialReward?: string): BootConfig {
  const normalized = initialPreset?.trim().toLowerCase();
  const matchedReward = initialReward
    ? STOCK_REWARDS_99901.find((r) => r.symbol.toLowerCase() === initialReward.trim().toLowerCase())?.symbol
    : undefined;

  if (normalized === "antisniper") {
    return {
      styleId: "stock_dividend",
      taxPct: 5,
      antiSniperMin: 15,
      antiSniperStartPct: 50,
      creatorPct: 20,
      burnPct: 30,
      holderPct: 50,
      rewardSymbol: matchedReward ?? "wSPYx",
      openAdvanced: true,
    };
  }
  const matched = REWARD_STYLES.find((s) => s.id === normalized) ?? REWARD_STYLES[0]!;
  return {
    styleId: matched.id,
    taxPct: matched.taxPct,
    antiSniperMin: 0,
    antiSniperStartPct: 50,
    creatorPct: matched.creatorPct,
    burnPct: matched.burnPct,
    holderPct: matched.holderPct,
    rewardSymbol: matchedReward ?? matched.rewardSymbol,
    openAdvanced: false,
  };
}

function resolveRewardAddress(symbol: string): `0x${string}` {
  return (
    STOCK_REWARDS_99901.find((r) => r.symbol.toLowerCase() === symbol.toLowerCase())?.address ??
    STOCK_REWARDS_99901[0]?.address ??
    NATIVE_HYPE_ADDRESS
  );
}

function kindBadgeLabel(asset: CuratedQuoteAsset): string {
  if (asset.native) return "Native";
  if (asset.kind === "stock") return "Stock";
  if (asset.kind === "stable") return "Stable";
  return "Crypto";
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function tickerInitials(symbol: string): string {
  const clean = symbol.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  if (clean.length >= 2) return clean.slice(0, 2);
  return (clean || "SN").padEnd(2, "X");
}

function devBuyChipsForQuote(asset: CuratedQuoteAsset): readonly string[] {
  if (asset.native) return ["0", "0.25", "1", "5"];
  if (asset.kind === "stable") return ["0", "25", "100", "500"];
  if (asset.kind === "crypto") return ["0", "10", "50", "200"];
  return ["0", "0.05", "0.25", "1"];
}

function formatTokensCompact(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return "0";
  if (tokens >= 1_000_000_000) return `${(tokens / 1_000_000_000).toFixed(2)}B`;
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(2)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(2)}K`;
  return tokens.toFixed(2);
}

function formatQuoteCompactNum(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(2)}K`;
  if (value >= 100) return value.toFixed(0);
  if (value >= 1) return value.toFixed(1);
  if (value >= 0.01) return value.toFixed(3);
  return value.toExponential(2);
}

function formatTinyPrice(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value >= 1) return value.toFixed(4);
  if (value >= 0.001) return value.toFixed(5);
  if (value >= 0.00001) return value.toFixed(7);
  return value.toExponential(2);
}

function formatBalanceDisplay(wei: bigint, decimals: number): string {
  const full = formatUnits(wei, decimals);
  const [whole = "0", frac = ""] = full.split(".");
  const maxFrac = whole.length >= 4 ? 2 : 4;
  const trimmedFrac = frac.slice(0, Math.min(maxFrac, decimals)).padEnd(Math.min(maxFrac, decimals), "0");
  const groupedWhole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return trimmedFrac.length > 0 ? `${groupedWhole}.${trimmedFrac}` : groupedWhole;
}

function formatInputFromWeiFloor(wei: bigint, decimals: number): string {
  if (wei <= 0n) return "0";
  const full = formatUnits(wei, decimals);
  const [whole = "0", frac = ""] = full.split(".");
  const keep = Math.min(4, decimals);
  const sliced = frac.slice(0, keep).replace(/0+$/, "");
  if (sliced.length === 0) return whole;
  return `${whole}.${sliced}`;
}

function splitEvenlyShares(totalPct: number, count: number): string[] {
  if (count <= 0) return [];
  const totalBps = Math.max(0, Math.round(totalPct * 100));
  const base = Math.floor(totalBps / count);
  const rem = totalBps % count;
  return Array.from({ length: count }, (_, idx) => {
    const bps = base + (idx < rem ? 1 : 0);
    if (bps % 100 === 0) return String(bps / 100);
    return (bps / 100).toFixed(2).replace(/0$/, "");
  });
}

function parseCreatorShareBps(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0 || num > 100) return null;
  const bps = Math.round(num * 100);
  return bps > 0 && bps <= 10_000 ? bps : null;
}

function validateCreatorWallets(
  rows: readonly CreatorWalletRow[],
  targetCreatorPct: number,
):
  | { readonly ok: true; readonly recipients: readonly `0x${string}`[]; readonly sharesBps: readonly number[] }
  | { readonly ok: false; readonly error: string; readonly sumBps: number } {
  const targetBps = Math.round(targetCreatorPct * 100);
  if (rows.length === 0 || rows.length > MAX_CREATOR_WALLETS) {
    return { ok: false, error: `Configure between 1 and ${MAX_CREATOR_WALLETS} creator wallets.`, sumBps: 0 };
  }
  const seen = new Set<string>();
  const recipients: `0x${string}`[] = [];
  const sharesBps: number[] = [];
  let sumBps = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const addr = row.address.trim();
    if (!EVM_ADDRESS_RE.test(addr)) {
      return { ok: false, error: `Creator wallet #${i + 1} must be a valid 0x address.`, sumBps };
    }
    const lower = addr.toLowerCase();
    if (lower === NATIVE_HYPE_ADDRESS) {
      return { ok: false, error: `Creator wallet #${i + 1} cannot be the zero address.`, sumBps };
    }
    if (seen.has(lower)) {
      return { ok: false, error: `Duplicate creator wallet address at #${i + 1}.`, sumBps };
    }
    const bps = parseCreatorShareBps(row.sharePct);
    if (bps === null) {
      return { ok: false, error: `Creator wallet #${i + 1} share must be greater than 0% (up to 2 decimals).`, sumBps };
    }
    seen.add(lower);
    recipients.push(addr as `0x${string}`);
    sharesBps.push(bps);
    sumBps += bps;
  }

  if (sumBps !== targetBps) {
    return {
      ok: false,
      error: `Creator wallet shares sum to ${(sumBps / 100).toFixed(sumBps % 100 === 0 ? 0 : 2)}% — must equal ${targetCreatorPct}%.`,
      sumBps,
    };
  }
  return { ok: true, recipients, sharesBps };
}

function normalizeSocialUrl(raw: string, kind: "x" | "website" | "telegram"): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (kind === "x") {
    if (trimmed.startsWith("@")) return `https://x.com/${trimmed.slice(1)}`;
    if (/^(x\.com|twitter\.com)\//i.test(trimmed)) return `https://${trimmed}`;
    return `https://x.com/${trimmed}`;
  }
  if (kind === "telegram") {
    if (trimmed.startsWith("@")) return `https://t.me/${trimmed.slice(1)}`;
    if (/^(t\.me|telegram\.me)\//i.test(trimmed)) return `https://${trimmed}`;
    return `https://t.me/${trimmed}`;
  }
  return `https://${trimmed}`;
}

function estimateDataUriKb(dataUri: string): string {
  const bytes = Math.round((dataUri.length * 3) / 4);
  const kb = bytes / 1024;
  return kb < 10 ? `${kb.toFixed(1)} KB` : `${Math.round(kb)} KB`;
}

/** Resizes & center-crops an uploaded image file to a crisp 160x160 square WebP/JPEG data URI. */
async function compressTokenPhoto(file: File): Promise<string> {
  const lowerName = file.name.toLowerCase();
  const extAllowed = /\.(png|jpe?g|webp|gif)$/.test(lowerName);
  if (!ACCEPTED_MIME_TYPES.has(file.type) && !extAllowed) {
    throw new Error("Unsupported format. Use PNG, JPG, WebP, or GIF.");
  }
  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error("Image is too large (max 10 MB before compression).");
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read image file."));
      el.src = objectUrl;
    });

    const canvas = document.createElement("canvas");
    canvas.width = TARGET_AVATAR_PX;
    canvas.height = TARGET_AVATAR_PX;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable in this browser.");

    const sw = img.naturalWidth || img.width;
    const sh = img.naturalHeight || img.height;
    const side = Math.min(sw, sh);
    const sx = Math.floor((sw - side) / 2);
    const sy = Math.floor((sh - side) / 2);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.clearRect(0, 0, TARGET_AVATAR_PX, TARGET_AVATAR_PX);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, TARGET_AVATAR_PX, TARGET_AVATAR_PX);

    let dataUrl = canvas.toDataURL("image/webp", 0.78);
    const mime = dataUrl.startsWith("data:image/webp") ? "image/webp" : "image/jpeg";
    if (mime === "image/jpeg") {
      dataUrl = canvas.toDataURL("image/jpeg", 0.78);
    }
    // Keep on-chain calldata lightweight (~3-6 KB target)
    if (dataUrl.length > 12_000) {
      dataUrl = canvas.toDataURL(mime, 0.62);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function LaunchStudioForm({ config, prices, initialPreset, initialReward }: Props): JSX.Element {
  const appConfig = config ?? fallbackAppConfig();
  const wallet = useWallet();
  const boot = useMemo(() => resolveBootConfig(initialPreset, initialReward), [initialPreset, initialReward]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const nextWalletRowIdRef = useRef<number>(2);

  // Step 1: Token Details
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [description, setDescription] = useState("");
  const [photoDataUri, setPhotoDataUri] = useState<string | null>(null);
  const [photoFileName, setPhotoFileName] = useState<string | null>(null);
  const [photoUrlInput, setPhotoUrlInput] = useState("");
  const [showUrlToggle, setShowUrlToggle] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isCompressing, setIsCompressing] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  // Collapsible Social Links (closed by default)
  const [showSocials, setShowSocials] = useState(false);
  const [twitter, setTwitter] = useState("");
  const [website, setWebsite] = useState("");
  const [telegram, setTelegram] = useState("");

  // Step 2: Pair & Rewards
  const [quoteAddr, setQuoteAddr] = useState<`0x${string}`>(NATIVE_HYPE_ADDRESS);
  const [activeStyle, setActiveStyle] = useState<RewardStyleId | null>(boot.styleId);
  const [taxPct, setTaxPct] = useState<number>(boot.taxPct);
  const [antiSniperMin, setAntiSniperMin] = useState<number>(boot.antiSniperMin);
  const [antiSniperStartPct, setAntiSniperStartPct] = useState<number>(boot.antiSniperStartPct);
  const [creatorPct, setCreatorPct] = useState<number>(boot.creatorPct);
  const [burnPct, setBurnPct] = useState<number>(boot.burnPct);
  const [holderPct, setHolderPct] = useState<number>(boot.holderPct);
  const [rewardAddr, setRewardAddr] = useState<`0x${string}`>(() => resolveRewardAddress(boot.rewardSymbol));
  const [showAdvanced, setShowAdvanced] = useState<boolean>(boot.openAdvanced);
  const [saltText, setSaltText] = useState("");

  // Assign a unique CREATE2 salt per session client-side so repeat launches from the same wallet never collide
  useEffect(() => {
    setSaltText((prev) => (prev.trim() === "" ? generateFreshSalt() : prev));
  }, []);

  // Multi-wallet creator fee split (up to 5 recipients; collapsed solo mode by default)
  const [showMultiCreator, setShowMultiCreator] = useState(false);
  const [creatorWallets, setCreatorWallets] = useState<readonly CreatorWalletRow[]>([]);

  // Step 3: Optional Initial Buy & Launch
  const [devBuy, setDevBuy] = useState("0");
  const [nativeHypeBalance, setNativeHypeBalance] = useState<bigint | null>(null);
  const [walletBalance, setWalletBalance] = useState<bigint | null>(null);
  const [quoteAllowance, setQuoteAllowance] = useState<bigint | null>(null);
  const [balanceTick, setBalanceTick] = useState<number>(0);
  const [balanceLoading, setBalanceLoading] = useState(false);
  const [intent, setIntent] = useState<TransactionIntent | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [launchSuccessHash, setLaunchSuccessHash] = useState<`0x${string}` | null>(null);

  const selectedQuote = useMemo(
    () =>
      CURATED_QUOTES_99901.find((q) => q.address.toLowerCase() === quoteAddr.toLowerCase()) ??
      CURATED_QUOTES_99901[0]!,
    [quoteAddr],
  );
  const allowedRewards = useMemo(() => getAllowedRewards(selectedQuote), [selectedQuote]);
  const selectedReward = useMemo(
    () =>
      allowedRewards.find((r) => r.address.toLowerCase() === rewardAddr.toLowerCase()) ??
      allowedRewards[0] ??
      selectedQuote,
    [allowedRewards, rewardAddr, selectedQuote],
  );

  const splitSum = creatorPct + burnPct + holderPct;
  const needsVault = taxPct > 0 || antiSniperMin > 0;
  const minEarlyBuyPct = Math.max(10, Math.ceil(taxPct + 1));
  const effectiveAntiSniperStartPct = Math.max(antiSniperStartPct, minEarlyBuyPct);
  const saltBytes = utf8ByteLength(saltText);

  // Live on-chain wallet balance, native HYPE gas balance & Factory ERC-20 allowance on Elysium
  useEffect(() => {
    const addr = wallet.address;
    if (!addr) {
      setNativeHypeBalance(null);
      setWalletBalance(null);
      setQuoteAllowance(null);
      setBalanceLoading(false);
      return;
    }
    let cancelled = false;
    setBalanceLoading(true);
    const rpcUrl = appConfig.chainId === ELYSIUM_TESTNET_CHAIN_ID ? ELYSIUM_TESTNET_RPC : ELYSIUM_MAINNET_RPC;
    const client = createPublicClient({ transport: http(rpcUrl) });
    const factory = appConfig.contracts.factory;

    void Promise.all([
      client.getBalance({ address: addr }),
      selectedQuote.native
        ? client.getBalance({ address: addr })
        : client.readContract({
            address: selectedQuote.address,
            abi: erc20Abi,
            functionName: "balanceOf",
            args: [addr],
          }),
      !selectedQuote.native && factory
        ? client.readContract({
            address: selectedQuote.address,
            abi: erc20Abi,
            functionName: "allowance",
            args: [addr, factory],
          })
        : Promise.resolve(null),
    ])
      .then(([hypeBal, bal, allow]) => {
        if (!cancelled) {
          setNativeHypeBalance(hypeBal);
          setWalletBalance(bal);
          setQuoteAllowance(allow);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setNativeHypeBalance(null);
          setWalletBalance(null);
          setQuoteAllowance(null);
        }
      })
      .finally(() => {
        if (!cancelled) setBalanceLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [wallet.address, selectedQuote.address, selectedQuote.native, appConfig.chainId, appConfig.contracts.factory, launchSuccessHash, balanceTick]);

  // Keep single-row creator wallet share synced with the Creator slider & auto-fill connected wallet
  useEffect(() => {
    setCreatorWallets((prev) => {
      if (prev.length === 1) {
        const first = prev[0]!;
        const nextShare = String(creatorPct);
        const nextAddr = first.address.trim() === "" && wallet.address ? wallet.address : first.address;
        if (first.sharePct !== nextShare || first.address !== nextAddr) {
          return [{ ...first, address: nextAddr, sharePct: nextShare }];
        }
      } else if (prev.length > 1 && wallet.address && prev[0]!.address.trim() === "") {
        return [{ ...prev[0]!, address: wallet.address }, ...prev.slice(1)];
      }
      return prev;
    });
  }, [creatorPct, wallet.address]);

  const useCustomCreatorSplit =
    creatorWallets.length > 1 ||
    (showMultiCreator && creatorWallets.length > 0) ||
    (creatorWallets.length === 1 &&
      creatorWallets[0]!.address.trim().length > 0 &&
      creatorWallets[0]!.address.trim().toLowerCase() !== (wallet.address?.toLowerCase() ?? ""));

  const activeCreatorWalletCount = creatorWallets.length > 0 ? creatorWallets.length : 1;

  const creatorWalletsValidation = useMemo(() => {
    if (!useCustomCreatorSplit || !needsVault || creatorPct <= 0) return null;
    return validateCreatorWallets(creatorWallets, creatorPct);
  }, [useCustomCreatorSplit, needsVault, creatorPct, creatorWallets]);

  const creatorWalletsSumBps = useMemo(
    () =>
      creatorWallets.reduce((acc, row) => {
        const bps = parseCreatorShareBps(row.sharePct);
        return acc + (bps ?? 0);
      }, 0),
    [creatorWallets],
  );

  const handleToggleMultiCreator = () => {
    setShowMultiCreator((prev) => {
      const next = !prev;
      if (next && creatorWallets.length === 0) {
        setCreatorWallets([{ id: 1, address: wallet.address ?? "", sharePct: String(creatorPct) }]);
      }
      return next;
    });
  };

  const handleAddCreatorWallet = () => {
    setCreatorWallets((prev) => {
      if (prev.length >= MAX_CREATOR_WALLETS) return prev;
      const base = prev.length === 0 ? [{ id: 1, address: wallet.address ?? "", sharePct: String(creatorPct) }] : prev;
      const nextId = nextWalletRowIdRef.current++;
      if (base.length === 1) {
        const shares = splitEvenlyShares(creatorPct, 2);
        return [
          { ...base[0]!, sharePct: shares[0] ?? String(creatorPct) },
          { id: nextId, address: "", sharePct: shares[1] ?? "0" },
        ];
      }
      return [...base, { id: nextId, address: "", sharePct: "" }];
    });
  };

  const handleRemoveCreatorWallet = (id: number) => {
    setCreatorWallets((prev) => {
      const filtered = prev.filter((r) => r.id !== id);
      if (filtered.length === 1) {
        return [{ ...filtered[0]!, sharePct: String(creatorPct) }];
      }
      return filtered;
    });
  };

  const handleUpdateCreatorWallet = (id: number, patch: Partial<Pick<CreatorWalletRow, "address" | "sharePct">>) => {
    setCreatorWallets((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const handleSplitCreatorEvenly = () => {
    setCreatorWallets((prev) => {
      if (prev.length === 0) return prev;
      const shares = splitEvenlyShares(creatorPct, prev.length);
      return prev.map((row, idx) => ({ ...row, sharePct: shares[idx] ?? "0" }));
    });
  };

  const handleResetCreatorWallets = () => {
    setCreatorWallets([]);
    setShowMultiCreator(false);
  };

  // Resolved image (uploaded file takes precedence over optional pasted URL)
  const resolvedImage = useMemo(() => {
    if (photoDataUri) return photoDataUri;
    const trimmed = photoUrlInput.trim();
    if (trimmed.startsWith("https://") || trimmed.startsWith("http://") || trimmed.startsWith("data:image/")) {
      return trimmed;
    }
    return null;
  }, [photoDataUri, photoUrlInput]);

  const filledSocialCount = [twitter, website, telegram].filter((s) => s.trim().length > 0).length;

  const processPhotoFile = async (file: File) => {
    setPhotoError(null);
    setIsCompressing(true);
    try {
      const compressed = await compressTokenPhoto(file);
      setPhotoDataUri(compressed);
      setPhotoFileName(file.name);
      setPhotoUrlInput("");
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : "Failed to process image.");
    } finally {
      setIsCompressing(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void processPhotoFile(file);
    }
    e.target.value = "";
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processPhotoFile(file);
    }
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDropzoneKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fileInputRef.current?.click();
    }
  };

  const handleRemovePhoto = () => {
    setPhotoDataUri(null);
    setPhotoFileName(null);
    setPhotoUrlInput("");
    setPhotoError(null);
  };

  const handleSelectQuote = (nextAddr: `0x${string}`) => {
    setQuoteAddr(nextAddr);
    const nextQuote =
      CURATED_QUOTES_99901.find((q) => q.address.toLowerCase() === nextAddr.toLowerCase()) ??
      CURATED_QUOTES_99901[0]!;
    const nextAllowed = getAllowedRewards(nextQuote);
    if (!nextAllowed.some((r) => r.address.toLowerCase() === rewardAddr.toLowerCase())) {
      setRewardAddr(nextAllowed[0]!.address);
    }
    setFormError(null);
  };

  const updateTaxPct = (next: number) => {
    setActiveStyle(null);
    setTaxPct(next);
    const nextMinEarly = Math.max(10, Math.ceil(next + 1));
    setAntiSniperStartPct((prev) => Math.max(prev, nextMinEarly));
    if (next > 0 && splitSum === 0) {
      setCreatorPct(20);
      setBurnPct(30);
      setHolderPct(50);
    }
  };

  const applyRewardStyle = (style: RewardStyleOption) => {
    setActiveStyle(style.id);
    setTaxPct(style.taxPct);
    setAntiSniperStartPct((prev) => Math.max(prev, Math.max(10, Math.ceil(style.taxPct + 1))));
    setCreatorPct(style.creatorPct);
    setBurnPct(style.burnPct);
    setHolderPct(style.holderPct);
    if (style.id === "fair_launch") {
      setAntiSniperMin(0);
    }
    if (style.holderPct > 0) {
      const preferred = resolveRewardAddress(style.rewardSymbol);
      const valid = allowedRewards.some((r) => r.address.toLowerCase() === preferred.toLowerCase());
      setRewardAddr(valid ? preferred : allowedRewards[0]!.address);
    }
    setFormError(null);
  };

  const handleAutoBalance = () => {
    setActiveStyle(null);
    if (splitSum === 0) {
      setCreatorPct(20);
      setBurnPct(30);
      setHolderPct(50);
      return;
    }
    const nextCreator = Math.round((creatorPct / splitSum) * 100);
    const nextBurn = Math.round((burnPct / splitSum) * 100);
    const nextHolder = Math.max(0, 100 - nextCreator - nextBurn);
    const adjustedBurn = nextCreator + nextBurn + nextHolder === 100 ? nextBurn : 100 - nextCreator;
    setCreatorPct(nextCreator);
    setBurnPct(adjustedBurn);
    setHolderPct(100 - nextCreator - adjustedBurn);
  };

  const handleReview = () => {
    setFormError(null);
    if (!name.trim() || !symbol.trim()) {
      setFormError("Enter a token name and ticker symbol.");
      return;
    }
    if (!appConfig.contracts.factory) {
      setFormError("Factory contract is not configured on this network yet.");
      return;
    }
    if (needsVault && splitSum !== 100) {
      setFormError(`Vault split must total 100% (currently ${splitSum}%).`);
      return;
    }
    if (
      needsVault &&
      holderPct > 0 &&
      !allowedRewards.some((r) => r.address.toLowerCase() === selectedReward.address.toLowerCase())
    ) {
      setFormError(
        `No direct V4 reward route from ${selectedQuote.symbol} to ${selectedReward.symbol}. Pick an enabled reward asset.`,
      );
      return;
    }

    let resolvedCreatorRecipients: readonly `0x${string}`[] = [];
    let resolvedCreatorSharesBps: readonly number[] = [];

    if (needsVault && creatorPct > 0) {
      if (useCustomCreatorSplit) {
        const check = validateCreatorWallets(creatorWallets, creatorPct);
        if (!check.ok) {
          setFormError(check.error);
          return;
        }
        resolvedCreatorRecipients = check.recipients;
        resolvedCreatorSharesBps = check.sharesBps;
      } else {
        if (!wallet.address) {
          setFormError("Connect your wallet so your address can receive Creator fees.");
          return;
        }
        resolvedCreatorRecipients = [wallet.address];
        resolvedCreatorSharesBps = [creatorPct * 100];
      }
    }

    const parsedBuy = parseDevBuyAmount(devBuy, selectedQuote.decimals, selectedQuote.symbol);
    if (!parsedBuy.ok) {
      setFormError(parsedBuy.error);
      return;
    }
    const devBuyWei = parsedBuy.value;

    const clampedSalt = clampUtf8Bytes(saltText.trim() || generateFreshSalt(), 32);
    if (utf8ByteLength(clampedSalt) > 32) {
      setFormError("Salt tag must be 32 UTF-8 bytes or fewer.");
      return;
    }

    const encodedMetadata = encodeTokenMetadata({
      image: resolvedImage,
      description,
      twitter: normalizeSocialUrl(twitter, "x"),
      website: normalizeSocialUrl(website, "website"),
      telegram: normalizeSocialUrl(telegram, "telegram"),
    });

    const saltHex = stringToHex(clampedSalt, { size: 32 });
    const built = buildLaunchIntent({
      chainId: appConfig.chainId,
      factory: appConfig.contracts.factory,
      name: name.trim(),
      symbol: symbol.trim().toUpperCase(),
      metadataUri: encodedMetadata,
      quote: selectedQuote.address,
      quoteSymbol: selectedQuote.symbol,
      salt: saltHex,
      creatorFeePips: Math.round(taxPct * 10_000),
      earlyBuyFeeStartPips: antiSniperMin > 0 ? Math.round(effectiveAntiSniperStartPct * 10_000) : 0,
      earlyBuyFeeWindow: antiSniperMin * 60,
      creatorRecipients: resolvedCreatorRecipients,
      creatorSharesBps: resolvedCreatorSharesBps,
      buybackBurnBps: needsVault ? burnPct * 100 : 0,
      holderBps: needsVault ? holderPct * 100 : 0,
      rewardToken: needsVault && holderPct > 0 ? selectedReward.address : selectedQuote.address,
      rewardSymbol: needsVault && holderPct > 0 ? selectedReward.symbol : selectedQuote.symbol,
      devBuyQuoteAmount: devBuyWei,
      devBuyMinTokensOut: devBuyWei > 0n ? 1n : 0n,
    });
    setIntent(built);
  };

  // Preview & Live Dev Buy Calculator derived values
  const previewSymbol = (symbol.trim() || "TOKEN").toUpperCase().slice(0, 12);
  const previewName = name.trim() || "Your Token Name";
  const previewInitials = tickerInitials(previewSymbol);
  const parsedDevBuy = useMemo(
    () => parseDevBuyAmount(devBuy, selectedQuote.decimals, selectedQuote.symbol),
    [devBuy, selectedQuote.decimals, selectedQuote.symbol],
  );
  const devBuyWei = parsedDevBuy.ok ? parsedDevBuy.value : 0n;
  const hasDevBuy = devBuyWei > 0n;
  const devBuyNum = useMemo(() => {
    if (!parsedDevBuy.ok || parsedDevBuy.value === 0n) return 0;
    const num = Number(formatUnits(parsedDevBuy.value, selectedQuote.decimals));
    return Number.isFinite(num) && num > 0 ? num : 0;
  }, [parsedDevBuy, selectedQuote.decimals]);

  const devBuyEstimate = useMemo(
    () =>
      estimateDevBuyOnV4({
        quoteIs0StartTick: selectedQuote.quoteIs0StartTick,
        curveSpan: selectedQuote.curveSpan,
        graduationTicks: selectedQuote.graduationTicks,
        quoteDecimals: selectedQuote.decimals,
        devBuyQuote: devBuyNum,
        protocolFeePips: appConfig.protocol.protocolFeePips,
      }),
    [
      selectedQuote.quoteIs0StartTick,
      selectedQuote.curveSpan,
      selectedQuote.graduationTicks,
      selectedQuote.decimals,
      devBuyNum,
      appConfig.protocol.protocolFeePips,
    ],
  );

  const quoteUsdPrice = useMemo(
    () => resolveUsdPrice(prices, selectedQuote.address, selectedQuote.symbol),
    [prices, selectedQuote.address, selectedQuote.symbol],
  );

  const openingMcapUsdStr = formatUsdCompact(
    quoteUsdPrice !== null ? devBuyEstimate.openingMcapQuote * quoteUsdPrice : null,
  );
  const postBuyMcapUsdStr = formatUsdCompact(
    quoteUsdPrice !== null ? devBuyEstimate.postBuyMcapQuote * quoteUsdPrice : null,
  );
  const gradMcapUsdStr = formatUsdCompact(
    quoteUsdPrice !== null ? devBuyEstimate.graduationMcapQuote * quoteUsdPrice : null,
  );
  const devBuyUsdStr = formatUsdCompact(quoteUsdPrice !== null && devBuyNum > 0 ? devBuyNum * quoteUsdPrice : null);
  const openingPriceUsdStr =
    quoteUsdPrice !== null ? `$${formatTinyPrice(devBuyEstimate.openingPriceQuote * quoteUsdPrice)}` : null;

  const spendableBalanceWei = useMemo(() => {
    if (walletBalance === null) return 0n;
    if (selectedQuote.native) {
      return walletBalance > HYPE_GAS_RESERVE_WEI ? walletBalance - HYPE_GAS_RESERVE_WEI : 0n;
    }
    return walletBalance;
  }, [walletBalance, selectedQuote.native]);

  const applyBalancePercent = (pct: 25 | 50 | 75 | 100) => {
    const targetWei = pct === 100 ? spendableBalanceWei : (spendableBalanceWei * BigInt(pct)) / 100n;
    setDevBuy(targetWei > 0n ? formatInputFromWeiFloor(targetWei, selectedQuote.decimals) : "0");
  };

  const needsErc20Approve =
    !selectedQuote.native &&
    hasDevBuy &&
    Boolean(appConfig.contracts.factory) &&
    (quoteAllowance === null || quoteAllowance < devBuyWei);
  const erc20AlreadyApproved =
    !selectedQuote.native &&
    hasDevBuy &&
    quoteAllowance !== null &&
    quoteAllowance >= devBuyWei;
  const insufficientGas =
    Boolean(wallet.address) && nativeHypeBalance !== null && nativeHypeBalance === 0n;
  const insufficientDevBuyBalance =
    Boolean(wallet.address) && hasDevBuy && walletBalance !== null && devBuyWei > walletBalance;
  const devBuyChips = devBuyChipsForQuote(selectedQuote);
  const invalidSplit = needsVault && splitSum !== 100;
  const protocolFeePctLabel = (appConfig.protocol.protocolFeePips / 10_000).toFixed(2);
  const lpSupplyPct = Math.max(0, 100 - devBuyEstimate.supplyPct);
  const supplyPctFormatted =
    devBuyEstimate.supplyPct > 0 && devBuyEstimate.supplyPct < 0.1
      ? devBuyEstimate.supplyPct.toFixed(2)
      : devBuyEstimate.supplyPct.toFixed(1);

  return (
    <div className="grid-studio">
      <style>{`
        .ls-quote-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 8px;
        }
        .ls-reward-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
        }
        .ls-devbuy-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 6px;
        }
        .ls-donut-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
        }
        .ls-donut-ring {
          transition: stroke-dashoffset 320ms ease, stroke-dasharray 320ms ease, stroke 240ms ease, opacity 240ms ease;
        }
        .ls-donut-error {
          animation: ls-ring-pulse 1.5s ease-in-out infinite;
        }
        @keyframes ls-ring-pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.42; }
        }
        .ls-creator-row {
          display: grid;
          grid-template-columns: minmax(0, 1fr) 86px 28px;
          gap: 6px;
          align-items: center;
        }
        .ls-preview-aside {
          position: sticky;
          top: 88px;
        }
        @media (max-width: 1080px) {
          .ls-preview-aside {
            position: static;
          }
        }
        @media (max-width: 600px) {
          .ls-quote-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }
        @media (max-width: 560px) {
          .ls-reward-grid {
            grid-template-columns: 1fr;
          }
        }
        @media (max-width: 390px) {
          .ls-donut-grid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
      {/* LEFT COLUMN: Simple 3-Step Form */}
      <div style={{ display: "grid", gap: "18px" }}>
        {/* STEP 1: Token Details */}
        <section className="glass-card anim-up" style={cardStyle}>
          <div style={headerRowStyle}>
            <span className="eyebrow">1 · TOKEN DETAILS</span>
            <span style={{ fontSize: "12px", color: "var(--text-dim)" }}>Photo, name &amp; ticker</span>
          </div>

          {/* Token Photo Upload Dropzone */}
          <div style={{ display: "grid", gap: "8px" }}>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif"
              onChange={handleFileChange}
              style={{ display: "none" }}
              aria-label="Upload token photo"
            />

            <div
              role="button"
              tabIndex={0}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={handleDropzoneKeyDown}
              onDrop={handleDrop}
              onDragOver={handleDragOver}
              onDragEnter={handleDragOver}
              onDragLeave={handleDragLeave}
              className={isDragging ? "upload-dropzone upload-dropzone-active" : "upload-dropzone"}
              style={{ padding: "14px 16px", gap: "14px" }}
            >
              {/* Thumbnail or Upload Icon */}
              <div
                style={{
                  width: "56px",
                  height: "56px",
                  borderRadius: "14px",
                  overflow: "hidden",
                  border: resolvedImage ? "1.5px solid var(--volt)" : "1px solid var(--border-strong)",
                  background: "radial-gradient(circle at 30% 25%, rgba(198, 246, 0, 0.14) 0%, #090c10 100%)",
                  display: "grid",
                  placeItems: "center",
                  flexShrink: 0,
                  boxShadow: resolvedImage ? "0 0 20px rgba(198, 246, 0, 0.2)" : "none",
                }}
              >
                {resolvedImage ? (
                  <img
                    src={resolvedImage}
                    alt="Token preview"
                    style={{ width: "100%", height: "100%", objectFit: "cover" }}
                  />
                ) : (
                  <svg
                    width="22"
                    height="22"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="var(--volt)"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="17 8 12 3 7 8" />
                    <line x1="12" y1="3" x2="12" y2="15" />
                  </svg>
                )}
              </div>

              <div style={{ flex: 1, minWidth: 0, display: "grid", gap: "3px" }}>
                <div
                  style={{
                    fontWeight: 700,
                    fontSize: "14px",
                    color: "var(--text)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {isCompressing
                    ? "Optimizing token photo..."
                    : resolvedImage
                      ? photoFileName ?? "Token photo ready"
                      : isDragging
                        ? "Drop your image here"
                        : "Token photo"}
                </div>
                <div style={{ fontSize: "12px", color: "var(--text-dim)", lineHeight: 1.4 }}>
                  {photoDataUri ? (
                    <span className="mono" style={{ color: "var(--volt)" }}>
                      {estimateDataUriKb(photoDataUri)} · 160×160 · Click or drop to replace
                    </span>
                  ) : resolvedImage ? (
                    <span>Using image URL · Click or drop a file to replace</span>
                  ) : (
                    <span>Drag &amp; drop PNG, JPG, WebP, or GIF</span>
                  )}
                </div>
              </div>

              <span
                aria-hidden="true"
                className="pill-volt"
                style={{ padding: "6px 12px", fontSize: "11.5px", flexShrink: 0 }}
              >
                {resolvedImage ? "Replace" : "Choose File"}
              </span>
            </div>

            {photoError && (
              <div style={{ fontSize: "12px", color: "var(--down)" }}>{photoError}</div>
            )}

            {/* Action links placed cleanly outside role="button" dropzone for valid A11y */}
            <div style={{ display: "flex", justifyContent: resolvedImage ? "space-between" : "flex-end", alignItems: "center", gap: "12px" }}>
              {resolvedImage && (
                <button
                  type="button"
                  onClick={handleRemovePhoto}
                  style={{
                    fontSize: "11.5px",
                    color: "var(--down)",
                    fontWeight: 600,
                    textDecoration: "underline",
                    textUnderlineOffset: "3px",
                  }}
                >
                  Remove photo
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowUrlToggle((prev) => !prev)}
                style={{
                  fontSize: "11.5px",
                  color: "var(--text-dim)",
                  textDecoration: "underline",
                  textUnderlineOffset: "3px",
                }}
              >
                {showUrlToggle ? "Hide image URL" : "Or paste image URL"}
              </button>
            </div>

            {showUrlToggle && (
              <input
                value={photoUrlInput}
                onChange={(e) => {
                  setPhotoDataUri(null);
                  setPhotoFileName(null);
                  setPhotoUrlInput(e.target.value);
                }}
                placeholder="https://example.com/token-logo.png"
                className="input-luxury mono"
                style={{ fontSize: "12.5px" }}
              />
            )}
          </div>

          {/* Name & Ticker Side by Side */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "12px" }}>
            <label style={labelStyle}>
              <span>Token Name *</span>
              <input
                value={name}
                maxLength={40}
                onChange={(e) => setName(e.target.value)}
                placeholder="Elysium Ape"
                className="input-luxury"
              />
            </label>
            <label style={labelStyle}>
              <span>Ticker Symbol *</span>
              <div style={{ position: "relative" }}>
                <span
                  className="mono"
                  style={{
                    position: "absolute",
                    left: "13px",
                    top: "50%",
                    transform: "translateY(-50%)",
                    color: "var(--volt)",
                    fontWeight: 700,
                    fontSize: "14px",
                    pointerEvents: "none",
                  }}
                >
                  $
                </span>
                <input
                  value={symbol}
                  maxLength={12}
                  onChange={(e) => setSymbol(e.target.value.replace(/^\$+/, "").toUpperCase().slice(0, 12))}
                  placeholder="EAPE"
                  className="input-luxury mono"
                  style={{ paddingLeft: "26px" }}
                />
              </div>
            </label>
          </div>

          {/* Optional Short Description */}
          <label style={labelStyle}>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span>Short Description (optional)</span>
              <span className="mono" style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                {description.length}/240
              </span>
            </div>
            <textarea
              rows={2}
              maxLength={240}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What makes your token fun or special?"
              className="input-luxury"
              style={{ resize: "vertical", minHeight: "64px" }}
            />
          </label>

          {/* Collapsible Social Links (closed by default) */}
          <div style={{ borderTop: "1px solid var(--border)", paddingTop: "12px", display: "grid", gap: "12px" }}>
            <button
              type="button"
              onClick={() => setShowSocials((prev) => !prev)}
              aria-expanded={showSocials}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                width: "100%",
                fontSize: "13px",
                fontWeight: 600,
                color: "var(--text-secondary)",
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                <span>Add Social Links (X, Website, Telegram)</span>
                {filledSocialCount > 0 && (
                  <span className="pill-volt mono" style={{ padding: "1px 7px", fontSize: "10px" }}>
                    {filledSocialCount} added
                  </span>
                )}
              </span>
              <span style={{ color: "var(--text-dim)", fontSize: "12px" }}>{showSocials ? "▴" : "▾"}</span>
            </button>

            {showSocials && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "10px" }}>
                <label style={labelStyle}>
                  <span>X (Twitter)</span>
                  <input
                    value={twitter}
                    onChange={(e) => setTwitter(e.target.value)}
                    placeholder="https://x.com/..."
                    className="input-luxury"
                    style={{ fontSize: "13px" }}
                  />
                </label>
                <label style={labelStyle}>
                  <span>Website</span>
                  <input
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    placeholder="https://..."
                    className="input-luxury"
                    style={{ fontSize: "13px" }}
                  />
                </label>
                <label style={labelStyle}>
                  <span>Telegram</span>
                  <input
                    value={telegram}
                    onChange={(e) => setTelegram(e.target.value)}
                    placeholder="https://t.me/..."
                    className="input-luxury"
                    style={{ fontSize: "13px" }}
                  />
                </label>
              </div>
            )}
          </div>
        </section>

        {/* STEP 2: Pair & Rewards */}
        <section className="glass-card anim-up anim-delay-1" style={cardStyle}>
          <div style={headerRowStyle}>
            <span className="eyebrow">2 · PAIR &amp; REWARDS</span>
            <span className="mono" style={{ fontSize: "11.5px", color: "var(--text-dim)" }}>
              Paired on Uniswap V4
            </span>
          </div>

          {/* Quote Pair Pills — 4+4 grid on desktop, 2x4 on mobile */}
          <div style={{ display: "grid", gap: "8px" }}>
            <span style={{ fontSize: "12.5px", fontWeight: 600, color: "var(--text-secondary)" }}>Quote Pair</span>
            <div className="ls-quote-grid">
              {CURATED_QUOTES_99901.map((q) => {
                const active = q.address.toLowerCase() === quoteAddr.toLowerCase();
                return (
                  <button
                    key={q.address}
                    type="button"
                    onClick={() => handleSelectQuote(q.address)}
                    className="mono"
                    style={{
                      padding: "9px 10px",
                      borderRadius: "10px",
                      border: active ? "1px solid var(--volt)" : "1px solid var(--border-strong)",
                      background: active ? "var(--volt-dim)" : "rgba(5, 6, 7, 0.6)",
                      color: active ? "var(--volt)" : "var(--text)",
                      fontWeight: 700,
                      fontSize: "12px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "5px",
                      minWidth: 0,
                      transition: "all var(--dur-fast) var(--ease-out)",
                    }}
                  >
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {q.symbol}
                    </span>
                    <span
                      style={{
                        fontSize: "9.5px",
                        fontWeight: 600,
                        color: active ? "var(--volt-glow)" : "var(--text-dim)",
                        flexShrink: 0,
                      }}
                    >
                      {kindBadgeLabel(q)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4 Simple Reward Styles — clean 2x2 grid */}
          <div style={{ display: "grid", gap: "8px" }}>
            <span style={{ fontSize: "12.5px", fontWeight: 600, color: "var(--text-secondary)" }}>Reward Style</span>
            <div className="ls-reward-grid">
              {REWARD_STYLES.map((styleOpt) => {
                const selected = activeStyle === styleOpt.id;
                return (
                  <button
                    key={styleOpt.id}
                    type="button"
                    onClick={() => applyRewardStyle(styleOpt)}
                    className={selected ? "glass-card-volt" : "glass-card-interactive"}
                    style={{
                      textAlign: "left",
                      padding: "13px 15px",
                      borderRadius: "13px",
                      display: "grid",
                      gap: "5px",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: "8px",
                        flexWrap: "nowrap",
                      }}
                    >
                      <span
                        style={{
                          fontWeight: 700,
                          fontSize: "13.5px",
                          color: selected ? "var(--volt)" : "var(--text)",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {styleOpt.name}
                      </span>
                      {styleOpt.badge && (
                        <span
                          className="pill-volt"
                          style={{ padding: "2px 7px", fontSize: "10px", flexShrink: 0, whiteSpace: "nowrap" }}
                        >
                          {styleOpt.badge}
                        </span>
                      )}
                    </div>
                    <span style={{ fontSize: "12px", color: "var(--text-dim)", lineHeight: 1.4 }}>
                      {styleOpt.summary}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Reward Stock Picker (visible when Stock Dividends active or holderPct > 0) */}
          {needsVault && holderPct > 0 && (
            <div style={{ display: "grid", gap: "8px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                <span style={{ fontSize: "12.5px", fontWeight: 600, color: "var(--volt)" }}>
                  Reward Asset Paid to Holders
                </span>
                <span className="pill-stock mono" style={{ padding: "2px 8px", fontSize: "10.5px" }}>
                  Pays {selectedReward.symbol}
                </span>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "7px" }}>
                {allowedRewards.map((r) => {
                  const active = r.address.toLowerCase() === selectedReward.address.toLowerCase();
                  return (
                    <button
                      key={r.address}
                      type="button"
                      onClick={() => setRewardAddr(r.address)}
                      className="mono"
                      style={{
                        padding: "7px 12px",
                        borderRadius: "999px",
                        border: active ? "1px solid var(--volt)" : "1px solid var(--border-strong)",
                        background: active ? "var(--volt-dim)" : "rgba(5, 6, 7, 0.6)",
                        color: active ? "var(--volt)" : "var(--text)",
                        fontWeight: 700,
                        fontSize: "12px",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "5px",
                        transition: "all var(--dur-fast) var(--ease-out)",
                      }}
                    >
                      <span>{r.symbol}</span>
                      {r.kind === "stock" && (
                        <span style={{ fontSize: "10px", color: active ? "var(--volt-glow)" : "var(--text-dim)" }}>
                          ★
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              {!selectedQuote.native && (
                <p style={{ fontSize: "11.5px", color: "var(--text-dim)", lineHeight: 1.45 }}>
                  Direct V4 dividend routes for {selectedQuote.symbol}:{" "}
                  {allowedRewards.map((r) => r.symbol).join(", ")}. Pick HYPE pair to pay dividends in all 6
                  stock/base assets.
                </p>
              )}
            </div>
          )}

          {/* Direct Tax, Fee Split & Anti-Sniper Controls (always visible) */}
          <div
            style={{
              borderTop: "1px solid var(--border)",
              paddingTop: "14px",
              display: "grid",
              gap: "16px",
            }}
          >
            <div
              style={{
                display: "grid",
                gap: "16px",
                padding: "16px",
                borderRadius: "13px",
                background: "rgba(5, 6, 7, 0.55)",
                border: "1px solid var(--border)",
              }}
            >
              {/* Swap Tax */}
              <div style={{ display: "grid", gap: "8px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div>
                    <div style={{ fontSize: "13px", fontWeight: 700 }}>Swap Tax (0% – 10%)</div>
                    <div style={{ fontSize: "11.5px", color: "var(--text-dim)" }}>
                      Can only be lowered or locked forever after launch · +0.40% protocol fee
                    </div>
                  </div>
                  <span className="kpi-value" style={{ fontSize: "18px", color: "var(--volt)" }}>
                    {taxPct}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={10}
                  step={1}
                  value={taxPct}
                  onChange={(e) => updateTaxPct(Number(e.target.value))}
                  className="slider-volt"
                />
                <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                  {[0, 1, 2, 3, 5, 8, 10].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => updateTaxPct(pct)}
                      className={taxPct === pct ? "pill-volt mono" : "btn-subtle mono"}
                      style={{ padding: "5px 11px", fontSize: "12px" }}
                    >
                      {pct}%
                    </button>
                  ))}
                </div>
              </div>

              {/* Split Sliders */}
              {needsVault && (
                <div style={{ display: "grid", gap: "10px", borderTop: "1px solid var(--border)", paddingTop: "14px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <div>
                      <div style={{ fontSize: "13px", fontWeight: 700 }}>Tax Allocation Split</div>
                      <div style={{ fontSize: "11.5px", color: "var(--text-dim)" }}>
                        {taxPct > 0
                          ? `Choose how your ${taxPct}% swap tax is distributed`
                          : "Choose how anti-sniper launch fees are distributed"}
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <span
                        className={splitSum === 100 ? "pill-up mono" : "pill mono"}
                        style={
                          splitSum !== 100
                            ? {
                                borderColor: "rgba(251, 113, 133, 0.45)",
                                background: "var(--down-dim)",
                                color: "var(--down)",
                              }
                            : undefined
                        }
                      >
                        {splitSum}% / 100%
                      </span>
                      {splitSum !== 100 && (
                        <button
                          type="button"
                          onClick={handleAutoBalance}
                          className="btn-subtle"
                          style={{
                            padding: "4px 9px",
                            borderColor: "var(--volt-border)",
                            color: "var(--volt)",
                            fontSize: "11px",
                          }}
                        >
                          Auto-Balance 100%
                        </button>
                      )}
                    </div>
                  </div>

                  <SplitSliderRow
                    label="Creator Wallet (Unlocked Block 1)"
                    color="#34d399"
                    value={creatorPct}
                    onChange={(v) => {
                      setActiveStyle(null);
                      setCreatorPct(v);
                    }}
                  />

                  {/* Multi-Wallet Creator Split (Up to 5 Recipients — On-Chain SentFactory) */}
                  {creatorPct > 0 && (
                    <div
                      style={{
                        display: "grid",
                        gap: "9px",
                        padding: showMultiCreator ? "11px 12px" : "2px 0 4px",
                        borderRadius: "10px",
                        background: showMultiCreator ? "rgba(52, 211, 153, 0.04)" : "transparent",
                        border: showMultiCreator ? "1px solid rgba(52, 211, 153, 0.22)" : "none",
                      }}
                    >
                      <button
                        type="button"
                        onClick={handleToggleMultiCreator}
                        aria-expanded={showMultiCreator}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: "8px",
                          width: "100%",
                          fontSize: "11.5px",
                          fontWeight: 600,
                          color: useCustomCreatorSplit ? "#34d399" : "var(--text-dim)",
                        }}
                      >
                        <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                          <span>Split Creator Fee across multiple wallets</span>
                          <span
                            className="mono"
                            style={{
                              padding: "1px 6px",
                              borderRadius: "999px",
                              fontSize: "10.5px",
                              background:
                                activeCreatorWalletCount > 1
                                  ? "rgba(52, 211, 153, 0.16)"
                                  : "rgba(255, 255, 255, 0.06)",
                              color: activeCreatorWalletCount > 1 ? "#34d399" : "var(--text-dim)",
                            }}
                          >
                            {activeCreatorWalletCount}/{MAX_CREATOR_WALLETS}
                          </span>
                        </span>
                        <span>{showMultiCreator ? "▴" : "▾"}</span>
                      </button>

                      {showMultiCreator && (
                        <div style={{ display: "grid", gap: "8px" }}>
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              gap: "8px",
                              flexWrap: "wrap",
                              fontSize: "11px",
                            }}
                          >
                            <span style={{ color: "var(--text-dim)" }}>
                              Recipients share your{" "}
                              <strong className="mono" style={{ color: "#34d399" }}>
                                {creatorPct}%
                              </strong>{" "}
                              creator allocation on-chain
                            </span>
                            <span
                              className="mono num"
                              style={{
                                fontWeight: 700,
                                color:
                                  creatorWalletsSumBps === Math.round(creatorPct * 100) ? "#34d399" : "var(--down)",
                              }}
                            >
                              {(creatorWalletsSumBps / 100).toFixed(creatorWalletsSumBps % 100 === 0 ? 0 : 2)}% /{" "}
                              {creatorPct}%
                            </span>
                          </div>

                          <div style={{ display: "grid", gap: "6px" }}>
                            {creatorWallets.map((row, idx) => (
                              <div key={row.id} className="ls-creator-row">
                                <input
                                  value={row.address}
                                  onChange={(e) => handleUpdateCreatorWallet(row.id, { address: e.target.value })}
                                  placeholder={idx === 0 ? wallet.address ?? "0x... primary wallet" : `0x... wallet #${idx + 1}`}
                                  aria-label={`Creator wallet ${idx + 1} address`}
                                  className="input-luxury mono"
                                  style={{ padding: "7px 10px", fontSize: "11.5px" }}
                                />
                                <div style={{ position: "relative" }}>
                                  <input
                                    value={row.sharePct}
                                    onChange={(e) => handleUpdateCreatorWallet(row.id, { sharePct: e.target.value })}
                                    placeholder="0"
                                    inputMode="decimal"
                                    aria-label={`Creator wallet ${idx + 1} share percentage`}
                                    className="input-luxury mono num"
                                    style={{ padding: "7px 22px 7px 9px", fontSize: "11.5px", width: "100%" }}
                                  />
                                  <span
                                    className="mono"
                                    style={{
                                      position: "absolute",
                                      right: "8px",
                                      top: "50%",
                                      transform: "translateY(-50%)",
                                      fontSize: "11px",
                                      color: "var(--text-dim)",
                                      pointerEvents: "none",
                                    }}
                                  >
                                    %
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveCreatorWallet(row.id)}
                                  disabled={creatorWallets.length <= 1}
                                  aria-label={`Remove wallet ${idx + 1}`}
                                  style={{
                                    width: "28px",
                                    height: "28px",
                                    borderRadius: "8px",
                                    border: "1px solid var(--border)",
                                    color: creatorWallets.length <= 1 ? "rgba(255,255,255,0.2)" : "var(--text-dim)",
                                    cursor: creatorWallets.length <= 1 ? "not-allowed" : "pointer",
                                    fontSize: "14px",
                                    display: "grid",
                                    placeItems: "center",
                                  }}
                                >
                                  ×
                                </button>
                              </div>
                            ))}
                          </div>

                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                            <div style={{ display: "inline-flex", gap: "6px", flexWrap: "wrap" }}>
                              {creatorWallets.length < MAX_CREATOR_WALLETS && (
                                <button
                                  type="button"
                                  onClick={handleAddCreatorWallet}
                                  className="btn-subtle"
                                  style={{
                                    padding: "4px 9px",
                                    fontSize: "11px",
                                    borderColor: "rgba(52, 211, 153, 0.35)",
                                    color: "#34d399",
                                  }}
                                >
                                  + Add Wallet
                                </button>
                              )}
                              {creatorWallets.length >= 2 && (
                                <button
                                  type="button"
                                  onClick={handleSplitCreatorEvenly}
                                  className="btn-subtle"
                                  style={{
                                    padding: "4px 9px",
                                    fontSize: "11px",
                                    borderColor: "var(--volt-border)",
                                    color: "var(--volt)",
                                  }}
                                >
                                  Split Evenly
                                </button>
                              )}
                            </div>

                            {useCustomCreatorSplit && (
                              <button
                                type="button"
                                onClick={handleResetCreatorWallets}
                                style={{
                                  fontSize: "11px",
                                  color: "var(--text-dim)",
                                  textDecoration: "underline",
                                  textUnderlineOffset: "3px",
                                }}
                              >
                                Use solo wallet
                              </button>
                            )}
                          </div>

                          {creatorWalletsValidation && !creatorWalletsValidation.ok && (
                            <div style={{ fontSize: "11.5px", color: "var(--down)" }}>
                              {creatorWalletsValidation.error}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <SplitSliderRow
                    label="Buyback & Burn (0xdead)"
                    color="#fbbf24"
                    value={burnPct}
                    onChange={(v) => {
                      setActiveStyle(null);
                      setBurnPct(v);
                    }}
                  />
                  <SplitSliderRow
                    label={`Holder Dividends (${selectedReward.symbol})`}
                    color="#c6f600"
                    value={holderPct}
                    onChange={(v) => {
                      setActiveStyle(null);
                      setHolderPct(v);
                    }}
                  />
                </div>
              )}

              {/* Anti-Sniper Protection */}
              <div style={{ display: "grid", gap: "10px", borderTop: "1px solid var(--border)", paddingTop: "14px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                  <div>
                    <div style={{ fontSize: "13px", fontWeight: 700 }}>Anti-Sniper Protection</div>
                    <div style={{ fontSize: "11.5px", color: "var(--text-dim)" }}>
                      Decaying early-buy fee at launch · Dev Buy is exempt
                    </div>
                  </div>
                  <div style={{ display: "inline-flex", gap: "5px" }}>
                    {ANTI_SNIPER_WINDOWS.map((w) => (
                      <button
                        key={w.minutes}
                        type="button"
                        onClick={() => {
                          setActiveStyle(null);
                          setAntiSniperMin(w.minutes);
                          if (w.minutes > 0 && splitSum === 0) {
                            setCreatorPct(20);
                            setBurnPct(30);
                            setHolderPct(50);
                          }
                        }}
                        className={antiSniperMin === w.minutes ? "pill-volt mono" : "btn-subtle mono"}
                        style={{ padding: "5px 10px", fontSize: "11.5px" }}
                      >
                        {w.label}
                      </button>
                    ))}
                  </div>
                </div>

                {antiSniperMin > 0 && (
                  <div style={{ display: "grid", gap: "6px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", gap: "8px", flexWrap: "wrap" }}>
                      <span style={{ color: "var(--text-dim)" }}>Starting Buy Fee</span>
                      <span className="mono" style={{ fontWeight: 700, color: "var(--volt)" }}>
                        {effectiveAntiSniperStartPct}% → {(taxPct + 0.4).toFixed(1)}% total over {antiSniperMin}m
                      </span>
                    </div>
                    <input
                      type="range"
                      min={minEarlyBuyPct}
                      max={95}
                      step={1}
                      value={effectiveAntiSniperStartPct}
                      onChange={(e) => {
                        setActiveStyle(null);
                        setAntiSniperStartPct(Math.max(minEarlyBuyPct, Number(e.target.value)));
                      }}
                      className="slider-volt"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Optional Custom Salt Toggle */}
            <div style={{ display: "grid", gap: "8px" }}>
              <button
                type="button"
                onClick={() => setShowAdvanced((prev) => !prev)}
                aria-expanded={showAdvanced}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  width: "100%",
                  fontSize: "12px",
                  fontWeight: 600,
                  color: "var(--text-dim)",
                }}
              >
                <span>Custom Token Address Salt (optional)</span>
                <span>{showAdvanced ? "▴" : "▾"}</span>
              </button>
              {showAdvanced && (
                <label style={labelStyle}>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span>CREATE2 Salt Tag</span>
                    <span
                      className="mono"
                      style={{ fontSize: "11px", color: saltBytes >= 32 ? "var(--warn)" : "var(--text-dim)" }}
                    >
                      {saltBytes}/32 bytes
                    </span>
                  </div>
                  <input
                    value={saltText}
                    onChange={(e) => setSaltText(clampUtf8Bytes(e.target.value, 32))}
                    placeholder="SENT"
                    className="input-luxury mono"
                    style={{ fontSize: "13px" }}
                  />
                </label>
              )}
            </div>
          </div>
        </section>

        {/* STEP 3: Optional Initial Buy & Launch */}
        <section className="glass-card anim-up anim-delay-2" style={cardStyle}>
          <div style={headerRowStyle}>
            <span className="eyebrow">3 · INITIAL BUY &amp; LAUNCH</span>
            <span className="pill-up" style={{ fontSize: "10.5px" }}>
              EXEMPT FROM ANTI-SNIPER
            </span>
          </div>

          <div style={{ display: "grid", gap: "10px" }}>
            <label style={labelStyle}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <span>Initial Dev Buy ({selectedQuote.symbol}, optional)</span>
                {wallet.address && (
                  <span className="mono num" style={{ fontSize: "11.5px", color: "var(--text-dim)" }}>
                    Balance:{" "}
                    <strong style={{ color: "var(--text-secondary)", fontWeight: 700 }}>
                      {balanceLoading
                        ? "…"
                        : walletBalance !== null
                          ? `${formatBalanceDisplay(walletBalance, selectedQuote.decimals)} ${selectedQuote.symbol}`
                          : `— ${selectedQuote.symbol}`}
                    </strong>
                  </span>
                )}
              </div>
              <input
                value={devBuy}
                onChange={(e) => setDevBuy(e.target.value)}
                placeholder="0"
                inputMode="decimal"
                className="input-luxury mono num"
              />
            </label>

            {wallet.address ? (
              <div style={{ display: "grid", gap: "5px" }}>
                <div className="ls-devbuy-grid">
                  {([25, 50, 75, 100] as const).map((pct) => {
                    const label = pct === 100 ? "MAX" : `${pct}%`;
                    const targetWei = pct === 100 ? spendableBalanceWei : (spendableBalanceWei * BigInt(pct)) / 100n;
                    const expectedStr = targetWei > 0n ? formatInputFromWeiFloor(targetWei, selectedQuote.decimals) : "0";
                    const active = walletBalance !== null && spendableBalanceWei > 0n && devBuy.trim() === expectedStr;
                    return (
                      <button
                        key={pct}
                        type="button"
                        disabled={walletBalance === null || balanceLoading}
                        onClick={() => applyBalancePercent(pct)}
                        className={active ? "pill-volt mono" : "btn-subtle mono"}
                        style={{
                          padding: "6px 6px",
                          fontSize: "11.5px",
                          justifyContent: "center",
                          whiteSpace: "nowrap",
                          opacity: walletBalance === null ? 0.55 : 1,
                        }}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                {selectedQuote.native && (
                  <span style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                    MAX reserves 0.02 HYPE for launch gas.
                  </span>
                )}
              </div>
            ) : (
              <div className="ls-devbuy-grid">
                {devBuyChips.map((chip) => {
                  const active = devBuy.trim() === chip;
                  return (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setDevBuy(chip)}
                      className={active ? "pill-volt mono" : "btn-subtle mono"}
                      style={{
                        padding: "6px 6px",
                        fontSize: "11.5px",
                        justifyContent: "center",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {chip} {selectedQuote.symbol}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Live Dev Buy Readout Box */}
            {devBuyNum > 0 && (
              <div
                style={{
                  display: "grid",
                  gap: "10px",
                  padding: "13px 14px",
                  borderRadius: "12px",
                  background: "rgba(5, 6, 7, 0.72)",
                  border: devBuyEstimate.devHoldWarning
                    ? "1px solid rgba(251, 191, 36, 0.42)"
                    : "1px solid var(--volt-border)",
                }}
              >
                <div style={{ display: "grid", gap: "7px", fontSize: "12px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "10px" }}>
                    <span style={{ color: "var(--text-dim)" }}>You Receive</span>
                    <span className="mono num" style={{ fontWeight: 700, color: "var(--text)", fontSize: "13px" }}>
                      ~{formatTokensCompact(devBuyEstimate.tokensOut)} ${previewSymbol}
                    </span>
                  </div>

                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "10px" }}>
                    <span style={{ color: "var(--text-dim)" }}>Share of Supply</span>
                    <span
                      className="mono num"
                      style={{
                        fontWeight: 800,
                        color: devBuyEstimate.devHoldWarning ? "var(--warn)" : "var(--volt)",
                      }}
                    >
                      {supplyPctFormatted}% of 1B
                    </span>
                  </div>

                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "10px", flexWrap: "wrap" }}>
                    <span style={{ color: "var(--text-dim)" }}>Est. Cost</span>
                    <span className="mono num" style={{ color: "var(--text-secondary)", textAlign: "right" }}>
                      {devBuyUsdStr ? <strong style={{ color: "var(--text)" }}>{devBuyUsdStr}</strong> : null}
                      {devBuyUsdStr ? " (" : ""}
                      {devBuy.trim()} {selectedQuote.symbol} · {protocolFeePctLabel}% protocol fee only, anti-sniper exempt
                      {devBuyUsdStr ? ")" : ""}
                    </span>
                  </div>

                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "10px", flexWrap: "wrap" }}>
                    <span style={{ color: "var(--text-dim)" }}>Market Cap</span>
                    <span className="mono num" style={{ color: "var(--text-secondary)", textAlign: "right" }}>
                      {openingMcapUsdStr ?? `${formatQuoteCompactNum(devBuyEstimate.openingMcapQuote)} ${selectedQuote.symbol}`}{" "}
                      Opening →{" "}
                      <strong style={{ color: "var(--text)" }}>
                        {postBuyMcapUsdStr ?? `${formatQuoteCompactNum(devBuyEstimate.postBuyMcapQuote)} ${selectedQuote.symbol}`}
                      </strong>{" "}
                      Post-Buy{" "}
                      <span style={{ color: devBuyEstimate.priceImpactPct > 25 ? "var(--warn)" : "var(--up)" }}>
                        (+{devBuyEstimate.priceImpactPct.toFixed(1)}% price impact)
                      </span>
                    </span>
                  </div>
                </div>

                {devBuyEstimate.devHoldWarning && (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                      padding: "8px 11px",
                      borderRadius: "9px",
                      background: "var(--warn-dim)",
                      border: "1px solid rgba(251, 191, 36, 0.38)",
                      color: "var(--warn)",
                      fontSize: "11.5px",
                      fontWeight: 600,
                      lineHeight: 1.4,
                    }}
                  >
                    <span aria-hidden="true">⚠</span>
                    <span>
                      Dev holds {devBuyEstimate.supplyPct.toFixed(1)}% of total supply — visible to all traders on-chain.
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {formError && (
            <div
              style={{
                color: "var(--down)",
                fontSize: "13px",
                padding: "11px 14px",
                background: "var(--down-dim)",
                border: "1px solid rgba(251, 113, 133, 0.32)",
                borderRadius: "10px",
              }}
            >
              {formError}
            </div>
          )}

          {launchSuccessHash && (
            <div
              style={{
                color: "var(--up)",
                fontSize: "13px",
                padding: "12px 14px",
                background: "var(--up-dim)",
                border: "1px solid rgba(52, 211, 153, 0.35)",
                borderRadius: "10px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
                flexWrap: "wrap",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span className="live-dot-up" />
                <span>
                  Token launched!{" "}
                  <a
                    href={`${EXPLORER_TX_BASE}/${launchSuccessHash}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mono"
                    style={{ color: "var(--up)", textDecoration: "underline", textUnderlineOffset: "3px" }}
                  >
                    {truncateHash(launchSuccessHash)} ↗
                  </a>
                </span>
              </div>
              <Link
                href="/explore"
                className="mono"
                style={{
                  color: "var(--volt)",
                  fontWeight: 700,
                  fontSize: "12px",
                  textDecoration: "underline",
                  textUnderlineOffset: "3px",
                }}
              >
                View in Explore →
              </Link>
            </div>
          )}

          <div style={{ display: "grid", gap: "10px" }}>
            {insufficientGas && (
              <div
                style={{
                  color: "var(--warn)",
                  fontSize: "12.5px",
                  background: "var(--warn-dim)",
                  border: "1px solid rgba(251, 191, 36, 0.35)",
                  borderRadius: "10px",
                  padding: "10px 14px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "12px",
                  flexWrap: "wrap",
                }}
              >
                <span>Connected wallet has 0 HYPE on Elysium for transaction gas.</span>
                <a
                  href={RELAY_BRIDGE_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="mono"
                  style={{ color: "var(--volt)", fontWeight: 700, fontSize: "11.5px", whiteSpace: "nowrap" }}
                >
                  Bridge HYPE via Relay ↗
                </a>
              </div>
            )}

            {insufficientDevBuyBalance && (
              <div
                style={{
                  color: "var(--down)",
                  fontSize: "12.5px",
                  background: "var(--down-dim)",
                  border: "1px solid rgba(251, 113, 133, 0.35)",
                  borderRadius: "10px",
                  padding: "10px 14px",
                }}
              >
                Insufficient {selectedQuote.symbol} balance for this Dev Buy amount.
              </div>
            )}

            {erc20AlreadyApproved && (
              <div
                className="mono"
                style={{
                  fontSize: "11.5px",
                  color: "var(--up)",
                  textAlign: "center",
                }}
              >
                ✓ {selectedQuote.symbol} Approved for SentFactory
              </div>
            )}

            {needsErc20Approve && appConfig.contracts.factory && (
              <button
                type="button"
                disabled={insufficientGas || insufficientDevBuyBalance}
                onClick={() => {
                  setFormError(null);
                  const parsed = parseDevBuyAmount(devBuy, selectedQuote.decimals, selectedQuote.symbol);
                  if (!parsed.ok) {
                    setFormError(parsed.error);
                    return;
                  }
                  if (parsed.value <= 0n) return;
                  setIntent(
                    buildApproveIntent({
                      chainId: appConfig.chainId,
                      token: selectedQuote.address,
                      tokenSymbol: selectedQuote.symbol,
                      spender: appConfig.contracts.factory!,
                      amount: parsed.value,
                    }),
                  );
                }}
                className="btn-ghost"
                style={{ width: "100%", borderColor: "var(--volt-border)", color: "var(--volt)" }}
              >
                1. Approve {selectedQuote.symbol} for Dev Buy
              </button>
            )}

            <button
              type="button"
              disabled={insufficientGas || insufficientDevBuyBalance || (Boolean(wallet.address) && needsErc20Approve)}
              onClick={handleReview}
              className="btn-volt"
              style={{ width: "100%", padding: "15px 22px", fontSize: "15.5px" }}
            >
              {insufficientGas
                ? "Need HYPE for Gas"
                : insufficientDevBuyBalance
                  ? `Insufficient ${selectedQuote.symbol} Balance`
                  : Boolean(wallet.address) && needsErc20Approve
                    ? `Approve ${selectedQuote.symbol} First`
                    : hasDevBuy
                      ? `${needsErc20Approve ? "2. " : ""}Launch Token + ${devBuy.trim()} ${selectedQuote.symbol} Dev Buy`
                      : "Launch Token · Free (0 HYPE)"}
            </button>
          </div>
        </section>
      </div>

      {/* RIGHT COLUMN: Sticky Clean Live Card Preview */}
      <aside className="ls-preview-aside">
        <div
          className="glass-card-volt card-beam anim-up anim-delay-2"
          style={{ padding: "22px", display: "grid", gap: "18px" }}
        >
          {/* Preview Header */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "7px" }}>
              <span className="live-dot" />
              <span className="eyebrow">LIVE PREVIEW</span>
            </div>
            <span className="pill-up" style={{ fontSize: "10px" }}>
              0 HYPE FEE
            </span>
          </div>

          {/* Token Avatar + Identity */}
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <div
              style={{
                width: "64px",
                height: "64px",
                borderRadius: "16px",
                padding: "2px",
                background:
                  "linear-gradient(135deg, rgba(198, 246, 0, 0.95) 0%, rgba(52, 211, 153, 0.55) 60%, rgba(255, 255, 255, 0.16) 100%)",
                boxShadow: "0 0 24px rgba(198, 246, 0, 0.22)",
                flexShrink: 0,
              }}
            >
              <div
                style={{
                  width: "100%",
                  height: "100%",
                  borderRadius: "14px",
                  overflow: "hidden",
                  background: "radial-gradient(circle at 30% 25%, #1a232b 0%, #07090b 100%)",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                {resolvedImage ? (
                  <img
                    src={resolvedImage}
                    alt={`${previewSymbol} avatar`}
                    style={{ width: "100%", height: "100%", objectFit: "cover" }}
                  />
                ) : (
                  <span
                    className="mono"
                    style={{
                      fontWeight: 800,
                      fontSize: "19px",
                      letterSpacing: "0.04em",
                      color: "var(--volt-glow)",
                    }}
                  >
                    {previewInitials}
                  </span>
                )}
              </div>
            </div>

            <div style={{ minWidth: 0, display: "grid", gap: "3px" }}>
              <div
                style={{
                  fontSize: "22px",
                  fontWeight: 800,
                  letterSpacing: "-0.025em",
                  color: "var(--text)",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                ${previewSymbol}
              </div>
              <div
                style={{
                  fontSize: "13.5px",
                  color: "var(--text-secondary)",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {previewName}
              </div>
            </div>
          </div>

          {/* Optional Description Snippet */}
          {description.trim() && (
            <p
              style={{
                fontSize: "12.5px",
                color: "var(--text-dim)",
                lineHeight: 1.5,
                display: "-webkit-box",
                WebkitLineClamp: 2,
                WebkitBoxOrient: "vertical",
                overflow: "hidden",
              }}
            >
              {description.trim()}
            </p>
          )}

          {/* Key Badges */}
          <div style={{ display: "flex", flexWrap: "wrap", gap: "7px" }}>
            <span className="pill mono">{selectedQuote.symbol} Pair</span>
            {needsVault && holderPct > 0 && (
              <span className="pill-stock mono">Pays {selectedReward.symbol}</span>
            )}
            <span className={taxPct > 0 ? "pill-volt mono" : "pill mono"}>
              {taxPct}% Tax
            </span>
          </div>

          {/* Dual Interactive Animated SVG Donuts */}
          <div className="ls-donut-grid">
            {/* Donut 1: Fee Allocation */}
            <div
              style={{
                display: "grid",
                gap: "10px",
                padding: "12px 10px",
                borderRadius: "13px",
                background: invalidSplit ? "var(--down-dim)" : "rgba(5, 6, 7, 0.58)",
                border: invalidSplit ? "1px solid rgba(251, 113, 133, 0.45)" : "1px solid var(--border)",
                alignContent: "start",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "4px",
                  fontSize: "10.5px",
                  fontWeight: 700,
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                  color: invalidSplit ? "var(--down)" : "var(--text-dim)",
                }}
              >
                <span>Fee Split</span>
                {invalidSplit && (
                  <span className="mono" style={{ fontSize: "9.5px", color: "var(--down)" }}>
                    ≠100%
                  </span>
                )}
              </div>

              <div style={{ display: "grid", placeItems: "center" }}>
                <SvgDonut
                  ariaLabel="Fee allocation donut chart"
                  mode={invalidSplit ? "error" : !needsVault ? "neutral" : "segments"}
                  segments={[
                    { key: "creator", pct: creatorPct, color: "#34d399" },
                    { key: "burn", pct: burnPct, color: "#fbbf24" },
                    { key: "holder", pct: holderPct, color: "#c6f600" },
                  ]}
                  centerPrimary={
                    invalidSplit ? `${splitSum}%` : !needsVault ? "FAIR" : taxPct > 0 ? `${taxPct}%` : "0%"
                  }
                  centerSecondary={
                    invalidSplit ? "INVALID" : !needsVault ? "0% TAX" : taxPct > 0 ? "TAX" : "SNIPER"
                  }
                  centerColor={invalidSplit ? "#fb7185" : !needsVault ? "var(--text-secondary)" : "var(--text)"}
                />
              </div>

              <div style={{ display: "grid", gap: "4px", fontSize: "11px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "var(--text-dim)" }}>
                    <span
                      style={{
                        width: "6px",
                        height: "6px",
                        borderRadius: "999px",
                        background: invalidSplit ? "#fb7185" : needsVault ? "#34d399" : "rgba(255,255,255,0.22)",
                        flexShrink: 0,
                      }}
                    />
                    Creator{needsVault && creatorPct > 0 && activeCreatorWalletCount > 1 ? ` (${activeCreatorWalletCount}w)` : ""}
                  </span>
                  <span
                    className="mono num"
                    style={{
                      fontWeight: 700,
                      color: invalidSplit ? "#fb7185" : needsVault ? "#34d399" : "var(--text-dim)",
                    }}
                  >
                    {needsVault ? creatorPct : 0}%
                  </span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "var(--text-dim)" }}>
                    <span
                      style={{
                        width: "6px",
                        height: "6px",
                        borderRadius: "999px",
                        background: invalidSplit ? "#fb7185" : needsVault ? "#fbbf24" : "rgba(255,255,255,0.22)",
                        flexShrink: 0,
                      }}
                    />
                    Burn
                  </span>
                  <span
                    className="mono num"
                    style={{
                      fontWeight: 700,
                      color: invalidSplit ? "#fb7185" : needsVault ? "#fbbf24" : "var(--text-dim)",
                    }}
                  >
                    {needsVault ? burnPct : 0}%
                  </span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "var(--text-dim)" }}>
                    <span
                      style={{
                        width: "6px",
                        height: "6px",
                        borderRadius: "999px",
                        background: invalidSplit ? "#fb7185" : needsVault ? "#c6f600" : "rgba(255,255,255,0.22)",
                        flexShrink: 0,
                      }}
                    />
                    Dividends
                  </span>
                  <span
                    className="mono num"
                    style={{
                      fontWeight: 700,
                      color: invalidSplit ? "#fb7185" : needsVault ? "#c6f600" : "var(--text-dim)",
                    }}
                  >
                    {needsVault ? holderPct : 0}%
                  </span>
                </div>
              </div>
            </div>

            {/* Donut 2: Supply Split (1B Fixed Supply) */}
            <div
              style={{
                display: "grid",
                gap: "10px",
                padding: "12px 10px",
                borderRadius: "13px",
                background: "rgba(5, 6, 7, 0.58)",
                border: devBuyEstimate.devHoldWarning
                  ? "1px solid rgba(251, 191, 36, 0.4)"
                  : "1px solid var(--border)",
                alignContent: "start",
              }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "4px",
                  fontSize: "10.5px",
                  fontWeight: 700,
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                  color: "var(--text-dim)",
                }}
              >
                <span>Supply · 1B</span>
                {devBuyEstimate.devHoldWarning && (
                  <span className="mono" style={{ fontSize: "9.5px", color: "#fbbf24" }}>
                    &gt;10% DEV
                  </span>
                )}
              </div>

              <div style={{ display: "grid", placeItems: "center" }}>
                <SvgDonut
                  ariaLabel="Supply split donut chart"
                  mode="segments"
                  segments={[
                    { key: "lp", pct: lpSupplyPct, color: "#c6f600" },
                    {
                      key: "dev",
                      pct: devBuyEstimate.supplyPct,
                      color: devBuyEstimate.devHoldWarning ? "#fbbf24" : "#60a5fa",
                    },
                  ]}
                  centerPrimary={`${lpSupplyPct.toFixed(1)}%`}
                  centerSecondary="IN V4 LP"
                  centerColor="var(--text)"
                />
              </div>

              <div style={{ display: "grid", gap: "4px", fontSize: "11px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "var(--text-dim)" }}>
                    <span
                      style={{
                        width: "6px",
                        height: "6px",
                        borderRadius: "999px",
                        background: "#c6f600",
                        flexShrink: 0,
                      }}
                    />
                    V4 LP Locked
                  </span>
                  <span className="mono num" style={{ fontWeight: 700, color: "#c6f600" }}>
                    {lpSupplyPct.toFixed(1)}%
                  </span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "var(--text-dim)" }}>
                    <span
                      style={{
                        width: "6px",
                        height: "6px",
                        borderRadius: "999px",
                        background: devBuyEstimate.devHoldWarning ? "#fbbf24" : "#60a5fa",
                        flexShrink: 0,
                      }}
                    />
                    Dev Buy
                  </span>
                  <span
                    className="mono num"
                    style={{
                      fontWeight: 700,
                      color:
                        devBuyEstimate.tokensOut > 0
                          ? devBuyEstimate.devHoldWarning
                            ? "#fbbf24"
                            : "#60a5fa"
                          : "var(--text-dim)",
                    }}
                  >
                    {devBuyEstimate.tokensOut > 0
                      ? `~${formatTokensCompact(devBuyEstimate.tokensOut)} · ${supplyPctFormatted}%`
                      : "0%"}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Live Launch Economics Strip */}
          <div
            style={{
              display: "grid",
              gap: "7px",
              padding: "12px 13px",
              borderRadius: "12px",
              background: "rgba(5, 6, 7, 0.58)",
              border: "1px solid var(--border)",
              fontSize: "11.5px",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "8px" }}>
              <span style={{ color: "var(--text-dim)" }}>Opening MCAP</span>
              <span className="mono num" style={{ fontWeight: 700, color: "var(--text)", textAlign: "right" }}>
                {openingMcapUsdStr ? `${openingMcapUsdStr} ` : ""}
                <span style={{ color: openingMcapUsdStr ? "var(--text-dim)" : "var(--text)", fontWeight: openingMcapUsdStr ? 500 : 700 }}>
                  {openingMcapUsdStr
                    ? `(${formatQuoteCompactNum(devBuyEstimate.openingMcapQuote)} ${selectedQuote.symbol})`
                    : `${formatQuoteCompactNum(devBuyEstimate.openingMcapQuote)} ${selectedQuote.symbol}`}
                </span>
              </span>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "8px" }}>
              <span style={{ color: "var(--text-dim)" }}>Graduation Target</span>
              <span className="mono num" style={{ fontWeight: 700, color: "var(--text)", textAlign: "right" }}>
                {gradMcapUsdStr ? `${gradMcapUsdStr} ` : ""}
                <span style={{ color: gradMcapUsdStr ? "var(--text-dim)" : "var(--text)", fontWeight: gradMcapUsdStr ? 500 : 700 }}>
                  {gradMcapUsdStr
                    ? `(~${formatQuoteCompactNum(devBuyEstimate.graduationMcapQuote)} ${selectedQuote.symbol})`
                    : `~${formatQuoteCompactNum(devBuyEstimate.graduationMcapQuote)} ${selectedQuote.symbol}`}
                </span>
              </span>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "8px" }}>
              <span style={{ color: "var(--text-dim)" }}>Opening Price</span>
              <span className="mono num" style={{ color: "var(--text-secondary)", textAlign: "right" }}>
                {openingPriceUsdStr ? (
                  <>
                    <strong style={{ color: "var(--text)", fontWeight: 600 }}>{openingPriceUsdStr}</strong>{" "}
                    <span style={{ color: "var(--text-dim)" }}>
                      · {formatTinyPrice(devBuyEstimate.openingPriceQuote)} {selectedQuote.symbol}
                    </span>
                  </>
                ) : (
                  `${formatTinyPrice(devBuyEstimate.openingPriceQuote)} ${selectedQuote.symbol}`
                )}
              </span>
            </div>

            {devBuyEstimate.tokensOut > 0 && (
              <div
                style={{
                  marginTop: "3px",
                  paddingTop: "8px",
                  borderTop: "1px solid rgba(255, 255, 255, 0.08)",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "baseline",
                  gap: "8px",
                }}
              >
                <span style={{ color: devBuyEstimate.devHoldWarning ? "var(--warn)" : "var(--volt)", fontWeight: 700 }}>
                  You Get
                </span>
                <span
                  className="mono num"
                  style={{
                    fontWeight: 800,
                    color: devBuyEstimate.devHoldWarning ? "var(--warn)" : "var(--volt)",
                    textAlign: "right",
                  }}
                >
                  ~{formatTokensCompact(devBuyEstimate.tokensOut)} ${previewSymbol} ({devBuyEstimate.supplyPct.toFixed(2)}%)
                </span>
              </div>
            )}
          </div>

          {/* Anti-Sniper Badge (only shown if enabled) */}
          {antiSniperMin > 0 && (
            <div
              className="mono"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "8px 12px",
                borderRadius: "10px",
                background: "var(--warn-dim)",
                border: "1px solid rgba(251, 191, 36, 0.36)",
                color: "var(--warn)",
                fontSize: "12px",
                fontWeight: 700,
              }}
            >
              <span>
                Anti-Sniper: {effectiveAntiSniperStartPct}% → {(taxPct + 0.4).toFixed(1)}% total over {antiSniperMin}m
              </span>
            </div>
          )}

          {/* Compact Trust Footer */}
          <div
            className="mono"
            style={{
              paddingTop: "12px",
              borderTop: "1px solid rgba(255, 255, 255, 0.08)",
              fontSize: "11px",
              color: "var(--text-dim)",
              textAlign: "center",
              lineHeight: 1.5,
            }}
          >
            1B Fixed Supply · Permanent V4 LP · Unlocked Creator Fees
          </div>
        </div>
      </aside>

      <ReviewCalldataModal
        intent={intent}
        onClose={() => setIntent(null)}
        onSuccess={(txHash) => {
          setBalanceTick((n) => n + 1);
          if (intent?.kind === "LAUNCH") {
            setSaltText(generateFreshSalt());
            setLaunchSuccessHash(txHash);
          }
        }}
      />
    </div>
  );
}

interface DonutSegment {
  readonly key: string;
  readonly pct: number;
  readonly color: string;
}

function SvgDonut({
  ariaLabel,
  mode,
  segments,
  centerPrimary,
  centerSecondary,
  centerColor,
}: {
  readonly ariaLabel: string;
  readonly mode: "segments" | "neutral" | "error";
  readonly segments: readonly DonutSegment[];
  readonly centerPrimary: string;
  readonly centerSecondary: string;
  readonly centerColor: string;
}): JSX.Element {
  const size = 108;
  const center = size / 2;
  const radius = 41;
  const strokeWidth = 9.5;
  const circumference = 2 * Math.PI * radius;

  let cumulativePct = 0;
  const computedSegments = segments.map((seg) => {
    const clamped = Math.max(0, Math.min(100, seg.pct));
    const arcLen = (clamped / 100) * circumference;
    const dashOffset = -(cumulativePct / 100) * circumference;
    cumulativePct += clamped;
    return { ...seg, clamped, arcLen, dashOffset };
  });

  return (
    <div style={{ position: "relative", width: `${size}px`, height: `${size}px` }}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={ariaLabel}
        style={{ overflow: "visible" }}
      >
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke="rgba(255, 255, 255, 0.07)"
          strokeWidth={strokeWidth}
        />

        {mode === "neutral" && (
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke="rgba(255, 255, 255, 0.16)"
            strokeWidth={strokeWidth}
            strokeDasharray={`${circumference} ${circumference}`}
            strokeDashoffset={0}
            transform={`rotate(-90 ${center} ${center})`}
            className="ls-donut-ring"
          />
        )}

        {mode === "error" && (
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke="#fb7185"
            strokeWidth={strokeWidth}
            strokeDasharray={`${circumference} ${circumference}`}
            strokeDashoffset={0}
            transform={`rotate(-90 ${center} ${center})`}
            className="ls-donut-ring ls-donut-error"
            style={{ filter: "drop-shadow(0 0 6px rgba(251, 113, 133, 0.45))" }}
          />
        )}

        {mode === "segments" &&
          computedSegments.map((seg) => (
            <circle
              key={seg.key}
              cx={center}
              cy={center}
              r={radius}
              fill="none"
              stroke={seg.color}
              strokeWidth={strokeWidth}
              strokeLinecap="butt"
              strokeDasharray={`${seg.arcLen} ${circumference}`}
              strokeDashoffset={seg.dashOffset}
              transform={`rotate(-90 ${center} ${center})`}
              className="ls-donut-ring"
              style={{
                opacity: seg.clamped > 0 ? 1 : 0,
                filter: seg.clamped > 0 ? `drop-shadow(0 0 5px ${seg.color}44)` : "none",
              }}
            />
          ))}
      </svg>

      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "grid",
          placeItems: "center",
          pointerEvents: "none",
        }}
      >
        <div style={{ display: "grid", textAlign: "center", lineHeight: 1.15 }}>
          <span
            className="mono num"
            style={{
              fontSize: centerPrimary.length > 5 ? "13.5px" : "15.5px",
              fontWeight: 800,
              color: centerColor,
              letterSpacing: "-0.02em",
            }}
          >
            {centerPrimary}
          </span>
          <span
            className="mono"
            style={{
              fontSize: "8.5px",
              fontWeight: 700,
              letterSpacing: "0.08em",
              color: mode === "error" ? "#fb7185" : "var(--text-dim)",
              marginTop: "2px",
            }}
          >
            {centerSecondary}
          </span>
        </div>
      </div>
    </div>
  );
}

function SplitSliderRow({
  label,
  color,
  value,
  onChange,
}: {
  readonly label: string;
  readonly color: string;
  readonly value: number;
  readonly onChange: (next: number) => void;
}): JSX.Element {
  return (
    <div style={{ display: "grid", gap: "5px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "12px" }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", color: "var(--text-secondary)" }}>
          <span style={{ width: "7px", height: "7px", borderRadius: "999px", background: color }} />
          {label}
        </span>
        <span className="mono num" style={{ fontWeight: 700, color }}>
          {value}%
        </span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={value}
        onChange={(e) => onChange(clampPct(Number(e.target.value)))}
        className="slider-volt"
      />
    </div>
  );
}

const cardStyle = {
  padding: "22px",
  display: "grid",
  gap: "16px",
} as const;

const headerRowStyle = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: "10px",
  flexWrap: "wrap",
} as const;

const labelStyle = {
  display: "grid",
  gap: "6px",
  fontSize: "12.5px",
  color: "var(--text-secondary)",
  fontWeight: 500,
} as const;
