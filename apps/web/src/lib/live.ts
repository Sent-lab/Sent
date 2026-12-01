"use client";

/**
 * SENT v2 — realtime WebSocket client for Elysium (99901).
 */

import { useEffect, useRef, useState } from "react";
import type { Channel, ClientMessage, FreshnessEnvelope, ServerMessage } from "@sent/realtime";

export function resolveRealtimeUrl(): string {
  if (process.env.NEXT_PUBLIC_REALTIME_URL) return process.env.NEXT_PUBLIC_REALTIME_URL;
  if (typeof window !== "undefined" && window.location.hostname !== "localhost" && window.location.hostname !== "127.0.0.1") {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${window.location.host}/ws`;
  }
  return "ws://localhost:8081";
}

export type ConnectionState = "connecting" | "open" | "closed" | "degraded";

export interface LiveState {
  readonly connection: ConnectionState;
  readonly freshness: FreshnessEnvelope | null;
  readonly messages: readonly ServerMessage[];
}

const BACKOFF = [500, 1_000, 2_000, 5_000, 10_000] as const;
const DEGRADED_CODES = new Set(["REPLAY_WINDOW_EXCEEDED", "REPLAY_TOO_LARGE", "MESSAGES_DROPPED", "REPLAY_UNAVAILABLE"]);

export function useLive(channels: readonly Channel[]): LiveState {
  const [connection, setConnection] = useState<ConnectionState>("connecting");
  const [freshness, setFreshness] = useState<FreshnessEnvelope | null>(null);
  const [messages, setMessages] = useState<readonly ServerMessage[]>([]);

  const lastBlock = useRef<string | null>(null);
  const attempt = useRef(0);
  const key = JSON.stringify(channels);

  useEffect(() => {
    lastBlock.current = null;
    attempt.current = 0;
    setMessages([]);

    let socket: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;

    const scheduleReconnect = (): void => {
      if (disposed) return;
      setConnection("closed");
      const wait = BACKOFF[Math.min(attempt.current, BACKOFF.length - 1)] ?? 5_000;
      attempt.current += 1;
      timer = setTimeout(connect, wait);
    };

    const connect = (): void => {
      if (disposed) return;
      setConnection((c) => (c === "degraded" ? "degraded" : "connecting"));
      try {
        socket = new WebSocket(resolveRealtimeUrl());
      } catch {
        scheduleReconnect();
        return;
      }

      socket.onopen = () => {
        if (disposed) return;
        attempt.current = 0;
        setConnection("open");
        const subscribeMsg: ClientMessage = {
          type: "subscribe",
          channels: JSON.parse(key) as Channel[],
          ...(lastBlock.current !== null ? { sinceBlock: lastBlock.current } : {}),
        };
        socket?.send(JSON.stringify(subscribeMsg));
      };

      socket.onmessage = (event) => {
        if (disposed) return;
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(event.data)) as ServerMessage;
        } catch {
          return;
        }
        if ("freshness" in msg && msg.freshness) setFreshness(msg.freshness);
        if ("blockNumber" in msg && typeof msg.blockNumber === "string") lastBlock.current = msg.blockNumber;
        if (msg.type === "error" && DEGRADED_CODES.has(msg.code)) {
          lastBlock.current = null;
          setConnection("degraded");
          return;
        }
        if (msg.type === "hello" || msg.type === "freshness") return;
        setMessages((prev) => [msg, ...prev].slice(0, 100));
      };

      socket.onerror = () => {
        // onclose handles reconnect backoff
      };

      socket.onclose = () => {
        scheduleReconnect();
      };
    };

    connect();
    return () => {
      disposed = true;
      if (timer !== undefined) clearTimeout(timer);
      socket?.close();
    };
  }, [key]);

  return { connection, freshness, messages };
}
