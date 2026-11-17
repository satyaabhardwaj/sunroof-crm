"use client";
import { useRouter } from "next/navigation";
import { Bell, BellRing, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState } from "@/components/ui/states";
import { useDesktopNotificationSetting } from "@/hooks/use-desktop-notifications";
import { useHideNotices, useMarkSeen, useNotifications } from "@/hooks/use-notifications";
import { useUi } from "@/hooks/use-ui-store";
import { formatRelative } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { Notice } from "@/types/sunroof";

/**
 * The bell (as in the Magppie CRM): Work and Payments, newest first, a red count of unseen lines.
 * Opening it clears the count; a cross removes one line; Clear all empties a column. Only for you.
 */
export function NotificationBell({ department }: { department: string }) {
  const { work, payments, unread, data } = useNotifications();
  const seen = useMarkSeen();
  const hide = useHideNotices();
  const router = useRouter();
  const openOrder = useUi((s) => s.openOrder);
  const writable = data?.writable !== false;
  const desktop = useDesktopNotificationSetting();

  const go = (n: Notice) => {
    if (!data?.orders.some((o) => o.id === n.orderId)) return;
    openOrder(n.orderId);
    router.push("/" + (data.department || department));
  };

  const column = (items: Notice[], name: "work" | "payments", empty: string) => (
    <TabsContent value={name} className="mt-0">
      {items.length ? (
        <>
          <ul className="max-h-[min(60dvh,28rem)] divide-y divide-border overflow-y-auto overscroll-contain" aria-label={name === "work" ? "Work notifications" : "Payment notifications"}>
            {items.map((n) => (
              <li key={n.id} className="group flex items-start gap-2 px-3 py-2.5">
                <span aria-hidden className={cn("mt-2 size-2 shrink-0 rounded-full", n.unread ? "bg-primary" : "bg-transparent")} />
                <button
                  type="button"
                  onClick={() => go(n)}
                  className="min-w-0 flex-1 rounded-sm text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <span className={cn("block text-callout", n.unread && "font-medium")}>{n.text}</span>
                  <span className="mt-0.5 block text-footnote text-muted-foreground">
                    {n.reference && <span className="tabular">{n.reference} · </span>}
                    <time dateTime={n.at}>{formatRelative(n.at)}</time>
                    {n.unread && <span className="sr-only"> · new</span>}
                  </span>
                </button>
                {writable && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="-mr-1 size-9 shrink-0 text-muted-foreground"
                    aria-label={`Remove: ${n.text}`}
                    onClick={() => hide.mutate({ ids: [n.id] })}
                  >
                    <X aria-hidden />
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {writable && (
            <div className="border-t border-border p-2 text-right">
              <Button variant="ghost" size="sm" onClick={() => hide.mutate({ column: name })}>
                Clear all {name === "work" ? "work" : "payment"} notifications
              </Button>
            </div>
          )}
        </>
      ) : (
        <EmptyState className="m-3 border-0 py-8" title="You are up to date" description={empty} />
      )}
    </TabsContent>
  );

  return (
    <Popover onOpenChange={(open) => open && unread > 0 && writable && seen.mutate()}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={unread ? `Notifications, ${unread} new` : "Notifications"}>
          <Bell aria-hidden />
          {unread > 0 && (
            <span className="tabular absolute right-1 top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-danger px-1 text-[11px] font-semibold leading-none text-white dark:text-background">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent aria-label="Notifications">
        <Tabs defaultValue={work.length || !payments.length ? "work" : "payments"}>
          <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
            <p className="text-headline">Notifications</p>
            <TabsList aria-label="Notification type">
              <TabsTrigger value="work">Work {work.length > 0 && <span className="tabular text-muted-foreground">{work.length}</span>}</TabsTrigger>
              <TabsTrigger value="payments">Payments {payments.length > 0 && <span className="tabular text-muted-foreground">{payments.length}</span>}</TabsTrigger>
            </TabsList>
          </div>
          {column(work, "work", "Changes on your orders and work that reaches you appear here.")}
          {column(payments, "payments", "Payments to verify and payment decisions appear here.")}
          {desktop.state === "off" && (
            <div className="flex items-center gap-2 border-t border-border px-3 py-2 text-footnote text-muted-foreground">
              <BellRing className="size-4 shrink-0" aria-hidden />
              <span className="flex-1">Get these as laptop notifications too.</span>
              <Button size="sm" variant="outline" onClick={() => void desktop.turnOn()}>Turn on</Button>
            </div>
          )}
        </Tabs>
      </PopoverContent>
    </Popover>
  );
}
