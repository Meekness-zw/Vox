import { addAuditEvent } from "@/lib/repository";
import { callConnectedSystem, listConnectedSystems } from "@/lib/connected-systems";
import { oneOf, scope, text } from "./tools";
import type { AssistantTool } from "./types";

/**
 * The business's other software, through its API (Settings → Connected
 * systems). Looking things up is free; changes need their OK every time.
 */

function args2(args: Record<string, unknown>) {
  const query = args.query && typeof args.query === "object" ? Object.fromEntries(
    Object.entries(args.query as Record<string, unknown>).slice(0, 20).map(([k, v]) => [k.slice(0, 60), String(v).slice(0, 500)]),
  ) : undefined;
  return {
    system: text(args, "system", { required: true, max: 100 })!,
    path: text(args, "path", { required: true, max: 500 })!,
    query,
  };
}

const theirSystems: AssistantTool = {
  name: "their_systems",
  kind: "read",
  description: "The business's other software you can reach (their own admin system, stock, bookings…), with what's in each and how to ask it. Check this before saying you can't see something in their systems.",
  parameters: { type: "object", properties: {} },
  async run(ctx, args) {
    const workspaceId = await scope(ctx, args);
    const systems = await listConnectedSystems(workspaceId);
    return {
      data: systems.length
        ? systems.map((s) => ({ system: s.name, address: s.baseUrl, whatsThere: s.about, canChange: s.allowChanges }))
        : "None connected yet. The owner can connect one in Settings → Connected systems (its API address, what's there, and a key).",
    };
  },
};

const systemLookup: AssistantTool = {
  name: "system_lookup",
  kind: "read",
  description: "Look something up in one of the business's connected systems (an API GET). Use their_systems first to see what's there and which paths to use.",
  parameters: {
    type: "object",
    properties: {
      system: { type: "string", description: "The system's name" },
      path: { type: "string", description: "Path under the system's address, e.g. orders or customers/42" },
      query: { type: "object", description: "Query parameters, e.g. {\"status\": \"open\"}" },
    },
    required: ["system", "path"],
  },
  async run(ctx, args) {
    const workspaceId = await scope(ctx, args);
    const result = await callConnectedSystem(workspaceId, { ...args2(args), method: "GET" });
    return { data: result };
  },
};

const systemChange: AssistantTool = {
  name: "system_change",
  kind: "write",
  description: "Change something in one of the business's connected systems (an API POST, PUT, PATCH or DELETE), if they allowed changes. Say exactly what will change.",
  parameters: {
    type: "object",
    properties: {
      system: { type: "string" },
      method: { type: "string", enum: ["POST", "PUT", "PATCH", "DELETE"] },
      path: { type: "string" },
      query: { type: "object" },
      body: { type: "object", description: "The JSON to send" },
      summary: { type: "string", description: "In plain words, what this changes" },
    },
    required: ["system", "method", "path", "summary"],
  },
  async describe(ctx, args) {
    await scope(ctx, args);
    const method = oneOf(args, "method", ["POST", "PUT", "PATCH", "DELETE"] as const, true)!;
    const { system, path } = args2(args);
    return `${text(args, "summary", { required: true, max: 400 })} (${method} ${path} on ${system}${method === "DELETE" ? ", which can't be undone" : ""}).`;
  },
  async run(ctx, args) {
    const workspaceId = await scope(ctx, args);
    const method = oneOf(args, "method", ["POST", "PUT", "PATCH", "DELETE"] as const, true)!;
    const call = args2(args);
    const result = await callConnectedSystem(workspaceId, { ...call, method, body: args.body });
    await addAuditEvent(workspaceId, ctx.email, "connected_system.changed_by_assistant", { system: call.system, method, path: call.path, status: result.status });
    return { data: result };
  },
};

export const systemsTools = [theirSystems, systemLookup, systemChange];
