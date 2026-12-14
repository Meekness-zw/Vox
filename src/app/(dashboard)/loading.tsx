import { AudioLines } from "lucide-react";
export default function DashboardLoading() {
  return (
    <div className="min-h-[60vh] p-4 sm:p-6" role="status" aria-label="Loading dashboard">
      <span className="sr-only">Loading dashboard</span>
      <div className="mx-auto mb-6 flex max-w-6xl items-center gap-3">
        <AudioLines className="text-cobalt motion-safe:animate-pulse" aria-hidden="true" />
        <div className="space-y-2">
          <div className="h-5 w-36 animate-pulse motion-reduce:animate-none rounded-md bg-foreground/10" />
          <div className="h-3 w-56 max-w-[60vw] animate-pulse motion-reduce:animate-none rounded-md bg-foreground/5" />
        </div>
      </div>
      <div className="mx-auto max-w-6xl space-y-5">
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => <div key={i} className="h-28 animate-pulse motion-reduce:animate-none rounded-2xl border border-foreground/5 bg-white/50" />)}
        </div>
        <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
          <div className="h-72 animate-pulse motion-reduce:animate-none rounded-2xl border border-foreground/5 bg-white/45" />
          <div className="h-72 animate-pulse motion-reduce:animate-none rounded-2xl border border-foreground/5 bg-white/45" />
        </div>
        <div className="h-44 animate-pulse motion-reduce:animate-none rounded-2xl border border-foreground/5 bg-white/40" />
      </div>
    </div>
  );
}
