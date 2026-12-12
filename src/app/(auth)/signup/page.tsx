import type { Metadata } from "next";
import { AuthForm } from "@/components/auth/auth-form";
import { GoogleAuthNotice } from "@/components/auth/google-auth-notice";

export const metadata: Metadata = {
  title: "Create account",
  description: "Create your Auvryx account and put an AI receptionist to work answering calls, WhatsApp, SMS and website chat for your business.",
  alternates: { canonical: "/signup" },
  openGraph: { title: "Start with Auvryx", url: "/signup" },
};
// Auth forms contain Server Action identifiers that must match the active
// deployment. Rendering per request prevents a stale prerender from submitting
// an action ID belonging to an older Vercel build.
export const dynamic = "force-dynamic";

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ google?: string }>;
}) {
  const { google } = await searchParams;
  return (
    <div>
      <p className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-cobalt">Get started</p>
      <h1 className="text-3xl font-medium tracking-[-0.04em] sm:text-4xl">Create your account</h1>
      <p className="mt-2 text-sm leading-6 text-ink/55 sm:text-base">
        Set up your workspace and put your AI to work for your business.
      </p>
      <div className="mt-5"><GoogleAuthNotice code={google} /></div>
      <div className="mt-6">
        <AuthForm mode="signup" />
      </div>
    </div>
  );
}
