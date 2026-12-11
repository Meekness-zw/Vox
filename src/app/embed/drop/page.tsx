import { notFound } from "next/navigation";
import { getEmbedByKey, verifyEmbedProof } from "@/lib/assistant/embed";
import { EmbedDrop } from "./embed-drop";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

/** The drop inside a client's own admin dashboard (loaded in our iframe). */
export default async function EmbedDropPage({ searchParams }: { searchParams: Promise<{ key?: string; proof?: string }> }) {
  const { key = "", proof = "" } = await searchParams;
  const embed = await getEmbedByKey(key);
  if (!embed?.enabled || !verifyEmbedProof(proof, key, embed.domains)) notFound();
  return (
    <>
      <style>{`html,body{background:transparent!important;overflow:hidden}`}</style>
      <EmbedDrop embedKey={key} />
    </>
  );
}
