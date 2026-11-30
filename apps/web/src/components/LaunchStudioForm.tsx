"use client";

import { useMemo, useState } from "react";
import type { JSX } from "react";
import { padHex, parseUnits, stringToHex } from "viem";
import {
  CURATED_QUOTES_99901,
  NATIVE_HYPE_ADDRESS,
  STOCK_REWARDS_99901,
  type CuratedQuoteAsset,
} from "@sent/config";
import { buildApproveIntent, buildLaunchIntent, type TransactionIntent } from "@sent/sdk";
import { fallbackAppConfig, type AppConfig } from "../lib/api.ts";
import { useWallet } from "../lib/wallet.ts";
import { ReviewCalldataModal } from "./ReviewCalldataModal.tsx";

interface Props {
  readonly config?: AppConfig;
  readonly initialPreset?: string;
}

type PresetId = "stock_dividend" | "deflationary" | "antisniper" | "fair_launch";

interface BlueprintPreset {
  readonly id: PresetId;
  readonly name: string;
  readonly tag: string;
  readonly summary: string;
  readonly taxPct: number;
  readonly antiSniperMin: number;
  readonly antiSniperStartPct: number;
  readonly creatorPct: number;
  readonly burnPct: number;
  readonly holderPct: number;
  readonly rewardSymbol: string;
}

