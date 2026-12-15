import type { Agent } from "./types";

export type BotMessage = { role: "user" | "assistant"; content: string };
export type PythonBotAction = {
  name:
    | "check_availability"
    | "book_appointment"
    | "create_invoice"
    | "create_business_document";
  arguments: Record<string, unknown>;
};
export type PythonBotReply = { reply: string; action?: PythonBotAction };

const baseUrl = () =>
  (process.env.VOX_BOT_SERVICE_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");

function headers() {
  const token = process.env.VOX_BOT_SERVICE_TOKEN;
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export async function requestPythonReply(input: {
  workspaceId: string;
  agent: Agent;
  messages: BotMessage[];
  knowledge?: string;
  presentation?: string;
  channel?: "voice" | "chat" | "whatsapp" | "sms";
}): Promise<PythonBotReply> {
  const channel = input.channel ?? (input.agent.type === "voice" ? "voice" : "chat");
  // Messaging providers expect webhook responses promptly. Voice and dashboard
  // requests can tolerate a little longer because they have their own caller UI.
  const timeoutMs = channel === "whatsapp" || channel === "sms" ? 12_000 : 28_000;
  let response: Response;
  try {
    response = await fetch(`${baseUrl()}/v1/reply`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        workspace_id: input.workspaceId,
        agent: input.agent,
        messages: input.messages,
        knowledge: input.knowledge ?? "",
        presentation: input.presentation ?? "",
        channel,
      }),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (error) {
    throw new Error(
      `The Python bot engine is unavailable at ${baseUrl()}. Start bot-service before testing an agent.`,
      { cause: error }
    );
  }
  if (!response.ok) {
    throw new Error(`Python bot engine returned ${response.status}: ${await response.text()}`);
  }
  const result = (await response.json()) as {
    reply?: string;
    action?: PythonBotAction;
  };
  if (!result.reply?.trim() && !result.action) {
    throw new Error("Python bot engine returned neither a reply nor an action.");
  }
  return { reply: result.reply?.trim() ?? "", action: result.action };
}

export type BuildBotInput = {
  businessName: string;
  industry: string;
  description: string;
  services: string;
  businessHours: string;
  languages: string;
  tone: string;
  escalation: string;
};

export type BuiltBot = {
  name: string;
  personality: string;
  greeting: string;
  systemPrompt: string;
  knowledge: string;
};

export async function requestPythonBuild(input: BuildBotInput): Promise<BuiltBot> {
  const response = await fetch(`${baseUrl()}/v1/build`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({
      business_name: input.businessName,
      industry: input.industry,
      description: input.description,
      services: input.services,
      business_hours: input.businessHours,
      languages: input.languages,
      tone: input.tone,
      escalation: input.escalation,
    }),
    signal: AbortSignal.timeout(28_000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Python bot build failed (${response.status}).`);
  const result = (await response.json()) as Record<string, string>;
  return {
    name: result.name,
    personality: result.personality,
    greeting: result.greeting,
    systemPrompt: result.system_prompt,
    knowledge: result.knowledge,
  };
}

export type PythonBusinessAnalysis = {
  title: string;
  report: string;
  sources: { title: string; url: string }[];
  model: string;
};

export async function requestBusinessAnalysis(input: {
  kind: "swot" | "sales_research";
  businessContext: string;
  query: string;
  financialSummary: string;
}): Promise<PythonBusinessAnalysis> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl()}/v1/business-analysis`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        kind: input.kind,
        business_context: input.businessContext,
        query: input.query,
        financial_summary: input.financialSummary,
      }),
      signal: AbortSignal.timeout(90_000),
      cache: "no-store",
    });
  } catch (error) {
    throw new Error("The Python business research service is unavailable.", { cause: error });
  }
  if (!response.ok) {
    await response.text();
    throw new Error(
      response.status === 503
        ? "Business research is not configured on the Python service. Add OPENAI_API_KEY on Railway."
        : `Business research could not be completed (service status ${response.status}). Try again or check the Railway logs.`
    );
  }
  const result = await response.json() as PythonBusinessAnalysis;
  if (!result.report?.trim()) throw new Error("Business research returned an empty report.");
  const sources = Array.isArray(result.sources)
    ? result.sources.flatMap((source) => {
        try {
          const url = new URL(String(source?.url ?? ""));
          if (url.protocol !== "https:" && url.protocol !== "http:") return [];
          return [{
            title: String(source?.title ?? "Source").trim().slice(0, 300) || "Source",
            url: url.toString(),
          }];
        } catch {
          return [];
        }
      }).slice(0, 30)
    : [];
  return {
    title: String(result.title || "Business analysis").trim().slice(0, 300),
    report: result.report.trim(),
    sources,
    model: String(result.model || "unknown").slice(0, 100),
  };
}

