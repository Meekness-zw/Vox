import { getSession } from "@/lib/auth/session-cookies";
import { sessionFromDropToken } from "./embed";

/**
 * Who is talking to the AI: signed in to Auvryx itself (cookie), or using
 * the drop on their own dashboard (a drop token in the Authorization header).
 */
export async function assistantSession(req: Request) {
  const auth = req.headers.get("authorization") ?? "";
  if (auth.startsWith("Bearer ")) {
    const session = await sessionFromDropToken(auth.slice(7).trim());
    return session ? { ...session, embedded: true as const } : null;
  }
  const session = await getSession();
  return session ? { ...session, embedded: false as const } : null;
}
