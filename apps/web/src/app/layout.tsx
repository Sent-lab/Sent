import type { Metadata, Viewport } from "next";
import { Sora, JetBrains_Mono } from "next/font/google";
import { TelemetryBar } from "../components/TelemetryBar.tsx";
import { Nav } from "../components/Nav.tsx";
import { Footer } from "../components/Footer.tsx";
import { AmbientBackdrop } from "../components/AmbientBackdrop.tsx";
import { Field } from "../components/Field.tsx";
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
  metadataBase: new URL("https://sentmarkets.com"),
  title: {
    default: "SENT — Elysium V4 Launchpad",
    template: "%s · SENT",
  },
  description:
    "Zero-fee Uniswap V4 direct-to-pool launchpad on Kinetiq Elysium (99901) with permanently locked LP, customizable swap tax, on-chain tokenized stock dividends (wNVDAx, wSPYx, EQTSLA), and the 50/30/20 $SENT burn flywheel.",
  applicationName: "SENT",
  openGraph: {
    title: "SENT — Elysium V4 Launchpad",
    description:
      "Zero-fee Uniswap V4 launchpad on Kinetiq Elysium. Permanently locked LP, Buyback & Burn, and on-chain tokenized stock dividends.",
    url: "https://sentmarkets.com",
    siteName: "SENT",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    site: "@sentmarkets",
    creator: "@sentmarkets",
    title: "SENT — Elysium V4 Launchpad",
    description:
      "Zero-fee Uniswap V4 launchpad on Kinetiq Elysium. Permanently locked LP, Buyback & Burn, and on-chain tokenized stock dividends.",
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
        <Field energy={0.5} />
        <TelemetryBar />
        <Nav />
        <main style={{ minHeight: "calc(100vh - 100px)", paddingBottom: "88px" }}>{children}</main>
        <Footer />
      </body>
    </html>
  );
}
