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
      <p className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-cobalt">Welcome back</p>
      <h1 className="text-3xl font-medium tracking-[-0.04em] sm:text-4xl">Sign in to Auvryx</h1>
      <p className="mt-2 text-sm leading-6 text-ink/55 sm:text-base">
        Pick up where you left off and get back to your business.
      </p>
      <div className="mt-5"><GoogleAuthNotice code={google} /></div>
      <div className="mt-6">
        <AuthForm mode="login" from={from} />
      </div>
      {!isDbEnabled && (
        <p className="mt-4 rounded-2xl border border-ink/10 bg-white/60 p-4 text-xs text-ink/60">
          Demo mode: sign in with <strong>demo@vox.ai</strong> /{" "}
          <strong>demo1234</strong>.
        </p>
      )}
    </div>
  );
}
