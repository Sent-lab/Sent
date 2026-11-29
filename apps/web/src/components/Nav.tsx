"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { RELAY_BRIDGE_URL } from "@sent/config";
import { useWallet, CHAIN_ID } from "../lib/wallet.ts";
import { truncateAddress } from "../lib/format.ts";
import { Logo } from "./Logo.tsx";
import styles from "./Nav.module.css";
import type { JSX } from "react";

const LINKS = [
  { href: "/explore", label: "Explore" },
  { href: "/create", label: "Create" },
  { href: "/flywheel", label: "$SENT Flywheel" },
] as const;

export function Nav(): JSX.Element {
  const pathname = usePathname();
  const wallet = useWallet();

  return (
    <header className={styles.header}>
      <nav className={`${styles.inner} container-wide`} aria-label="Primary">
        <Link href="/" className={styles.brand} aria-label="SENT home">
          <Logo size={26} />
          <span className={styles.wordmark}>SENT</span>
          <span
            style={{
              fontSize: "11px",
              padding: "2px 7px",
              borderRadius: "999px",
              border: "1px solid var(--border-strong)",
              color: "var(--volt)",
              marginLeft: "6px",
              letterSpacing: "0.04em",
            }}
          >
            ELYSIUM
          </span>
        </Link>

        <ul className={styles.links}>
          {LINKS.map((link) => {
            const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
            return (
              <li key={link.href}>
                <Link
                  href={link.href}
                  className={`${styles.link} ${active ? styles.active : ""}`}
                  aria-current={active ? "page" : undefined}
                >
                  {link.label}
                </Link>
              </li>
            );
          })}
          <li>
            <a href={RELAY_BRIDGE_URL} target="_blank" rel="noreferrer" className={styles.link}>
              Bridge HYPE ↗
            </a>
          </li>
        </ul>

        <div className={styles.actions}>
          {wallet.wrongChain ? (
            <button
              type="button"
              onClick={() => void wallet.switchChain()}
              style={{
                background: "var(--warn)",
                color: "#050607",
                fontWeight: 700,
                fontSize: "12px",
                padding: "8px 14px",
                borderRadius: "8px",
                border: "none",
                cursor: "pointer",
              }}
            >
              Switch to Elysium ({CHAIN_ID})
            </button>
          ) : wallet.address ? (
            <span
              style={{
                background: "var(--surface)",
                border: "1px solid var(--border-strong)",
                color: "var(--volt)",
                fontSize: "12px",
                fontWeight: 600,
                padding: "8px 14px",
                borderRadius: "8px",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {truncateAddress(wallet.address)}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => void wallet.connect()}
              disabled={wallet.connecting}
              style={{
                background: "var(--volt)",
                color: "#050607",
                fontWeight: 700,
                fontSize: "13px",
                padding: "8px 16px",
                borderRadius: "8px",
                border: "none",
                cursor: "pointer",
              }}
            >
              {wallet.connecting ? "Connecting…" : "Connect Wallet"}
            </button>
          )}
        </div>
      </nav>
    </header>
  );
}
