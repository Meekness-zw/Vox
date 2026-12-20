"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { createHash } from "node:crypto";
import {
  findUserByEmail,
  createWorkspaceWithOwner,
  isDbEnabled,
  openInvitationFor,
  consumeWidgetRateLimit,
} from "@/lib/repository";
import { resendInvitation } from "@/lib/client-onboarding";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { isVoxAdmin } from "@/lib/admin";
import { signSession } from "@/lib/auth/session";
import { setSessionCookie, clearSessionCookie } from "@/lib/auth/session-cookies";

export type AuthState = { error?: string };

// Demo credentials used when no database is configured.
const DEMO_EMAIL = "demo@vox.ai";
const DEMO_PASSWORD = "demo1234";

/** True when the error is the database being unreachable rather than a bug. */
function isDatabaseUnavailable(error: unknown) {
  const code = (error as { code?: string } | null)?.code ?? "";
  return [
    "CONNECT_TIMEOUT", "ECONNREFUSED", "ECONNRESET", "ETIMEDOUT",
    "ENOTFOUND", "EAI_AGAIN", "CONNECTION_CLOSED", "CONNECTION_ENDED",
  ].includes(code);
}

const UNAVAILABLE = "We can't reach the account service right now. Please try again in a moment.";

/**
 * Throttles sign-in and sign-up attempts per IP and email.
 *
 * The counter lives in the database, so it fails open when the database is
 * unreachable. That grants an attacker nothing: every credential check below
 * needs the same database and will fail too. Failing closed would instead lock
 * every real user out behind a misleading "too many attempts" message during a
 * blip.
 */
async function allowAuthAttempt(scope: string, email: string, limit: number) {
  if (!isDbEnabled) return true;
  const requestHeaders = await headers();
  const ip = requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const identity = createHash("sha256").update(`${ip}:${email}`).digest("hex").slice(0, 32);
  try {
    return await consumeWidgetRateLimit(`auth:${scope}`, identity, limit);
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      console.error(`Auth rate limit unavailable for ${scope}; allowing through`, error);
      return true;
    }
    throw error;
  }
}

export async function login(
  _prev: AuthState,
  formData: FormData
): Promise<AuthState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) return { error: "Email and password are required." };
  if (password.length > 128) return { error: "Invalid email or password." };
  if (!(await allowAuthAttempt("login", email, 10))) {
    return { error: "Too many sign-in attempts. Please wait a minute and try again." };
  }

  if (!isDbEnabled) {
    if (email === DEMO_EMAIL && password === DEMO_PASSWORD) {
      await setSessionCookie(
        await signSession({
          userId: "u_demo",
          workspaceId: "ws_demo",
          email: DEMO_EMAIL,
          name: "Demo User",
          // The demo stands in for a business owner, so it sees every tool.
          role: "Owner",
        })
      );
      redirect("/dashboard");
    }
    return {
      error: "Demo mode: sign in with demo@vox.ai / demo1234 (set DATABASE_URL for real accounts).",
    };
  }

  let user;
  try {
    user = await findUserByEmail(email);
  } catch (error) {
    // A database outage is not a credential problem, and saying "invalid email
    // or password" would send people off resetting a password that works.
    if (isDatabaseUnavailable(error)) {
      console.error("Sign-in lookup failed", error);
      return { error: UNAVAILABLE };
    }
    throw error;
  }
  if (!user || user.status !== "active" || !verifyPassword(password, user.passwordHash)) {
    return { error: "Invalid email or password." };
  }
  await setSessionCookie(
    await signSession({
      userId: user.id,
      workspaceId: user.workspaceId,
      email: user.email,
      name: user.name,
    })
  );
  redirect(safeReturnPath(formData.get("from")));
}

/** Only addresses inside Auvryx, so a link can't send someone elsewhere after signing in. */
function safeReturnPath(value: FormDataEntryValue | null) {
  const path = typeof value === "string" ? value : "";
  return /^\/(?![\/\\])[\w\-./?=&%]*$/.test(path) && !path.startsWith("/login") ? path : "/dashboard";
}

export async function signup(
  _prev: AuthState,
  formData: FormData
): Promise<AuthState> {
  const name = String(formData.get("name") ?? "").trim();
  const workspaceName = String(formData.get("workspace") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");

  if (!name || !email || !password) {
    return { error: "Name, email and password are required." };
  }
  if (!(await allowAuthAttempt("signup", email, 5))) {
    return { error: "Too many sign-up attempts. Please wait a minute and try again." };
  }
  if (name.length > 120 || workspaceName.length > 160 || email.length > 320 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: "Enter a valid name, business name, and email address." };
  }
  if (password.length < 8 || password.length > 128) {
    return { error: "Password must be between 8 and 128 characters." };
  }
  if (!isDbEnabled) {
    return {
      error: "Sign-up requires a database. In demo mode, use demo@vox.ai / demo1234.",
    };
  }
  try {
    // A password signup provides no proof that the applicant owns this address.
    if (isVoxAdmin(email) || await findUserByEmail(email)) {
      return { error: "An account with that email already exists." };
    }
    // Their bot may be waiting in the account they were invited to. A second,
    // empty account would leave them locked out of it.
    const invite = await openInvitationFor(email);
    if (invite) {
      return { error: await resendInvitation(invite)
        ? "You already have an account waiting. We've just emailed you a link to open it."
        : "You already have an account waiting. Open the invitation link we emailed you to join it." };
    }
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      console.error("Sign-up lookup failed", error);
      return { error: UNAVAILABLE };
    }
    throw error;
  }

  let user;
  try {
    user = await createWorkspaceWithOwner({
      workspaceName: workspaceName || `${name}'s workspace`,
      email,
      name,
      passwordHash: hashPassword(password),
    });
  } catch (error) {
    // The unique database constraint is the final authority when two sign-ups
    // for the same email race each other.
    if (error instanceof Error && /unique|duplicate/i.test(error.message)) {
      return { error: "An account with that email already exists." };
    }
    if (isDatabaseUnavailable(error)) {
      console.error("Sign-up create failed", error);
      return { error: UNAVAILABLE };
    }
    throw error;
  }
  await setSessionCookie(
    await signSession({
      userId: user.id,
      workspaceId: user.workspaceId,
      email: user.email,
      name: user.name,
    })
  );
  redirect("/dashboard");
}

export async function logout() {
  await clearSessionCookie();
  redirect("/login");
}
