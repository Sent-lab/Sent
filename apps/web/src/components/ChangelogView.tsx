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
        title: "Native In-App Bridge & All-Asset Swap",
        description:
          "Bridge cross-chain directly into Elysium (99901) via Relay and swap seamlessly across HYPE, KNTQ, USDC, wNVDAx, wSPYx, EQTSLA, wQQQx, and EQSPCX natively inside sentmarkets.xyz — zero external bridge or DEX tabs.",
      },
      {
        title: "24/7 Autonomous Keeper & One-Click Vault Flush",
        description:
          "Automated MEV-chunked vault execution for Buyback & Burn and 1-hour streaming Stock Dividends, paired with a permissionless Flush Vault action directly on every token terminal.",
      },
      {
        title: "Multi-Quote 2-Hop Buyback Routing",
        description:
          "Enable USDC and tokenized stock pairs (wNVDAx, wSPYx, EQTSLA) to route protocol fees cleanly across Elysium V4 pools so every quote pair fuels on-chain buybacks & burns.",
      },
      {
        title: "Live Launch, Graduation & Burn Alerts",
        description:
          "Real-time @sentmarkets X and Telegram dispatchers broadcasting new launches, curve graduations, and verified on-chain burn milestones as blocks finalize.",
      },
    ],
  },
  {
    tag: "LATER",
    heading: "Creator & trader scale",
    items: [
      {
        title: "Top Holders & Creator Analytics",
        description:
          "Live on-chain holder leaderboards, supply concentration metrics, and creator launch histories with lifetime fee and Stock Dividend attribution.",
      },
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
    date: "2026-11-30",
    title: "Live at sentmarkets.xyz & Genesis Launch",
    bullets: [
      {
        prefix: "Production:",
        text: "Deployed the full 5-service Elysium Mainnet stack (Postgres, combined indexer + worker, API, WebSocket gateway, and Next.js web) with verified TLS certificates on sentmarkets.xyz, api.sentmarkets.xyz, and wss://ws.sentmarkets.xyz.",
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