export type StrategistSource = { title: string; url: string };
export type StrategistAnswer = {
  reply: string;
  sources: StrategistSource[];
  model: string;
};

/**
 * Private strategy chat for a workspace owner. Context must already be
 * aggregated by the caller: this never carries customer-level ledger rows or
 * contact records off the platform.
 */
export async function requestStrategistReply(input: {
  messages: BotMessage[];
  businessContext: string;
  financialSummary?: string;
  operationsSummary?: string;
  allowWebSearch?: boolean;
}): Promise<StrategistAnswer> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl()}/v1/strategist`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        messages: input.messages,
        business_context: input.businessContext,
        financial_summary: input.financialSummary ?? "",
        operations_summary: input.operationsSummary ?? "",
        allow_web_search: Boolean(input.allowWebSearch),
      }),
      signal: AbortSignal.timeout(90_000),
      cache: "no-store",
    });
  } catch (error) {
    throw new Error("The business strategist service is unavailable.", { cause: error });
  }
  if (!response.ok) {
    await response.text();
    throw new Error(
      response.status === 503
        ? "The strategist is not configured on the Python service. Add OPENAI_API_KEY on Railway."
        : `The strategist could not answer (service status ${response.status}).`
    );
  }
  const result = await response.json() as {
    reply?: string;
    sources?: { title?: string; url?: string }[];
    model?: string;
  };
  if (!result.reply?.trim()) throw new Error("The strategist returned an empty reply.");
  const sources = Array.isArray(result.sources)
    ? result.sources.flatMap((source) => {
        try {
          const url = new URL(String(source?.url ?? ""));
          if (url.protocol !== "https:" && url.protocol !== "http:") return [];
          return [{ title: String(source?.title ?? "Source").slice(0, 300), url: url.toString() }];
        } catch {
          return [];
        }
      })
    : [];
  return { reply: result.reply.trim(), sources, model: String(result.model ?? "") };
}

export type ExtractedBrief = { fields: Record<string, string>; model: string };

/**
 * Reads a client's own document (PDF, image or text) and returns the
 * onboarding answers it contains. Fields the document does not answer are
 * simply absent, which the form shows as still needing the client.
 */
export async function extractBriefFromDocument(input: {
  filename?: string;
  mimeType?: string;
  fileBase64?: string;
  text?: string;
}): Promise<ExtractedBrief> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl()}/v1/extract-brief`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        filename: input.filename ?? "",
        mime_type: input.mimeType ?? "",
        file_base64: input.fileBase64 ?? "",
        text: input.text ?? "",
      }),
      signal: AbortSignal.timeout(120_000),
      cache: "no-store",
    });
  } catch (error) {
    throw new Error("The document reader is unavailable right now.", { cause: error });
  }
  if (!response.ok) {
    await response.text();
    throw new Error(
      response.status === 503
        ? "Document reading is not configured. Add OPENAI_API_KEY on the bot service."
        : "We couldn't read that document. Try a clearer file, or fill the form in yourself."
    );
  }
  const result = (await response.json()) as Partial<ExtractedBrief>;
  return { fields: result.fields ?? {}, model: result.model ?? "" };
}

export type AssistantToolSpec = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};
export type AssistantTurnMessage = { role: "user" | "assistant"; content: string };

/**
 * One turn of the dashboard Business AI (the orb). The caller supplies the
 * tools it is willing to run; the bot service only picks one or answers.
 */
