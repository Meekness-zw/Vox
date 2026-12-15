import { createHash } from "node:crypto";
import { notFound } from "next/navigation";
import { findUserByEmail, getTeamInvitation } from "@/lib/repository";
import { acceptInvitation } from "./actions";
import { AccountShell } from "@/components/auth/account-shell";
import { PasswordField } from "@/components/auth/auth-form";
import { Input, Label } from "@/components/ui/input";
import { ArrowRight } from "lucide-react";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

export default async function InvitePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ problem?: string }>;
}) {
  const { problem } = await searchParams;
  const { token } = await params;
  const invite = await getTeamInvitation(
    createHash("sha256").update(token).digest("hex"),
  );
  if (!invite) notFound();
  const existing = Boolean(await findUserByEmail(String(invite.email)));
  return (
    <AccountShell>
      <div>
        <h1>
          Join your <em>team.</em>
        </h1>
        <p className="account-intro">
          Invited as {String(invite.role)} · {String(invite.email)}
        </p>
        {existing && !problem && (
          <p className="account-intro">
            This email already has an Auvryx login. Enter that login&apos;s password to bring it into this account.
          </p>
        )}
        {problem && (
          <p role="alert" className="account-error">
            {problem === "password"
              ? "That isn't the password for your existing Auvryx login. Try again, or ask Auvryx to join your accounts for you."
              : "Your existing account already has work in it, so it can't be joined automatically. Ask Auvryx to join your accounts for you."}
          </p>
        )}
        <form
          action={acceptInvitation.bind(null, token)}
          className="account-form"
        >
          <div>
            <Label htmlFor="name">Your full name</Label>
            <Input
              id="name"
              name="name"
              autoComplete="name"
              placeholder="Jordan Lee"
              maxLength={120}
              required
            />
          </div>
          <PasswordField create={!existing} invitation={!existing} />
          <button className="account-submit" type="submit">
            Accept invitation <ArrowRight size={18} />
          </button>
        </form>
      </div>
    </AccountShell>
  );
}
