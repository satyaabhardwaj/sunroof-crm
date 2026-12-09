"use client";
import Link from "next/link";
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeftRight, Check, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { SunrooofBrand } from "./SunrooofBrand";
import { NotificationBell } from "./notification-bell";
import { useDesktopNotifications } from "@/hooks/use-desktop-notifications";
import { ProfileMenu } from "./profile-menu";
import { COMPANY_NAV, DEPARTMENT_NAV, OPERATIONS_NAV, SETTINGS_NAV, TASKS_NAV, type NavItem } from "./nav";
import { OPS } from "@/components/operations/operations-frame";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { SkeletonList } from "@/components/ui/skeleton";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useWorkspace, DEPARTMENTS } from "@/hooks/use-workspace";
import { useUi } from "@/hooks/use-ui-store";
import { useIdleSession } from "@/hooks/use-idle-session";
import { useRealtime } from "@/hooks/use-realtime";
import { cn } from "@/lib/utils";
import type { Department } from "@/types/sunroof";

const todayLong = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long" });

/**
 * The frame every signed-in page shares.
 * Desktop (≥1024 px): powder-blue sidebar as on the sign-in screen (collapsible) + glass top bar. Phone and tablet: top bar + bottom tab bar.
 * Navigation shows only the workspaces the server says this login may open.
 */