const BLUEPRINT_PRESETS: readonly BlueprintPreset[] = [
  {
    id: "stock_dividend",
    name: "Stock Dividend Machine",
    tag: "FLAGSHIP",
    summary: "5% tax · 50% wNVDAx / 30% Burn / 20% Creator",
    taxPct: 5,
    antiSniperMin: 0,
    antiSniperStartPct: 50,
    creatorPct: 20,
    burnPct: 30,
    holderPct: 50,
    rewardSymbol: "wNVDAx",
  },
  {
    id: "deflationary",
    name: "Deflationary Meme",
    tag: "HYPER-BURN",
    summary: "3% tax · 70% Burn to 0xdead / 30% Creator",
    taxPct: 3,
    antiSniperMin: 0,
    antiSniperStartPct: 50,
    creatorPct: 30,
    burnPct: 70,
    holderPct: 0,
    rewardSymbol: "wNVDAx",
  },
  {
    id: "antisniper",
    name: "Anti-Sniper Fortress",
    tag: "MEV SHIELD",
    summary: "5% tax · 15m 50%→0% decay · 50% wSPYx",
    taxPct: 5,
    antiSniperMin: 15,
    antiSniperStartPct: 50,
    creatorPct: 20,
    burnPct: 30,
    holderPct: 50,
    rewardSymbol: "wSPYx",
  },
  {
    id: "fair_launch",
    name: "Pure Fair Launch",
    tag: "0% TAX",
    summary: "0% tax · 0m anti-sniper · Vanilla V4 Pool",
    taxPct: 0,
    antiSniperMin: 0,
    antiSniperStartPct: 50,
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

const SECURITY_GUARANTEES = [
  { label: "1,000,000,000 Fixed Supply", detail: "Zero mint authority" },
  { label: "0% Transfer Tax", detail: "Swaps only · wallet-to-wallet free" },
  { label: "Permanent V4 LP Lock", detail: "beforeRemoveLiquidity reverts" },
  { label: "Unlocked Creator Fee", detail: "Claimable from block 1" },
  { label: "Lower-Only / Lockable Tax", detail: "Creator can never raise tax" },
] as const;

function resolveRewardAddress(symbol: string): `0x${string}` {
  return (
    STOCK_REWARDS_99901.find((r) => r.symbol.toLowerCase() === symbol.toLowerCase())?.address ??
    STOCK_REWARDS_99901[0]?.address ??
    NATIVE_HYPE_ADDRESS
  );
}

function resolveInitialPreset(initialPreset?: string): BlueprintPreset {
  const normalized = initialPreset?.trim().toLowerCase();
  const matched = BLUEPRINT_PRESETS.find((p) => p.id === normalized);
  return matched ?? BLUEPRINT_PRESETS[0]!;
}

function kindBadgeLabel(asset: CuratedQuoteAsset): string {
  if (asset.native) return "Native";
  if (asset.kind === "stock") return "xStock";
  if (asset.kind === "stable") return "Stable";
  return "Crypto";
}

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function LaunchStudioForm({ config, initialPreset }: Props): JSX.Element {
  const appConfig = config ?? fallbackAppConfig();
  const wallet = useWallet();
  const boot = useMemo(() => resolveInitialPreset(initialPreset), [initialPreset]);

  const [activePreset, setActivePreset] = useState<PresetId | null>(boot.id);
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [metadataUri, setMetadataUri] = useState("");
  const [quoteAddr, setQuoteAddr] = useState<`0x${string}`>(NATIVE_HYPE_ADDRESS);
  const [taxPct, setTaxPct] = useState<number>(boot.taxPct);
  const [antiSniperMin, setAntiSniperMin] = useState<number>(boot.antiSniperMin);
  const [antiSniperStartPct, setAntiSniperStartPct] = useState<number>(boot.antiSniperStartPct);

  const [creatorPct, setCreatorPct] = useState<number>(boot.creatorPct);
  const [burnPct, setBurnPct] = useState<number>(boot.burnPct);
  const [holderPct, setHolderPct] = useState<number>(boot.holderPct);
  const [rewardAddr, setRewardAddr] = useState<`0x${string}`>(() => resolveRewardAddress(boot.rewardSymbol));
  const [devBuy, setDevBuy] = useState("0");
  const [saltText, setSaltText] = useState("SENT");
  const [hoveredSlice, setHoveredSlice] = useState<"creator" | "burn" | "holder" | null>(null);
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

  const applyPreset = (preset: BlueprintPreset) => {
    setActivePreset(preset.id);
    setTaxPct(preset.taxPct);
    setAntiSniperMin(preset.antiSniperMin);
    setAntiSniperStartPct(preset.antiSniperStartPct);
    setCreatorPct(preset.creatorPct);
    setBurnPct(preset.burnPct);
    setHolderPct(preset.holderPct);
    setRewardAddr(resolveRewardAddress(preset.rewardSymbol));
    setFormError(null);
  };

  const handleAutoBalance = () => {
    setActivePreset(null);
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
      setFormError("Enter token name and ticker symbol.");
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
      setFormError("Connect wallet so your address can be set as the unlocked Creator fee recipient.");
      return;
    }

    let devBuyWei = 0n;
    try {
      devBuyWei = devBuy.trim() ? parseUnits(devBuy.trim(), selectedQuote.decimals) : 0n;
    } catch {
      setFormError("Invalid Dev Buy amount.");
      return;
    }

    const saltHex = padHex(stringToHex((saltText.trim() || "SENT").slice(0, 32), { size: 32 }), { size: 32 });
    const built = buildLaunchIntent({
      chainId: appConfig.chainId,
      factory: appConfig.contracts.factory,
      name: name.trim(),
      symbol: symbol.trim().toUpperCase(),
      metadataUri: metadataUri.trim(),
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
  const previewSymbol = (symbol.trim() || "SENTX").toUpperCase().slice(0, 12);
  const previewName = name.trim() || "Untitled Elysium Token";
  const devBuyNumeric = Number(devBuy.trim());
  const needsErc20Approve =
    !selectedQuote.native && Number.isFinite(devBuyNumeric) && devBuyNumeric > 0 && Boolean(appConfig.contracts.factory);

  // Donut Chart geometry (r = 54, circumference ≈ 339.292)
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const normTotal = splitSum > 0 ? splitSum : 100;
  const creatorFrac = needsVault ? creatorPct / normTotal : 0;
  const burnFrac = needsVault ? burnPct / normTotal : 0;
  const holderFrac = needsVault ? holderPct / normTotal : 0;

  const creatorLen = creatorFrac * circumference;
  const burnLen = burnFrac * circumference;
  const holderLen = holderFrac * circumference;

  // Anti-sniper curve SVG geometry
  const curveW = 320;
  const curveH = 128;
  const padL = 34;
  const padR = 16;
  const padT = 14;
  const padB = 24;
  const plotW = curveW - padL - padR;
  const plotH = curveH - padT - padB;
  const peakFeePct = antiSniperMin > 0 ? Math.min(100, taxPct + antiSniperStartPct) : taxPct;
  const steadyFeePct = taxPct;
  const yForPct = (pct: number) => padT + ((100 - Math.max(0, Math.min(100, pct))) / 100) * plotH;

  const startY = yForPct(peakFeePct);
  const endY = yForPct(steadyFeePct);
  const decayEndX = antiSniperMin > 0 ? padL + plotW * 0.72 : padL;
  const curvePath =
    antiSniperMin > 0
      ? `M ${padL} ${startY} L ${decayEndX} ${endY} L ${padL + plotW} ${endY}`
      : `M ${padL} ${endY} L ${padL + plotW} ${endY}`;
  const areaPath =
    antiSniperMin > 0
      ? `${curvePath} L ${padL + plotW} ${padT + plotH} L ${padL} ${padT + plotH} Z`
      : `${curvePath} L ${padL + plotW} ${padT + plotH} L ${padL} ${padT + plotH} Z`;

  return (
    <div style={{ display: "grid", gap: "24px" }}>
      {/* Top 1-Click Quant Blueprint Presets Bar */}
      <section style={{ display: "grid", gap: "10px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
          <span className="eyebrow">1-CLICK QUANT BLUEPRINTS</span>
          <span style={{ fontSize: "12px", color: "var(--text-dim)" }}>
            Auto-configures V4 Hook tax, Anti-Sniper decay &amp; on-chain SentVault routing
          </span>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: "12px",
          }}
        >
          {BLUEPRINT_PRESETS.map((preset) => {
            const isSelected = activePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset)}
                className={isSelected ? "glass-card-volt" : "glass-card-interactive"}
                style={{
                  textAlign: "left",
                  padding: "14px 16px",
                  display: "grid",
                  gap: "6px",
                  borderRadius: "14px",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                  <span style={{ fontWeight: 700, fontSize: "13.5px", color: isSelected ? "var(--volt)" : "var(--text)" }}>
                    {preset.name}
                  </span>
                  <span className={isSelected ? "pill-volt" : "pill"} style={{ padding: "2px 7px", fontSize: "10px" }}>
                    {preset.tag}
                  </span>
                </div>
                <span className="mono" style={{ fontSize: "11.5px", color: "var(--text-dim)", lineHeight: 1.4 }}>
                  {preset.summary}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2-Column Flagship Vault Architect */}
      <div className="grid-studio">
        {/* LEFT COLUMN: 4 Razor-Sharp Steps */}
        <div style={{ display: "grid", gap: "20px" }}>
          {/* STEP 1: Token Identity & Quote Pair */}
          <section className="glass-card" style={stepCardStyle}>
            <div style={stepHeaderStyle}>
              <span className="eyebrow">01 · TOKEN IDENTITY &amp; QUOTE PAIR</span>
              <span className="pill" style={{ fontSize: "10.5px" }}>
                DIRECT UNISWAP V4 · BLOCK 1
              </span>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "12px" }}>
              <label style={labelStyle}>
                <span>Token Name</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="NVDA Ape"
                  className="input-luxury"
                />
              </label>
              <label style={labelStyle}>
                <span>Ticker Symbol</span>
                <input
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value.toUpperCase())}
                  placeholder="NVDAAPE"
                  className="input-luxury mono"
                />
              </label>
            </div>

            <label style={labelStyle}>
              <span>Metadata URI (IPFS / HTTPS)</span>
              <input
                value={metadataUri}
                onChange={(e) => setMetadataUri(e.target.value)}
                placeholder="ipfs://Qm..."
                className="input-luxury mono"
              />
            </label>

            <div style={{ display: "grid", gap: "10px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                <span style={{ fontSize: "12px", color: "var(--text-dim)", fontWeight: 600 }}>
                  Quote Pair Asset (0 HYPE Launch Fee)
                </span>
                <span className="mono" style={{ fontSize: "11px", color: "var(--volt)" }}>
                  Selected: {selectedQuote.symbol} ({selectedQuote.decimals} dec)
                </span>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(145px, 1fr))",
                  gap: "8px",
                }}
              >
                {CURATED_QUOTES_99901.map((q) => {
                  const active = q.address.toLowerCase() === quoteAddr.toLowerCase();
                  return (
                    <button
                      key={q.address}
                      type="button"
                      onClick={() => setQuoteAddr(q.address)}
                      style={{
                        textAlign: "left",
                        padding: "10px 12px",
                        borderRadius: "11px",
                        border: active ? "1px solid var(--volt)" : "1px solid var(--border)",
                        background: active ? "var(--volt-dim)" : "rgba(5, 6, 7, 0.65)",
                        display: "grid",
                        gap: "4px",
                        transition: "all var(--dur-fast) var(--ease-out)",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px" }}>
                        <span
                          className="mono"
                          style={{
                            fontWeight: 700,
                            fontSize: "13px",
                            color: active ? "var(--volt)" : "var(--text)",
                          }}
                        >
                          {q.symbol}
                        </span>
                        <span
                          className={q.kind === "stock" ? "pill-stock" : q.native ? "pill-volt" : "pill"}
                          style={{ padding: "1px 6px", fontSize: "9.5px" }}
                        >
                          {kindBadgeLabel(q)}
                        </span>
                      </div>
                      <span
                        style={{
                          fontSize: "11px",
                          color: "var(--text-dim)",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {q.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* STEP 2: Swap Tax & Anti-Sniper Buy Protection */}
          <section className="glass-card" style={stepCardStyle}>
            <div style={stepHeaderStyle}>
              <span className="eyebrow">02 · SWAP TAX &amp; ANTI-SNIPER PROTECTION</span>
              <span className="mono" style={{ fontSize: "11.5px", color: "var(--text-dim)" }}>
                +0.40% protocol (50% $SENT burn)
              </span>
            </div>

            {/* Swap Tax Slider + Quick Preset Chips */}
            <div style={{ display: "grid", gap: "10px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                <span style={{ fontSize: "13.5px", fontWeight: 600 }}>Creator Swap Tax</span>
                <span className="kpi-value" style={{ fontSize: "20px", color: "var(--volt)" }}>
                  {taxPct.toFixed(0)}%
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
                  setActivePreset(null);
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
                {TAX_PRESET_CHIPS.map((pct) => {
                  const active = taxPct === pct;
                  return (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => {
                        setActivePreset(null);
                        setTaxPct(pct);
                        if (pct > 0 && splitSum === 0) {
                          setCreatorPct(20);
                          setBurnPct(30);
                          setHolderPct(50);
                        }
                      }}
                      className={active ? "pill-volt mono" : "btn-subtle mono"}
                      style={{ padding: "5px 12px", fontSize: "12px" }}
                    >
                      {pct}%
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ height: "1px", background: "var(--border)" }} />

            {/* Anti-Sniper Window Pills + Start Fee Slider */}
            <div style={{ display: "grid", gap: "12px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                <div>
                  <div style={{ fontSize: "13.5px", fontWeight: 600 }}>Anti-Sniper Buy Protection</div>
                  <div style={{ fontSize: "11.5px", color: "var(--text-dim)" }}>
                    Linear decaying surcharge on buys only · Dev Buy is exempt
                  </div>
                </div>
                <div style={{ display: "inline-flex", gap: "6px" }}>
                  {ANTI_SNIPER_WINDOWS.map((w) => {
                    const active = antiSniperMin === w.minutes;
                    return (
                      <button
                        key={w.minutes}
                        type="button"
                        onClick={() => {
                          setActivePreset(null);
                          setAntiSniperMin(w.minutes);
                          if (w.minutes > 0 && splitSum === 0) {
                            setCreatorPct(20);
                            setBurnPct(30);
                            setHolderPct(50);
                          }
                        }}
                        className={active ? "pill-volt mono" : "btn-subtle mono"}
                        style={{ padding: "6px 12px", fontSize: "12px" }}
                      >
                        {w.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {antiSniperMin > 0 && (
                <div
                  style={{
                    background: "rgba(5, 6, 7, 0.55)",
                    border: "1px solid var(--volt-border)",
                    borderRadius: "12px",
                    padding: "14px",
                    display: "grid",
                    gap: "10px",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontSize: "12.5px", color: "var(--text-secondary)", fontWeight: 600 }}>
                      Starting Sniper Surcharge (T+0)
                    </span>
                    <span className="kpi-value" style={{ fontSize: "16px", color: "var(--volt)" }}>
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
                      setActivePreset(null);
                      setAntiSniperStartPct(Number(e.target.value));
                    }}
                    className="slider-volt"
                  />
                  <div
                    className="mono"
                    style={{ display: "flex", justifyContent: "space-between", fontSize: "11px", color: "var(--text-dim)" }}
                  >
                    <span>10% min</span>
                    <span>Peak total buy fee: {Math.min(100, taxPct + antiSniperStartPct)}%</span>
                    <span>95% max</span>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* STEP 3: Composable On-Chain SentVault Split */}
          <section className="glass-card" style={stepCardStyle}>
            <div style={stepHeaderStyle}>
              <span className="eyebrow">03 · COMPOSABLE ON-CHAIN SENTVAULT SPLIT</span>
              {needsVault ? (
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <span
                    className={splitSum === 100 ? "pill-up mono" : "pill mono"}
                    style={
                      splitSum !== 100
                        ? { borderColor: "rgba(251, 113, 133, 0.45)", background: "var(--down-dim)", color: "var(--down)" }
                        : undefined
                    }
                  >
                    TOTAL: {splitSum}%
                  </span>
                  {splitSum !== 100 && (
                    <button
                      type="button"
                      onClick={handleAutoBalance}
                      className="btn-subtle"
                      style={{
                        padding: "4px 10px",
                        borderColor: "var(--volt-border)",
                        color: "var(--volt)",
                        fontSize: "11px",
                      }}
                    >
                      Auto-Balance to 100%
                    </button>
                  )}
                </div>
              ) : (
                <span className="pill">VANILLA V4 POOL · NO VAULT</span>
              )}
            </div>

            {needsVault ? (
              <>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: "12px" }}>
                  <label style={splitCardLabelStyle}>
                    <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                      <span style={{ width: "8px", height: "8px", borderRadius: "999px", background: "#34d399" }} />
                      <span style={{ color: "var(--text)", fontWeight: 600 }}>Creator Wallet (%)</span>
                    </div>
                    <span style={{ fontSize: "11px", color: "var(--text-dim)" }}>Unlocked from Block 1</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={creatorPct}
                      onChange={(e) => {
                        setActivePreset(null);
                        setCreatorPct(clampPct(Number(e.target.value)));
                      }}
                      className="input-luxury mono num"
                      style={{ fontSize: "16px", fontWeight: 700, color: "#34d399" }}
                    />
                  </label>

                  <label style={splitCardLabelStyle}>
                    <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                      <span style={{ width: "8px", height: "8px", borderRadius: "999px", background: "#fbbf24" }} />
                      <span style={{ color: "var(--text)", fontWeight: 600 }}>Buyback &amp; Burn (%)</span>
                    </div>
                    <span style={{ fontSize: "11px", color: "var(--text-dim)" }}>Permanent burn to 0xdead</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={burnPct}
                      onChange={(e) => {
                        setActivePreset(null);
                        setBurnPct(clampPct(Number(e.target.value)));
                      }}
                      className="input-luxury mono num"
                      style={{ fontSize: "16px", fontWeight: 700, color: "#fbbf24" }}
                    />
                  </label>

                  <label style={splitCardLabelStyle}>
                    <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                      <span style={{ width: "8px", height: "8px", borderRadius: "999px", background: "#c6f600" }} />
                      <span style={{ color: "var(--text)", fontWeight: 600 }}>Stock Dividends (%)</span>
                    </div>
                    <span style={{ fontSize: "11px", color: "var(--text-dim)" }}>100% On-Chain · 1h Stream</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={holderPct}
                      onChange={(e) => {
                        setActivePreset(null);
                        setHolderPct(clampPct(Number(e.target.value)));
                      }}
                      className="input-luxury mono num"
                      style={{ fontSize: "16px", fontWeight: 700, color: "var(--volt)" }}
                    />
                  </label>
                </div>

                {holderPct > 0 && (
                  <div style={{ display: "grid", gap: "10px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                      <span style={{ fontSize: "12px", color: "var(--volt)", fontWeight: 600 }}>
                        On-Chain Dividend Payout Asset (Auto-Swapped on Elysium V4)
                      </span>
                      <span className="pill-stock">{selectedReward.symbol}</span>
                    </div>

                    <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                      {STOCK_REWARDS_99901.map((r) => {
                        const active = r.address.toLowerCase() === rewardAddr.toLowerCase();
                        return (
                          <button
                            key={r.address}
                            type="button"
                            onClick={() => {
                              setActivePreset(null);
                              setRewardAddr(r.address);
                            }}
                            style={{
                              padding: "8px 13px",
                              borderRadius: "10px",
                              border: active ? "1px solid var(--volt)" : "1px solid var(--border-strong)",
                              background: active ? "var(--volt-dim)" : "rgba(5, 6, 7, 0.65)",
                              color: active ? "var(--volt)" : "var(--text)",
                              fontWeight: 700,
                              fontSize: "12.5px",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "6px",
                              transition: "all var(--dur-fast) var(--ease-out)",
                            }}
                            className="mono"
                          >
                            <span>{r.symbol}</span>
                            <span
                              style={{
                                fontSize: "10px",
                                color: r.kind === "stock" ? "var(--volt-glow)" : "var(--text-dim)",
                                fontWeight: 600,
                              }}
                            >
                              {r.kind === "stock" ? "★ xStock" : kindBadgeLabel(r)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div
                style={{
                  background: "rgba(5, 6, 7, 0.55)",
                  border: "1px dashed var(--border-strong)",
                  borderRadius: "12px",
                  padding: "16px",
                  fontSize: "13px",
                  color: "var(--text-dim)",
                  lineHeight: 1.55,
                }}
              >
                <strong style={{ color: "var(--text)" }}>Pure Fair Launch Mode:</strong> Swap tax is set to{" "}
                <span className="mono" style={{ color: "var(--volt)" }}>0%</span> and Anti-Sniper is disabled, so no{" "}
                <span className="mono">SentVault</span> clone is deployed. Swaps pay only the immutable{" "}
                <span className="mono">0.40%</span> SENT protocol fee. Raise swap tax above 0% to enable Creator, Burn,
                and Stock Dividend splits.
              </div>
            )}
          </section>

          {/* STEP 4: Atomic Dev Buy & CREATE2 Salt */}
          <section className="glass-card" style={stepCardStyle}>
            <div style={stepHeaderStyle}>
              <span className="eyebrow">04 · ATOMIC DEV BUY &amp; CREATE2 DEPLOYMENT</span>
              <span className="pill-up" style={{ fontSize: "10px" }}>
                EXEMPT FROM ANTI-SNIPER
              </span>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" }}>
              <label style={labelStyle}>
                <span>Initial Dev Buy ({selectedQuote.symbol})</span>
                <input
                  value={devBuy}
                  onChange={(e) => setDevBuy(e.target.value)}
                  placeholder="0.0"
                  inputMode="decimal"
                  className="input-luxury mono num"
                />
              </label>
              <label style={labelStyle}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>CREATE2 Salt Tag</span>
                  <span className="mono" style={{ fontSize: "10.5px", color: "var(--text-dim)" }}>
                    {saltText.length}/32
                  </span>
                </div>
                <input
                  value={saltText}
                  maxLength={32}
                  onChange={(e) => setSaltText(e.target.value.slice(0, 32))}
                  placeholder="SENT"
                  className="input-luxury mono"
                />
              </label>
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

            <div style={{ display: "grid", gap: "10px", paddingTop: "2px" }}>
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
                      setFormError("Invalid Dev Buy amount.");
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
                style={{ width: "100%", padding: "15px 22px", fontSize: "15px" }}
              >
                Review Launch Transaction (0 HYPE Fee)
              </button>
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN: Sticky Live Preview Studio */}
        <aside style={{ position: "sticky", top: "88px", display: "grid", gap: "16px" }}>
          {/* 1. Live Luxury Token Card Preview */}
          <div className="glass-card-volt" style={{ padding: "20px", display: "grid", gap: "14px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "7px" }}>
                <span className="live-dot" />
                <span className="eyebrow">LIVE TOKEN PREVIEW</span>
              </div>
              <span className="pill-up" style={{ fontSize: "10px" }}>
                PERMANENT LP LOCK
              </span>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
              <div
                className="mono"
                style={{
                  width: "52px",
                  height: "52px",
                  borderRadius: "14px",
                  background: "linear-gradient(135deg, rgba(198,246,0,0.22) 0%, rgba(16,20,24,0.95) 100%)",
                  border: "1px solid var(--volt-border)",
                  display: "grid",
                  placeItems: "center",
                  fontWeight: 800,
                  fontSize: "15px",
                  color: "var(--volt)",
                  flexShrink: 0,
                }}
              >
                {previewSymbol.slice(0, 3)}
              </div>
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontSize: "20px",
                    fontWeight: 800,
                    letterSpacing: "-0.02em",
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
                    fontSize: "13px",
                    color: "var(--text-dim)",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {previewName}
                </div>
              </div>
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
              <span className="pill mono">{selectedQuote.symbol} PAIR</span>
              <span className="pill-volt mono">{taxPct}% TAX</span>
              {needsVault && holderPct > 0 && (
                <span className="pill-stock mono">
                  {holderPct}% {selectedReward.symbol}
                </span>
              )}
              {antiSniperMin > 0 && (
                <span className="pill mono" style={{ color: "var(--warn)", borderColor: "rgba(251, 191, 36, 0.38)" }}>
                  SHIELD {antiSniperMin}M
                </span>
              )}
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: "8px",
                paddingTop: "8px",
                borderTop: "1px solid rgba(255, 255, 255, 0.08)",
                fontSize: "11.5px",
              }}
            >
              <div>
                <div style={{ color: "var(--text-dim)" }}>Total Supply</div>
                <div className="mono" style={{ fontWeight: 700, color: "var(--text)" }}>
                  1,000,000,000
                </div>
              </div>
              <div>
                <div style={{ color: "var(--text-dim)" }}>Atomic Dev Buy</div>
                <div className="mono" style={{ fontWeight: 700, color: "var(--volt)" }}>
                  {devBuy.trim() || "0"} {selectedQuote.symbol}
                </div>
              </div>
            </div>
          </div>

          {/* 2. Interactive SVG Vault Allocation Donut Chart */}
          <div className="glass-card" style={{ padding: "18px", display: "grid", gap: "14px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span className="eyebrow">VAULT ALLOCATION DONUT</span>
              <span
                className="mono"
                style={{
                  fontSize: "11px",
                  fontWeight: 700,
                  color: !needsVault ? "var(--text-dim)" : splitSum === 100 ? "var(--up)" : "var(--down)",
                }}
              >
                {!needsVault ? "0% VANILLA" : splitSum === 100 ? "100% VALID" : `${splitSum}% ≠ 100%`}
              </span>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "136px 1fr", gap: "14px", alignItems: "center" }}>
              <svg viewBox="0 0 140 140" width="136" height="136" role="img" aria-label="Vault fee allocation donut chart">
                <circle
                  cx="70"
                  cy="70"
                  r={radius}
                  fill="none"
                  stroke="rgba(255, 255, 255, 0.08)"
                  strokeWidth="14"
                />
                {needsVault && creatorLen > 0 && (
                  <circle
                    cx="70"
                    cy="70"
                    r={radius}
                    fill="none"
                    stroke="#34d399"
                    strokeWidth={hoveredSlice === "creator" ? 17 : 14}
                    strokeDasharray={`${creatorLen} ${circumference}`}
                    strokeDashoffset={0}
                    transform="rotate(-90 70 70)"
                    style={{ transition: "stroke-width 150ms ease, stroke-dasharray 240ms ease", cursor: "pointer" }}
                    onMouseEnter={() => setHoveredSlice("creator")}
                    onMouseLeave={() => setHoveredSlice(null)}
                  />
                )}
                {needsVault && burnLen > 0 && (
                  <circle
                    cx="70"
                    cy="70"
                    r={radius}
                    fill="none"
                    stroke="#fbbf24"
                    strokeWidth={hoveredSlice === "burn" ? 17 : 14}
                    strokeDasharray={`${burnLen} ${circumference}`}
                    strokeDashoffset={-creatorLen}
                    transform="rotate(-90 70 70)"
                    style={{ transition: "stroke-width 150ms ease, stroke-dasharray 240ms ease", cursor: "pointer" }}
                    onMouseEnter={() => setHoveredSlice("burn")}
                    onMouseLeave={() => setHoveredSlice(null)}
                  />
                )}
                {needsVault && holderLen > 0 && (
                  <circle
                    cx="70"
                    cy="70"
                    r={radius}
                    fill="none"
                    stroke="#c6f600"
                    strokeWidth={hoveredSlice === "holder" ? 17 : 14}
                    strokeDasharray={`${holderLen} ${circumference}`}
                    strokeDashoffset={-(creatorLen + burnLen)}
                    transform="rotate(-90 70 70)"
                    style={{ transition: "stroke-width 150ms ease, stroke-dasharray 240ms ease", cursor: "pointer" }}
                    onMouseEnter={() => setHoveredSlice("holder")}
                    onMouseLeave={() => setHoveredSlice(null)}
                  />
                )}
                <text
                  x="70"
                  y="66"
                  textAnchor="middle"
                  fill={!needsVault ? "#8b96a6" : splitSum === 100 ? "#f5f7fa" : "#fb7185"}
                  fontSize="20"
                  fontWeight="800"
                  fontFamily="var(--font-mono)"
                >
                  {!needsVault ? "0%" : `${splitSum}%`}
                </text>
                <text
                  x="70"
                  y="84"
                  textAnchor="middle"
                  fill="#8b96a6"
                  fontSize="9.5"
                  fontWeight="700"
                  fontFamily="var(--font-mono)"
                >
                  {hoveredSlice === "creator"
                    ? "CREATOR"
                    : hoveredSlice === "burn"
                      ? "BURN 0XDEAD"
                      : hoveredSlice === "holder"
                        ? selectedReward.symbol.toUpperCase()
                        : needsVault
                          ? "VAULT SPLIT"
                          : "NO VAULT"}
                </text>
              </svg>

              <div style={{ display: "grid", gap: "8px", fontSize: "12px" }}>
                <div
                  onMouseEnter={() => setHoveredSlice("creator")}
                  onMouseLeave={() => setHoveredSlice(null)}
                  style={donutLegendRow(hoveredSlice === "creator")}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", color: "var(--text-secondary)" }}>
                    <span style={{ width: "8px", height: "8px", borderRadius: "999px", background: "#34d399" }} />
                    Creator
                  </span>
                  <span className="mono num" style={{ fontWeight: 700, color: "#34d399" }}>
                    {needsVault ? creatorPct : 0}%
                  </span>
                </div>

                <div
                  onMouseEnter={() => setHoveredSlice("burn")}
                  onMouseLeave={() => setHoveredSlice(null)}
                  style={donutLegendRow(hoveredSlice === "burn")}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", color: "var(--text-secondary)" }}>
                    <span style={{ width: "8px", height: "8px", borderRadius: "999px", background: "#fbbf24" }} />
                    Buyback+Burn
                  </span>
                  <span className="mono num" style={{ fontWeight: 700, color: "#fbbf24" }}>
                    {needsVault ? burnPct : 0}%
                  </span>
                </div>

                <div
                  onMouseEnter={() => setHoveredSlice("holder")}
                  onMouseLeave={() => setHoveredSlice(null)}
                  style={donutLegendRow(hoveredSlice === "holder")}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", color: "var(--text-secondary)" }}>
                    <span style={{ width: "8px", height: "8px", borderRadius: "999px", background: "#c6f600" }} />
                    {selectedReward.symbol} Divs
                  </span>
                  <span className="mono num" style={{ fontWeight: 700, color: "var(--volt)" }}>
                    {needsVault ? holderPct : 0}%
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* 3. Live SVG Anti-Sniper Buy-Tax Decay Curve Graph */}
          <div className="glass-card" style={{ padding: "18px", display: "grid", gap: "10px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span className="eyebrow">BUY-TAX DECAY CURVE</span>
              <span className="mono" style={{ fontSize: "11px", color: antiSniperMin > 0 ? "var(--volt)" : "var(--text-dim)" }}>
                {antiSniperMin > 0 ? `${peakFeePct}% → ${steadyFeePct}% (${antiSniperMin}m)` : `FLAT ${steadyFeePct}%`}
              </span>
            </div>

            <svg
              viewBox={`0 0 ${curveW} ${curveH}`}
              width="100%"
              role="img"
              aria-label="Anti-sniper buy tax linear decay curve"
              style={{ display: "block" }}
            >
              <defs>
                <linearGradient id="decayFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#c6f600" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#c6f600" stopOpacity="0.02" />
                </linearGradient>
              </defs>

              {[0, 25, 50, 75, 100].map((tick) => {
                const y = yForPct(tick);
                return (
                  <g key={tick}>
                    <line
                      x1={padL}
                      x2={padL + plotW}
                      y1={y}
                      y2={y}
                      stroke="rgba(255,255,255,0.07)"
                      strokeDasharray={tick === 0 ? undefined : "2 3"}
                    />
                    <text
                      x={padL - 6}
                      y={y + 3}
                      textAnchor="end"
                      fill="#8b96a6"
                      fontSize="9"
                      fontFamily="var(--font-mono)"
                    >
                      {tick}%
                    </text>
                  </g>
                );
              })}

              <path d={areaPath} fill="url(#decayFill)" />
              <path d={curvePath} fill="none" stroke="#c6f600" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" />

              {/* Peak point */}
              <circle cx={padL} cy={startY} r="3.5" fill="#c6f600" stroke="#050607" strokeWidth="1.5" />
              {/* Steady point */}
              {antiSniperMin > 0 && (
                <circle cx={decayEndX} cy={endY} r="3.5" fill="#34d399" stroke="#050607" strokeWidth="1.5" />
              )}

              {/* X-axis ticks */}
              <text x={padL} y={curveH - 6} textAnchor="start" fill="#8b96a6" fontSize="9.5" fontFamily="var(--font-mono)">
                T+0
              </text>
              <text
                x={antiSniperMin > 0 ? padL + (decayEndX - padL) / 2 : padL + plotW / 2}
                y={curveH - 6}
                textAnchor="middle"
                fill="#8b96a6"
                fontSize="9.5"
                fontFamily="var(--font-mono)"
              >
                {antiSniperMin > 0 ? `T+${antiSniperMin / 2}m` : "Steady"}
              </text>
              <text
                x={antiSniperMin > 0 ? decayEndX : padL + plotW}
                y={curveH - 6}
                textAnchor={antiSniperMin > 0 ? "middle" : "end"}
                fill={antiSniperMin > 0 ? "#34d399" : "#8b96a6"}
                fontSize="9.5"
                fontFamily="var(--font-mono)"
              >
                {antiSniperMin > 0 ? `T+${antiSniperMin}m` : "∞"}
              </text>
              {antiSniperMin > 0 && (
                <text x={padL + plotW} y={curveH - 6} textAnchor="end" fill="#8b96a6" fontSize="9.5" fontFamily="var(--font-mono)">
                  ∞
                </text>
              )}
            </svg>
          </div>

          {/* 4. On-Chain Security Guarantees Matrix */}
          <div className="glass-card" style={{ padding: "18px", display: "grid", gap: "10px" }}>
            <span className="eyebrow">ON-CHAIN SECURITY GUARANTEES</span>
            <div style={{ display: "grid", gap: "8px" }}>
              {SECURITY_GUARANTEES.map((item) => (
                <div
                  key={item.label}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "10px",
                    fontSize: "12px",
                    paddingBottom: "7px",
                    borderBottom: "1px solid rgba(255, 255, 255, 0.05)",
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "7px", color: "var(--text)", fontWeight: 600 }}>
                    <span style={{ color: "var(--up)", fontWeight: 800 }}>✓</span>
                    {item.label}
                  </span>
                  <span className="mono" style={{ fontSize: "10.5px", color: "var(--text-dim)", textAlign: "right" }}>
                    {item.detail}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>

      <ReviewCalldataModal intent={intent} onClose={() => setIntent(null)} />
    </div>
  );
}

const stepCardStyle = {
  padding: "22px",
  display: "grid",
  gap: "16px",
} as const;

const stepHeaderStyle = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: "10px",
  flexWrap: "wrap",
} as const;

const labelStyle = {
  display: "grid",
  gap: "6px",
  fontSize: "12px",
  color: "var(--text-dim)",
  fontWeight: 500,
} as const;

const splitCardLabelStyle = {
  display: "grid",
  gap: "6px",
  fontSize: "12px",
  background: "rgba(5, 6, 7, 0.52)",
  border: "1px solid var(--border)",
  borderRadius: "12px",
  padding: "12px",
} as const;

function donutLegendRow(highlighted: boolean) {
  return {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    padding: "6px 8px",
    borderRadius: "8px",
    background: highlighted ? "rgba(255, 255, 255, 0.05)" : "transparent",
    transition: "background 140ms ease",
    cursor: "default",
  } as const;
}
