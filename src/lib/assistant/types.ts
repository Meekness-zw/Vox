import type { UiAction } from "./ui-tools";

/** Who the orb is talking to. */
export type AssistantMode = "client" | "admin";

export type AssistantContext = {
  mode: AssistantMode;
  /** The signed-in person's own workspace. */
  workspaceId: string;
  userId: string;
  email: string;
  name: string;
  role: string;
  /** The Auvryx admin helping this business (a support visit), not one of its own people. */
  supporting?: boolean;
  embedded?: boolean;
  /** On the business's own website: the page the drop sits on, as they see it now. */
  host?: HostPage;
};

/** A page of the business's own system, read by the drop's script on that page. */
export type HostPage = { url: string; title: string; text: string };

/** A record the AI pulled up, shown as a card the user can open. */
export type AssistantCard = { title: string; subtitle?: string; href?: string };

export type ToolResult = {
  /** What the AI is told. Keep it small: it goes to the AI provider. */
  data: unknown;
  /** What the user sees. */
  cards?: AssistantCard[];
  /** Something to do on screen straight away, e.g. start a download. */
  ui?: UiAction;
};

export type AssistantTool = {
  name: string;
  description: string;
  /** JSON schema for the arguments. */
  parameters: { type: "object"; properties: Record<string, unknown>; required?: string[] };
  /** "write" tools require confirmation or an explicit automatic rule. */
  kind: "read" | "write";
  /** Deletes or can't be undone: needs an explicit "confirm", not just "yeah". */
  destructive?: boolean;
  run: (ctx: AssistantContext, args: Record<string, unknown>) => Promise<ToolResult>;
  /**
   * For write tools: check the arguments and say, in plain words, exactly
   * what will happen. Throws if the request is invalid.
   */
  describe?: (ctx: AssistantContext, args: Record<string, unknown>) => Promise<string>;
};

export type AssistantPending = { token: string; summary: string; destructive?: boolean };
