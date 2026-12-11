import { META_MESSAGING_SCOPES, subscribePageToMessages } from "@/lib/meta-messaging";
import { NextResponse } from "next/server";
import { requireWorkspaceManager } from "@/lib/auth/session-cookies";
import { metaConfig, verifySocialOAuthState } from "@/lib/social-oauth";
import { upsertSocialConnection } from "@/lib/social-automation";

type MetaPage = {
  id: string; name: string; access_token: string;
  instagram_business_account?: { id: string; username?: string; name?: string };
};

export async function GET(req: Request) {
  const destination = (message?: string) => new URL(
    message ? `/dashboard/strategy?error=${encodeURIComponent(message)}` : "/dashboard/strategy?connected=meta",
    process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin
  );
  try {
    const session = await requireWorkspaceManager();
    const url = new URL(req.url);
    if (url.searchParams.get("error")) throw new Error(url.searchParams.get("error_description") || "Meta authorization was cancelled.");
    const state = verifySocialOAuthState(url.searchParams.get("state") ?? "");
    if (!state || state.workspaceId !== session.workspaceId || state.userId !== session.userId) {
      throw new Error("The Meta connection request expired. Please try again.");
    }
    const code = url.searchParams.get("code");
    if (!code) throw new Error("Meta did not return an authorization code.");
    const config = metaConfig();
    const shortUrl = new URL(`https://graph.facebook.com/${config.version}/oauth/access_token`);
    shortUrl.searchParams.set("client_id", config.appId);
    shortUrl.searchParams.set("client_secret", config.appSecret);
    shortUrl.searchParams.set("redirect_uri", config.redirectUri);
    shortUrl.searchParams.set("code", code);
    const shortResponse = await fetch(shortUrl, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
    const short = await shortResponse.json() as { access_token?: string; error?: { message?: string } };
    if (!shortResponse.ok || !short.access_token) throw new Error(short.error?.message || "Meta token exchange failed.");

    const longUrl = new URL(`https://graph.facebook.com/${config.version}/oauth/access_token`);
    longUrl.searchParams.set("grant_type", "fb_exchange_token");
    longUrl.searchParams.set("client_id", config.appId);
    longUrl.searchParams.set("client_secret", config.appSecret);
    longUrl.searchParams.set("fb_exchange_token", short.access_token);
    const longResponse = await fetch(longUrl, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
    const long = await longResponse.json() as { access_token?: string; expires_in?: number; error?: { message?: string } };
    if (!longResponse.ok || !long.access_token) throw new Error(long.error?.message || "Meta long-lived token exchange failed.");
    const expiresAt = long.expires_in ? new Date(Date.now() + long.expires_in * 1000).toISOString() : undefined;

    // Meta's id for the person who connected (app-scoped). Kept so their
    // connections can be found if they remove Auvryx or ask for deletion.
    const meUrl = new URL(`https://graph.facebook.com/${config.version}/me`);
    meUrl.searchParams.set("fields", "id");
    meUrl.searchParams.set("access_token", long.access_token);
    const me = await fetch(meUrl, { cache: "no-store", signal: AbortSignal.timeout(30_000) })
      .then((response) => response.json() as Promise<{ id?: string }>)
      .catch(() => ({} as { id?: string }));
    const metaUserId = me.id ? String(me.id) : undefined;

    const pagesUrl = new URL(`https://graph.facebook.com/${config.version}/me/accounts`);
    pagesUrl.searchParams.set("access_token", long.access_token);
    pagesUrl.searchParams.set("fields", "id,name,access_token,instagram_business_account{id,username,name}");
    pagesUrl.searchParams.set("limit", "100");
    const pagesResponse = await fetch(pagesUrl, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
    const pagesBody = await pagesResponse.json() as { data?: MetaPage[]; error?: { message?: string } };
    if (!pagesResponse.ok) throw new Error(pagesBody.error?.message || "Meta Pages could not be loaded.");
    const pages = Array.isArray(pagesBody.data) ? pagesBody.data : [];
    if (!pages.length) throw new Error("No Facebook Page was available on this Meta account.");
    const scopes = ["pages_show_list", "pages_read_engagement", "pages_manage_posts", "instagram_basic", "instagram_content_publish", ...META_MESSAGING_SCOPES];
    const unsubscribed: string[] = [];
    for (const page of pages) {
      // Deliver this Page's Messenger chats and linked Instagram DMs to our
      // webhook. Best effort: posting still works if messaging is not yet
      // approved for the Meta app, and reconnecting retries it.
      let messagingSubscribed = false;
      try {
        await subscribePageToMessages(page.id, page.access_token);
        messagingSubscribed = true;
      } catch {
        unsubscribed.push(page.name);
      }
      await upsertSocialConnection({
        workspaceId: session.workspaceId, userId: session.userId, provider: "facebook",
        accountType: "page", providerAccountId: page.id, accountName: page.name,
        accessToken: page.access_token, scopes, tokenExpiresAt: expiresAt,
        metadata: { messagingSubscribed, metaUserId },
      });
      if (page.instagram_business_account?.id) {
        await upsertSocialConnection({
          workspaceId: session.workspaceId, userId: session.userId, provider: "instagram",
          accountType: "business", providerAccountId: page.instagram_business_account.id,
          accountName: page.instagram_business_account.username || page.instagram_business_account.name || `${page.name} Instagram`,
          accessToken: page.access_token, scopes, tokenExpiresAt: expiresAt,
          metadata: { facebookPageId: page.id, messagingSubscribed, metaUserId },
        });
      }
    }
    if (unsubscribed.length) {
      return NextResponse.redirect(destination(
        `Connected for posting. Message replies are not available yet for ${unsubscribed.join(", ")}. Try reconnecting later, or contact Auvryx support.`
      ));
    }
    return NextResponse.redirect(destination());
  } catch (error) {
    return NextResponse.redirect(destination(error instanceof Error ? error.message : "Meta connection failed."));
  }
}
