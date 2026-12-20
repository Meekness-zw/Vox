import { workspaceHasBusinessAi } from "@/lib/entitlements";
import { getSession } from "@/lib/auth/session-cookies";
import { renderBusinessDocumentPdf, resolveDocumentTemplate } from "@/lib/business-documents";
import { getBusinessDocumentById } from "@/lib/repository";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session || !["Owner", "Admin", "Bookkeeper"].includes(session.role ?? "") ||
      !(await workspaceHasBusinessAi(session.workspaceId, session.email))) {
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "private, no-store" } });
  }
  const { id } = await params;
  const item = await getBusinessDocumentById(id, session.workspaceId);
  if (!item) return new Response("Not found", { status: 404 });
  const template = await resolveDocumentTemplate(session.workspaceId);
  const bytes = await renderBusinessDocumentPdf(item, template);
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${item.number}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
