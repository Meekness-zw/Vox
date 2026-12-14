"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Bot,
  MessagesSquare,
  BookOpen,
  Send,
  CalendarClock,
  Receipt,
  Files,
  Settings,
  CreditCard,
  LifeBuoy,
  LogOut,
  ClipboardPlus,
  Rocket,
  ShieldCheck,
  Boxes,
  UsersRound,
  Activity,
  BriefcaseBusiness,
  ChartNoAxesCombined,
  Presentation,
  Lock,
} from "lucide-react";
import { Logo } from "@/components/logo";
import { logout } from "@/lib/auth/actions";
import { cn } from "@/lib/utils";

const nav = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/dashboard/meeting", label: "Meeting room", icon: Presentation, businessAi: true },
  { href: "/dashboard/agents", label: "Agents", icon: Bot },
  { href: "/dashboard/conversations", label: "Team Inbox", icon: MessagesSquare },
  { href: "/dashboard/appointments", label: "Appointments", icon: CalendarClock },
  { href: "/dashboard/invoices", label: "Invoices", icon: Receipt, businessAi: true },
  { href: "/dashboard/documents", label: "Documents", icon: Files, businessAi: true },
  { href: "/dashboard/knowledge", label: "Knowledge Base", icon: BookOpen },
  { href: "/dashboard/business", label: "Business Copilot", icon: BriefcaseBusiness, businessAi: true },
  { href: "/dashboard/strategy", label: "Growth Studio", icon: ChartNoAxesCombined, businessAi: true },
  { href: "/dashboard/sms", label: "SMS Messaging", icon: Send },
];

const secondary = [
  { href: "/dashboard/tasks", label: "Tasks & permissions", icon: ClipboardPlus },
  { href: "/dashboard/settings", label: "Settings", icon: Settings },
  { href: "/dashboard/billing", label: "Billing", icon: CreditCard },
];

function SidebarItem({ href, label, icon: Icon, active, locked = false }: {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  active: boolean;
  /** Business AI page on a Starter plan: still listed, opens the upgrade screen. */
  locked?: boolean;
}) {
  return <Link href={href} aria-current={active ? "page" : undefined} title={locked ? "Business AI: upgrade to Growth" : undefined} className={cn("flex items-center gap-3 rounded-full px-3.5 py-2 text-sm font-medium transition-colors", active ? "liquid-glass-dark" : "text-muted-foreground hover:bg-white/70 hover:text-foreground")}><Icon className="size-4" />{label}{locked && <Lock className="ml-auto size-3.5 opacity-60" aria-label="Locked" />}</Link>;
}

function MobileSidebarItem({ href, label, icon: Icon, active }: {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  active: boolean;
}) {
  return <Link href={href} aria-current={active ? "page" : undefined} className={cn("flex min-w-20 flex-col items-center justify-center gap-1 px-2 py-2 text-[10px] font-medium", active ? "text-ink" : "text-muted-foreground")}><Icon className="size-4" /><span className="max-w-20 truncate">{label}</span></Link>;
}

