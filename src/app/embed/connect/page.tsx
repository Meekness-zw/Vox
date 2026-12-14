import { ParticleOrb } from "@/components/dashboard/particle-orb";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session-cookies";
import { assistantContextFor } from "@/lib/assistant/access";
import { getEmbedByKey, signDropToken } from "@/lib/assistant/embed";
import { HandBack } from "./hand-back";

export const dynamic = "force-dynamic";
export const metadata = { title: "Connect your AI", robots: { index: false, follow: false } };

/**
 * The sign-in pop-up opened by the drop on a client's own dashboard. Runs on
 * Auvryx, so the normal login works; it hands a drop token back to the drop.
 */
export default async function ConnectPage({ searchParams }: { searchParams: Promise<{ key?: string }> }) {
  const { key = "" } = await searchParams;
  const session = await getSession();
  if (!session) redirect(`/login?from=${encodeURIComponent(`/embed/connect?key=${key}`)}`);

  const embed = await getEmbedByKey(key);
  let problem = "";
  if (!embed?.enabled) problem = "This AI drop has been switched off in Auvryx settings.";
  else if (embed.workspaceId !== session.workspaceId) problem = "You're signed in to a different Auvryx business than this dashboard belongs to.";
  else if (!(await assistantContextFor(session))) problem = "Your AI is included from the Growth plan once your bot is live, for owners, admins and bookkeepers.";

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#0b1226] p-6 text-white">
      <div className="max-w-sm text-center">
        <div className="mb-6 flex justify-center"><ParticleOrb size={64} /></div>
        {problem ? (
          <>
            <h1 className="text-lg font-semibold">Can&apos;t connect</h1>
            <p className="mt-2 text-sm text-white/70">{problem}</p>
          </>
        ) : (
          <HandBack token={signDropToken({
            userId: session.userId,
            workspaceId: session.workspaceId,
            key,
            // On a support visit, the drop works for as long as the visit does.
            supportFrom: session.actingAsWorkspace ? session.originalWorkspaceId : undefined,
          })} />
        )}
      </div>
    </main>
  );
}
