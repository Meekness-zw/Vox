"use client";

import { useActionState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { login, signup, type AuthState } from "@/lib/auth/actions";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

export function AuthForm({ mode, from }: { mode: "login" | "signup"; from?: string }) {
  const action = mode === "login" ? login : signup;
  const [state, formAction, pending] = useActionState<AuthState, FormData>(
    action,
    {}
  );

  return (
    <form action={formAction} className="space-y-5">
      {from && <input type="hidden" name="from" value={from} />}
      {mode === "signup" && (
        <>
          <div className="space-y-2">
            <Label htmlFor="name" className="pl-3 text-xs font-medium text-ink/55">Your name</Label>
            <Input id="name" name="name" placeholder="Jordan Lee" required className="h-12 rounded-full border-transparent bg-white/80 px-5 shadow-sm placeholder:text-ink/35 focus-visible:border-cobalt/30" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="workspace" className="pl-3 text-xs font-medium text-ink/55">Business name</Label>
            <Input id="workspace" name="workspace" placeholder="Bright Smile Dental" className="h-12 rounded-full border-transparent bg-white/80 px-5 shadow-sm placeholder:text-ink/35 focus-visible:border-cobalt/30" />
          </div>
        </>
      )}
      <div className="space-y-2">
        <Label htmlFor="email" className="pl-3 text-xs font-medium text-ink/55">Email</Label>
        <Input id="email" name="email" type="email" placeholder="you@business.com" required className="h-12 rounded-full border-transparent bg-white/80 px-5 shadow-sm placeholder:text-ink/35 focus-visible:border-cobalt/30" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="password" className="pl-3 text-xs font-medium text-ink/55">Password</Label>
        <Input
          id="password"
          name="password"
          type="password"
          placeholder={mode === "signup" ? "At least 8 characters" : "••••••••"}
          required
          className="h-12 rounded-full border-transparent bg-white/80 px-5 shadow-sm placeholder:text-ink/35 focus-visible:border-cobalt/30"
        />
      </div>

      {state.error && (
        <p className="rounded-2xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">
          {state.error}
        </p>
      )}

      <Button type="submit" variant="signal" className="mt-1 h-12 w-full text-base font-semibold" disabled={pending}>
        {pending && <Loader2 className="size-4 animate-spin" />}
        {mode === "login" ? "Sign in" : "Create account"}
      </Button>

      <div className="relative py-1 text-center text-xs text-ink/45">
        <span className="absolute inset-x-0 top-1/2 border-t border-ink/10" />
        <span className="relative bg-[#f1f1ee] px-3">or continue with</span>
      </div>

      <Link
        href={`/api/auth/google?intent=${mode}${from ? `&from=${encodeURIComponent(from)}` : ""}`}
        className="flex h-12 w-full items-center justify-center gap-3 rounded-full border border-ink/15 bg-white/55 text-sm font-medium text-ink transition hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt"
      >
        <GoogleMark />
        Continue with Google
      </Link>

      <p className="pt-1 text-center text-sm text-ink/55">
        {mode === "login" ? (
          <>
            New to Auvryx?{" "}
            <Link href="/signup" className="font-semibold text-ink underline underline-offset-4 hover:text-cobalt">
              Create an account
            </Link>
          </>
        ) : (
          <>
            Already have an account?{" "}
            <Link href="/login" className="font-semibold text-ink underline underline-offset-4 hover:text-cobalt">
              Sign in
            </Link>
          </>
        )}
      </p>
    </form>
  );
}

function GoogleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.14 3.57-8.85Z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.96-1.08 7.95-2.92l-3.87-3c-1.08.72-2.46 1.15-4.08 1.15-3.14 0-5.8-2.12-6.75-4.97H1.25v3.09A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.25 14.26a7.2 7.2 0 0 1 0-4.52V6.65H1.25a12 12 0 0 0 0 10.7l4-3.09Z" />
      <path fill="#EA4335" d="M12 4.77c1.77 0 3.36.61 4.61 1.82l3.45-3.45C17.95 1.18 15.24 0 12 0A12 12 0 0 0 1.25 6.65l4 3.09C6.2 6.89 8.86 4.77 12 4.77Z" />
    </svg>
  );
}
