"use server";
import { assistantContextFor } from "@/lib/assistant/access";
import { addWorkNote } from "@/lib/assistant/style";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth/session-cookies";
import { addAuditEvent, getAgentById } from "@/lib/repository";
import { database, executeStep, processDue } from "@/lib/assistant/delegation";
import {
  actions,
  automatic,
  publicActions,
  type Action,
  type Rules,
} from "@/lib/assistant/policy";
import { isVoxAdmin } from "@/lib/admin";

export async function saveRules(form: FormData) {
  const s = await requireSession();
  if (s.actingAsWorkspace || (s.role !== "Owner" && !isVoxAdmin(s.email)))
    throw new Error("Owner access required.");
  const bot = String(form.get("bot") ?? "");
  if (bot && !(await getAgentById(bot, s.workspaceId)))
    throw new Error("Bot unavailable");
  const audience = bot
    ? "bot:" + bot
    : form.get("audience") === "customer"
      ? "customer"
      : "private";
  const allowed =
    bot || audience === "customer"
      ? publicActions
      : (Object.keys(actions) as Action[]).filter(
          (k) =>
            isVoxAdmin(s.email) ||
            !["build_bot", "request_from_client"].includes(k),
        );
  const rules: Rules = {};
  for (const key of allowed) {
    const value = form.get(key);
    if (bot && value === "inherit") continue;
    if (!bot && value === "auto" && automatic.includes(key))
      rules[key] = "auto";
    else if (value === "never" || value === "ask") rules[key] = value;
    else throw new Error("Invalid permission");
  }
  const limit = Math.round(Number(form.get("limit")) * 100);
  if (
    !Number.isSafeInteger(limit) ||
    limit < 0 ||
    limit > 2147483647 ||
    (rules.create_invoice === "auto" && !limit)
  )
    throw new Error("Set a positive automatic invoice limit.");
  rules.invoiceLimit = limit;
  if (
    audience === "private" &&
    s.role === "Owner" &&
    form.get("brief") === "on"
  )
    rules.briefOwner = s.userId;
  const db = database();
  await db`insert into assistant_rules(workspace_id,audience,rules) values(${s.workspaceId},${audience},${JSON.stringify(rules)})
    on conflict(workspace_id,audience) do update set rules=excluded.rules`;
  await addAuditEvent(s.workspaceId, s.email, "assistant.permissions_updated", {
    audience,
    rules,
  });
  revalidatePath("/dashboard/tasks");
  redirect("/dashboard/tasks#" + audience);
}

export async function review(form: FormData) {
  const s = await requireSession();
  if (s.actingAsWorkspace) throw new Error("Use your own dashboard.");
  const manager =
    ["Owner", "Admin"].includes(s.role ?? "") || isVoxAdmin(s.email);
  const db = database();
  const id = String(form.get("id"));
  const [row] =
    await db`select assignment from assistant_steps where id=${id} and workspace_id=${s.workspaceId}
    and (user_id=${s.userId} or (audience='customer' and ${manager}))`;
  if (!row) throw new Error("Task unavailable.");
  const action = form.get("decision");
  if (action === "cancel") {
    await db`update assistant_steps set state='cancelled',payload='{}',updated_at=now(),result='Cancelled'
      where workspace_id=${s.workspaceId} and assignment=${row.assignment} and state in ('queued','approval')`;
  } else if (action === "approve") {
    await executeStep(id, {
      workspace: s.workspaceId,
      user: s.userId,
      manager,
    });
  } else if (action !== "refresh") throw new Error("Unknown decision.");
  if (action !== "refresh")
    await addAuditEvent(s.workspaceId, s.email, "assistant.task_review", {
      id,
      action,
    });
  await processDue(row.assignment);
  revalidatePath("/dashboard/tasks");
}

export async function rememberFeedback(form: FormData) {
  const session = await requireSession();
  const ctx = await assistantContextFor(session);
  if (!ctx || ctx.supporting)
    throw new Error("Only your own assistant can remember this.");
  const note = String(form.get("note") ?? "").trim();
  if (!note || note.length > 220)
    throw new Error("Write up to 220 characters.");
  const [step] =
    await database()`select tool,state from assistant_steps where id=${String(form.get("id"))}
    and workspace_id=${ctx.workspaceId} and user_id=${ctx.userId} and audience=${ctx.mode}
    and state in ('succeeded','failed','partial','blocked','unverified','cancelled')`;
  if (!step) throw new Error("Task unavailable.");
  await addWorkNote(
    ctx,
    `Feedback after ${step.tool} (${step.state}): ${note}`,
  );
  redirect("/dashboard/tasks?feedback=saved");
}
