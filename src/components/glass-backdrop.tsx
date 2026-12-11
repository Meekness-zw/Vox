/**
 * Soft colour behind a page, so the frosted glass panels have something to
 * blur. Fixed, so it stays put while the page scrolls. Used by the marketing
 * site, the sign-in pages and the dashboards so they all share one feel.
 */
export function GlassBackdrop() {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <div className="absolute -left-40 top-[10%] size-[40rem] rounded-full bg-cobalt/25 blur-[120px]" />
      <div className="absolute -right-32 top-[45%] size-[36rem] rounded-full bg-signal/40 blur-[120px]" />
      <div className="absolute bottom-[-12rem] left-[30%] size-[34rem] rounded-full bg-[#8fb2ff]/30 blur-[120px]" />
    </div>
  );
}
