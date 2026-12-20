import { sql } from "@/lib/db";
import { reconcileBilling, stripeClient } from "@/lib/billing";
import { limitedBody } from "@/lib/api-security";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const secret = process.env.STRIPE_SECRET_KEY;
  const signing = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !signing || !sql) return new Response(null, { status: 503 });
  const raw = await limitedBody(req, 512_000);
  if (!raw) return new Response(null, { status: 413 });
  const stripe = stripeClient(secret);
  let event;
  try {
    event = stripe.webhooks.constructEvent(raw, req.headers.get("stripe-signature") ?? "", signing);
    if (
      event.account ||
      !event.id?.startsWith("evt_") ||
      !event.data?.object ||
      event.livemode !== secret.startsWith("sk_live_")
    )
      throw Error();
  } catch {
    return new Response(null, { status: 400 });
  }
  try {
    await reconcileBilling(sql, stripe, event);
    return Response.json({ received: true });
  } catch {
    console.error("Stripe reconciliation deferred", event.id);
    return new Response(null, { status: 503 });
  }
}
