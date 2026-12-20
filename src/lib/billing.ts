import Stripe from "stripe";
import type postgres from "postgres";
import { plans } from "./pricing";

export function stripeClient(secret: string) {
  return new Stripe(secret, { timeout: 6500, maxNetworkRetries: 1 });
}

export function matchesMonthlyPrice(price: Stripe.Price, amount: number, live: boolean) {
  return (
    price.livemode === live &&
    price.currency === "usd" &&
    price.unit_amount === amount &&
    price.recurring?.interval === "month" &&
    price.recurring.interval_count === 1
  );
}

function subscriptionId(invoice: Stripe.Invoice) {
  const sub =
    invoice.parent?.subscription_details?.subscription ?? (invoice as { subscription?: string }).subscription;
  return typeof sub === "string" ? sub : sub?.id;
}

type Order = {
  id: string;
  workspace_id: string;
  price_id: string;
  plan: string;
  amount_cents: number;
  currency: string;
  live: boolean;
  customer_id: string | null;
  bot_request_id: string | null;
  granted_at: Date | null;
  session_id: string;
};

export function paidCheckout(order: Order, session: Stripe.Checkout.Session) {
  const line = session.line_items?.data[0];
  return (
    session.id === order.session_id &&
    session.livemode === order.live &&
    session.mode === "subscription" &&
    session.status === "complete" &&
    session.payment_status === "paid" &&
    session.metadata?.order_id === order.id &&
    session.metadata.workspace_id === order.workspace_id &&
    session.client_reference_id === order.workspace_id &&
    session.metadata.plan_id === order.plan &&
    typeof session.subscription === "string" &&
    typeof session.customer === "string" &&
    (!order.customer_id || session.customer === order.customer_id) &&
    session.line_items?.data.length === 1 &&
    !session.line_items.has_more &&
    line?.quantity === 1 &&
    line.price?.id === order.price_id &&
    matchesMonthlyPrice(line.price, order.amount_cents, order.live) &&
    session.currency === order.currency &&
    order.currency === "usd" &&
    session.amount_subtotal === order.amount_cents &&
    session.amount_total != null &&
    session.amount_total > 0 &&
    session.amount_total === order.amount_cents - (session.total_details?.amount_discount ?? 0)
  );
}

type CheckoutInput = {
  workspaceId: string;
  userId: string;
  email: string;
  plan: string;
  priceId: string;
  amount: number;
  live: boolean;
  billingUrl: string;
  botRequestId?: string;
};

