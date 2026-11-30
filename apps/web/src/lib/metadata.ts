/**
 * Parses token metadataUri (JSON payload, data:application/json, or direct image URL)
 * so uploaded token images and optional socials render cleanly across all cards & terminal.
 */

export interface TokenMetadata {
  readonly image: string | null;
  readonly description: string | null;
  readonly twitter: string | null;
  readonly website: string | null;
  readonly telegram: string | null;
}

const EMPTY: TokenMetadata = {
  image: null,
  description: null,
  twitter: null,
  website: null,
  telegram: null,
};

function safeUrl(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://") || trimmed.startsWith("data:image/")) {
    return trimmed;
  }
  return null;
}

export function parseTokenMetadata(uri: string | null | undefined): TokenMetadata {
  if (!uri) return EMPTY;
  const trimmed = uri.trim();
  if (!trimmed) return EMPTY;

  if (trimmed.startsWith("data:image/") || /\.(png|jpg|jpeg|webp|gif|svg)(\?.*)?$/i.test(trimmed)) {
    return { ...EMPTY, image: safeUrl(trimmed) };
  }

  let jsonText: string | null = null;
  if (trimmed.startsWith("{")) {
    jsonText = trimmed;
  } else if (trimmed.startsWith("data:application/json;utf8,")) {
    try {
      jsonText = decodeURIComponent(trimmed.slice("data:application/json;utf8,".length));
    } catch {
      return EMPTY;
    }
  } else if (trimmed.startsWith("data:application/json;base64,")) {
    try {
      const b64 = trimmed.slice("data:application/json;base64,".length);
      jsonText = typeof atob === "function" ? atob(b64) : Buffer.from(b64, "base64").toString("utf8");
    } catch {
      return EMPTY;
    }
  }

  if (!jsonText) return EMPTY;
  try {
    const parsed = JSON.parse(jsonText) as Record<string, unknown>;
    return {
      image: safeUrl(parsed.image),
      description: typeof parsed.description === "string" && parsed.description.trim() ? parsed.description.trim() : null,
      twitter: safeUrl(parsed.twitter),
      website: safeUrl(parsed.website),
      telegram: safeUrl(parsed.telegram),
    };
  } catch {
    return EMPTY;
  }
}

/** Encodes compressed token photo + optional socials into a compact metadataUri string. */
export function encodeTokenMetadata(meta: {
  image?: string | null;
  description?: string;
  twitter?: string;
  website?: string;
  telegram?: string;
}): string {
  const payload: Record<string, string> = {};
  if (meta.image) payload.image = meta.image;
  if (meta.description?.trim()) payload.description = meta.description.trim().slice(0, 240);
  if (meta.twitter?.trim()) payload.twitter = meta.twitter.trim();
  if (meta.website?.trim()) payload.website = meta.website.trim();
  if (meta.telegram?.trim()) payload.telegram = meta.telegram.trim();
  if (Object.keys(payload).length === 0) return "";
  return JSON.stringify(payload);
}
