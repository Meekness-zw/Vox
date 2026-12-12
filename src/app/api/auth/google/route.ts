import { createHmac, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { isDbEnabled } from "@/lib/repository";

export const runtime = "nodejs";

function redirectUri(origin: string) {
  return process.env.GOOGLE_AUTH_REDIRECT_URI ??
    `${process.env.NEXT_PUBLIC_APP_URL ?? origin}/api/auth/google/callback`;
}

function stateSecret() {
  return process.env.SESSION_SECRET?.trim() || "dev-only-insecure-secret-change-me";
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const intent = url.searchParams.get("intent") === "signup" ? "signup" : "login";
  const page = intent === "signup" ? "/signup" : "/login";
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

  if (!clientId || !clientSecret || !isDbEnabled) {
    return NextResponse.redirect(new URL(`${page}?google=unavailable`, url.origin));
  }

  const timestamp = Date.now().toString();
  const nonce = randomBytes(24).toString("base64url");
  const body = `${intent}.${timestamp}.${nonce}`;
  const signature = createHmac("sha256", stateSecret()).update(body).digest("base64url");
  const state = `${body}.${signature}`;
  const googleUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  googleUrl.searchParams.set("client_id", clientId);
  googleUrl.searchParams.set("redirect_uri", redirectUri(url.origin));
  googleUrl.searchParams.set("response_type", "code");
  googleUrl.searchParams.set("scope", "openid email profile");
  googleUrl.searchParams.set("state", state);
  googleUrl.searchParams.set("prompt", "select_account");

  const response = NextResponse.redirect(googleUrl);
  // Where to land afterwards (e.g. the AI drop's sign-in pop-up): a path on this site only.
  const from = url.searchParams.get("from") ?? "";
  if (/^\/(?!\/)[^\s\\]*$/.test(from)) {
    response.cookies.set("google_oauth_from", from.slice(0, 500), {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/auth/google",
      maxAge: 600,
    });
  }
  response.cookies.set("google_oauth_state", state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/auth/google",
    maxAge: 600,
  });
  return response;
}
