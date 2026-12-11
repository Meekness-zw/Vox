"use server";

import { revalidatePath } from "next/cache";
import { requireWorkspaceManager } from "@/lib/auth/session-cookies";
import { addAuditEvent } from "@/lib/repository";
import { assistantModeFor } from "@/lib/assistant/access";
import {
  createIdentitySecret,
  getEmbedForWorkspace,
  normalizeDomains,
  removeIdentitySecret,
  rotateEmbedKey,
  saveEmbed,
} from "@/lib/assistant/embed";

export type DropActionState = { error?: string; saved?: boolean; secret?: string };

async function manager() {
  const session = await requireWorkspaceManager();
  if (!(await assistantModeFor({ ...session, role: "Owner" }))) {
    throw new Error("Your AI is included from the Growth plan once your bot is live.");
  }
  return session;
}

/** Switch the drop on or off for their own dashboard, and set where it may appear. */
export async function saveDashboardDrop(_prev: DropActionState, form: FormData): Promise<DropActionState> {
  try {
    const session = await manager();
    const enabled = form.get("enabled") === "on";
    const domains = normalizeDomains(String(form.get("domains") ?? ""));
    if (enabled && !domains.length) return { error: "Add at least one website address where your dashboard lives." };
    await saveEmbed(session.workspaceId, { enabled, domains });
    await addAuditEvent(session.workspaceId, session.email, enabled ? "drop.enabled" : "drop.disabled", { domains });
    revalidatePath("/dashboard/settings");
    return { saved: true };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "That didn't save." };
  }
}

/** A new install key: the old script stops working and everyone signs in again. */
export async function resetDashboardDropKey(): Promise<DropActionState> {
  try {
    const session = await manager();
    await rotateEmbedKey(session.workspaceId);
    await addAuditEvent(session.workspaceId, session.email, "drop.key_reset");
    revalidatePath("/dashboard/settings");
    return { saved: true };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "That didn't work." };
  }
}

/** Seamless sign-in: a secret their server uses to vouch for who is signed in. Shown once. */
export async function createDashboardDropSecret(): Promise<DropActionState> {
  try {
    const session = await manager();
    if (!(await getEmbedForWorkspace(session.workspaceId))) return { error: "Save the drop settings first." };
    const secret = await createIdentitySecret(session.workspaceId);
    await addAuditEvent(session.workspaceId, session.email, "drop.secret_created");
    revalidatePath("/dashboard/settings");
    return { secret };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "That didn't work." };
  }
}

export async function removeDashboardDropSecret(): Promise<DropActionState> {
  try {
    const session = await manager();
    await removeIdentitySecret(session.workspaceId);
    await addAuditEvent(session.workspaceId, session.email, "drop.secret_removed");
    revalidatePath("/dashboard/settings");
    return { saved: true };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "That didn't work." };
  }
}
