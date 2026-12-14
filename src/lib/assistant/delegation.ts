import { createHash } from "node:crypto";
import { sql } from "@/lib/db";
import { findActiveUserBySession, getAgentById } from "@/lib/repository";
import type { ToolContext } from "@/lib/agent-tools";
import type { PythonBotAction } from "@/lib/python-bot";
import { assistantContextFor } from "./access";
import { actions, decision, outcome, restrict, type Rules } from "./policy";
import type { AssistantContext, AssistantTool, ToolResult } from "./types";

type Args = Record<string, unknown>;
type Step = {
  tool: string;
  args: Args;
  summary: string;
  customer?: ToolContext;
};
type Row = {
  id: string;
  workspace_id: string;
  user_id: string;
  audience: string;
  assignment: string;
  position: number;
  title: string;
  tool: string;
  summary: string;
  payload: Step;
  state: string;
  result: string;
  due: Date;
  created_at: Date;
};
export function database() {
  if (!sql) throw new Error("Delegation needs the workspace database.");
  return sql;
}
export async function rulesFor(
  workspace: string,
  audience: string,
): Promise<Rules> {
  const [row] =
    await database()`select rules from assistant_rules where workspace_id=${workspace} and audience=${audience}`;
  return row?.rules ?? {};
}

export async function permission(
  ctx: AssistantContext,
  name: string,
  args: Args,
) {
  if (!Object.hasOwn(actions, name)) return "ask";
  const rules = await rulesFor(ctx.workspaceId, "private");
  let cents: number | undefined;
  if (name === "create_invoice") {
    const { invoiceCents } = await import("./tools");
    cents = invoiceCents(args);
  }
  const rule = decision(rules, name, false, cents);
  if (rule === "never") return rule;
  if (
    ctx.mode === "admin" &&
    args.workspaceId !== undefined &&
    String(args.workspaceId).trim() !== ctx.workspaceId
  ) {
    return decision(
      await rulesFor(String(args.workspaceId).trim(), "private"),
      name,
      false,
      cents,
    ) === "never"
      ? "never"
      : "ask";
  }
  return ctx.supporting ||
    ctx.host ||
    ctx.embedded ||
    (ctx.mode !== "admin" && ctx.role !== "Owner")
    ? "ask"
    : rule;
}

function requestId(workspace: string, user: string, step: Step) {
  const body = JSON.stringify([
    workspace,
    user,
    step,
    Math.floor(Date.now() / 60000),
  ]);
  return createHash("sha256").update(body).digest("hex");
}

async function save(
  workspace: string,
  user: string,
  audience: string,
  title: string,
  steps: Step[],
  due: Date,
  id: string = crypto.randomUUID(),
  initial?: string,
) {
  if (!steps.length || steps.length > 8 || JSON.stringify(steps).length > 60000)
    throw new Error("Use one to eight short steps.");
  const rows = steps.map((step, position) => ({
    id: id + "-" + position,
    workspace_id: workspace,
    user_id: user,
    audience,
    assignment: id,
    position,
    title: title.slice(0, 200),
    tool: step.tool,
    summary: step.summary,
    payload: JSON.stringify(step),
    state: initial ?? (audience === "customer" ? "approval" : "queued"),
    due,
  }));
  const db = database();
  const inserted =
    await db`insert into assistant_steps ${db(rows)} on conflict do nothing returning id`;
  if (!inserted.length)
    throw new Error(
      "Matching task already submitted this minute. Check Tasks before repeating it.",
    );
  return id;
}

export async function customerRules(workspace: string, agent: string) {
  const [base, overrides] = await Promise.all([
    rulesFor(workspace, "customer"),
    rulesFor(workspace, "bot:" + agent),
  ]);
  return restrict(base, overrides);
}

