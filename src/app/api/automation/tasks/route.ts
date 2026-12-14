import { createHmac, timingSafeEqual } from "node:crypto";
import { dailyBriefings, processDue } from "@/lib/assistant/delegation";

export const maxDuration = 300;
export async function GET(req: Request) {
  const token = process.env.VOX_BOT_SERVICE_TOKEN?.trim();
  const keys = [
    process.env.CRON_SECRET?.trim(),
    token && createHmac("sha256", token).update("vox:task-clock:v1").digest("hex"),
  ];
  const auth = Buffer.from(req.headers.get("authorization") ?? "");
  const allowed = keys.some((key) => {
    if (!key) return false;
    const expected = Buffer.from(`Bearer ${key}`);
    return auth.length === expected.length && timingSafeEqual(auth, expected);
  });
  if (!allowed)
    return new Response(null, { status: 401 });
  await processDue();
  await dailyBriefings();
  return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
}
