import { z } from "zod";
import { plans } from "@/lib/pricing";
import { getSession } from "@/lib/auth/session-cookies";
import { sql } from "@/lib/db";
import { allowRequest, limitedBody } from "@/lib/api-security";
import { startCheckout, stripeClient } from "@/lib/billing";

const input = z.strictObject({
  planId: z.enum(["starter", "growth", "pro"]),
  botRequestId: z.string().min(1).max(150).optional(),
});

export async function POST(req: Request) {
  const session = await getSession();
  if (!session || session.actingAsWorkspace || session.role !== "Owner") {
    return Response.json({ message: "Only the business owner can start checkout." }, { status: 403 });
  }
  const origin = new URL(process.env.NEXT_PUBLIC_APP_URL || req.url).origin;
  if (req.headers.get("origin") !== origin || !req.headers.get("content-type")?.startsWith("application/json"))
    return new Response(null, { status: 403 });
  const raw = await limitedBody(req, 16000);
  if (!raw) return new Response(null, { status: 413 });
  let data: unknown;
  try {
    data = JSON.parse(raw.toString("utf8"));
  } catch {
    return new Response(null, { status: 400 });
  }
  const parsed = input.safeParse(data);
  if (!parsed.success) return new Response(null, { status: 400 });
  const { planId, botRequestId } = parsed.data;
  const plan = plans.find((p) => p.id === planId);
  const secret = process.env.STRIPE_SECRET_KEY;
  const priceId = process.env[`STRIPE_PRICE_${planId.toUpperCase()}`];
  if (
    !sql ||
    !secret ||
    !priceId ||
    !plan?.price ||
    !process.env.STRIPE_WEBHOOK_SECRET ||
    (process.env.NODE_ENV === "production" && !process.env.NEXT_PUBLIC_APP_URL)
  ) {
    return Response.json({ message: "Billing is not configured." }, { status: 503 });
  }
  const { workspaceId, userId } = session;
  if (!(await allowRequest(req, "checkout", 6, workspaceId))) {
    return Response.json({ message: "Please wait a minute before trying again." }, { status: 429 });
  }
  const stripe = stripeClient(secret);
  const amount = plan.price * 100;
  const live = secret.startsWith("sk_live_");
  try {
    const { status, ...result } = await startCheckout(sql, stripe, {
      workspaceId,
      userId,
      email: session.email,
      amount,
      live,
      plan: planId,
      priceId,
      botRequestId,
      billingUrl: `${origin}/dashboard/billing`,
    });
    return Response.json(result, { status, headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return Response.json({ message: "Unable to start billing. Please try again later." }, { status: 502 });
  }
}
