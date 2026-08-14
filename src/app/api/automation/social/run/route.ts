import { runDueSocialPosts } from "@/lib/social-automation";

export const maxDuration = 60;

export async function GET(req: Request) {
  const expected = process.env.CRON_SECRET?.trim();
  if (!expected || req.headers.get("authorization") !== `Bearer ${expected}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    return Response.json(await runDueSocialPosts());
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Publishing job failed." }, { status: 500 });
  }
}
