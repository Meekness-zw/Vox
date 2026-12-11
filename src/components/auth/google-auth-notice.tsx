const messages: Record<string, string> = {
  unavailable: "Google sign-in is unavailable here. Please use your email and password.",
  cancelled: "Google sign-in was cancelled.",
  invalid: "We couldn't verify that sign-in request. Please try again.",
  unverified: "Google did not return a verified email address.",
  "not-found": "No account was found for that Google email. Create an account to get started.",
  failed: "Google sign-in couldn't be completed. Please try again.",
};

export function GoogleAuthNotice({ code }: { code?: string }) {
  const message = code ? messages[code] : undefined;
  if (!message) return null;
  return (
    <p role="status" className="mb-5 rounded-2xl border border-cobalt/15 bg-white/65 px-4 py-3 text-sm leading-5 text-ink/70">
      {message}
    </p>
  );
}
