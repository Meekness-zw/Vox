import { cache } from "react";
import { isVoxAdmin } from "./admin";
import { getWorkspaceSubscription } from "./repository";

/**
 * What each plan unlocks. Starter is the AI receptionist; Growth and above add
 * the Business AI (meeting room, bookkeeping, documents, invoices, social,
 * and later inventory, tasks and calls). This is the only place that maps
 * plans to features: pages, server actions and API routes all ask here.
 */
export const BUSINESS_AI_PLAN_IDS = ["growth", "pro", "enterprise"];
const BUSINESS_AI_PLANS = new Set(BUSINESS_AI_PLAN_IDS);

/** Past-due workspaces keep access while payment is retried. */
export const PAID_STATUS_IDS = ["active", "past_due"];
const PAID_STATUSES = new Set(PAID_STATUS_IDS);

export function planIncludesBusinessAi(plan: string, status: string) {
  return BUSINESS_AI_PLANS.has(plan) && PAID_STATUSES.has(status);
}

/** Cached per request, so the layout and the page share one lookup. */
export const workspaceHasBusinessAi = cache(async (workspaceId: string, email?: string) => {
  // Auvryx staff can open every client's tools to support them.
  if (email && isVoxAdmin(email)) return true;
  const subscription = await getWorkspaceSubscription(workspaceId).catch(() => null);
  return subscription ? planIncludesBusinessAi(subscription.plan, subscription.status) : false;
});

export class BusinessAiLockedError extends Error {
  constructor() {
    super("This is part of the Business AI. Upgrade to Growth ($439/month) or above to use it.");
    this.name = "BusinessAiLockedError";
  }
}

/** Throw unless the workspace's plan includes the Business AI. */
export async function requireBusinessAi(session: { workspaceId: string; email: string }) {
  if (!(await workspaceHasBusinessAi(session.workspaceId, session.email))) {
    throw new BusinessAiLockedError();
  }
}