export async function customerAction(
  action: PythonBotAction,
  ctx: ToolContext,
  cents?: number,
) {
  const rules = await customerRules(ctx.workspaceId, ctx.agentId);
  const mode = decision(rules, action.name, true, cents);
  if (mode === "never")
    return { error: "The owner disabled this action. Offer a human handoff." };
  const summary =
    actions[action.name as keyof typeof actions] +
    (cents === undefined ? "" : " · USD " + (cents / 100).toFixed(2));
  const step = {
    tool: action.name,
    args: action.arguments,
    summary,
    customer: ctx,
  };
  const id = await save(
    ctx.workspaceId,
    "",
    "customer",
    "Customer request · " + (ctx.channel ?? "chat"),
    [step],
    new Date(),
    requestId(ctx.workspaceId, ctx.agentId, step),
    mode === "auto" ? "executing" : "approval",
  );
  if (mode === "auto") {
    const { executePythonAction } = await import("../agent-runtime");
    const data: Record<string, unknown> = await executePythonAction(
      action,
      ctx,
      true,
    );
    const state = outcome(data);
    await settle(
      { id: id + "-0" },
      state,
      String(data.invoiceId ?? data.documentId ?? data.appointmentId ?? state),
    );
    return data;
  }
  return {
    pendingApproval: true,
    message:
      "Sent for manager review. Nothing has been booked, created or sent to the customer.",
  };
}

export function delegateTool(tools: AssistantTool[]): AssistantTool {
  const eligible = tools.filter(
    (t) =>
      (Object.hasOwn(actions, t.name) && t.kind === "write") ||
      t.name === "test_bot",
  );
  async function parse(ctx: AssistantContext, args: Args) {
    if (ctx.supporting || ctx.embedded)
      throw new Error("Delegate from your own dashboard.");
    const title = String(args.title ?? "")
      .trim()
      .slice(0, 200);
    if (args.due && !/(Z|[+-]\d{2}:\d{2})$/i.test(String(args.due)))
      throw new Error("Use a date and time with a timezone.");
    const due = args.due ? new Date(String(args.due)) : undefined;
    if (due && due.getTime() < Date.now() - 60000)
      throw new Error("Choose a future date and time.");
    if (!title || (due && !Number.isFinite(due.getTime())))
      throw new Error("Give the assignment a title and valid time.");
    if (
      !Array.isArray(args.steps) ||
      !args.steps.length ||
      args.steps.length > 8
    )
      throw new Error("Give one to eight steps.");
    const steps: Step[] = [];
    for (const s of args.steps) {
      const tool = eligible.find((t) => t.name === s.tool);
      if (s.tool === "reminder") {
        steps.push({ tool: "reminder", args: {}, summary: title });
        continue;
      }
      if (tool?.name === "test_bot" && s.args?.requestId && s.args?.message) {
        steps.push({
          tool: tool.name,
          args: s.args,
          summary: "Test bot " + s.args.requestId + " with " + s.args.message,
        });
        continue;
      }
      if (!tool?.describe || !s.args || typeof s.args !== "object")
        throw new Error("Invalid delegation step.");
      const summary = await tool.describe(ctx, s.args);
      if ((await permission(ctx, tool.name, s.args)) === "never")
        throw new Error("This action is disabled by the owner.");
      steps.push({ tool: tool.name, args: s.args, summary });
    }
    return { title, due, steps };
  }
  return {
    name: "delegate",
    kind: "write",
    description:
      "Queue a sequence of concrete tasks or a scheduled follow-up. Use exact arguments of each matching tool. Each step waits for its predecessor and checks current permissions. Ask-first steps wait in Tasks. For an in-app reminder use reminder with empty args. No placeholders.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string" },
        due: {
          type: "string",
          description: "ISO timestamp with offset. Omit for now.",
        },
        steps: {
          type: "array",
          items: {
            type: "object",
            properties: {
              tool: {
                type: "string",
                enum: [...eligible.map((t) => t.name), "reminder"],
              },
              args: { type: "object" },
            },
            required: ["tool", "args"],
          },
        },
      },
      required: ["title", "steps"],
    },
    async describe(ctx, args) {
      const { title, due, steps } = await parse(ctx, args);
      return `Queue ${title} ${due?.toUTCString() ?? "now"}. ${steps.map((s, i) => i + 1 + ". " + s.summary).join(" ")} Check Tasks for approvals.`;
    },
    async run(ctx, args) {
      const { title, due, steps } = await parse(ctx, args);
      const id = await save(
        ctx.workspaceId,
        ctx.userId,
        ctx.mode,
        title,
        steps,
        due ?? new Date(),
      );
      const { after } = await import("next/server");
      after(() => processDue(id));
      return {
        data: { queued: true, assignment: id, steps: steps.length },
        cards: [{ title, subtitle: "Queued", href: "/dashboard/tasks" }],
      };
    },
  };
}

