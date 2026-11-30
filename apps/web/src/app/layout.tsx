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
    default: "SENT — Elysium Launchpad",
    template: "%s · SENT",
  },
  description:
    "Launch tokens in HYPE on Kinetiq Elysium with permanently locked liquidity, customizable swap tax, on-chain Stock Dividends (wNVDAx, wSPYx, EQTSLA), and the 50/30/20 $SENT burn flywheel.",
  applicationName: "SENT",
  openGraph: {
    title: "SENT — Elysium Launchpad",
    description:
      "Launch memes in HYPE. Reward holders in real Stocks on Kinetiq Elysium.",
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
