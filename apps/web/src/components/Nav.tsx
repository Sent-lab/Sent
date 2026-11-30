"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { RELAY_BRIDGE_URL } from "@sent/config";
import { useWallet, CHAIN_ID } from "../lib/wallet.ts";
import { truncateAddress } from "../lib/format.ts";
import { Logo } from "./Logo.tsx";
import { GitHubIcon, SENT_GITHUB_URL, SENT_X_URL, XIcon } from "./SocialIcons.tsx";
import styles from "./Nav.module.css";
import type { JSX } from "react";

const LINKS = [
  { href: "/explore", label: "Markets" },
  { href: "/create", label: "Launch" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/flywheel", label: "$SENT Flywheel" },
  { href: "/changelog", label: "Roadmap" },
] as const;

export function Nav(): JSX.Element {
  const pathname = usePathname();
  const wallet = useWallet();
  const [menuOpen, setMenuOpen] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  const copyConnected = () => {
    if (!wallet.address || typeof navigator === "undefined" || !navigator.clipboard) return;
    void navigator.clipboard.writeText(wallet.address).then(() => {
      setCopiedAddr(true);
      setTimeout(() => setCopiedAddr(false), 1_500);
    }).catch(() => {});
  };

  return (
    <header className={styles.header}>
      <nav className={`${styles.inner} container-wide`} aria-label="Primary">
        <Link href="/" className={styles.brand} aria-label="SENT home">
          <Logo size={26} />
          <span className={styles.wordmark}>SENT</span>
          <span className={styles.networkPill}>ELYSIUM</span>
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
          <div className={styles.socialGroup}>
            <a
              href={SENT_X_URL}
              target="_blank"
              rel="noreferrer"
              aria-label="SENT on X (@sentmarkets)"
              title="Follow @sentmarkets on X"
              className={styles.socialBtn}
            >
              <XIcon size={13.5} />
            </a>
            <a
              href={SENT_GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              aria-label="SENT on GitHub"
              title="View Sent-lab/Sent on GitHub"
              className={styles.socialBtn}
            >
              <GitHubIcon size={15} />
            </a>
          </div>

          <Link href="/create" className={`${styles.launchShortcut} hide-mobile`}>
            + Launch Free
          </Link>

          {wallet.wrongChain ? (
            <button
              type="button"
              onClick={() => void wallet.switchChain()}
              className={styles.warnBtn}
            >
              Switch ({CHAIN_ID})
            </button>
          ) : wallet.address ? (
            <button
              type="button"
              onClick={copyConnected}
              className={styles.connected}
              title={`Copy ${wallet.address}`}
            >
              <span className="live-dot-up" />
              <span>{copiedAddr ? "Copied ✓" : truncateAddress(wallet.address)}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void wallet.connect()}
              disabled={wallet.connecting}
              className={styles.connect}
            >
              {wallet.connecting ? "Connecting…" : "Connect"}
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

      {wallet.error && (
        <div className={styles.errorBanner} role="alert">
          <span>{wallet.error}</span>
          <button type="button" onClick={wallet.clearError} className={styles.errorDismiss} aria-label="Dismiss">
            ×
          </button>
        </div>
      )}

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
            <li className={styles.mobileSocialRow}>
              <a
                href={SENT_X_URL}
                target="_blank"
                rel="noreferrer"
                className={styles.mobileSocialBtn}
                onClick={() => setMenuOpen(false)}
              >
                <XIcon size={14} />
                <span>@sentmarkets</span>
              </a>
              <a
                href={SENT_GITHUB_URL}
                target="_blank"
                rel="noreferrer"
                className={styles.mobileSocialBtn}
                onClick={() => setMenuOpen(false)}
              >
                <GitHubIcon size={15} />
                <span>GitHub</span>
              </a>
            </li>
          </ul>
        </div>
      )}
    </header>
  );
}
