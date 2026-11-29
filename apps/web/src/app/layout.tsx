import type { Metadata, Viewport } from "next";
import { Nav } from "../components/Nav.tsx";
import { Field } from "../components/Field.tsx";
import { Reveal } from "../components/Reveal.tsx";
import "./globals.css";
import type { JSX } from "react";

export const metadata: Metadata = {
  title: {
    default: "SENT — Flap-Style V4 Launchpad & Stocks Vaults on Elysium",
    template: "%s — SENT",
  },
  description:
    "Zero-fee Uniswap V4 direct-to-pool token launches on Kinetiq Elysium (99901) with 100% on-chain streaming Stock Dividends (wNVDAx, wSPYx, EQTSLA), Buyback & Burn, and the 50/30/20 $SENT flywheel.",
  applicationName: "SENT",
  openGraph: {
    title: "SENT — Flap-Style V4 Launchpad & Stocks Vaults on Elysium",
    description:
      "Launch on Kinetiq Elysium (99901) with native HYPE, permanently locked V4 liquidity, and live on-chain tokenized stock dividends.",
    siteName: "SENT",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#050607",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }): JSX.Element {
  return (
    <html lang="en">
      <body>
        <Field />
        <Reveal />
        <Nav />
        <main style={{ minHeight: "calc(100vh - 64px)", paddingBottom: "64px" }}>{children}</main>
      </body>
    </html>
  );
}
