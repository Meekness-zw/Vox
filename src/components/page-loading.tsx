import { ParticleOrb } from "@/components/dashboard/particle-orb";

export function PageLoading({ label }: { label: string }) {
  return (
    <div
      role="status"
      className="flex min-h-[48svh] flex-col items-center justify-center gap-5 text-sm text-muted-foreground"
    >
      <ParticleOrb size={74} state="thinking" />
      {label}
    </div>
  );
}
