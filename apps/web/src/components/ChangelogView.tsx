"use client";

import { useEffect, useRef } from "react";
import type { JSX } from "react";
import styles from "./ChangelogView.module.css";

interface RoadmapItem {
  readonly title: string;
  readonly description: string;
}

interface RoadmapPhase {
  readonly tag: string;
  readonly heading: string;
  readonly highlight?: boolean;
  readonly items: readonly RoadmapItem[];
}

interface ChangelogEntry {
  readonly date: string;
  readonly title: string;
  readonly bullets: readonly { readonly prefix: string; readonly text: string }[];
}

const GITHUB_BASE = "https://github.com/Sent-lab/Sent/blob/main";

const ROADMAP_PHASES: readonly RoadmapPhase[] = [
  {
    tag: "NEXT",
    heading: "Up now",
    highlight: true,
    items: [
      {
        title: "Screener & Ecosystem Indexing",
        description:
          "Completing native Elysium indexing across GMGN, DEX Screener, GeckoTerminal, and portfolio trackers via our live Token List, metadata, and DEX event adapters.",
      },
      {
        title: "Live Launch, Graduation & Burn Alerts",
        description:
          "Real-time @sentmarkets X and Telegram bots broadcasting new launches, curve graduations, and verified on-chain $SENT burn milestones as blocks finalize.",
      },
      {
        title: "Native In-App Bridge & All-Asset Swap",
        description:
          "Bridge cross-chain directly into Elysium (99901) via Relay and swap seamlessly across HYPE, KNTQ, USDC, wNVDAx, wSPYx, EQTSLA, wQQQx, and EQSPCX natively inside sentmarkets.com.",
      },
      {
        title: "Top Holders & Creator Analytics",
        description:
          "Live on-chain holder leaderboards, supply concentration metrics, creator launch histories, and lifetime fee and Stock Dividend attribution.",
      },
    ],
  },
  {
    tag: "LATER",
    heading: "Creator & trader scale",
    items: [
      {
        title: "Pro Terminal Execution & Live PnL",
        description:
          "Customizable quick-buy shortcuts, real-time unrealized PnL tracking inside /portfolio, and wallet-scoped trade history feeds.",
      },
      {
        title: "Dedicated High-Throughput RPC & Edge Indexing",
        description:
          "Dedicated Conduit RPC lanes and edge-cached OHLCV candle pipelines engineered to sustain thousands of concurrent traders at Elysium's 108ms block cadence.",
      },
      {
        title: "Creator Verification & Ecosystem Grants",
        description:
          "Verified builder profiles, transparent on-chain launch track records, and $SENT ecosystem incentives for high-conviction Elysium teams.",
      },
    ],
  },
  {
    tag: "EXPLORING",
    heading: "Ideas we're testing",
    items: [
      {
        title: "Permissionless RWA Dividend Assets",
        description:
          "Let creators stream newly listed Elysium tokenized stocks or yield-bearing RWA assets as holder dividends without upgrading core protocol contracts.",
      },
      {
        title: "On-Chain Limit Orders & Auto-DCA",
        description:
          "Uniswap V4 hook-aware limit buys, take-profit ladders, and recurring DCA orders executing natively on permanently locked liquidity.",
      },
      {
        title: "Creator Co-Launch & Referral Fee Splits",
        description:
          "Shareable launch and trading referral links settled deterministically on-chain through SentRouter and SentVault multi-wallet splits.",
      },
    ],
  },
];

