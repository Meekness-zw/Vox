import { assistantSession } from "@/lib/assistant/request-session";
import { assistantContextFor } from "@/lib/assistant/access";
import { requestVoiceList, type VoiceOption } from "@/lib/python-bot";

/** ElevenLabs' standard voices, used if the account's list can't be fetched. */
const STANDARD: VoiceOption[] = [
  { id: "JBFqnCBsd6RMkjVDRZzb", name: "George", gender: "male", accent: "British", description: "warm", previewUrl: "" },
  { id: "onwK4e9ZLuTAKqWW03F9", name: "Daniel", gender: "male", accent: "British", description: "steady", previewUrl: "" },
  { id: "Xb7hH8MSUJpSbSDYk0k2", name: "Alice", gender: "female", accent: "British", description: "confident", previewUrl: "" },
  { id: "pFZP5JQG7iQjIQuC4Bku", name: "Lily", gender: "female", accent: "British", description: "warm", previewUrl: "" },
  { id: "EXAVITQu4vr4xnSDxMaL", name: "Sarah", gender: "female", accent: "American", description: "soft", previewUrl: "" },
  { id: "FGY2WhTYpPnrIDTdsKH5", name: "Laura", gender: "female", accent: "American", description: "upbeat", previewUrl: "" },
  { id: "nPczCjzI2devNBz1zQrb", name: "Brian", gender: "male", accent: "American", description: "deep", previewUrl: "" },
  { id: "IKne3meq5aSn9XLyUdCD", name: "Charlie", gender: "male", accent: "Australian", description: "casual", previewUrl: "" },
];

/** Voices the user can pick for their AI drop. */
export async function GET(req: Request) {
  const session = await assistantSession(req);
  if (!session) return Response.json({ error: "Please sign in again." }, { status: 401 });
  if (!(await assistantContextFor(session))) return Response.json({ error: "Not available." }, { status: 403 });
  const voices = (await requestVoiceList()) ?? STANDARD;
  return Response.json({ voices }, { headers: { "cache-control": "private, max-age=300" } });
}