// Lock the workspace until the Checkout URL is recorded. A second click can
// resume the same session, but cannot create a second payable subscription.
export async function startCheckout(db: postgres.Sql, stripe: Stripe, input: CheckoutInput) {
  const { workspaceId, userId, email, plan, priceId, amount, live, billingUrl, botRequestId } = input;
  return db.begin(async (tx) => {
    const [ws] = await tx`select w.stripe_customer_id, w.stripe_subscription_id, w.subscription_status
      from workspaces w join users u on u.workspace_id=w.id
      where w.id=${workspaceId} and u.id=${userId} and u.status='active'
        and u.role='Owner' for update of w for share of u`;
    if (!ws) return { status: 403, message: "Owner access required." };
    if (botRequestId) {
      const [request] = await tx`select id from bot_requests where workspace_id=${workspaceId}
        and id=${botRequestId} and status='payment_required' for share`;
      if (!request) return { status: 404, message: "No pending bot request." };
    }
    if (ws.stripe_subscription_id) {
      const sub = await stripe.subscriptions.retrieve(ws.stripe_subscription_id);
      if (!ws.stripe_customer_id || sub.customer !== ws.stripe_customer_id || sub.livemode !== live)
        throw Error("Subscription mismatch");
      if (sub.status !== "canceled" && sub.status !== "incomplete_expired") {
        const portal = await stripe.billingPortal.sessions.create({
          customer: ws.stripe_customer_id,
          return_url: billingUrl,
        });
        return { status: 200, url: portal.url };
      }
    }
    const price = await stripe.prices.retrieve(priceId);
    if (price.id !== priceId || !price.active || !matchesMonthlyPrice(price, amount, live))
      throw Error("Price mismatch");
    const [prior] = await tx`select * from billing_orders where workspace_id=${workspaceId}
      and live=${live} order by created_at desc limit 1`;
    if (prior?.session_id && !prior.granted_at) {
      const last = await stripe.checkout.sessions.retrieve(prior.session_id);
      if (last.status === "complete")
        return {
          status: 409,
          message: "Checkout is pending confirmation. Refresh Billing to check its status.",
        };
      if (last.status === "open") {
        if (
          prior.price_id === priceId &&
          prior.actor_id === userId &&
          prior.bot_request_id === (botRequestId ?? null) &&
          last.url
        )
          return { status: 200, url: last.url };
        await stripe.checkout.sessions.expire(prior.session_id);
      }
    }
    const order = crypto.randomUUID();
    await tx`insert into billing_orders
      (id, workspace_id, actor_id, plan, price_id, amount_cents, live, customer_id, bot_request_id)
      values (${order},${workspaceId},${userId},${plan},${price.id},${amount},${live},${ws.stripe_customer_id},${botRequestId ?? null})`;
    const metadata = { order_id: order, workspace_id: workspaceId, plan_id: plan };
    const checkout = await stripe.checkout.sessions.create(
      {
        mode: "subscription",
        line_items: [{ price: priceId, quantity: 1 }],
        success_url: `${billingUrl}?status=success`,
        cancel_url: `${billingUrl}?status=cancelled`,
        allow_promotion_codes: true,
        client_reference_id: workspaceId,
        metadata,
        subscription_data: { metadata },
        ...(ws.stripe_customer_id ? { customer: ws.stripe_customer_id } : { customer_email: email }),
      },
      { idempotencyKey: order },
    );
    if (!checkout.url || checkout.livemode !== live) throw Error("Missing checkout");
    await tx`update billing_orders set session_id=${checkout.id} where id=${order} and workspace_id=${workspaceId}`;
    return { status: 200, url: checkout.url };
  });
}

