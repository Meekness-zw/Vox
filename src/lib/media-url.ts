const MAX_URL_LENGTH = 2_000;

const PRIVATE_HOST = /^(?:localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|\[?::1\]?$)/i;

/**
 * Normalises a customer-supplied image URL for an agent avatar or a WhatsApp
 * business logo. Both end up in an `<img src>` and the WhatsApp one is also
 * handed to Meta, so only absolute https URLs on public hosts are accepted —
 * this rejects `javascript:`/`data:` payloads and internal addresses that
 * could be used to probe the network from the server.
 *
 * Returns the normalised URL, or null when the value is unusable. An empty
 * input returns null too, which callers treat as "no image set".
 */
export function safeImageUrl(value: string | null | undefined): string | null {
  const raw = String(value ?? "").trim();
  if (!raw || raw.length > MAX_URL_LENGTH) return null;

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  if (!parsed.hostname || PRIVATE_HOST.test(parsed.hostname)) return null;
  // A bare hostname with no dot is either an internal name or a typo.
  if (!parsed.hostname.includes(".")) return null;

  return parsed.toString();
}

/** True when the value is empty or a usable image URL — for form validation. */
export function isAcceptableImageUrl(value: string | null | undefined): boolean {
  const raw = String(value ?? "").trim();
  return raw.length === 0 || safeImageUrl(raw) !== null;
}
