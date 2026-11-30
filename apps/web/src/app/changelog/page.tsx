import type { Metadata } from "next";
import type { JSX } from "react";
import { ChangelogView } from "../../components/ChangelogView.tsx";

export const metadata: Metadata = {
  title: "Changelog & Roadmap",
  description:
    "What shipped on SENT (Elysium 99901) and what we build next — autonomous vault keepers, 2-hop multi-quote buybacks, live alerts, and pro terminal tools.",
};

export default function ChangelogPage(): JSX.Element {
  return <ChangelogView />;
}
