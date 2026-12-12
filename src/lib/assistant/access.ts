import { isVoxAdmin } from "@/lib/admin";
import { workspaceHasBusinessAi } from "@/lib/entitlements";
import { workspaceHasLiveBot } from "@/lib/repository";
import type { AssistantContext, AssistantMode } from "./types";

/** Roles that may see the business's figures, as for the meeting room. */
const CLIENT_ROLES = new Set(["Owner", "Admin", "Bookkeeper"]);

type Session = { workspaceId: string; userId: string; email: string; name?: string; role?: string; actingAsWorkspace?: boolean };

/**
 * Which orb, if any, this person gets:
 * - the Auvryx admin gets the platform operations AI;
 * - a client gets their Business AI when their plan includes it (Growth and
 *   above, paid) AND one of their bots is live and paid for.
 */
export async function assistantModeFor(session: Session): Promise<AssistantMode | null> {
  if (isVoxAdmin(session.email) && !session.actingAsWorkspace) return "admin";
  if (!CLIENT_ROLES.has(session.role ?? "")) return null;
  // No email passed: the admin bypass must not apply to clients.
  if (!(await workspaceHasBusinessAi(session.workspaceId))) return null;
  if (!(await workspaceHasLiveBot(session.workspaceId))) return null;
  return "client";
}

export async function assistantContextFor(session: Session): Promise<AssistantContext | null> {
  const mode = await assistantModeFor(session);
  if (!mode) return null;
  return {
    mode,
    workspaceId: session.workspaceId,
    userId: session.userId,
    email: session.email,
    name: session.name ?? "",
    role: session.role ?? "",
    supporting: Boolean(session.actingAsWorkspace),
  };
}

/**
 * For a bot's orientation interview: any plan, but only the business's
 * owners and admins (the bot is theirs to brief).
 */
export function baseContextFor(session: Session): AssistantContext {
  return {
    mode: isVoxAdmin(session.email) && !session.actingAsWorkspace ? "admin" : "client",
    workspaceId: session.workspaceId,
    userId: session.userId,
    email: session.email,
    name: session.name ?? "",
    role: session.role ?? "",
    supporting: Boolean(session.actingAsWorkspace),
  };
}
