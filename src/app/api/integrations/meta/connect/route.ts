import { META_MESSAGING_SCOPES } from "@/lib/meta-messaging";
import { NextResponse } from "next/server";
import { requireWorkspaceManager } from "@/lib/auth/session-cookies";
import { createSocialOAuthState, metaConfig } from "@/lib/social-oauth";
import { requireBusinessAi } from "@/lib/entitlements";

export async function GET() {
  try {
    const session = await requireWorkspaceManager();
    await requireBusinessAi(session);
    const config = metaConfig();
    const url = new URL(`https://www.facebook.com/${config.version}/dialog/oauth`);
    url.searchParams.set("client_id", config.appId);
    url.searchParams.set("redirect_uri", config.redirectUri);
    url.searchParams.set("state", createSocialOAuthState(session.workspaceId, session.userId));
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", [
      "pages_show_list", "pages_read_engagement", "pages_manage_posts",
      "instagram_basic", "instagram_content_publish",
      // Social inboxes: read and answer Instagram DMs and Messenger chats.
      ...META_MESSAGING_SCOPES,
    ].join(","));
    return NextResponse.redirect(url);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Meta connection is unavailable.";
    return NextResponse.redirect(new URL(`/dashboard/strategy?error=${encodeURIComponent(message)}`,
      process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"));
  }
}
