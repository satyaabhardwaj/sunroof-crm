"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { createApiClient } from "@/lib/api-client";
import {
  BadgePercent,
  LayoutDashboard,
  Plus,
  Sheet as SheetIcon,
  Table2,
  History,
  UserRound,
  Users,
} from "lucide-react";
import { NotificationBell } from "@/components/layout/notification-bell";
import { ProfileMenu } from "@/components/layout/profile-menu";
import { useIdleSession } from "@/hooks/use-idle-session";
import { useRealtime } from "@/hooks/use-realtime";
import { cn } from "@/lib/utils";
import { NewOrderDialog } from "./new-order-dialog";
import { RecentChanges } from "./recent-changes";

const TABS = [
  { href: "/sales-head", label: "Master Sheet", icon: SheetIcon },
  { href: "/sales-head/data", label: "Master data", icon: Table2 },
  { href: "/sales-head/sm", label: "Sales managers", icon: Users },
  { href: "/sales-head/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/sales-head/incentive", label: "Incentives", icon: BadgePercent },
];
/** A sales manager's own login sees only their page. */
const SM_TABS = [{ href: "/my-sheet", label: "My sheet", icon: UserRound }];
const api = createApiClient();
const today = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  weekday: "long",
  day: "numeric",
  month: "long",
});

/**
 * Sameer's dashboard (8 Dec 2026): no sidebar. One dark bar on top — the Sunrooof sidebar's look (navy, the sunroom photo faded in,
 * gold for the open page) laid flat — with his four pages and New order. Everything else stays out of his way.
 */
