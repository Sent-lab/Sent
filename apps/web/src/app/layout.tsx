import type { Metadata, Viewport } from "next";
import { Sora, JetBrains_Mono } from "next/font/google";
import { TelemetryBar } from "../components/TelemetryBar.tsx";
import { Nav } from "../components/Nav.tsx";
import { Footer } from "../components/Footer.tsx";
import { AmbientBackdrop } from "../components/AmbientBackdrop.tsx";
import { Field } from "../components/Field.tsx";
import { Reveal } from "../components/Reveal.tsx";
import "./globals.css";
import type { JSX } from "react";

const sora = Sora({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-sora",
  display: "swap",
});

const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-jetbrains",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "SENT — Institutional V4 Launchpad & On-Chain Stock Vaults on Elysium",
    template: "%s — SENT",
  },
  description:
    "Zero-fee Uniswap V4 direct-to-pool token launchpad on Kinetiq Elysium (99901) with 100% on-chain streaming Stock Dividends (wNVDAx, wSPYx, EQTSLA), Buyback & Burn, and the 50/30/20 $SENT flywheel.",
  applicationName: "SENT",
  openGraph: {
    title: "SENT — Institutional V4 Launchpad & On-Chain Stock Vaults on Elysium",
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
    <html lang="en" className={`${sora.variable} ${jetbrains.variable}`}>
      <body>
        <AmbientBackdrop />
        <Field energy={0.65} />
        <Reveal />
        <TelemetryBar />
        <Nav />
        <main style={{ minHeight: "calc(100vh - 100px)", paddingBottom: "88px" }}>{children}</main>
        <Footer />
      </body>
    </html>
  );
}
