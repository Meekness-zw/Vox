import { createHash } from "node:crypto";
import { notFound } from "next/navigation";
import { getTeamInvitation } from "@/lib/repository";
import { acceptInvitation } from "./actions";
import { AccountShell } from "@/components/auth/account-shell";
import { PasswordField } from "@/components/auth/auth-form";
import { Input, Label } from "@/components/ui/input";
import { ArrowRight } from "lucide-react";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

export default async function InvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const invite = await getTeamInvitation(
    createHash("sha256").update(token).digest("hex"),
  );
  if (!invite) notFound();
  return (
    <AccountShell>
      <div>
        <h1>
          Join your <em>team.</em>
        </h1>
        <p className="account-intro">
          Invited as {String(invite.role)} · {String(invite.email)}
        </p>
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
          <PasswordField create invitation />
          <button className="account-submit" type="submit">
            Accept invitation <ArrowRight size={18} />
          </button>
        </form>
      </div>
    </AccountShell>
  );
}
