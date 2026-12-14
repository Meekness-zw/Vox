import type { Metadata } from "next";
import { AuthForm } from "@/components/auth/auth-form";
import { GoogleAuthNotice } from "@/components/auth/google-auth-notice";
import { isDbEnabled } from "@/lib/db";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to your Auvryx workspace.",
  alternates: { canonical: "/login" },
};
export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ google?: string; from?: string }>;
}) {
  const { google, from } = await searchParams;
  return (
    <div>
      <h1>
        Welcome <em>back.</em>
      </h1>
      <p className="account-intro">Sign in to your Auvryx workspace.</p>
      <GoogleAuthNotice code={google} />
      <AuthForm mode="login" from={from} />
      {!isDbEnabled && (
        <p className="mt-4 rounded-2xl border border-ink/10 bg-white/60 p-4 text-xs text-ink/60">
          Demo mode: sign in with <strong>demo@vox.ai</strong> /{" "}
          <strong>demo1234</strong>.
        </p>
      )}
    </div>
  );
}
