"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { RELAY_BRIDGE_URL } from "@sent/config";
import { useWallet, CHAIN_ID } from "../lib/wallet.ts";
import { truncateAddress } from "../lib/format.ts";
import { Logo } from "./Logo.tsx";
import styles from "./Nav.module.css";
import type { JSX } from "react";

const LINKS = [
  { href: "/explore", label: "Markets" },
  { href: "/create", label: "Launch Studio" },
  { href: "/flywheel", label: "$SENT Flywheel" },
] as const;

export function Nav(): JSX.Element {
  const pathname = usePathname();
  const wallet = useWallet();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className={styles.header}>
      <nav className={`${styles.inner} container-wide`} aria-label="Primary">
        <Link href="/" className={styles.brand} aria-label="SENT home">
          <Logo size={28} />
          <span className={styles.wordmark}>SENT</span>
          <span className={styles.networkPill}>V4 · ELYSIUM</span>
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
          <Link href="/create" className={`${styles.launchShortcut} hide-mobile`}>
            + Launch Free
          </Link>

          {wallet.wrongChain ? (
            <button
              type="button"
              onClick={() => void wallet.switchChain()}
              className={styles.warnBtn}
            >
              Switch to Elysium ({CHAIN_ID})
            </button>
          ) : wallet.address ? (
            <span className={styles.connected} title={wallet.address}>
              <span className="live-dot-up" />
              {truncateAddress(wallet.address)}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => void wallet.connect()}
              disabled={wallet.connecting}
              className={styles.connect}
            >
              {wallet.connecting ? "Connecting…" : "Connect Wallet"}
            </button>
          )}

          <button
            type="button"
            className={styles.toggle}
            aria-label="Toggle navigation"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((v) => !v)}
          >
            <span className={`${styles.bars} ${menuOpen ? styles.barsOpen : ""}`} />
          </button>
        </div>
      </nav>

      {menuOpen && (
        <div className={styles.mobile}>
          <ul>
            {LINKS.map((link) => {
              const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
              return (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className={styles.mobileLink}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setMenuOpen(false)}
                  >
                    {link.label}
                  </Link>
                </li>
              );
            })}
            <li>
              <a
                href={RELAY_BRIDGE_URL}
                target="_blank"
                rel="noreferrer"
                className={styles.mobileLink}
                onClick={() => setMenuOpen(false)}
              >
                Bridge HYPE to Elysium ↗
              </a>
            </li>
          </ul>
        </div>
      )}
    </header>
  );
}
