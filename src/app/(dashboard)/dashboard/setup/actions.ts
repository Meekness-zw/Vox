"use server";

import { revalidatePath } from "next/cache";
import { isVoxAdmin } from "@/lib/admin";
import { requireSession } from "@/lib/auth/session-cookies";
import { getAdminBotRequest } from "@/lib/repository";
import { goLiveFor, inviteClientOwnerFor } from "@/lib/launch";

/** Only the Auvryx admin, working inside this client's workspace. */
async function supportRequest(formData: FormData) {
  const session = await requireSession();
  if (!session.actingAsWorkspace || !isVoxAdmin(session.email)) throw new Error("Open this client from the admin dashboard first.");
  const request = await getAdminBotRequest(String(formData.get("requestId") ?? ""));
  if (!request || request.workspaceId !== session.workspaceId) throw new Error("Bot request not found for this client.");
  return { session, request };
}

export async function goLiveAction(formData: FormData) {
  const { session, request } = await supportRequest(formData);
  await goLiveFor(session, request, formData.get("invite") === "on");
  revalidatePath("/dashboard/setup");
}

export async function inviteOwnerAction(formData: FormData) {
  const { session, request } = await supportRequest(formData);
  const email = String(formData.get("email") ?? request.contactEmail ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("That email doesn't look right.");
  await inviteClientOwnerFor(session, request, email, request.contactName ?? "");
  revalidatePath("/dashboard/setup");
}
