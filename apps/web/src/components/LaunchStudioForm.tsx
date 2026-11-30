"use client";

import { useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent, JSX, KeyboardEvent } from "react";
import { padHex, parseUnits, stringToHex } from "viem";
import {
  CURATED_QUOTES_99901,
  NATIVE_HYPE_ADDRESS,
  STOCK_REWARDS_99901,
  type CuratedQuoteAsset,
} from "@sent/config";
import { buildApproveIntent, buildLaunchIntent, type TransactionIntent } from "@sent/sdk";
import { fallbackAppConfig, type AppConfig } from "../lib/api.ts";
import { encodeTokenMetadata } from "../lib/metadata.ts";
import { useWallet } from "../lib/wallet.ts";
import { ReviewCalldataModal } from "./ReviewCalldataModal.tsx";

interface Props {
  readonly config?: AppConfig;
  readonly initialPreset?: string;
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

const TAX_PRESET_CHIPS = [0, 1, 3, 5, 10] as const;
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

function resolveBootConfig(initialPreset?: string): BootConfig {
  const normalized = initialPreset?.trim().toLowerCase();
  if (normalized === "antisniper") {
    return {
      styleId: "stock_dividend",
      taxPct: 5,
      antiSniperMin: 15,
      antiSniperStartPct: 50,
      creatorPct: 20,
      burnPct: 30,
      holderPct: 50,
      rewardSymbol: "wSPYx",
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
    rewardSymbol: matched.rewardSymbol,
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
  if (asset.native) return ["0", "0.1", "0.5", "1", "5"];
  if (asset.kind === "stable") return ["0", "10", "50", "100", "500"];
  return ["0", "0.1", "0.5", "1", "5"];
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

export function LaunchStudioForm({ config, initialPreset }: Props): JSX.Element {
  const appConfig = config ?? fallbackAppConfig();
  const wallet = useWallet();
  const boot = useMemo(() => resolveBootConfig(initialPreset), [initialPreset]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
  const [saltText, setSaltText] = useState("SENT");

  // Step 3: Optional Initial Buy & Launch
  const [devBuy, setDevBuy] = useState("0");
  const [intent, setIntent] = useState<TransactionIntent | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const selectedQuote = useMemo(
    () =>
      CURATED_QUOTES_99901.find((q) => q.address.toLowerCase() === quoteAddr.toLowerCase()) ??
      CURATED_QUOTES_99901[0]!,
    [quoteAddr],
  );
  const selectedReward = useMemo(
    () =>
      CURATED_QUOTES_99901.find((q) => q.address.toLowerCase() === rewardAddr.toLowerCase()) ?? selectedQuote,
    [rewardAddr, selectedQuote],
  );

  const splitSum = creatorPct + burnPct + holderPct;
  const needsVault = taxPct > 0 || antiSniperMin > 0;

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

  const applyRewardStyle = (style: RewardStyleOption) => {
    setActiveStyle(style.id);
    setTaxPct(style.taxPct);
    setCreatorPct(style.creatorPct);
    setBurnPct(style.burnPct);
    setHolderPct(style.holderPct);
    if (style.id === "fair_launch") {
      setAntiSniperMin(0);
    }
    if (style.holderPct > 0) {
      setRewardAddr(resolveRewardAddress(style.rewardSymbol));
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
      setFormError("Set NEXT_PUBLIC_FACTORY_ADDRESS after deploying DeployElysium.s.sol.");
      return;
    }
    if (needsVault && splitSum !== 100) {
      setFormError(`Vault split must total 100% (currently ${splitSum}%).`);
      return;
    }
    if (!wallet.address && needsVault && creatorPct > 0) {
      setFormError("Connect your wallet so your address can receive Creator fees.");
      return;
    }

    let devBuyWei = 0n;
    try {
      devBuyWei = devBuy.trim() ? parseUnits(devBuy.trim(), selectedQuote.decimals) : 0n;
    } catch {
      setFormError("Invalid Initial Dev Buy amount.");
      return;
    }

    const encodedMetadata = encodeTokenMetadata({
      image: resolvedImage,
      description,
      twitter: normalizeSocialUrl(twitter, "x"),
      website: normalizeSocialUrl(website, "website"),
      telegram: normalizeSocialUrl(telegram, "telegram"),
    });

    const saltHex = padHex(stringToHex((saltText.trim() || "SENT").slice(0, 32), { size: 32 }), { size: 32 });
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
      earlyBuyFeeStartPips: antiSniperMin > 0 ? Math.round(antiSniperStartPct * 10_000) : 0,
      earlyBuyFeeWindow: antiSniperMin * 60,
      creatorRecipients: needsVault && creatorPct > 0 && wallet.address ? [wallet.address] : [],
      creatorSharesBps: needsVault && creatorPct > 0 ? [creatorPct * 100] : [],
      buybackBurnBps: needsVault ? burnPct * 100 : 0,
      holderBps: needsVault ? holderPct * 100 : 0,
      rewardToken: holderPct > 0 ? selectedReward.address : selectedQuote.address,
      rewardSymbol: holderPct > 0 ? selectedReward.symbol : selectedQuote.symbol,
      devBuyQuoteAmount: devBuyWei,
      devBuyMinTokensOut: devBuyWei > 0n ? 1n : 0n,
    });
    setIntent(built);
  };

  // Preview derived values
  const previewSymbol = (symbol.trim() || "TOKEN").toUpperCase().slice(0, 12);
  const previewName = name.trim() || "Your Token Name";
  const previewInitials = tickerInitials(previewSymbol);
  const devBuyNumeric = Number(devBuy.trim());
  const hasDevBuy = Number.isFinite(devBuyNumeric) && devBuyNumeric > 0;
  const needsErc20Approve = !selectedQuote.native && hasDevBuy && Boolean(appConfig.contracts.factory);
  const devBuyChips = devBuyChipsForQuote(selectedQuote);

  // Horizontal Vault Split Bar percentages
  const barTotal = splitSum > 0 ? splitSum : 100;
  const creatorBarW = needsVault ? (creatorPct / barTotal) * 100 : 0;
  const burnBarW = needsVault ? (burnPct / barTotal) * 100 : 0;
  const holderBarW = needsVault ? (holderPct / barTotal) * 100 : 0;

  return (
    <div className="grid-studio">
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
            >
              {/* Thumbnail or Upload Icon */}
              <div
                style={{
                  width: "64px",
                  height: "64px",
                  borderRadius: "16px",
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
                    width="24"
                    height="24"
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

              <div style={{ flex: 1, minWidth: 0, display: "grid", gap: "4px" }}>
                <div style={{ fontWeight: 700, fontSize: "14px", color: "var(--text)" }}>
                  {isCompressing
                    ? "Optimizing token photo..."
                    : resolvedImage
                      ? photoFileName ?? "Token photo ready"
                      : isDragging
                        ? "Drop your image here"
                        : "Upload token photo"}
                </div>
                <div style={{ fontSize: "12px", color: "var(--text-dim)", lineHeight: 1.4 }}>
                  {photoDataUri ? (
                    <span className="mono" style={{ color: "var(--volt)" }}>
                      {estimateDataUriKb(photoDataUri)} · 160×160 · Click or drop to replace
                    </span>
                  ) : resolvedImage ? (
                    <span>Using image URL · Click or drop a file to replace</span>
                  ) : (
                    <span>Drag &amp; drop or click to pick a file (PNG, JPG, WebP, GIF)</span>
                  )}
                </div>
              </div>

              {resolvedImage && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRemovePhoto();
                  }}
                  className="btn-subtle"
                  style={{
                    padding: "6px 10px",
                    fontSize: "11.5px",
                    borderColor: "rgba(251, 113, 133, 0.35)",
                    color: "var(--down)",
                    flexShrink: 0,
                  }}
                >
                  Remove photo
                </button>
              )}
            </div>

            {photoError && (
              <div style={{ fontSize: "12px", color: "var(--down)" }}>{photoError}</div>
            )}

            {/* Optional subtle image URL toggle (hidden by default) */}
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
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
                  onChange={(e) => setSymbol(e.target.value.replace(/^\$+/, "").toUpperCase())}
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

          {/* Quote Pair Pills */}
          <div style={{ display: "grid", gap: "8px" }}>
            <span style={{ fontSize: "12.5px", fontWeight: 600, color: "var(--text-secondary)" }}>Quote Pair</span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              {CURATED_QUOTES_99901.map((q) => {
                const active = q.address.toLowerCase() === quoteAddr.toLowerCase();
                return (
                  <button
                    key={q.address}
                    type="button"
                    onClick={() => setQuoteAddr(q.address)}
                    className="mono"
                    style={{
                      padding: "8px 13px",
                      borderRadius: "999px",
                      border: active ? "1px solid var(--volt)" : "1px solid var(--border-strong)",
                      background: active ? "var(--volt-dim)" : "rgba(5, 6, 7, 0.6)",
                      color: active ? "var(--volt)" : "var(--text)",
                      fontWeight: 700,
                      fontSize: "12.5px",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                      transition: "all var(--dur-fast) var(--ease-out)",
                    }}
                  >
                    <span>{q.symbol}</span>
                    <span
                      style={{
                        fontSize: "10px",
                        fontWeight: 600,
                        color: active ? "var(--volt-glow)" : "var(--text-dim)",
                      }}
                    >
                      {kindBadgeLabel(q)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4 Simple Reward Styles */}
          <div style={{ display: "grid", gap: "8px" }}>
            <span style={{ fontSize: "12.5px", fontWeight: 600, color: "var(--text-secondary)" }}>Reward Style</span>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "10px" }}>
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
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                      <span
                        style={{
                          fontWeight: 700,
                          fontSize: "13.5px",
                          color: selected ? "var(--volt)" : "var(--text)",
                        }}
                      >
                        {styleOpt.name}
                      </span>
                      {styleOpt.badge && (
                        <span className="pill-volt" style={{ padding: "2px 7px", fontSize: "10px" }}>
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
                  Reward Stock Paid to Holders
                </span>
                <span className="pill-stock mono" style={{ padding: "2px 8px", fontSize: "10.5px" }}>
                  Pays {selectedReward.symbol}
                </span>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "7px" }}>
                {STOCK_REWARDS_99901.map((r) => {
                  const active = r.address.toLowerCase() === rewardAddr.toLowerCase();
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
            </div>
          )}

          {/* Collapsible Advanced Controls (Tax, Split, Anti-Sniper, Salt) */}
          <div style={{ borderTop: "1px solid var(--border)", paddingTop: "12px", display: "grid", gap: "14px" }}>
            <button
              type="button"
              onClick={() => setShowAdvanced((prev) => !prev)}
              aria-expanded={showAdvanced}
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
              <span style={{ display: "inline-flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <span>Customize Tax, Split &amp; Anti-Sniper</span>
                {antiSniperMin > 0 && (
                  <span
                    className="pill mono"
                    style={{
                      padding: "2px 7px",
                      fontSize: "10px",
                      color: "var(--warn)",
                      borderColor: "rgba(251, 191, 36, 0.38)",
                    }}
                  >
                    Anti-Sniper {antiSniperMin}m
                  </span>
                )}
              </span>
              <span style={{ color: "var(--text-dim)", fontSize: "12px" }}>{showAdvanced ? "▴" : "▾"}</span>
            </button>

            {showAdvanced && (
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
                    <span style={{ fontSize: "12.5px", fontWeight: 600 }}>Swap Tax</span>
                    <span className="kpi-value" style={{ fontSize: "16px", color: "var(--volt)" }}>
                      {taxPct}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={10}
                    step={1}
                    value={taxPct}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setActiveStyle(null);
                      setTaxPct(next);
                      if (next > 0 && splitSum === 0) {
                        setCreatorPct(20);
                        setBurnPct(30);
                        setHolderPct(50);
                      }
                    }}
                    className="slider-volt"
                  />
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                    {TAX_PRESET_CHIPS.map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => {
                          setActiveStyle(null);
                          setTaxPct(pct);
                          if (pct > 0 && splitSum === 0) {
                            setCreatorPct(20);
                            setBurnPct(30);
                            setHolderPct(50);
                          }
                        }}
                        className={taxPct === pct ? "pill-volt mono" : "btn-subtle mono"}
                        style={{ padding: "4px 10px", fontSize: "11.5px" }}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>

                {/* Split Sliders */}
                {needsVault && (
                  <div style={{ display: "grid", gap: "10px", borderTop: "1px solid var(--border)", paddingTop: "12px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                      <span style={{ fontSize: "12.5px", fontWeight: 600 }}>Fee Split</span>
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
                      label="Creator Wallet"
                      color="#34d399"
                      value={creatorPct}
                      onChange={(v) => {
                        setActiveStyle(null);
                        setCreatorPct(v);
                      }}
                    />
                    <SplitSliderRow
                      label="Buyback & Burn"
                      color="#fbbf24"
                      value={burnPct}
                      onChange={(v) => {
                        setActiveStyle(null);
                        setBurnPct(v);
                      }}
                    />
                    <SplitSliderRow
                      label={`Stock Dividends (${selectedReward.symbol})`}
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
                <div style={{ display: "grid", gap: "10px", borderTop: "1px solid var(--border)", paddingTop: "12px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                    <div>
                      <div style={{ fontSize: "12.5px", fontWeight: 600 }}>Anti-Sniper Buy Protection</div>
                      <div style={{ fontSize: "11.5px", color: "var(--text-dim)" }}>
                        Decaying early-buy fee · Dev Buy is exempt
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
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px" }}>
                        <span style={{ color: "var(--text-dim)" }}>Start Surcharge</span>
                        <span className="mono" style={{ fontWeight: 700, color: "var(--volt)" }}>
                          {antiSniperStartPct}% → 0% over {antiSniperMin}m
                        </span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={95}
                        step={1}
                        value={antiSniperStartPct}
                        onChange={(e) => {
                          setActiveStyle(null);
                          setAntiSniperStartPct(Number(e.target.value));
                        }}
                        className="slider-volt"
                      />
                    </div>
                  )}
                </div>

                {/* Custom Salt Tag */}
                <label style={{ ...labelStyle, borderTop: "1px solid var(--border)", paddingTop: "12px" }}>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span>Custom Salt Tag (optional)</span>
                    <span className="mono" style={{ fontSize: "11px", color: "var(--text-dim)" }}>
                      {saltText.length}/32
                    </span>
                  </div>
                  <input
                    value={saltText}
                    maxLength={32}
                    onChange={(e) => setSaltText(e.target.value.slice(0, 32))}
                    placeholder="SENT"
                    className="input-luxury mono"
                    style={{ fontSize: "13px" }}
                  />
                </label>
              </div>
            )}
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
              <span>Initial Dev Buy ({selectedQuote.symbol}, optional)</span>
              <input
                value={devBuy}
                onChange={(e) => setDevBuy(e.target.value)}
                placeholder="0"
                inputMode="decimal"
                className="input-luxury mono num"
              />
            </label>

            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
              {devBuyChips.map((chip) => {
                const active = devBuy.trim() === chip;
                return (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setDevBuy(chip)}
                    className={active ? "pill-volt mono" : "btn-subtle mono"}
                    style={{ padding: "5px 11px", fontSize: "11.5px" }}
                  >
                    {chip} {selectedQuote.symbol}
                  </button>
                );
              })}
            </div>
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

          <div style={{ display: "grid", gap: "10px" }}>
            {needsErc20Approve && appConfig.contracts.factory && (
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  try {
                    const raw = parseUnits(devBuy.trim(), selectedQuote.decimals);
                    if (raw <= 0n) return;
                    setIntent(
                      buildApproveIntent({
                        chainId: appConfig.chainId,
                        token: selectedQuote.address,
                        tokenSymbol: selectedQuote.symbol,
                        spender: appConfig.contracts.factory!,
                        amount: raw,
                      }),
                    );
                  } catch {
                    setFormError("Invalid Initial Dev Buy amount.");
                  }
                }}
                className="btn-ghost"
                style={{ width: "100%" }}
              >
                1. Approve {selectedQuote.symbol} for Dev Buy
              </button>
            )}

            <button
              type="button"
              onClick={handleReview}
              className="btn-volt"
              style={{ width: "100%", padding: "15px 22px", fontSize: "15.5px" }}
            >
              Launch Token · Free (0 HYPE)
            </button>
          </div>
        </section>
      </div>

      {/* RIGHT COLUMN: Sticky Clean Live Card Preview */}
      <aside style={{ position: "sticky", top: "88px" }}>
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

          {/* Simple Horizontal 3-Color Vault Split Bar */}
          {needsVault ? (
            <div style={{ display: "grid", gap: "9px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: "11.5px" }}>
                <span style={{ color: "var(--text-dim)", fontWeight: 600 }}>Fee Split</span>
                <span
                  className="mono"
                  style={{
                    fontWeight: 700,
                    color: splitSum === 100 ? "var(--up)" : "var(--down)",
                  }}
                >
                  {splitSum === 100 ? "100%" : `${splitSum}% (must equal 100%)`}
                </span>
              </div>

              <div
                style={{
                  height: "10px",
                  borderRadius: "999px",
                  background: "rgba(255, 255, 255, 0.08)",
                  overflow: "hidden",
                  display: "flex",
                }}
              >
                {creatorBarW > 0 && (
                  <div
                    style={{
                      width: `${creatorBarW}%`,
                      background: "#34d399",
                      transition: "width 240ms var(--ease-out)",
                    }}
                  />
                )}
                {burnBarW > 0 && (
                  <div
                    style={{
                      width: `${burnBarW}%`,
                      background: "#fbbf24",
                      transition: "width 240ms var(--ease-out)",
                    }}
                  />
                )}
                {holderBarW > 0 && (
                  <div
                    style={{
                      width: `${holderBarW}%`,
                      background: "#c6f600",
                      transition: "width 240ms var(--ease-out)",
                    }}
                  />
                )}
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                  gap: "8px",
                  fontSize: "11.5px",
                }}
              >
                <div style={{ display: "grid", gap: "2px" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "var(--text-dim)" }}>
                    <span style={{ width: "7px", height: "7px", borderRadius: "999px", background: "#34d399" }} />
                    Creator
                  </span>
                  <span className="mono num" style={{ fontWeight: 700, color: "#34d399" }}>
                    {creatorPct}%
                  </span>
                </div>
                <div style={{ display: "grid", gap: "2px" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "var(--text-dim)" }}>
                    <span style={{ width: "7px", height: "7px", borderRadius: "999px", background: "#fbbf24" }} />
                    Burn
                  </span>
                  <span className="mono num" style={{ fontWeight: 700, color: "#fbbf24" }}>
                    {burnPct}%
                  </span>
                </div>
                <div style={{ display: "grid", gap: "2px" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "var(--text-dim)" }}>
                    <span style={{ width: "7px", height: "7px", borderRadius: "999px", background: "#c6f600" }} />
                    Dividends
                  </span>
                  <span className="mono num" style={{ fontWeight: 700, color: "var(--volt)" }}>
                    {holderPct}%
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div
              style={{
                padding: "10px 12px",
                borderRadius: "10px",
                background: "rgba(255, 255, 255, 0.03)",
                border: "1px solid var(--border)",
                fontSize: "12px",
                color: "var(--text-dim)",
              }}
            >
              Pure Fair Launch · 0% swap tax on a standard Uniswap V4 pool.
            </div>
          )}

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
              <span>Anti-Sniper: {antiSniperStartPct}% → 0% over {antiSniperMin}m</span>
            </div>
          )}

          {/* Optional Initial Dev Buy summary */}
          {hasDevBuy && (
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                fontSize: "12px",
                padding: "9px 12px",
                borderRadius: "10px",
                background: "rgba(198, 246, 0, 0.06)",
                border: "1px solid var(--volt-border)",
              }}
            >
              <span style={{ color: "var(--text-secondary)" }}>Initial Dev Buy</span>
              <span className="mono num" style={{ fontWeight: 700, color: "var(--volt)" }}>
                {devBuy.trim()} {selectedQuote.symbol}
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

      <ReviewCalldataModal intent={intent} onClose={() => setIntent(null)} />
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
