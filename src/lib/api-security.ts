import { createHash } from "node:crypto";
import { consumeWidgetRateLimit } from "@/lib/repository";

export function requestIdentity(req: Request) {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const raw = forwarded || req.headers.get("x-real-ip") || req.headers.get("user-agent") || "anonymous";
  return createHash("sha256").update(raw).digest("hex").slice(0, 24);
}

export async function allowRequest(req: Request, scope: string, limit: number, identity?: string) {
  return consumeWidgetRateLimit(`api:${scope}`, identity ?? requestIdentity(req), limit);
}

/** Enforce the actual byte budget even on requests without Content-Length. */
export async function limitedBody(req: Request, maximumBytes: number) {
  if (bodyTooLarge(req, maximumBytes)) return null;
  if (!req.body) return Buffer.alloc(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, length);
      length += value.byteLength;
      if (length > maximumBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

export function bodyTooLarge(req: Request, maximumBytes: number) {
  const length = Number(req.headers.get("content-length") ?? 0);
  return Number.isFinite(length) && length > maximumBytes;
}
