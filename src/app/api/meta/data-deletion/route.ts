import { NextResponse } from "next/server";
import { parseSignedRequest } from "@/lib/meta-messaging";
import { recordMetaDataDeletion, removeMetaUserConnections } from "@/lib/meta-data-deletion";

/**
 * Meta's "Data deletion request URL". Deletion happens immediately; Meta
 * shows the person the returned link and confirmation code.
 */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const request = parseSignedRequest(String(form?.get("signed_request") ?? ""));
  if (!request?.user_id) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const removed = await removeMetaUserConnections(String(request.user_id));
  const code = await recordMetaDataDeletion(String(request.user_id), removed);
  const base = process.env.NEXT_PUBLIC_APP_URL?.trim() || new URL(req.url).origin;
  return NextResponse.json({
    url: new URL(`/data-deletion?code=${code}`, base).toString(),
    confirmation_code: code,
  });
}
