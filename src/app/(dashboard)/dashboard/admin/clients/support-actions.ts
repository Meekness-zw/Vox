"use server";

import { redirect } from "next/navigation";
import { isDbEnabled } from "@/lib/db";
import { isVoxAdmin } from "@/lib/admin";
import { requireSession, setSessionCookie } from "@/lib/auth/session-cookies";
import { ADMIN_SUPPORT_MAX_AGE, signSession } from "@/lib/auth/session";
import { addAuditEvent, workspaceExists } from "@/lib/repository";

/** Enter a short-lived, audited workspace-scoped support session. */
export async function startClientSupportSession(formData: FormData) {
  const session = await requireSession();
  if (!isVoxAdmin(session.email) || session.actingAsWorkspace) {
    throw new Error("Return to the Auvryx admin dashboard before opening a client workspace.");
  }
  if (!isDbEnabled) throw new Error("Client workspace access requires the production database.");
  const workspaceId = String(formData.get("workspaceId") ?? "").trim();
  if (!workspaceId || !(await workspaceExists(workspaceId))) throw new Error("Client workspace not found.");
  if (workspaceId === session.workspaceId) throw new Error("Choose a client workspace, not the Auvryx admin workspace.");

  await addAuditEvent(workspaceId, session.email, "admin.support_access_started", {
    administratorUserId: session.userId,
    administratorWorkspaceId: session.workspaceId,
  });
  const token = await signSession({
    userId: session.userId,
    workspaceId,
    originalWorkspaceId: session.workspaceId,
    actingAsWorkspace: true,
    email: session.email,
    name: session.name,
    role: "Owner",
  }, ADMIN_SUPPORT_MAX_AGE);
  await setSessionCookie(token, ADMIN_SUPPORT_MAX_AGE);
  redirect("/dashboard");
}

/** Leave client support mode and restore the administrator's own workspace. */
export async function endClientSupportSession() {
  const session = await requireSession();
  if (!session.actingAsWorkspace || !session.originalWorkspaceId || !isVoxAdmin(session.email)) {
    throw new Error("There is no active client support session.");
  }

  await addAuditEvent(session.workspaceId, session.email, "admin.support_access_ended", {
    administratorUserId: session.userId,
    administratorWorkspaceId: session.originalWorkspaceId,
  }).catch((error) => console.error("Could not record support session end", error));
  const token = await signSession({
    userId: session.userId,
    workspaceId: session.originalWorkspaceId,
    email: session.email,
    name: session.name,
  });
  await setSessionCookie(token);
  redirect("/dashboard/admin/clients");
}