export function Sidebar({
  user,
  role,
  admin = false,
  businessAi = false,
  supporting = false,
}: {
  user: { name: string; email: string };
  role?: string;
  admin?: boolean;
  /** Whether the workspace's plan includes the Business AI. */
  businessAi?: boolean;
  /** The Auvryx admin is inside this client's workspace: show the setup checklist. */
  supporting?: boolean;
}) {
  const pathname = usePathname();
  const initials = user.name
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const isActive = (href: string, exact?: boolean) =>
    exact ? pathname === href : pathname === href || pathname.startsWith(href + "/");
  const visibleNav = nav.filter((item) => {
    if (item.href === "/dashboard/business" || item.href === "/dashboard/strategy" || item.href === "/dashboard/meeting") return ["Owner", "Admin", "Bookkeeper"].includes(role ?? "");
    if (item.href === "/dashboard/conversations") return ["Owner", "Admin", "Agent"].includes(role ?? "");
    return true;
  });
  const adminNav = admin ? [
    { href: "/dashboard/admin/operations", label: "Operations", icon: Activity },
    { href: "/dashboard/admin/clients", label: "Users", icon: UsersRound },
    { href: "/dashboard/admin/bots", label: "Bots", icon: Boxes },
    { href: "/dashboard/admin/requests", label: "Build queue", icon: ShieldCheck },
  ] : [];

  return (
    // The rail is pinned to the viewport so it stays put while the page
    // scrolls. `self-start` stops the flex row stretching it, which would
    // otherwise leave `sticky` no room to travel within.
    <><aside className="sticky top-0 hidden h-screen w-72 shrink-0 self-start p-3 lg:block">
      <div className="glass flex h-full flex-col overflow-hidden rounded-[1.75rem]">
      <div className="flex h-16 shrink-0 items-center border-b border-border px-6">
        <Logo />
      </div>
      <nav className="min-h-0 flex-1 space-y-1 overflow-y-auto p-3">
        {supporting && <SidebarItem href="/dashboard/setup" label="Setup" icon={Rocket} active={isActive("/dashboard/setup")} />}
        <SidebarItem href="/dashboard/request-bot" label="Request a bot" icon={ClipboardPlus} active={isActive("/dashboard/request-bot")} />
        {visibleNav.map((item) => (
          <SidebarItem key={item.href} {...item} active={isActive(item.href, item.exact)} locked={Boolean(item.businessAi) && !businessAi} />
        ))}
        {admin && <>
          <SidebarItem href="/dashboard/admin/operations" label="Operations" icon={Activity} active={isActive("/dashboard/admin/operations")} />
          <SidebarItem href="/dashboard/admin/clients" label="Users & subscriptions" icon={UsersRound} active={isActive("/dashboard/admin/clients")} />
          <SidebarItem href="/dashboard/admin/bots" label="Bot administration" icon={Boxes} active={isActive("/dashboard/admin/bots")} />
          <SidebarItem href="/dashboard/admin/requests" label="Bot build queue" icon={ShieldCheck} active={isActive("/dashboard/admin/requests")} />
        </>}
        <div className="px-3 pb-1 pt-5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Account
        </div>
        {secondary.map((item) => (
          <SidebarItem key={item.href} {...item} active={isActive(item.href)} />
        ))}
      </nav>
      <div className="shrink-0 border-t border-border p-3">
        <a
          href="mailto:support@vox.ai"
          className="flex items-center gap-3 rounded-full px-3.5 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-white/70 hover:text-foreground"
        >
          <LifeBuoy className="size-4" />
          Support
        </a>
        <div className="mt-2 flex items-center gap-2.5 rounded-2xl border border-white/70 bg-white/50 p-2.5">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-ink text-xs font-semibold text-white">
            {initials || "U"}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium">{user.name}</div>
            <div className="truncate text-xs text-muted-foreground">
              {user.email}
            </div>
          </div>
          <form action={logout}>
            <button
              type="submit"
              title="Sign out"
              className="liquid-glass flex size-8 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
            >
              <LogOut className="size-4" />
            </button>
          </form>
        </div>
      </div>
      </div>
    </aside>
    <nav aria-label="Mobile dashboard navigation" className="glass fixed inset-x-2 bottom-2 z-50 flex h-16 overflow-x-auto rounded-[1.5rem] px-1 lg:hidden">
      {supporting && <MobileSidebarItem href="/dashboard/setup" label="Setup" icon={Rocket} active={isActive("/dashboard/setup")} />}
      <MobileSidebarItem href="/dashboard/request-bot" label="Request bot" icon={ClipboardPlus} active={isActive("/dashboard/request-bot")} />
      {visibleNav.map((item) => <MobileSidebarItem key={item.href} {...item} active={isActive(item.href, item.exact)} />)}
      {adminNav.map((item) => <MobileSidebarItem key={item.href} {...item} active={isActive(item.href)} />)}
      {secondary.map((item) => <MobileSidebarItem key={item.href} {...item} active={isActive(item.href)} />)}
    </nav></>
  );
}
