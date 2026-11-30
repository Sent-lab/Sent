"use client";

import type { JSX } from "react";

/**
 * Living obsidian aurora backdrop: slow drifting Volt Lime & Emerald ambient orbs
 * plus a subtle architectural grid mask so the canvas always feels rich and alive.
 */
export function AmbientBackdrop(): JSX.Element {
  return (
    <div className="ambient-backdrop" aria-hidden="true">
      <div className="ambient-grid" />
      <div className="ambient-orb ambient-orb-1" />
      <div className="ambient-orb ambient-orb-2" />
      <div className="ambient-orb ambient-orb-3" />
    </div>
  );
}