async function settle(
  row: Pick<Row, "id">,
  state: string,
  result: string,
  job?: string,
) {
  const db = database();
  await db`update assistant_steps set state=${state},
    payload=case when ${state}='approval' then payload else '{}'::jsonb end, result=${result.slice(0, 600)}, job_id=${job ?? null}, updated_at=now()
    where id=${row.id} and state='executing'`;
}

export async function executeStep(
  id: string,
  approval?: { workspace: string; user: string; manager: boolean },
) {
  const db = database();
  const [row] = await db<
    Row[]
  >`update assistant_steps s set state='executing',updated_at=now(),approved_by=${approval?.user ?? null}
    where id=${id} and due<=now() and state=${approval ? "approval" : "queued"}
    and (${!approval} or (workspace_id=${approval?.workspace ?? ""} and
      ((audience='customer' and ${!!approval?.manager}) or user_id=${approval?.user ?? ""})))
    and not exists(select 1 from assistant_steps p where p.assignment=s.assignment and p.position<s.position and p.state!='succeeded')
    returning *`;
  if (!row) return;
  const step = row.payload;
  let started = false;
  try {
    let output: ToolResult;
    if (row.audience === "customer") {
      const ctx = step.customer!;
      const bot = await getAgentById(ctx.agentId, row.workspace_id);
      if (
        !approval ||
        ctx.workspaceId !== row.workspace_id ||
        bot?.status !== "active" ||
        decision(
          await customerRules(row.workspace_id, ctx.agentId),
          step.tool,
          true,
        ) === "never"
      )
        throw new Error();
      const { executePythonAction } = await import("../agent-runtime");
      started = true;
      output = {
        data: await executePythonAction(
          { name: step.tool as PythonBotAction["name"], arguments: step.args },
          ctx,
          true,
        ),
      };
    } else {
      const user = await findActiveUserBySession(row.user_id, row.workspace_id);
      const ctx =
        user && (await assistantContextFor({ ...user, userId: user.id }));
      if (!ctx || ctx.mode !== row.audience) throw new Error();
      if (step.tool === "reminder") {
        await db`insert into assistant_jobs(id,workspace_id,user_id,kind,title,status,result,finished_at)
          values (${"reminder-" + row.id},${ctx.workspaceId},${ctx.userId},'reminder','Reminder','done',${row.title},now()) on conflict do nothing`;
        return await settle(row, "succeeded", "Reminder due");
      }
      const { toolsFor } = await import("./tools");
      const tool = toolsFor(ctx).find((t) => t.name === step.tool);
      if (tool?.name === "test_bot") {
        const test = await tool.run(ctx, step.args);
        return await settle(
          row,
          "succeeded",
          String((test.data as { botReplied: string }).botReplied),
        );
      }
      const mode = await permission(ctx, step.tool, step.args);
      if (
        !tool?.describe ||
        mode === "never" ||
        (await tool.describe(ctx, step.args)) !== step.summary
      )
        throw new Error();
      if (!approval && mode === "ask")
        return await settle(row, "approval", "Waiting for your approval");
      started = true;
      output = await tool.run(ctx, step.args);
    }
    const data = output.data as Record<string, unknown>;
    const state = outcome(data);
    const receipt =
      data?.invoiceId ??
      data?.documentId ??
      data?.appointmentId ??
      data?.status;
    await settle(
      row,
      state,
      state === "partial"
        ? "Invoice saved. Email not confirmed."
        : state + (receipt ? " · " + receipt : ""),
      typeof data?.jobId === "string" ? data.jobId : undefined,
    );
  } catch {
    await settle(
      row,
      started ? "unverified" : "blocked",
      started
        ? "Check the destination before retrying."
        : "Access, policy or details changed. Review before resubmitting.",
    );
  }
}

