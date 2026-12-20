"use server";

import { createHash } from "node:crypto";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { accountContents, mergeAccounts } from "@/lib/assistant/merge";
import { acceptTeamInvitation, claimInvitation, findUserByEmail, getTeamInvitation } from "@/lib/repository";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { signSession } from "@/lib/auth/session";
import { setSessionCookie } from "@/lib/auth/session-cookies";

export async function acceptInvitation(token: string, formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!name || name.length > 120 || password.length < 8 || password.length > 128) {
    throw new Error("Enter a valid name and a password between 8 and 128 characters.");
  }
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const invite = await getTeamInvitation(tokenHash);
  if (!invite) throw new Error("This invitation is invalid or expired.");
  const back = (problem: string) => redirect(`/invite/${encodeURIComponent(token)}?problem=${problem}`);
  const existing = await findUserByEmail(String(invite.email));
  let user;
  if (existing) {
    // They signed up on their own before opening this. Bring that login over,
    // but only with its password, and only if nothing is in that account.
    if (existing.status !== "active" || !verifyPassword(password, existing.passwordHash)) back("password");
    const into = String(invite.workspace_id);
    if (existing.workspaceId !== into) {
      const moved = await sql!.begin(async (tx) => {
        const old = await accountContents(tx, existing.workspaceId);
        if (old.people.length !== 1 || old.bots || old.conversations || old.subscription) return false;
        const role = await claimInvitation(tx, invite.id, tokenHash);
        await mergeAccounts(tx, { from: existing.workspaceId, into, by: existing.email });
        await tx`update users set role=${role} where workspace_id=${into} and id=${existing.id}`;
        return true;
      }).catch((error) => { console.error("Joining an invited account failed", error); return false; });
      if (!moved) back("account");
    } else {
      await sql!.begin(tx => claimInvitation(tx, invite.id, tokenHash));
    }
    user = await findUserByEmail(String(invite.email));
  } else {
    user = await acceptTeamInvitation({ tokenHash, name, passwordHash: hashPassword(password) });
  }
  if (!user || user.status !== "active" || user.workspaceId !== invite.workspace_id) throw new Error("Could not create the account.");
  await setSessionCookie(await signSession({
    userId: user.id, workspaceId: user.workspaceId, email: user.email, name: user.name,
  }));
  redirect("/dashboard?welcome=1");
}
