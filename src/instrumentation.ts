import type { Instrumentation } from "next";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production" || process.env.NEXT_PHASE === "phase-production-build") return;
  const { captureConsoleErrors } = await import("@/lib/system-log");
  captureConsoleErrors();
}

/** Every unhandled server error, so the admin's AI can see and explain it. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { recordError } = await import("@/lib/system-log");
  await recordError({
    source: context.routeType,
    route: `${request.method} ${context.routePath || request.path}`,
    message: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? error.stack : "",
  });
};
