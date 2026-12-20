"use client";

import { useRef } from "react";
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
  ListChecks,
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
  Plus,
  Menu,
  X,
} from "lucide-react";
import { Logo } from "@/components/logo";
import { logout } from "@/lib/auth/actions";

const nav = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard, exact: true },
  {
    href: "/dashboard/meeting",
    label: "Meeting room",
    icon: Presentation,
    businessAi: true,
  },
  { href: "/dashboard/follow-ups", label: "Quote follow-ups", icon: ListChecks, businessAi: true },
  { href: "/dashboard/agents", label: "Agents", icon: Bot },
  {
    href: "/dashboard/conversations",
    label: "Team Inbox",
    icon: MessagesSquare,
  },
  {
    href: "/dashboard/appointments",
    label: "Appointments",
    icon: CalendarClock,
  },
  {
    href: "/dashboard/invoices",
    label: "Invoices",
    icon: Receipt,
    businessAi: true,
  },
  {
    href: "/dashboard/documents",
    label: "Documents",
    icon: Files,
    businessAi: true,
  },
  { href: "/dashboard/knowledge", label: "Knowledge Base", icon: BookOpen },
  {
    href: "/dashboard/business",
    label: "Business Copilot",
    icon: BriefcaseBusiness,
    businessAi: true,
  },
  {
    href: "/dashboard/strategy",
    label: "Growth Studio",
    icon: ChartNoAxesCombined,
    businessAi: true,
  },
  { href: "/dashboard/sms", label: "SMS Messaging", icon: Send },
];

const secondary = [
  {
    href: "/dashboard/tasks",
    label: "Tasks & permissions",
    icon: ClipboardPlus,
  },
  { href: "/dashboard/settings", label: "Settings", icon: Settings },
  { href: "/dashboard/billing", label: "Billing", icon: CreditCard },
];

function SidebarItem({
  href,
  label,
  icon: Icon,
  active,
  locked = false,
}: {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  active: boolean;
  /** Business AI page on a Starter plan: still listed, opens the upgrade screen. */
  locked?: boolean;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      title={locked ? "Business AI: upgrade to Growth" : undefined}
      className="ws-item"
    >
      <Icon className="size-4" />
      {label}
      {locked && (
        <Lock className="ml-auto size-3.5 opacity-60" aria-label="Locked" />
      )}
    </Link>
  );
}

export function Sidebar({
  user,
  role,
  admin = false,
  businessAi = false,
  supporting = false,
  quoteReview = false,
}: {
  user: { name: string; email: string };
  role?: string;
  admin?: boolean;
  /** Whether the workspace's plan includes the Business AI. */
  businessAi?: boolean;
  /** The Auvryx admin is inside this client's workspace: show the setup checklist. */
  supporting?: boolean;
  quoteReview?: boolean;
}) {
  const pathname = usePathname();
  const initials = user.name
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const isActive = (href: string, exact?: boolean) =>
    exact
      ? pathname === href
      : pathname === href || pathname.startsWith(href + "/");
  const finance = ["Owner", "Admin", "Bookkeeper"].includes(role ?? "");
  const visibleNav = nav.filter((item) => {
    if (item.href === "/dashboard/follow-ups") return quoteReview && businessAi;
    if (["/dashboard/invoices", "/dashboard/documents"].includes(item.href)) return finance;
    if (
      item.href === "/dashboard/business" ||
      item.href === "/dashboard/strategy" ||
      item.href === "/dashboard/meeting"
    )
      return ["Owner", "Admin", "Bookkeeper"].includes(role ?? "");
    if (item.href === "/dashboard/conversations")
      return ["Owner", "Admin", "Agent"].includes(role ?? "");
    return true;
  });
  const adminNav = admin
    ? [
        {
          href: "/dashboard/admin/operations",
          label: "Operations",
          icon: Activity,
        },
        {
          href: "/dashboard/admin/clients",
          label: "Users & subscriptions",
          icon: UsersRound,
        },
        {
          href: "/dashboard/admin/bots",
          label: "Bot administration",
          icon: Boxes,
        },
        {
          href: "/dashboard/admin/requests",
          label: "Bot build queue",
          icon: ShieldCheck,
        },
      ]
    : [];

  const menu = useRef<HTMLDialogElement>(null);
  const shortcuts = visibleNav.filter((item) => !item.businessAi).slice(0, 4);
  const navigation = (
    <>
      <nav aria-label="Workspace" className="ws-links">
        <Link href="/dashboard/request-bot" className="ws-request">
          <Plus size={17} />
          Request a bot
        </Link>
        {supporting && (
          <SidebarItem
            href="/dashboard/setup"
            label="Setup"
            icon={Rocket}
            active={isActive("/dashboard/setup")}
          />
        )}
        {[false, true].map((business) => (
          <div key={String(business)}>
            <p>{business ? "Business AI" : "Workspace"}</p>
            {visibleNav
              .filter((item) => Boolean(item.businessAi) === business)
              .map((item) => (
                <SidebarItem
                  key={item.href}
                  {...item}
                  active={isActive(item.href, item.exact)}
                  locked={business && !businessAi}
                />
              ))}
          </div>
        ))}
        {admin && (
          <>
            <p>Administration</p>
            {adminNav.map((item) => (
              <SidebarItem
                key={item.href}
                {...item}
                active={isActive(item.href)}
              />
            ))}
          </>
        )}
        <p>Account</p>
        {secondary.filter(item => item.href !== "/dashboard/billing" || (finance && !supporting)).map((item) => (
          <SidebarItem key={item.href} {...item} active={isActive(item.href)} />
        ))}
        <a className="ws-item" href="mailto:support@vox.ai">
          <LifeBuoy size={16} />
          Support
        </a>
      </nav>
      <div className="ws-user">
        <span>{initials || "U"}</span>
        <Link href="/dashboard/settings" className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{user.name}</div>
          <div className="truncate text-xs text-muted-foreground">
            {user.email}
          </div>
        </Link>
        <form action={logout}>
          <button
            type="submit"
            title="Sign out"
            aria-label="Sign out"
            className="p-2"
          >
            <LogOut size={17} />
          </button>
        </form>
      </div>
    </>
  );
  return (
    <>
      <aside className="ws-rail hidden lg:flex">
        <div className="ws-brand">
          <Logo className="av-logo" />
        </div>
        {navigation}
      </aside>
      <nav
        className="ws-dock lg:hidden"
        aria-label="Mobile dashboard navigation"
      >
        {shortcuts.map(({ href, label, icon: Icon, exact }) => (
          <Link
            key={href}
            href={href}
            aria-current={isActive(href, exact) ? "page" : undefined}
          >
            <Icon size={19} />
            {label === "Appointments" ? "Bookings" : label}
          </Link>
        ))}
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => menu.current?.showModal()}
        >
          <Menu size={19} />
          Menu
        </button>
      </nav>
      <dialog
        ref={menu}
        aria-label="Dashboard menu"
        className="ws-menu"
        onClick={(e) => {
          if (
            e.target === e.currentTarget ||
            (e.target as Element).closest("a")
          )
            menu.current?.close();
        }}
      >
        <div className="ws-rail">
          <div className="ws-brand">
            <Logo className="av-logo" />
            <button
              type="button"
              aria-label="Close menu"
              onClick={() => menu.current?.close()}
              className="p-2"
            >
              <X size={20} />
            </button>
          </div>
          {navigation}
        </div>
      </dialog>
    </>
  );
}
