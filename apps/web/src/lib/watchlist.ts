"use client";

import { useSyncExternalStore } from "react";

const STORAGE_KEY = "sent:watchlist:v1";
const listeners = new Set<() => void>();
let cache: readonly string[] = [];
let loaded = false;

function loadFromStorage(): readonly string[] {
  if (typeof window === "undefined") return [];
  if (loaded) return cache;
  loaded = true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return cache;
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      cache = parsed
        .filter((x): x is string => typeof x === "string" && /^0x[0-9a-fA-F]{40}$/.test(x))
        .map((x) => x.toLowerCase());
    }
  } catch {
    cache = [];
  }
  return cache;
}

function emit(): void {
  for (const l of listeners) l();
}

function toggleAddress(address: string): void {
  const norm = address.toLowerCase();
  const current = loadFromStorage();
  const next = current.includes(norm) ? current.filter((a) => a !== norm) : [norm, ...current].slice(0, 100);
  cache = next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore private-mode storage quota errors
    }
  }
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  loadFromStorage();
  return () => listeners.delete(listener);
}

const SERVER_EMPTY: readonly string[] = [];

export function useWatchlist() {
  const favorites = useSyncExternalStore(subscribe, loadFromStorage, () => SERVER_EMPTY);
  return {
    favorites,
    count: favorites.length,
    has: (address: string) => favorites.includes(address.toLowerCase()),
    toggle: toggleAddress,
  };
}