export async function requestAssistantTurn(input: {
  system: string;
  messages: AssistantTurnMessage[];
  tools: AssistantToolSpec[];
  voice: boolean;
  depth?: "fast" | "deep";
  signal?: AbortSignal;
}): Promise<{ reply: string; action?: { name: string; arguments: Record<string, unknown> } }> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl()}/v1/assistant`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ ...input, signal: undefined }),
      signal: input.signal ? AbortSignal.any([input.signal, AbortSignal.timeout(65_000)]) : AbortSignal.timeout(65_000),
      cache: "no-store",
    });
  } catch (error) {
    throw new Error("Your AI is unavailable right now. Please try again shortly.", { cause: error });
  }
  if (!response.ok) {
    console.error("Assistant engine error", response.status, (await response.text()).slice(0, 300));
    throw new Error("Your AI could not answer just now. Please try again.");
  }
  const result = (await response.json()) as {
    reply?: string;
    action?: { name: string; arguments: Record<string, unknown> } | null;
  };
  return { reply: result.reply?.trim() ?? "", action: result.action ?? undefined };
}

export type AssistantAction = { name: string; arguments: Record<string, unknown> };

/**
 * The orb, streamed. `onText` gets the words as they are written, so the
 * browser can show and speak them straight away. Lookups the AI asks for
 * come back together at the end so they can run side by side.
 *
 * Falls back to the one-shot endpoint if the bot service is older.
 */
export async function streamAssistantTurn(
  input: { system: string; messages: AssistantTurnMessage[]; tools: AssistantToolSpec[]; voice: boolean; depth?: "fast" | "deep"; signal?: AbortSignal },
  onText: (delta: string) => void,
): Promise<{ text: string; actions: AssistantAction[] }> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl()}/v1/assistant/stream`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ ...input, signal: undefined }),
      signal: input.signal ? AbortSignal.any([input.signal, AbortSignal.timeout(65_000)]) : AbortSignal.timeout(65_000),
      cache: "no-store",
    });
  } catch (error) {
    throw new Error("Your AI is unavailable right now. Please try again shortly.", { cause: error });
  }
  if (response.status === 404 || response.status === 405) {
    const result = await requestAssistantTurn(input);
    if (result.reply) onText(result.reply);
    return { text: result.reply, actions: result.action ? [result.action] : [] };
  }
  if (!response.ok || !response.body) {
    console.error("Assistant stream error", response.status, (await response.text()).slice(0, 300));
    throw new Error("Your AI could not answer just now. Please try again.");
  }

  let text = "";
  let actions: AssistantAction[] = [];
  let buffer = "";
  const decoder = new TextDecoder();
  const handle = (line: string) => {
    if (!line.trim()) return;
    let event: { type?: string; delta?: string; actions?: AssistantAction[]; message?: string };
    try { event = JSON.parse(line); } catch { return; }
    if (event.type === "text" && event.delta) {
      text += event.delta;
      onText(event.delta);
    } else if (event.type === "actions" && Array.isArray(event.actions)) {
      actions = event.actions;
    } else if (event.type === "error") {
      throw new Error("Your AI could not answer just now. Please try again.");
    }
  };
  const reader = response.body.getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    lines.forEach(handle);
  }
  handle(buffer + decoder.decode());
  return { text: text.trim(), actions };
}

/** A quick live web search: news, markets, an industry. */
export async function requestWebSearch(query: string, context = ""): Promise<{ answer: string; sources: { title: string; url: string }[] }> {
  let response: Response;
  try {
    response = await fetch(`${baseUrl()}/v1/web-search`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ query: query.slice(0, 500), context: context.slice(0, 2000) }),
      signal: AbortSignal.timeout(45_000),
      cache: "no-store",
    });
  } catch (error) {
    throw new Error("Web search is unavailable right now.", { cause: error });
  }
  if (response.status === 404) throw new Error("Web search isn't switched on yet (the bot service needs updating).");
  if (!response.ok) throw new Error("The web search didn't work just now.");
  const result = (await response.json()) as { answer?: string; sources?: { title: string; url: string }[] };
  return { answer: result.answer ?? "", sources: result.sources ?? [] };
}

/** MP3 speech from the bot service's ElevenLabs account. */
export function requestBotSpeech(text: string, voiceId = "", speed = 1) {
  return fetch(`${baseUrl()}/v1/tts`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ text, voiceId, speed }),
    signal: AbortSignal.timeout(30_000),
    cache: "no-store",
  });
}

export type VoiceSession = { token: string; voiceId: string; model: string };

/**
 * A single-use ElevenLabs token for the orb's live voice. The website mints
 * it itself if it has the key; otherwise the bot service does.
 */
