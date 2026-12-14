import type { Metadata } from "next";
import { AuthForm } from "@/components/auth/auth-form";
import { GoogleAuthNotice } from "@/components/auth/google-auth-notice";

export const metadata: Metadata = {
  title: "Create account",
  description:
    "Create your Auvryx account and put an AI receptionist to work answering calls, WhatsApp, SMS and website chat for your business.",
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
      <h1>
        Create your <em>account.</em>
      </h1>
      <p className="account-intro">Set up a workspace for your business.</p>
      <GoogleAuthNotice code={google} />
      <AuthForm mode="signup" />
    </div>
  );
}
