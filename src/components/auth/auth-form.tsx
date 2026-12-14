"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { ArrowRight, Eye, EyeOff, Loader2 } from "lucide-react";
import { login, signup, type AuthState } from "@/lib/auth/actions";
import { Input, Label } from "@/components/ui/input";

export function PasswordField({
  create = false,
  invitation = false,
}: {
  create?: boolean;
  invitation?: boolean;
}) {
  const [shown, setShown] = useState(false);
  return (
    <div>
      <Label htmlFor="password">Password</Label>
      <div className="account-password">
        <Input
          id="password"
          name="password"
          type={shown ? "text" : "password"}
          autoComplete={create ? "new-password" : "current-password"}
          minLength={invitation ? 8 : undefined}
          maxLength={invitation ? 128 : undefined}
          placeholder={create ? "At least 8 characters" : "Enter your password"}
          required
        />
        <button
          type="button"
          aria-label={shown ? "Hide password" : "Show password"}
          aria-controls="password"
          onClick={() => setShown(!shown)}
        >
          {shown ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
    </div>
  );
}

export function AuthForm({
  mode,
  from,
}: {
  mode: "login" | "signup";
  from?: string;
}) {
  const creating = mode === "signup";
  const [state, formAction, pending] = useActionState<AuthState, FormData>(
    creating ? signup : login,
    {},
  );
  return (
    <form action={formAction} className="account-form">
      {from && <input type="hidden" name="from" value={from} />}
      {creating && (
        <div className="account-names">
          <div>
            <Label htmlFor="name">Your name</Label>
            <Input
              id="name"
              name="name"
              autoComplete="name"
              placeholder="Jordan Lee"
              required
            />
          </div>
          <div>
            <Label htmlFor="workspace">Business name</Label>
            <Input
              id="workspace"
              name="workspace"
              autoComplete="organization"
              placeholder="Harare Design Studio"
            />
          </div>
        </div>
      )}
      <div>
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@business.com"
          required
        />
      </div>
      <PasswordField create={creating} />
      {state.error && (
        <p role="alert" className="account-error">
          {state.error}
        </p>
      )}
      <button type="submit" className="account-submit" disabled={pending}>
        {creating ? "Create account" : "Sign in"}
        {pending ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <ArrowRight size={18} />
        )}
      </button>
      <div className="account-divider">or</div>
      <Link
        href={`/api/auth/google?intent=${mode}${from ? `&from=${encodeURIComponent(from)}` : ""}`}
        className="account-google"
      >
        <GoogleMark /> Continue with Google
      </Link>
      <p className="account-switch">
        {creating ? "Already have an account?" : "New to Auvryx?"}{" "}
        <Link href={creating ? "/login" : "/signup"}>
          {creating ? "Sign in" : "Create an account"}
        </Link>
      </p>
    </form>
  );
}

function GoogleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.14 3.57-8.85Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.96-1.08 7.95-2.92l-3.87-3c-1.08.72-2.46 1.15-4.08 1.15-3.14 0-5.8-2.12-6.75-4.97H1.25v3.09A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.25 14.26a7.2 7.2 0 0 1 0-4.52V6.65H1.25a12 12 0 0 0 0 10.7l4-3.09Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.77c1.77 0 3.36.61 4.61 1.82l3.45-3.45C17.95 1.18 15.24 0 12 0A12 12 0 0 0 1.25 6.65l4 3.09C6.2 6.89 8.86 4.77 12 4.77Z"
      />
    </svg>
  );
}
