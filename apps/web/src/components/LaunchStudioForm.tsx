"use client";

import { useMemo, useState } from "react";
import { parseUnits, stringToHex, padHex } from "viem";
import { CURATED_QUOTES_99901, NATIVE_HYPE_ADDRESS, STOCK_REWARDS_99901 } from "@sent/config";
import { buildApproveIntent, buildLaunchIntent, type TransactionIntent } from "@sent/sdk";
import { fallbackAppConfig, type AppConfig } from "../lib/api.ts";
import { useWallet } from "../lib/wallet.ts";
import { ReviewCalldataModal } from "./ReviewCalldataModal.tsx";
import type { JSX } from "react";

interface Props {
  readonly config?: AppConfig;
}

export function LaunchStudioForm({ config }: Props): JSX.Element {
  const appConfig = config ?? fallbackAppConfig();
  const wallet = useWallet();

  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [metadataUri, setMetadataUri] = useState("");
  const [quoteAddr, setQuoteAddr] = useState<`0x${string}`>(NATIVE_HYPE_ADDRESS);
  const [taxPct, setTaxPct] = useState(5); // 0% - 10%
  const [antiSniperMin, setAntiSniperMin] = useState(0); // 0, 5, 15, 30
  const [antiSniperStartPct, setAntiSniperStartPct] = useState(50);

  // Flap-style 3-way Vault Split (must sum to 100%)
  const [creatorPct, setCreatorPct] = useState(20);
  const [burnPct, setBurnPct] = useState(30);
  const [holderPct, setHolderPct] = useState(50);
  const [rewardAddr, setRewardAddr] = useState<`0x${string}`>(
    STOCK_REWARDS_99901.find((r) => r.symbol === "wNVDAx")?.address ?? NATIVE_HYPE_ADDRESS,
  );
  const [devBuy, setDevBuy] = useState("0");
  const [saltText, setSaltText] = useState("SENT");
  const [intent, setIntent] = useState<TransactionIntent | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const selectedQuote = useMemo(
    () => CURATED_QUOTES_99901.find((q) => q.address.toLowerCase() === quoteAddr.toLowerCase()) ?? CURATED_QUOTES_99901[0]!,
    [quoteAddr],
  );
  const selectedReward = useMemo(
    () => CURATED_QUOTES_99901.find((q) => q.address.toLowerCase() === rewardAddr.toLowerCase()) ?? selectedQuote,
    [rewardAddr, selectedQuote],
  );

  const splitSum = creatorPct + burnPct + holderPct;
  const needsVault = taxPct > 0 || antiSniperMin > 0;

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
    if (!wallet.address && creatorPct > 0) {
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

  return (
    <div style={{ display: "grid", gap: "20px", maxWidth: "760px", margin: "0 auto" }}>
      <section style={cardStyle}>
        <div style={eyebrowStyle}>1 · TOKEN IDENTITY & QUOTE PAIR</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
          <label style={labelStyle}>
            Token Name
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="NVDA Ape" style={inputStyle} />
          </label>
          <label style={labelStyle}>
            Ticker Symbol
            <input value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="NVDAAPE" style={inputStyle} />
          </label>
        </div>

        <label style={labelStyle}>
          Metadata URI (IPFS / HTTPS)
          <input
            value={metadataUri}
            onChange={(e) => setMetadataUri(e.target.value)}
            placeholder="ipfs://..."
            style={inputStyle}
          />
        </label>

        <div>
          <div style={{ fontSize: "12px", color: "var(--text-dim)", marginBottom: "8px" }}>
            Quote Asset (0 HYPE launch fee · Direct Uniswap V4 Pool from block 1)
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
            {CURATED_QUOTES_99901.map((q) => {
              const active = q.address.toLowerCase() === quoteAddr.toLowerCase();
              return (
                <button
                  key={q.address}
                  type="button"
                  onClick={() => setQuoteAddr(q.address)}
                  style={{
                    padding: "8px 14px",
                    borderRadius: "8px",
                    border: active ? "1px solid var(--volt)" : "1px solid var(--border-strong)",
                    background: active ? "rgba(198,246,0,0.12)" : "var(--bg)",
                    color: active ? "var(--volt)" : "var(--text)",
                    fontWeight: 600,
                    fontSize: "13px",
                    cursor: "pointer",
                  }}
                >
                  {q.symbol} {q.kind === "stock" ? "· Stock" : q.native ? "· Native" : ""}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section style={cardStyle}>
        <div style={eyebrowStyle}>2 · TAX & ANTI-SNIPER PROTECTION</div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontSize: "14px", fontWeight: 600 }}>Creator Swap Tax: {taxPct}%</span>
          <span style={{ fontSize: "12px", color: "var(--text-dim)" }}>
            + 0.40% SENT protocol fee (50% $SENT burn / 30% mkt / 20% treasury)
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={10}
          step={1}
          value={taxPct}
          onChange={(e) => setTaxPct(Number(e.target.value))}
          style={{ accentColor: "#c6f600", width: "100%" }}
        />

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
          <label style={labelStyle}>
            Anti-Sniper Decay Window (Buys only)
            <select value={antiSniperMin} onChange={(e) => setAntiSniperMin(Number(e.target.value))} style={inputStyle}>
              <option value={0}>Disabled (Normal launch)</option>
              <option value={5}>5 minutes linear decay</option>
              <option value={15}>15 minutes linear decay</option>
              <option value={30}>30 minutes linear decay</option>
            </select>
          </label>
          {antiSniperMin > 0 && (
            <label style={labelStyle}>
              Starting Sniper Fee ({antiSniperStartPct}%)
              <input
                type="range"
                min={Math.max(15, taxPct + 5)}
                max={95}
                value={antiSniperStartPct}
                onChange={(e) => setAntiSniperStartPct(Number(e.target.value))}
                style={{ accentColor: "#c6f600", marginTop: "10px" }}
              />
            </label>
          )}
        </div>
      </section>

      {needsVault && (
        <section style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={eyebrowStyle}>3 · FLAP VAULT SPLIT & ON-CHAIN STOCKS DIVIDENDS</div>
            <span style={{ fontSize: "12px", fontWeight: 700, color: splitSum === 100 ? "var(--up)" : "var(--down)" }}>
              Total: {splitSum}%
            </span>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "12px" }}>
            <label style={labelStyle}>
              Creator Wallet (%) · Unlocked Block 1
              <input
                type="number"
                min={0}
                max={100}
                value={creatorPct}
                onChange={(e) => setCreatorPct(Number(e.target.value))}
                style={inputStyle}
              />
            </label>
            <label style={labelStyle}>
              Buyback & Burn (%) · to 0xdead
              <input
                type="number"
                min={0}
                max={100}
                value={burnPct}
                onChange={(e) => setBurnPct(Number(e.target.value))}
                style={inputStyle}
              />
            </label>
            <label style={labelStyle}>
              Holder Dividends (%) · 1h Stream
              <input
                type="number"
                min={0}
                max={100}
                value={holderPct}
                onChange={(e) => setHolderPct(Number(e.target.value))}
                style={inputStyle}
              />
            </label>
          </div>

          {holderPct > 0 && (
            <div>
              <div style={{ fontSize: "12px", color: "var(--volt)", marginBottom: "8px", fontWeight: 600 }}>
                Dividend Payout Asset (100% On-Chain · Swapped live on Elysium Uniswap V4)
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                {STOCK_REWARDS_99901.map((r) => {
                  const active = r.address.toLowerCase() === rewardAddr.toLowerCase();
                  return (
                    <button
                      key={r.address}
                      type="button"
                      onClick={() => setRewardAddr(r.address)}
                      style={{
                        padding: "8px 14px",
                        borderRadius: "8px",
                        border: active ? "1px solid var(--volt)" : "1px solid var(--border-strong)",
                        background: active ? "rgba(198,246,0,0.15)" : "var(--bg)",
                        color: active ? "var(--volt)" : "var(--text)",
                        fontWeight: 600,
                        fontSize: "13px",
                        cursor: "pointer",
                      }}
                    >
                      {r.symbol} {r.kind === "stock" ? "★ Stock" : ""}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      <section style={cardStyle}>
        <div style={eyebrowStyle}>4 · ATOMIC DEV BUY & VANITY SALT</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
          <label style={labelStyle}>
            Initial Dev Buy ({selectedQuote.symbol} · Exempt from Anti-Sniper)
            <input value={devBuy} onChange={(e) => setDevBuy(e.target.value)} placeholder="0.0" style={inputStyle} />
          </label>
          <label style={labelStyle}>
            CREATE2 Salt Tag
            <input value={saltText} onChange={(e) => setSaltText(e.target.value)} placeholder="SENT" style={inputStyle} />
          </label>
        </div>

        {formError && (
          <div style={{ color: "var(--down)", fontSize: "13px", padding: "10px", background: "rgba(251,113,133,0.1)", borderRadius: "8px" }}>
            {formError}
          </div>
        )}

        {!selectedQuote.native && Number(devBuy) > 0 && appConfig.contracts.factory && (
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
            style={{
              padding: "11px 16px",
              borderRadius: "10px",
              border: "1px solid var(--border-strong)",
              background: "transparent",
              color: "var(--text)",
              fontWeight: 700,
              fontSize: "13px",
              cursor: "pointer",
            }}
          >
            1. Approve {selectedQuote.symbol} for Dev Buy
          </button>
        )}

        <button
          type="button"
          onClick={handleReview}
          style={{
            padding: "14px 20px",
            borderRadius: "10px",
            border: "none",
            background: "var(--volt)",
            color: "#050607",
            fontWeight: 800,
            fontSize: "15px",
            cursor: "pointer",
          }}
        >
          Review Launch Transaction (0 HYPE Fee)
        </button>
      </section>

      <ReviewCalldataModal intent={intent} onClose={() => setIntent(null)} />
    </div>
  );
}

const cardStyle = {
  background: "var(--surface)",
  border: "1px solid var(--border)",
  borderRadius: "14px",
  padding: "20px",
  display: "grid",
  gap: "14px",
} as const;

const eyebrowStyle = {
  fontSize: "11px",
  fontWeight: 700,
  letterSpacing: "0.08em",
  color: "var(--volt)",
} as const;

const labelStyle = {
  display: "grid",
  gap: "6px",
  fontSize: "12px",
  color: "var(--text-dim)",
} as const;

const inputStyle = {
  background: "var(--bg)",
  border: "1px solid var(--border-strong)",
  borderRadius: "8px",
  padding: "10px 12px",
  color: "var(--text)",
  fontSize: "14px",
} as const;
