import Link from "next/link";
import { Bell, Search } from "lucide-react";
import { requireSession } from "@/lib/auth/session-cookies";
import { getUnreadNotificationCount } from "@/lib/repository";

function initials(name: string, email: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length) {
    return parts
      .slice(0, 2)
      .map((part) => part[0])
      .join("")
      .toUpperCase();
  }
  return email.slice(0, 2).toUpperCase();
}

export async function Topbar({
  title,
  search = "",
  showSearch = true,
}: {
  title: string;
  search?: string;
  showSearch?: boolean;
}) {
  const session = await requireSession();
  const userInitials = initials(session.name, session.email);
  const inboxAccess = ["Owner", "Admin", "Agent"].includes(session.role ?? "");
  const unreadNotifications = inboxAccess
    ? await getUnreadNotificationCount(session.workspaceId, session.userId)
    : 0;

  return (
    <header className="glass sticky top-3 z-30 mx-3 mt-3 flex h-16 items-center justify-between rounded-full pl-6 pr-3 sm:mx-4 lg:ml-0">
      <h1 className="text-lg font-semibold">{title}</h1>
      <div className="flex items-center gap-3">
        {showSearch && <form action="/dashboard/conversations" method="get" role="search" className="hidden items-center gap-2 rounded-full border border-white/70 bg-white/60 px-4 py-2 text-sm focus-within:ring-2 focus-within:ring-ring sm:flex">
          <Search className="size-4 text-muted-foreground" aria-hidden="true" />
          <label htmlFor="conversation-search" className="sr-only">Search conversations</label>
          <input
            id="conversation-search"
            name="q"
            type="search"
            defaultValue={search}
            maxLength={100}
            placeholder="Search conversations…"
            className="w-48 bg-transparent text-foreground outline-none placeholder:text-muted-foreground lg:w-56"
          />
        </form>}
        {inboxAccess && <Link
          href="/dashboard/conversations?view=all"
          aria-label={`View Team Inbox${unreadNotifications ? `, ${unreadNotifications} unread notification${unreadNotifications === 1 ? "" : "s"}` : ""}`}
          title="Team Inbox notifications"
          className="liquid-glass relative flex size-10 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
        >
          <Bell className="size-4" aria-hidden="true" />
          {unreadNotifications > 0 && (
            <span className="absolute -right-1.5 -top-1.5 flex min-w-5 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold leading-5 text-white">
              {unreadNotifications > 99 ? "99+" : unreadNotifications}
            </span>
          )}
        </Link>}
        <Link
          href="/dashboard/settings"
          aria-label={`Open account settings for ${session.name || session.email}`}
          title={session.name || session.email}
          className="liquid-glass-dark flex size-10 items-center justify-center rounded-full text-sm font-medium"
        >
          {userInitials}
        </Link>
      </div>
    </header>
  );
}
