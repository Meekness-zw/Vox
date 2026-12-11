"use server";

import { revalidatePath } from "next/cache";
import { requireWorkspaceManager } from "@/lib/auth/session-cookies";
import {
  approveAndSchedulePost, cancelSocialPost, createSocialPost,
  disconnectSocialConnection, saveAutomationSettings, setSocialAutoReply, zonedLocalDateTimeToIso,
} from "@/lib/social-automation";
import { requireBusinessAi } from "@/lib/entitlements";

export type GrowthActionState = { ok?: string; error?: string };
const path = "/dashboard/strategy";

function failure(error: unknown): GrowthActionState {
  return { error: error instanceof Error ? error.message : "The request could not be completed." };
}

export async function createPostAction(_: GrowthActionState, formData: FormData): Promise<GrowthActionState> {
  try {
    const session = await requireWorkspaceManager();
    await requireBusinessAi(session);
    await createSocialPost({
      workspaceId: session.workspaceId, userId: session.userId,
      title: String(formData.get("title") ?? ""), content: String(formData.get("content") ?? ""),
      mediaUrl: String(formData.get("mediaUrl") ?? ""),
      connectionIds: formData.getAll("connectionId").map(String),
      submitForApproval: formData.get("submitForApproval") === "true",
    });
    revalidatePath(path);
    return { ok: "Draft saved. Review and schedule it when ready." };
  } catch (error) { return failure(error); }
}

export async function schedulePostAction(_: GrowthActionState, formData: FormData): Promise<GrowthActionState> {
  try {
    const session = await requireWorkspaceManager();
    await requireBusinessAi(session);
    const timezone = String(formData.get("timezone") ?? "Africa/Harare");
    const scheduledAt = zonedLocalDateTimeToIso(String(formData.get("scheduledLocal") ?? ""), timezone);
    await approveAndSchedulePost({
      workspaceId: session.workspaceId, userId: session.userId,
      postId: String(formData.get("postId") ?? ""), scheduledAt,
    });
    revalidatePath(path);
    return { ok: "Post approved and scheduled." };
  } catch (error) { return failure(error); }
}

export async function settingsAction(_: GrowthActionState, formData: FormData): Promise<GrowthActionState> {
  try {
    const session = await requireWorkspaceManager();
    await requireBusinessAi(session);
    await saveAutomationSettings({
      workspaceId: session.workspaceId, userId: session.userId,
      enabled: formData.get("enabled") === "on",
      timezone: String(formData.get("timezone") ?? "Africa/Harare"),
      postingDays: formData.getAll("postingDay").map(Number),
      postingTime: String(formData.get("postingTime") ?? "10:00"),
    });
    revalidatePath(path);
    return { ok: "Publishing controls updated." };
  } catch (error) { return failure(error); }
}

export async function cancelPostAction(formData: FormData) {
  const session = await requireWorkspaceManager();
  await cancelSocialPost(session.workspaceId, String(formData.get("postId") ?? ""));
  revalidatePath(path);
}

export async function disconnectSocialAction(formData: FormData) {
  const session = await requireWorkspaceManager();
  await disconnectSocialConnection(session.workspaceId, String(formData.get("connectionId") ?? ""));
  revalidatePath(path);
}

export async function autoReplyAction(_: GrowthActionState, formData: FormData): Promise<GrowthActionState> {
  try {
    const session = await requireWorkspaceManager();
    await requireBusinessAi(session);
    const enabled = formData.get("enabled") === "on";
    await setSocialAutoReply(session.workspaceId, String(formData.get("connectionId") ?? ""), enabled);
    revalidatePath(path);
    return { ok: enabled ? "Your assistant now answers messages on this account." : "Message replies turned off for this account." };
  } catch (error) { return failure(error); }
}