export function SameerShell({
  email,
  role,
  children,
}: {
  email: string;
  role: string;
  children: React.ReactNode;
}) {
  const path = usePathname() || "/sales-head";
  const [newOrder, setNewOrder] = useState(false);
  const [changesOpen, setChangesOpen] = useState(false);
  const router = useRouter();
  // Which pages this login gets: the Sales Head's, or one sales manager's own (backend/sales_sheet.py /api/sales/me).
  const me = useQuery({
    queryKey: ["sales-me"],
    queryFn: async () =>
      (await api.get<{ sm: string | null; canEdit: boolean }>("/api/sales/me"))
        .data,
    staleTime: 300_000,
  });
  const sm = me.data?.sm ?? null;
  // Nothing about who this is shows until the server has said (owner, 10 Dec 2026: on refresh a sales manager saw
  // Sameer's tabs for a moment).
  const known = !!me.data;
  const tabs = !known ? [] : sm ? SM_TABS : TABS;
  const home = sm ? "/my-sheet" : "/sales-head";
  useEffect(() => {
    if (sm && path.startsWith("/sales-head")) router.replace("/my-sheet");
  }, [sm, path, router]);
  useRealtime();
  useIdleSession();
  // The Master Sheet is the whole screen below the top bar (owner, 8 Dec 2026: "no gap at the sides or the bottom, like
  // the whole sheet"): the bar's height is kept in --app-top for it, on any screen and at any text size.
  const fullBleed = path === "/sales-head";
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = header.current;
    if (!el) return;
    const put = () => document.documentElement.style.setProperty("--app-top", el.offsetHeight + "px");
    put();
    const ro = new ResizeObserver(put);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div className="sales-ui relative min-h-dvh bg-background">
      {/* A Sunrooof photo behind the whole page (owner, 10 Dec 2026: "the backdrop on the main screen, not the top bar"). */}
      <div aria-hidden className="page-photo" />
      <header ref={header} className="sticky top-0 z-30 print:hidden">
        {/* A translucent material the page scrolls under (Apple's floating chrome); solid when less transparency is asked for. */}
        <div className="glass-bar relative overflow-hidden text-white">
          <div className="relative mx-auto flex max-w-[1800px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:h-[76px] sm:flex-nowrap sm:py-0 lg:px-6">
            <Link
              href={home}
              className="flex shrink-0 items-center gap-3 rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#e3b04b]"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/brand/sunrooof-logo-white.png"
                alt="Sunrooof"
                className="h-[22px] w-auto drop-shadow-[0_1px_8px_rgba(0,0,0,0.4)]"
              />
              <span className="hidden border-l border-white/20 pl-3 text-footnote text-white/70 empty:hidden md:inline">
                {!known ? "" : sm ? "Sales manager" : "Sales Head"}
              </span>
            </Link>
            {/* A page's own header (a sales manager's name and month) sits here, in the bar (top-slot.tsx). */}
            <div id="topbar-page" className="flex min-w-0 shrink items-center gap-3 empty:hidden" />
            <span aria-hidden className="flex-1 sm:hidden" />
            <nav
              aria-label="Sales"
              className={cn("order-last flex min-w-0 basis-full items-center gap-1 overflow-x-auto sm:order-none sm:flex-1 sm:basis-auto", sm && "hidden")}
            >
              {tabs.map((t) => {
                const on =
                  t.href === "/sales-head"
                    ? path === "/sales-head"
                    : path.startsWith(t.href);
                return (
                  <Link
                    key={t.href}
                    href={t.href}
                    aria-current={on ? "page" : undefined}
                    className={cn(
                      "flex h-9 shrink-0 items-center gap-2 rounded-full px-3.5 text-callout transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#e3b04b]",
                      on
                        ? "bg-white/[.12] font-semibold text-[#f2c66d] shadow-[inset_0_0_0_1px_rgba(242,198,109,0.35)]"
                        : "text-white/75 hover:bg-white/[.08] hover:text-white",
                    )}
                  >
                    <t.icon aria-hidden className="size-4" />
                    {t.label}
                  </Link>
                );
              })}
            </nav>
            {role !== "assigned" && (
              // Admins and readers come here from the main app; Sameer himself has only these pages.
              <Link
                href="/accounts"
                className="hidden rounded-full px-3 py-1.5 text-footnote text-white/75 hover:bg-white/[.08] hover:text-white 2xl:inline"
              >
                All workspaces
              </Link>
            )}
            <span className="hidden text-footnote text-white/60 2xl:inline">
              {today.format(new Date())}
            </span>
            {/* The page's search, at the top (each page puts its own here: bottom-search.tsx). */}
            <div id="topbar-search" className={cn("order-[90] flex min-w-0 basis-full justify-center empty:hidden sm:order-none sm:basis-auto", sm ? "sm:flex-1" : "sm:w-[min(420px,32vw)] sm:flex-none sm:shrink")} />
            {me.data?.canEdit && (
              <button
                type="button"
                onClick={() => setNewOrder(true)}
                aria-label="New order"
                className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[#f2c66d] px-3 text-callout sm:px-4 font-semibold text-[#1b1a14] hover:bg-[#f5d184] focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
              >
                <Plus aria-hidden className="size-4" /> <span className="hidden sm:inline">New order</span>
              </button>
            )}
            <div className="flex shrink-0 items-center gap-1 [&_button]:text-white">
              <div id="topbar-tools" className="flex items-center empty:hidden" />
              <button
                type="button"
                onClick={() => setChangesOpen(true)}
                aria-label="Recent changes (view only)"
                title="Recent changes"
                className="grid size-9 place-items-center rounded-full text-white/80 hover:bg-white/[.08] hover:text-white"
              >
                <History aria-hidden className="size-[18px]" />
              </button>
              <NotificationBell department="sales-head" />
              <ProfileMenu
                email={email}
                role={role}
                departmentLabel={sm ? "Sales manager · " + sm : "Sales Head"}
              />
            </div>
          </div>
        </div>
      </header>
      <main className={fullBleed ? undefined : "mx-auto max-w-[1800px] px-3 pb-12 pt-4 lg:px-6"}>
        {known && !(sm && path.startsWith("/sales-head")) ? children : null}
      </main>
      <NewOrderDialog open={newOrder} onClose={() => setNewOrder(false)} />
      <RecentChanges open={changesOpen} onClose={() => setChangesOpen(false)} />
    </div>
  );
}