export async function processDue(assignment?: string) {
  const db = database();
  await db`update assistant_steps set state='cancelled',payload='{}',result='Approval expired',updated_at=now()
    where state='approval' and updated_at<now()-interval '7 days'`;
  await db`update assistant_steps s set state=case when j.status='done' then 'succeeded' else 'failed' end,
    result=left(j.result,600),updated_at=now() from assistant_jobs j where s.job_id=j.id and s.workspace_id=j.workspace_id
    and s.user_id=j.user_id and s.state='running' and j.status in ('done','failed')`;
  await db`update assistant_steps set state='unverified',payload='{}',result='Check before retrying.' where state in ('executing','running') and updated_at<now()-interval '15 minutes'`;
  for (let i = 0; i < 8; i++) {
    const rows =
      await db`select id from assistant_steps s where state='queued' and due<=now()
      and (${!assignment} or assignment=${assignment ?? ""})
      and not exists(select 1 from assistant_steps p where p.assignment=s.assignment and p.position<s.position and p.state!='succeeded')
      order by due limit 3`;
    if (!rows.length) break;
    await Promise.all(rows.map((r) => executeStep(r.id)));
  }
  await db`update assistant_steps s set state='blocked', payload='{}', result='An earlier step needs attention.'
    where state='queued' and exists(select 1 from assistant_steps p where p.assignment=s.assignment and p.position<s.position
    and p.state in ('partial','unverified','failed','blocked','cancelled'))`;
}

export async function history(
  workspace: string,
  user: string,
  manager = false,
) {
  return database()<
    Row[]
  >`select * from assistant_steps where workspace_id=${workspace}
    and (user_id=${user} or (${manager} and audience='customer'))
    order by (state='approval') desc,created_at desc,position limit 80`;
}

export async function automaticStep(ctx: AssistantContext, step: Step) {
  const id = await save(
    ctx.workspaceId,
    ctx.userId,
    ctx.mode,
    step.summary,
    [step],
    new Date(),
    requestId(ctx.workspaceId, ctx.userId, step),
  );
  await executeStep(id + "-0");
  const [row] =
    await database()`select state,result from assistant_steps where assignment=${id}`;
  return {
    data: { state: row.state, result: row.result },
    cards: [
      { title: step.summary, subtitle: row.state, href: "/dashboard/tasks" },
    ],
  };
}

// Only owner opt-ins receive a daily, read-only briefing. Never email customers from a monitor.
export async function dailyBriefings() {
  const db = database();
  await db`insert into assistant_jobs(id,workspace_id,user_id,kind,title,status,result,finished_at)
    select concat('brief-',u.id,'-',(now() at time zone 'UTC')::date),u.workspace_id,u.id,'briefing','Daily check','done',
    concat((select count(*) from appointments a where a.workspace_id=u.workspace_id and a.status='confirmed' and a.starts_at between now() and now()+interval '24 hours'),
      ' bookings in the next 24 hours. ',
      (select count(*) from client_invoices i where i.workspace_id=u.workspace_id and i.status='sent' and i.sent_at < now()-interval '7 days'),
      ' invoices sent over a week ago still marked sent. ',
      (select count(*) from assistant_steps s where s.workspace_id=u.workspace_id and s.state='approval' and (s.user_id=u.id or s.audience='customer')),
      ' approvals waiting.'),now()
    from assistant_rules r join users u on u.workspace_id=r.workspace_id and u.id=r.rules->>'briefOwner'
    where r.audience='private' and u.status='active' and u.role='Owner'
      and extract(hour from now() at time zone 'UTC')>=6
      and not exists(select 1 from assistant_jobs j where j.id=concat('brief-',u.id,'-',(now() at time zone 'UTC')::date))
    on conflict do nothing`;
}

export async function logConfirmed(
  ctx: AssistantContext,
  id: string,
  name: string,
  summary: string,
  data: unknown,
) {
  if (!sql || name === "delegate" || ctx.supporting) return;
  const state = outcome(data);
  const item = data as Record<string, unknown> | null;
  const job = typeof item?.jobId === "string" ? item.jobId : null;
  const receipt = String(
    item?.invoiceId ??
      item?.appointmentId ??
      item?.documentId ??
      item?.status ??
      state,
  ).slice(0, 150);
  await sql`insert into assistant_steps(id,workspace_id,user_id,audience,assignment,position,title,tool,payload,summary,state,result,approved_by,job_id)
    values (${id},${ctx.workspaceId},${ctx.userId},${ctx.mode},${id},0,${name.replaceAll("_", " ")},${name},'{}',${summary.slice(0, 500)},${state},${receipt},${ctx.userId},${job}) on conflict do nothing`;
}
