import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { google } from "googleapis";
import { NextResponse } from "next/server";
import { acceptInvitationByEmail, createWorkspaceWithOwner, findUserByEmail, isDbEnabled } from "@/lib/repository";
import { hashPassword } from "@/lib/auth/password";
import { SESSION_COOKIE, SESSION_MAX_AGE, signSession } from "@/lib/auth/session";

export const runtime = "nodejs";

function redirectUri(origin: string) {
  return process.env.GOOGLE_AUTH_REDIRECT_URI ??
    `${process.env.NEXT_PUBLIC_APP_URL ?? origin}/api/auth/google/callback`;
}

function stateSecret() {
  return process.env.SESSION_SECRET?.trim() || "dev-only-insecure-secret-change-me";
}

function equal(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function verifyState(state: string, cookieState: string | undefined) {
  if (!cookieState || !equal(state, cookieState)) return null;
  const [intent, timestamp, nonce, signature] = state.split(".");
  if (!intent || !timestamp || !nonce || !signature || !["login", "signup"].includes(intent)) return null;
  const body = `${intent}.${timestamp}.${nonce}`;
  const expected = createHmac("sha256", stateSecret()).update(body).digest("base64url");
  if (!equal(signature, expected) || Date.now() - Number(timestamp) > 10 * 60 * 1000 || Number(timestamp) > Date.now()) return null;
  return intent as "login" | "signup";
}

function errorRedirect(origin: string, page: string, message: string) {
  return new URL(`${page}?google=${message}`, origin);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const cookieState = request.headers.get("cookie")?.match(/(?:^|;\s*)google_oauth_state=([^;]+)/)?.[1];
  const stateCookie = cookieState ? decodeURIComponent(cookieState) : undefined;
  const state = url.searchParams.get("state") ?? "";
  const intent = verifyState(state, stateCookie);
  const requestedPage = intent === "signup" ? "/signup" : "/login";
  const rawFrom = request.headers.get("cookie")?.match(/(?:^|;\s*)google_oauth_from=([^;]+)/)?.[1];
  const from = rawFrom ? decodeURIComponent(rawFrom) : "";
  const landing = /^\/(?!\/)[^\s\\]*$/.test(from) ? from : "";
  const clearState = (response: NextResponse) => {
    response.cookies.set("google_oauth_state", "", { path: "/api/auth/google", maxAge: 0 });
    response.cookies.set("google_oauth_from", "", { path: "/api/auth/google", maxAge: 0 });
    return response;
  };

  if (!intent) {
    return clearState(NextResponse.redirect(errorRedirect(url.origin, "/login", "invalid")));
  }
  if (url.searchParams.has("error")) {
    return clearState(NextResponse.redirect(errorRedirect(url.origin, requestedPage, "cancelled")));
  }
  const code = url.searchParams.get("code");
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!code || !clientId || !clientSecret || !isDbEnabled) {
    return clearState(NextResponse.redirect(errorRedirect(url.origin, requestedPage, "unavailable")));
  }

  try {
    const client = new google.auth.OAuth2(clientId, clientSecret, redirectUri(url.origin));
    const { tokens } = await client.getToken(code);
    client.setCredentials(tokens);
    const { data } = await google.oauth2({ version: "v2", auth: client }).userinfo.get();
    const email = data.email?.trim().toLowerCase();
    if (!email || data.verified_email !== true) {
      return clearState(NextResponse.redirect(errorRedirect(url.origin, requestedPage, "unverified")));
    }

    // Signing in and signing up are the same with Google: no account yet means
    // one is made. Someone who was invited joins the business that invited them.
    let user = await findUserByEmail(email);
    let isNew = false;
    if (!user) {
      const name = (data.name?.trim() || email.split("@")[0]).slice(0, 120);
      isNew = true;
      try {
        user = await acceptInvitationByEmail({ email, name, passwordHash: hashPassword(randomBytes(48).toString("base64url")) })
          ?? await createWorkspaceWithOwner({
          workspaceName: `${name}'s workspace`.slice(0, 160),
          email,
          name,
          passwordHash: hashPassword(randomBytes(48).toString("base64url")),
        });
      } catch (error) {
        // A parallel sign-up can win the unique-email race; resolve the account
        // by the verified Google email after that transaction commits.
        if (!/unique|duplicate/i.test(error instanceof Error ? error.message : "")) throw error;
        user = await findUserByEmail(email);
      }
    }
    if (!user || user.status !== "active") {
      return clearState(NextResponse.redirect(errorRedirect(url.origin, requestedPage, "unavailable")));
    }

    const token = await signSession({
      userId: user.id,
      workspaceId: user.workspaceId,
      email: user.email,
      name: user.name,
    });
    const response = NextResponse.redirect(new URL(landing || (isNew ? "/dashboard?welcome=1" : "/dashboard"), url.origin));
    response.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_MAX_AGE,
    });
    return clearState(response);
  } catch (error) {
    console.error("Google sign-in failed", error);
    return clearState(NextResponse.redirect(errorRedirect(url.origin, requestedPage, "failed")));
  }
}
