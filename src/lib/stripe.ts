export type StripeInvoiceSummary = {
  id: string;
  date: string;
  amountCents: number;
  currency: string;
  status: string;
  pdfUrl?: string;
  hostedUrl?: string;
};

export async function listStripeInvoices(customerId?: string): Promise<StripeInvoiceSummary[]> {
  const secret = process.env.STRIPE_SECRET_KEY;
  if (!secret || !customerId?.startsWith("cus_")) return [];
  const params = new URLSearchParams({ customer: customerId, limit: "12" });
  const response = await fetch(`https://api.stripe.com/v1/invoices?${params}`, {
    headers: { Authorization: `Bearer ${secret}` },
    cache: "no-store", signal: AbortSignal.timeout(6500),
  });
  if (!response.ok) return [];
  const result = await response.json() as { data?: Array<Record<string, unknown>> };
  return (result.data ?? []).map((invoice) => ({
    id: String(invoice.number || invoice.id),
    date: new Date(Number(invoice.created ?? 0) * 1000).toISOString(),
    amountCents: Number(invoice.amount_paid ?? invoice.amount_due ?? 0),
    currency: String(invoice.currency ?? "usd").toUpperCase(),
    status: String(invoice.status ?? "unknown"),
    pdfUrl: typeof invoice.invoice_pdf === "string" ? invoice.invoice_pdf : undefined,
    hostedUrl: typeof invoice.hosted_invoice_url === "string" ? invoice.hosted_invoice_url : undefined,
  }));
}
