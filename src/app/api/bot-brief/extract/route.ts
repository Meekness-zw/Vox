import { getSession } from "@/lib/auth/session-cookies";
import { allowRequest } from "@/lib/api-security";
import { extractBriefFromDocument } from "@/lib/python-bot";
import { BRIEF_FIELD_KEYS } from "@/lib/bot-brief";

export const maxDuration = 60;

/** 8MB of raw file, which stays inside the bot service's body limit once base64 adds a third. */
const MAX_BYTES = 8_000_000;

const ACCEPTED = new Map<string, "document" | "image" | "text">([
  ["application/pdf", "document"],
  ["image/png", "image"],
  ["image/jpeg", "image"],
  ["image/webp", "image"],
  ["text/plain", "text"],
  ["text/markdown", "text"],
  ["text/csv", "text"],
]);

/**
 * Reads a document the client already has and returns whatever onboarding
 * answers it contains. Deliberately returns only the fields the document
 * answers: unanswered ones stay blank for the client to complete rather than
 * being filled with a plausible guess.
 */
export async function POST(req: Request) {
  // getSession refreshes the role from the database, so it is authoritative.
  // Split 401 from 403 rather than letting requireWorkspaceManager throw,
  // which an API route would surface as an unhelpful 500.
  const session = await getSession();
  if (!session) return Response.json({ error: "Sign in required." }, { status: 401 });
  if (!["Owner", "Admin"].includes(session.role ?? "")) {
    return Response.json({ error: "Owner or Admin access required." }, { status: 403 });
  }
  // Each read costs a model call, so cap it per workspace rather than per IP.
  if (!(await allowRequest(req, `brief-extract:${session.workspaceId}`, 12))) {
    return Response.json(
      { error: "Too many documents read in a short time. Please wait a minute." },
      { status: 429 }
    );
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ error: "Upload a file to read." }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return Response.json({ error: "Upload a file to read." }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return Response.json(
      { error: "That file is larger than 8MB. Please upload a smaller version." },
      { status: 413 }
    );
  }

  // Browsers send an empty or generic type for some files, so fall back to the
  // extension before rejecting something we can actually read.
  const byExtension = /\.pdf$/i.test(file.name) ? "application/pdf"
    : /\.(png)$/i.test(file.name) ? "image/png"
    : /\.(jpe?g)$/i.test(file.name) ? "image/jpeg"
    : /\.(webp)$/i.test(file.name) ? "image/webp"
    : /\.(txt|md|csv)$/i.test(file.name) ? "text/plain"
    : "";
  const mime = ACCEPTED.has(file.type) ? file.type : byExtension;
  const kind = ACCEPTED.get(mime);
  if (!kind) {
    return Response.json(
      { error: "Upload a PDF, an image, or a text file." },
      { status: 415 }
    );
  }

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await extractBriefFromDocument(
      kind === "text"
        ? { text: buffer.toString("utf8").slice(0, 200_000) }
        : { filename: file.name.slice(0, 300), mimeType: mime, fileBase64: buffer.toString("base64") }
    );
    // Only ever hand back keys the form knows, so a stray key cannot land in a
    // field the client never sees before it is submitted.
    const fields: Record<string, string> = {};
    for (const key of BRIEF_FIELD_KEYS) {
      const value = result.fields[key];
      if (typeof value === "string" && value.trim()) fields[key] = value.trim();
    }
    return Response.json({
      fields,
      filled: Object.keys(fields).length,
      total: BRIEF_FIELD_KEYS.length,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not read that document.";
    return Response.json({ error: message }, { status: 502 });
  }
}