/** The drop's default voices: Jessica for clients, Charlie for the Auvryx admin. */
export const DEFAULT_ASSISTANT_VOICE = { client: "cgSgspJ2msm6clMCkdW9", admin: "IKne3meq5aSn9XLyUdCD" };

/**
 * A single-use ElevenLabs token for live transcription (Scribe realtime):
 * the drop streams the microphone straight to ElevenLabs with it.
 */
export async function requestListenToken(): Promise<string | null> {
  const key = process.env.ELEVENLABS_API_KEY?.trim();
  try {
    const response = key
      ? await fetch("https://api.elevenlabs.io/v1/single-use-token/realtime_scribe", {
          method: "POST",
          headers: { "xi-api-key": key },
          signal: AbortSignal.timeout(8_000),
          cache: "no-store",
        })
      : await fetch(`${baseUrl()}/v1/voice/listen-token`, {
          method: "POST",
          headers: headers(),
          signal: AbortSignal.timeout(8_000),
          cache: "no-store",
        });
    if (!response.ok) return null;
    const { token } = (await response.json()) as { token?: string };
    return token || null;
  } catch {
    return null;
  }
}

/** The voice the AI uses until the business picks its own. */
export function defaultAssistantVoiceId(mode: "client" | "admin" = "client") {
  return (mode === "admin"
    ? process.env.ELEVENLABS_ADMIN_VOICE_ID?.trim()
    : process.env.ELEVENLABS_ASSISTANT_VOICE_ID?.trim()) || DEFAULT_ASSISTANT_VOICE[mode];
}

export async function requestVoiceToken(mode: "client" | "admin" = "client"): Promise<VoiceSession | null> {
  const key = process.env.ELEVENLABS_API_KEY?.trim();
  const voiceId = defaultAssistantVoiceId(mode);
  if (key) {
    const response = await fetch("https://api.elevenlabs.io/v1/single-use-token/tts_websocket", {
      method: "POST",
      headers: { "xi-api-key": key },
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    if (!response.ok) return null;
    const { token } = (await response.json()) as { token?: string };
    return token
      ? { token, voiceId, model: process.env.ELEVENLABS_ASSISTANT_MODEL?.trim() || "eleven_flash_v2_5" }
      : null;
  }
  try {
    const response = await fetch(`${baseUrl()}/v1/voice/token?mode=${mode}`, {
      method: "POST",
      headers: headers(),
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
    });
    if (!response.ok) return null;
    const session = (await response.json()) as Partial<VoiceSession>;
    return session.token && session.voiceId && session.model ? (session as VoiceSession) : null;
  } catch {
    return null;
  }
}

export type VoiceOption = {
  id: string;
  name: string;
  gender: string;
  accent: string;
  description: string;
  previewUrl: string;
};

/** The voices in the ElevenLabs account (via the bot service, which has the key). */
export async function requestVoiceList(): Promise<VoiceOption[] | null> {
  try {
    const response = await fetch(`${baseUrl()}/v1/voices`, {
      headers: headers(),
      signal: AbortSignal.timeout(10_000),
      next: { revalidate: 600 },
    });
    if (!response.ok) return null;
    const { voices } = (await response.json()) as { voices?: VoiceOption[] };
    return Array.isArray(voices) ? voices : null;
  } catch {
    return null;
  }
}

export async function requestRealtimeAnswer(input: {
  sdp: string; instructions: string; voice: string; speed: number;
  duplex: boolean; demo: boolean; opening: string; patience?: "fast" | "natural" | "patient";
}, signal: AbortSignal) {
  const response = await fetch(`${baseUrl()}/v1/voice/realtime`, {
    method: "POST", headers: headers(), body: JSON.stringify(input), cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(13500)]),
  });
  if (!response.ok) return null;
  const { sdp, protocol } = await response.json();
  return typeof sdp === "string" && sdp.startsWith("v=0")
    ? { sdp, protocol: protocol === "live" ? "live" : "realtime" } : null;
}

/** Recent warnings and errors from the bot service, newest first. */
export async function botServiceLogs(search?: string): Promise<{ at: string; level: string; message: string }[]> {
  const response = await fetch(`${baseUrl()}/v1/logs?${new URLSearchParams({ search: search ?? "" })}`, {
    headers: headers(), cache: "no-store", signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error(`The bot service answered with ${response.status}.`);
  return ((await response.json()) as { entries: { at: string; level: string; message: string }[] }).entries;
}
