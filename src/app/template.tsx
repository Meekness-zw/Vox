/** Re-mount on navigation so the page can ease into view. */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="page-fade-in">{children}</div>;
}