export function AppShell({ email, role, children }: { email: string; role: string; children: React.ReactNode }) {
  const path = usePathname() || "/";
  const { data, isError } = useWorkspace();
  const collapsed = useUi((s) => s.sidebarCollapsed);
  const setUser = useUi((s) => s.setUser);
  // Preferences (pinned views, sidebar) belong to the person signed in.
  useEffect(() => setUser(email), [email, setUser]);
  const setCollapsed = useUi((s) => s.setSidebarCollapsed);
  useRealtime();
  useIdleSession();
  useDesktopNotifications();

  const allowed = (data?.departments ?? []).filter((d): d is Department => DEPARTMENTS.includes(d as Department));
  const own = (data?.access && DEPARTMENTS.includes(data.access as Department) ? data.access : allowed[0] ?? "design") as Department;
  const workspaces = allowed.map((d) => DEPARTMENT_NAV[d]);
  const tasksDue = data?.tasks?.toMe.length ?? 0;
  const overdue = data?.tasks?.toMe.filter((t) => t.overdue).length ?? 0;
  // A more specific menu link wins: /sales-head/incentive lights "SM incentives", not also "Sales Head sheet".
  const active = (href: string) => path === href || (path.startsWith(href + "/") && !COMPANY_NAV.some((n) => n.href !== href && n.href.startsWith(href + "/") && path.startsWith(n.href)));
  const current = workspaces.find((w) => active(w.href));
  const many = workspaces.length > 1;
  const router = useRouter();

  // A department login only ever sees its own workspace: /design typed by Accounts goes to /accounts.
  // (The server already scopes the data; this keeps the screen and the data in step.) Admins and readers may open any.
  const section = path.split("/")[1] as Department;
  const access = data?.access as Department | undefined;
  const elsewhere = !!access && DEPARTMENTS.includes(access) && DEPARTMENTS.includes(section) && section !== access;
  useEffect(() => {
    const access = data?.access as Department | undefined;
    // The sales team has no page in this shell (no tasks, no Design): Sameer and each sales manager always go to their own.
    const sales = access === "sales-head" || access === "sales-manager";
    if (access && DEPARTMENTS.includes(access) && (sales || path === "/" || (DEPARTMENTS.includes(section) && section !== access)))
      router.replace(DEPARTMENT_NAV[access].href);
  }, [data?.access, path, section, router]);

  const taskBadge = tasksDue > 0 && (
    <span
      className={cn(
        "tabular ml-auto rounded-full px-1.5 text-caption font-semibold",
        overdue ? "bg-danger text-white dark:text-background" : "bg-accent text-accent-foreground",
      )}
      aria-label={`${tasksDue} for you${overdue ? `, ${overdue} overdue` : ""}`}
    >
      {tasksDue > 99 ? "99+" : tasksDue}
    </span>
  );

  const sideLink = (item: NavItem, extra?: React.ReactNode) => {
    const on = active(item.href);
    const link = (
      <Link
        href={item.href}
        aria-current={on ? "page" : undefined}
        className={cn(
          "side-link flex min-h-10 items-center gap-3 rounded-sm px-3 text-callout transition-colors duration-fast focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
          collapsed && "justify-center px-0",
        )}
      >
        <item.icon className="size-[18px] shrink-0" aria-hidden />
        {collapsed ? <span className="sr-only">{item.label}</span> : <span className="truncate">{item.label}</span>}
        {!collapsed && extra}
      </Link>
    );
    return collapsed ? (
      <Tooltip key={item.href} content={item.label}>
        {link}
      </Tooltip>
    ) : (
      <div key={item.href}>{link}</div>
    );
  };

  const tabLink = (item: NavItem, extra?: React.ReactNode) => {
    const on = active(item.href);
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={on ? "page" : undefined}
        className={cn(
          "relative flex min-h-tap flex-1 flex-col items-center justify-center gap-0.5 rounded-sm text-caption focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
          on ? "font-semibold text-primary" : "text-muted-foreground",
        )}
      >
        <item.icon className="size-[22px]" aria-hidden />
        <span>{item.short ?? item.label}</span>
        {extra && <span className="absolute right-[calc(50%-22px)] top-0.5">{extra}</span>}
      </Link>
    );
  };

  // Until the workspace says whose login this is, and for the sales team (sent on to their own pages), none of this shell
  // shows: a salesperson signing in used to see Design's Tasks for a moment first (owner, 10 Dec 2026).
  if ((!data && !isError) || access === "sales-head" || access === "sales-manager")
    return (
      <div className="grid min-h-dvh place-items-center bg-background" aria-busy="true" aria-label="Opening your workspace">
        <span className="size-6 animate-spin rounded-full border-2 border-muted border-t-foreground motion-reduce:animate-none" />
      </div>
    );

  return (
    <>
      <a
        href="#main"
        className="sr-only z-toast rounded-sm bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Skip to content
      </a>
      <div className="flex min-h-dvh">
        {/* Desktop sidebar */}
        <aside
          className={cn(
            "sidebar-brand sticky top-0 z-nav hidden h-dvh shrink-0 flex-col border-r lg:flex",
            collapsed ? "w-[72px]" : "w-60",
          )}
          aria-label="Main"
        >
          <div className={cn("flex h-16 items-center px-4", collapsed && "justify-center px-0")}>
            <Link href={own ? DEPARTMENT_NAV[own].href : "/"} aria-label="Sunrooof home" className="rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
              {collapsed ? <span className="text-title font-black">S</span> : <SunrooofBrand />}
            </Link>
          </div>
          <nav className="flex flex-1 flex-col gap-1 overflow-y-auto px-3 pb-3" aria-label="Workspaces">
            {!collapsed && workspaces.length > 0 && <p className="side-label px-3 pb-1 pt-2 text-caption font-semibold uppercase tracking-wider">Workspaces</p>}
            {workspaces.map((w) => sideLink(w))}
            {(role === "admin" || role === "reader") && (
              <>
                {!collapsed && <p className="side-label px-3 pb-1 pt-4 text-caption font-semibold uppercase tracking-wider">Company</p>}
                {COMPANY_NAV.map((item) => sideLink(item))}
                {OPS && !collapsed && <p className="side-label px-3 pb-1 pt-4 text-caption font-semibold uppercase tracking-wider">Operations</p>}
                {OPS && OPERATIONS_NAV.map((item) => sideLink(item))}
              </>
            )}
            {!collapsed && <p className="side-label px-3 pb-1 pt-4 text-caption font-semibold uppercase tracking-wider">You</p>}
            {sideLink(TASKS_NAV, taskBadge)}
            {sideLink(SETTINGS_NAV)}
          </nav>
          <div className={cn("p-3", collapsed && "flex justify-center")}>
            <Button
              variant="ghost"
              size={collapsed ? "icon" : "sm"}
              className={cn("side-link", !collapsed && "w-full justify-start")}
              onClick={() => setCollapsed(!collapsed)}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              {collapsed ? <PanelLeftOpen aria-hidden /> : <PanelLeftClose aria-hidden />}
              {!collapsed && "Collapse"}
            </Button>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top bar */}
          <header className="material-glass sticky top-0 z-nav flex h-14 items-center gap-2 border-b px-3 pt-[env(safe-area-inset-top)] sm:px-5 lg:h-16">
            <Link href={own ? DEPARTMENT_NAV[own].href : "/"} aria-label="Sunrooof home" className="flex min-h-tap items-center rounded-sm lg:hidden">
              <SunrooofBrand />
            </Link>
            <div className="hidden min-w-0 lg:block">
              {/* The page shows its own title; the bar only says where you are and the day, quietly. */}
              <p className="truncate text-footnote text-muted-foreground" suppressHydrationWarning>
                <span className="font-medium text-foreground">{current?.label ?? (active("/tasks") ? "Tasks" : active("/settings") ? "Settings" : "Sunrooof")}</span> · {todayLong.format(new Date())}
              </p>
            </div>
            <div className="ml-auto flex items-center gap-1">
              {data?.demo && (
                <span className="mr-1 hidden rounded-full bg-peach px-2 py-0.5 text-caption font-semibold text-peach-foreground sm:inline">Sample data</span>
              )}
              {many && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Switch workspace">
                      <ArrowLeftRight aria-hidden />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuLabel>Open a workspace</DropdownMenuLabel>
                    {workspaces.map((w) => (
                      <DropdownMenuItem key={w.href} asChild>
                        <Link href={w.href} aria-current={active(w.href) ? "page" : undefined}>
                          <w.icon aria-hidden />
                          <span className="flex-1">{w.label}</span>
                          {active(w.href) && <Check aria-hidden />}
                        </Link>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <NotificationBell department={own} />
              <ProfileMenu email={email} role={role} departmentLabel={data?.access === "admin" ? undefined : DEPARTMENT_NAV[own]?.label} />
            </div>
          </header>

          <main id="main" tabIndex={-1} className="min-w-0 flex-1 px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-4 focus:outline-none sm:px-6 lg:px-8 lg:pb-10 lg:pt-6">
            {/* While a department login is sent to its own workspace, never show its data in another layout. */}
            {elsewhere ? <SkeletonList label="Opening your workspace" /> : children}
          </main>
        </div>
      </div>

      {/* Phone and tablet tab bar */}
      <nav
        aria-label="Main"
        className="material-glass fixed inset-x-0 bottom-0 z-nav flex border-t px-2 pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {tabLink(current ?? DEPARTMENT_NAV[own])}
        {tabLink(TASKS_NAV, tasksDue > 0 && (
          <span aria-hidden className={cn("tabular flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold text-white dark:text-background", overdue ? "bg-danger" : "bg-primary")}>
            {tasksDue > 99 ? "99+" : tasksDue}
          </span>
        ))}
        {tabLink(SETTINGS_NAV)}
      </nav>
    </>
  );
}