const CHANGELOG_ENTRIES: readonly ChangelogEntry[] = [
  {
    date: "2026-12-02",
    title: "Official $SENT Launch, Dual-Burn Flywheel & 24/7 Multi-Asset Keeper",
    bullets: [
      {
        prefix: "Official $SENT:",
        text: "Launched and graduated Sent Markets ($SENT · 0xe9cc9A41...BaA3) on Elysium Mainnet with 100% of its 1% vault tax routed to Buyback & Burn (0xdead) and permanently locked on-chain via lockCreatorFee().",
      },
      {
        prefix: "Dual-Burn Flywheel:",
        text: "Wired ProtocolFeeVault (50% $SENT Buyback & Burn / 30% Marketing / 20% Treasury) to the live $SENT pool, added Official Protocol Token verification badges, and shipped unified Dual-Burn tracking on /flywheel.",
      },
      {
        prefix: "Autonomous Keeper:",
        text: "Activated the 24/7 Multicall3-batched keeper executing MEV-protected buybacks and 1-hour streaming Stock Dividends across 14 directed 2-hop V4 routes (HYPE, KNTQ, USDC, wNVDAx, wSPYx, EQTSLA).",
      },
      {
        prefix: "Discovery & Charts:",
        text: "Aligned Home Discover and /explore with 15-second live sync, Quote Pair and About to Graduate filters, live WebSocket header KPI overlays, and clean TradingView v5 Y-axis auto-scaling.",
      },
    ],
  },
  {
    date: "2026-12-02",
    title: "Pre-TGE Security Hardening, Instant Swap & Public Screener Adapters",
    bullets: [
      {
        prefix: "Wallet & Execution:",
        text: "Shipped EIP-6963 multi-wallet discovery (Rabby, MetaMask, OKX, Coinbase), opt-in 1-click Instant Swap, net-of-tax price impact math, and Multicall3 browser RPC batching.",
      },
      {
        prefix: "Screener Adapters:",
        text: "Published open CORS endpoints for external indexers and aggregators: /v1/tokenlist.json, /v1/markets/:id/metadata, /v1/markets/:id/image, and full /v1/dexscreener/* adapters.",
      },
      {
        prefix: "Indexer & Gateway:",
        text: "Hardened WebSocket payload validation (16KB cap) and rate limiting, enabled same-batch vault discovery, resolved real trader tx.from on router swaps, and switched the worker to continuous queue draining with reorg-safe rollbacks.",
      },
    ],
  },
  {
    date: "2026-11-30",
    title: "Live at sentmarkets.com & Genesis Launch",
    bullets: [
      {
        prefix: "Production:",
        text: "Deployed the full 5-service Elysium Mainnet stack (Postgres, combined indexer + worker, API, WebSocket gateway, and Next.js web) with verified TLS certificates on sentmarkets.com, api.sentmarkets.com, and wss://ws.sentmarkets.com.",
      },
      {
        prefix: "Genesis:",
        text: "First mainnet token $SENTIT (FULL SENT) launched directly into a permanently locked Uniswap V4 pool (KNTQ pair), auto-indexed within seconds with live on-chain swaps and candles.",
      },
      {
        prefix: "Candle Engine:",
        text: "Fixed bucketWindow argument ordering in the worker aggregator so all 6 timeframes (1m, 5m, 15m, 1h, 4h, 1d) compute and backfill accurately from raw V4 swap events.",
      },
      {
        prefix: "Terminal:",
        text: "Rebuilt the token header into a compact 3×2 Bento KPI grid, tightened the 8-column Trades table for zero horizontal clipping, and replaced the post-confirmation modal CTA with a clean Done action.",
      },
    ],
  },
  {
    date: "2026-11-30",
    title: "Pro Launch Studio, Terminal v2 & Multicall3 Portfolio",
    bullets: [
      {
        prefix: "Launch Studio:",
        text: "Shipped exact V4 single-sided Dev Initial Buy math (~tokens received, % of 1B supply, live $USD cost, Opening → Post-Buy MCAP, price impact, and >10% Dev Hold warning), dual SVG donut charts, wallet % presets, drag-and-drop image compression, and up to 5-wallet Creator Splits.",
      },
      {
        prefix: "Terminal v2:",
        text: "Added live HyperCore $USD pricing (/v1/prices), connected wallet balances, 25/50/75/100% Sell presets, color-coded Price Impact, ★ Watchlist & Share on X, plus 3 tabbed ledgers (Trades, Vault & Burn Ledger, and on-chain Supply & Distribution donut).",
      },
      {
        prefix: "Portfolio & Explore:",
        text: "Launched /portfolio backed by batched Multicall3 (0xcA11...CA11) for one-click Stock Dividend & Creator Fee claims, plus About to Graduate (≥70%), Favorites ★, and Quote Pair filters on /explore.",
      },
    ],
  },
  {
    date: "2026-11-29",
    title: "Elysium Mainnet (99901) Contract Deployment",
    bullets: [
      {
        prefix: "Contracts:",
        text: "Deployed SentFactory, SentHook (0x2ACC), SentRouter, ProtocolFeeVault (50/30/20 split), and SentVault EIP-1167 implementation on Kinetiq Elysium Mainnet at blocks 13,307,707 – 13,307,849.",
      },
      {
        prefix: "Liquidity & Routes:",
        text: "Activated permanent LP locking (beforeRemoveLiquidity reverts), curated quote presets (HYPE, KNTQ, USDC, wNVDAx, wSPYx, EQTSLA, wQQQx, EQSPCX), and live bidirectional V4 swap routes.",
      },
      {
        prefix: "Verification:",
        text: "Cleared full Foundry unit, fuzz, and live Elysium 99901 fork E2E tests alongside 17 off-chain economic, reorg, freshness, and calldata-integrity simulation gates.",
      },
    ],
  },
];

