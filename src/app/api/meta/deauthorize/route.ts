import { parseSignedRequest } from "@/lib/meta-messaging";
import { removeMetaUserConnections } from "@/lib/meta-data-deletion";

/**
 * Meta calls this when someone removes Auvryx from their Facebook settings
 * ("Deauthorize callback URL" in the Meta app dashboard).
 */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const request = parseSignedRequest(String(form?.get("signed_request") ?? ""));
  if (!request?.user_id) return new Response("Invalid request", { status: 400 });
  await removeMetaUserConnections(String(request.user_id));
  return new Response("OK");
}
