import { assistantSession } from "@/lib/assistant/request-session";
import { assistantContextFor } from "@/lib/assistant/access";
import { EXPORT_KINDS, exportKindsFor, exportRows, isPlatformExport, toCsv, type ExportKind } from "@/lib/assistant/export";
import { addAuditEvent, workspaceExists } from "@/lib/repository";

export const runtime = "nodejs";

/** A spreadsheet of records, started by the dashboard AI. */
export async function GET(req: Request) {
  const session = await assistantSession(req);
  if (!session) return Response.json({ error: "Sign in first." }, { status: 401 });
  const ctx = await assistantContextFor(session).catch(() => null);
  if (!ctx) return Response.json({ error: "Not available." }, { status: 403 });

  const url = new URL(req.url);
  const kind = url.searchParams.get("kind") as ExportKind;
  if (!EXPORT_KINDS.includes(kind) || !exportKindsFor(ctx.mode).includes(kind)) {
    return Response.json({ error: "Unknown export." }, { status: 400 });
  }
  // Money records are for the people trusted with them.
  if (ctx.mode === "client" && ["invoices", "cashbook"].includes(kind) && !["Owner", "Admin", "Bookkeeper"].includes(ctx.role)) {
    return Response.json({ error: "Only the owner, an admin or the bookkeeper can export money records." }, { status: 403 });
  }
  // Clients only ever export their own records; the admin may name a client.
  let workspaceId = ctx.workspaceId;
  if (ctx.mode === "admin" && !isPlatformExport(kind)) {
    const requested = url.searchParams.get("workspaceId") ?? "";
    if (!requested || !(await workspaceExists(requested))) return Response.json({ error: "Unknown client." }, { status: 400 });
    workspaceId = requested;
  }
  const csv = toCsv(await exportRows(kind, workspaceId, ctx.userId));
  await addAuditEvent(workspaceId, ctx.email, "records.exported", { kind }).catch(() => undefined);
  const date = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${kind}-${date}.csv"`,
      "cache-control": "no-store",
    },
  });
}