export function ChangelogView(): JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const nodes = Array.from(root.querySelectorAll<HTMLElement>("[data-reveal]"));
    if (typeof IntersectionObserver === "undefined") {
      for (const el of nodes) el.setAttribute("data-reveal", "in");
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.setAttribute("data-reveal", "in");
            observer.unobserve(entry.target);
          }
        }
      },
      { rootMargin: "0px 0px -40px 0px", threshold: 0.08 },
    );

    for (const el of nodes) observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={rootRef} className={styles.page}>
      {/* Editorial Hero */}
      <header className={styles.heroWrap}>
        <div className={styles.heroGridBg} aria-hidden="true" />
        <div className={`container-wide ${styles.heroInner}`}>
          <div className={styles.heroLeft}>
            <span className="eyebrow">BUILT IN PUBLIC · ELYSIUM 99901</span>
            <h1 className={styles.heroTitle}>
              Changelog &amp; <span className={styles.heroAccent}>roadmap</span>.
            </h1>
          </div>

          <p className={styles.heroRight}>
            What shipped on Kinetiq Elysium, and what we build next. Also mirrored on GitHub as{" "}
            <a
              href={`${GITHUB_BASE}/CHANGELOG.md`}
              target="_blank"
              rel="noreferrer"
              className={styles.inlineLink}
            >
              CHANGELOG.md
            </a>{" "}
            and{" "}
            <a
              href={`${GITHUB_BASE}/ROADMAP.md`}
              target="_blank"
              rel="noreferrer"
              className={styles.inlineLink}
            >
              ROADMAP.md
            </a>
            .
          </p>
        </div>
      </header>

      {/* Section 1: Roadmap */}
      <section id="roadmap" className={`container-wide ${styles.section}`}>
        <h2 className={styles.sectionHeading}>
          What we <span className={styles.sectionAccent}>build next</span>
        </h2>

        <div className={styles.roadmapGrid}>
          {ROADMAP_PHASES.map((phase, idx) => (
            <article
              key={phase.tag}
              data-reveal="pending"
              style={{ transitionDelay: `${idx * 70}ms` }}
              className={`${styles.reveal} ${styles.phaseCard} ${phase.highlight ? styles.phaseCardNext : ""}`}
            >
              <div className={styles.phaseHeader}>
                <span className={phase.highlight ? styles.phasePillSolid : styles.phasePillOutline}>
                  {phase.tag}
                </span>
                <h3 className={styles.phaseTitle}>{phase.heading}</h3>
              </div>

              <ul className={styles.phaseList}>
                {phase.items.map((item) => (
                  <li key={item.title} className={styles.phaseItem}>
                    <span className={styles.phaseItemTitle}>{item.title}</span>
                    <p className={styles.phaseItemDesc}>{item.description}</p>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>

        <p className={styles.disclaimer}>
          No fixed dates and no promised yield. Order adapts as the protocol ships and volume scales.
        </p>
      </section>

      {/* Section 2: Changelog */}
      <section id="changelog" className={`container-wide ${styles.section}`}>
        <h2 className={styles.sectionHeading}>
          What <span className={styles.sectionAccent}>shipped</span>
        </h2>

        <ol className={styles.changelogList}>
          {CHANGELOG_ENTRIES.map((entry, idx) => (
            <li
              key={`${entry.date}-${entry.title}`}
              data-reveal="pending"
              style={{ transitionDelay: `${idx * 60}ms` }}
              className={`${styles.reveal} ${styles.releaseRow}`}
            >
              <div className={styles.releaseMeta}>
                <time dateTime={entry.date} className={styles.releaseDate}>
                  {entry.date}
                </time>
                <h3 className={styles.releaseTitle}>{entry.title}</h3>
              </div>

              <div className={styles.releaseCard}>
                {entry.bullets.map((b) => (
                  <div key={`${entry.title}-${b.prefix}`} className={styles.releaseBullet}>
                    <span className={styles.bulletPrefix}>{b.prefix}</span>
                    <span>{b.text}</span>
                  </div>
                ))}
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
