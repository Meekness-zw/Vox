import { createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { allowRequest, bodyTooLarge } from "@/lib/api-security";
import { requestPythonReply, type BotMessage } from "@/lib/python-bot";
import {
  conversationStyle,
  speechSpeed,
  styleGuidance,
} from "@/lib/conversation-style";
import { DEMO_SECONDS, DEMO_GREETING, DEMO_LIMIT } from "@/lib/company-demo";
import { plans } from "@/lib/pricing";

export const maxDuration = 30;
const cookie = "auvryx_trial";
const cooldown = 15 * 60;
const key =
  process.env.SESSION_SECRET?.trim() ||
  process.env.VOX_BOT_SERVICE_TOKEN?.trim() ||
  (process.env.NODE_ENV !== "production" ? "local-demo-only" : "");
const knowledge = [
  "Auvryx builds custom AI assistants for businesses. Add your FAQs, prices and policies, set tone and boundaries, then connect your channels. Customers can reach you through calls, web chat, SMS and supported WhatsApp integrations. The team inbox lets people take over.",
  "On Growth and above, the private assistant helps the owner delegate work, review reports in the meeting room and manage invoices, cash flow and marketing. Owners set permissions and approvals. A public visitor can try this short conversation, compare plans at /pricing and create a free account at /signup to request a custom bot. Paid plans are monthly in USD. No guaranteed financial outcomes.",
  ...plans.map((p) =>
    [
      p.name,
      p.priceLabel,
      p.tagline,
      ...p.features,
      ...(p.upcoming ?? []).map((f) => "Upcoming only: " + f),
    ].join(". "),
  ),
].join("\n");

function sign(value: string) {
  return createHmac("sha256", key)
    .update("company-demo-v1:" + value)
    .digest("hex");
}
function valid(value: string, signature: unknown) {
  return (
    typeof signature === "string" &&
    /^[0-9a-f]{64}$/.test(signature) &&
    timingSafeEqual(Buffer.from(sign(value)), Buffer.from(signature))
  );
}
function session(req: NextRequest) {
  const [raw, mac] = req.cookies.get(cookie)?.value.split(".") ?? [];
  if (!key || !raw || !/^\d{13}$/.test(raw) || !valid(raw, mac)) return null;
  const elapsed = Math.max(0, Math.floor((Date.now() - Number(raw)) / 1000));
  if (elapsed >= cooldown) return null;
  return { raw, seconds: Math.max(0, DEMO_SECONDS - elapsed) };
}
function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
export function GET(req: NextRequest) {
  return json({ seconds: session(req)?.seconds ?? null });
}

function fallback(text: string) {
  if (/price|pricing|cost|plans?|how much|budget/i.test(text))
    return "Starter is $99 a month for calls, chat and bookings. If you’d like to delegate work or review your numbers with me, Growth starts at $439 a month. Pro is $799 for higher volumes.";
  if (/approv|permission|control|limit/i.test(text))
    return "You choose what your assistant can do. For example, it could prepare an invoice for you to check before anything goes out.";
  if (
    /task|hand off|delegate|invoice|report|bookkeep|help|benefit|offer|what (do|can)|business/i.test(
      text,
    )
  )
    return "Imagine starting the day with a quick conversation about your bookings and cash flow, then handing off a quote for review. That’s what the Business AI on Growth can help with.";
  if (/customer|phone|call|book|appointment|message|chat/i.test(text))
    return "When you’re busy, Auvryx can answer calls, explain your services and book appointments. Your team can step into the conversation from one inbox.";
  if (/start|set up|sign up/i.test(text))
    return "Create a free account and request your own bot. You can give it your business details and decide what it’s allowed to do.";
  return "I’m here to show you around Auvryx. Would you like to explore what you could delegate, how approvals work or which plan fits?";
}

export async function POST(req: NextRequest) {
  if (!key) return json({ error: "Demo unavailable" }, 503);
  if (bodyTooLarge(req, 24000)) return json({}, 413);
  const body = await req.json().catch(() => null);
  const active = session(req);
  if (body?.action === "start") {
    if (active)
      return json({ seconds: active.seconds }, active.seconds ? 200 : 410);
    if (!(await allowRequest(req, "demo-start", 4))) return json({}, 429);
    const raw = String(Date.now());
    const response = json({ seconds: DEMO_SECONDS });
    response.cookies.set(cookie, raw + "." + sign(raw), {
      path: "/api/company-demo",
      maxAge: cooldown,
      httpOnly: true,
      sameSite: "strict",
      secure: process.env.NODE_ENV === "production",
    });
    return response;
  }
  if (!active?.seconds) return json({ seconds: 0 }, 410);
  if (
    typeof body?.question !== "string" ||
    !body.question.trim() ||
    body.question.length > DEMO_LIMIT
  )
    return json({}, 400);
  if (!(await allowRequest(req, "company-demo", 15))) return json({}, 429);
  // Accept only a transcript returned by this room. No agent, role or tenant input.
  const history: BotMessage[] = body.thread ?? [];
  if (
    !Array.isArray(history) ||
    (history.length && !valid(active.raw + JSON.stringify(history), body.proof))
  )
    return json({}, 400);
  const question = body.question.trim();
  const messages: BotMessage[] = [
    ...history,
    { role: "user", content: question },
  ];
  const style = conversationStyle(messages);
  const result = await requestPythonReply({
    workspaceId: "public_auvryx",
    channel: body.voice === true ? "voice" : "chat",
    agent: {
      id: "company_guide",
      name: "Auvryx",
      type: "voice",
      status: "active",
      createdAt: "2026-01-01",
      greeting: DEMO_GREETING,
      language: "English and Shona",
      businessHours: "Online",
      escalation: "Refer to the website.",
      personality:
        "Warm, lively and quick-witted when invited, calm about real concerns.",
      systemPrompt:
        "You are Auvryx, a public guide to Auvryx products. Only answer questions about Auvryx, its benefits, workflows, plans and getting started. Use only the supplied facts. Redirect unrelated requests briefly. Do not perform tasks, collect private information or claim access to any account. No tools are available.",
    },
    messages,
    knowledge,
    presentation: styleGuidance(style),
  }).catch(() => null);
  if (!session(req)?.seconds) return json({ seconds: 0 }, 410);
  const reply =
    result?.reply && !result.action && result.reply.length <= 900
      ? result.reply
      : fallback(question);
  const thread: BotMessage[] = [
    ...messages,
    { role: "assistant" as const, content: reply },
  ].slice(-12);
  return json({
    reply,
    thread,
    proof: sign(active.raw + JSON.stringify(thread)),
    seconds: session(req)?.seconds ?? 0,
    speed: speechSpeed(style.pace),
  });
}