// Only Stripe webhooks may grant a paid period. A browser return is read-only.
// Serialize reconciliation per workspace, including the provider read, so an old
// event cannot overwrite a more recent cancellation with a stale snapshot.
export async function reconcileBilling(db: postgres.Sql, stripe: Stripe, event: Stripe.Event) {
  const checkout =
    event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded";
  let sessionId: string | undefined;
  let subId: string | undefined;
  if (checkout) sessionId = event.data.object.id;
  else if (event.type === "invoice.paid" || event.type === "invoice.payment_failed")
    subId = subscriptionId(event.data.object);
  else if (event.type === "customer.subscription.deleted" || event.type === "customer.subscription.updated")
    subId = event.data.object.id;
  if (!sessionId && !subId) return;

  await db.begin(async (tx) => {
    const key = `stripe:${event.id}`;
    const [claimed] = await tx`insert into webhook_events (id,provider) values (${key},'stripe')
      on conflict (id) do nothing returning id`;
    if (!claimed) return;
    async function apply() {
      const [order] = sessionId
        ? await tx<Order[]>`select * from billing_orders where session_id=${sessionId} for update`
        : [];
      if (sessionId && (!order || order.granted_at)) return;
      const workspaces = order
        ? await tx`select id,stripe_customer_id,stripe_subscription_id,subscription_status from workspaces where id=${order.workspace_id} for update`
        : await tx`select id,stripe_customer_id,stripe_subscription_id,subscription_status from workspaces where stripe_subscription_id=${subId!} for update`;
      if (workspaces.length > 1) throw Error("Ambiguous subscription");
      const [ws] = workspaces;
      if (!ws) return;
      let session: Stripe.Checkout.Session | undefined;
      if (order) {
        session = await stripe.checkout.sessions.retrieve(order.session_id, { expand: ["line_items"] });
        if (session.payment_status === "unpaid" && event.type === "checkout.session.completed") return;
        if (order.live !== event.livemode || !paidCheckout(order, session)) throw Error("Checkout mismatch");
        if (
          ws.stripe_subscription_id &&
          ws.stripe_subscription_id !== session.subscription &&
          ws.subscription_status !== "cancelled"
        )
          throw Error("Conflicting subscription");
        subId = session.subscription as string;
      }
      const sub = await stripe.subscriptions.retrieve(subId!, { expand: ["latest_invoice"] });
      if (
        sub.id !== subId ||
        sub.livemode !== event.livemode ||
        typeof sub.customer !== "string" ||
        (session && sub.customer !== session.customer) ||
        ((!order || ws.stripe_customer_id) && ws.stripe_customer_id !== sub.customer)
      )
        throw Error("Subscription mismatch");
      if (sub.status !== "active" || sub.pause_collection) {
        if (order) throw Error("Subscription pending");
        const state = sub.status === "past_due" ? "past_due" : "cancelled";
        await tx`update workspaces set subscription_status=${state}
          where id=${ws.id} and stripe_subscription_id=${sub.id}`;
        return;
      }
      const item = sub.items.data[0];
      const plan = plans.find(
        (p) => p.price && process.env[`STRIPE_PRICE_${p.id.toUpperCase()}`] === item?.price.id,
      );
      const invoice = sub.latest_invoice;
      if (
        !plan?.price ||
        sub.items.has_more ||
        sub.items.data.length !== 1 ||
        item.quantity !== 1 ||
        !matchesMonthlyPrice(item.price, plan.price * 100, event.livemode) ||
        (order &&
          (order.plan !== plan.id ||
            order.price_id !== item.price.id ||
            sub.metadata.order_id !== order.id ||
            sub.metadata.workspace_id !== ws.id)) ||
        !invoice ||
        typeof invoice === "string" ||
        invoice.status !== "paid" ||
        invoice.customer !== sub.customer ||
        invoice.livemode !== sub.livemode ||
        invoice.currency !== "usd" ||
        subscriptionId(invoice) !== sub.id ||
        invoice.amount_paid <= 0 ||
        invoice.amount_paid !== invoice.total ||
        invoice.amount_remaining !== 0 ||
        invoice.subtotal !== plan.price * 100 ||
        invoice.lines.data.length !== 1 ||
        invoice.lines.has_more ||
        invoice.lines.data[0].pricing?.price_details?.price !== item.price.id ||
        invoice.lines.data[0].period.end !== item.current_period_end ||
        (session && (invoice.id !== session.invoice || invoice.amount_paid !== session.amount_total)) ||
        !(item.current_period_end > Date.now() / 1000)
      )
        throw Error("Paid period mismatch");
      const end = new Date(item.current_period_end * 1000).toISOString();
      const [grant] = await tx`insert into billing_grants
        (subscription_id, period_end, workspace_id, invoice_id, event_id, price_id, amount_cents)
        values (${sub.id},${end},${ws.id},${invoice.id},${event.id},${item.price.id},${invoice.amount_paid})
        on conflict (subscription_id,period_end) do nothing returning invoice_id`;
      if (!grant) return;
      await tx`update workspaces set plan=${plan.id}, subscription_status='active', subscription_due_at=${end},
        stripe_customer_id=${sub.customer}, stripe_subscription_id=${sub.id} where id=${ws.id}`;
      if (order) {
        await tx`update billing_orders set granted_at=now(), customer_id=${sub.customer}
          where workspace_id=${ws.id} and id=${order.id}`;
        if (order.bot_request_id)
          await tx`update bot_requests set status='submitted', updated_at=now(),
          admin_notes='Payment confirmed. Ready for review.' where workspace_id=${ws.id}
          and id=${order.bot_request_id} and status='payment_required'`;
      }
    }
    await apply();
    await tx`update webhook_events set completed_at=now() where id=${key}`;
  });
}
