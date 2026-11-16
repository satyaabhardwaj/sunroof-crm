"use client";
import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { StagePill } from "@/components/ui/stage-pill";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UrgencyDot } from "@/components/orders/order-filter-bar";
import { designerName } from "@/hooks/use-orders";
import { formatDay, todayIST } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { addDays, amountDue, dueItems, nextDue, urgencyOf, type DueItem } from "@/lib/order-due";
import { cn } from "@/lib/utils";
import type { Order, Workspace } from "@/types/sunroof";

type Open = (o: Order) => void;

/* ---------- List ---------- */

export function OrderList({ orders, ws, onOpen }: { orders: Order[]; ws: Workspace; onOpen: Open }) {
  const columns = useMemo<ColumnDef<Order, unknown>[]>(
    () => [
      {
        header: "Client", accessorKey: "client",
        cell: ({ row: { original: o } }) => (
          <span className="flex min-w-36 items-center gap-2">
            <UrgencyDot urgency={urgencyOf(nextDue(o)?.date)} />
            <span className="grid">
              <span className="truncate font-medium">{o.client}</span>
              <span className="tabular truncate text-caption text-muted-foreground">{o.reference}{o.area ? ` · ${o.area}` : ""}</span>
            </span>
          </span>
        ),
      },
      { header: "Stage", id: "stage", accessorFn: (o) => o.stageInfo?.step ?? 0, cell: ({ row: { original: o } }) => o.stageInfo && <StagePill stageKey={o.stageInfo.key} label={o.stageInfo.label} step={o.stageInfo.step} /> },
      { header: "Designer", id: "designer", accessorFn: (o) => designerName(ws, o.designerId) },
      { header: "Next due", id: "next", accessorFn: (o) => nextDue(o)?.label ?? "", cell: ({ getValue }) => <span className="text-muted-foreground">{(getValue() as string) || "—"}</span> },
      {
        header: "Due date", id: "due", accessorFn: (o) => nextDue(o)?.date ?? "9999",
        cell: ({ row: { original: o } }) => {
          const date = nextDue(o)?.date;
          const u = urgencyOf(date);
          return <span className={cn("tabular whitespace-nowrap", u === "overdue" && "font-medium text-danger", u === "soon" && "font-medium text-warning")}>{formatDay(date)}</span>;
        },
      },
      { header: "Amount due", id: "amount", accessorFn: (o) => amountDue(o) ?? 0, meta: { align: "right" }, cell: ({ row }) => formatMoney(amountDue(row.original)) },
    ],
    [ws],
  );
  return <DataTable caption="Orders" data={orders} columns={columns} onRowClick={onOpen} rowHeight={48} rowLabel={(o) => `Open ${o.client}, ${o.reference}`} />;
}

/* ---------- Calendar ---------- */

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const monthFmt = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", month: "long", year: "numeric" });
/** Monday of the week holding `day` (dates are plain YYYY-MM-DD, so UTC maths is safe). */
const weekStart = (day: string) => addDays(day, -((new Date(day + "T00:00:00Z").getUTCDay() + 6) % 7));

/** Each order sits on its next due date. Month shows a grid; week shows the seven days in full. */
export function OrderCalendar({ orders, onOpen }: { orders: Order[]; onOpen: Open }) {
  const today = todayIST();
  const [mode, setMode] = useState<"month" | "week">("month");
  const [cursor, setCursor] = useState(today);
  const [picked, setPicked] = useState(today);

  const { byDay, undated } = useMemo(() => {
    const byDay = new Map<string, { order: Order; item: DueItem }[]>();
    let undated = 0;
    for (const order of orders) {
      const item = nextDue(order, today);
      if (!item) undated++;
      else byDay.set(item.date, [...(byDay.get(item.date) ?? []), { order, item }]);
    }
    return { byDay, undated };
  }, [orders, today]);

  const monthFirst = cursor.slice(0, 8) + "01";
  const start = mode === "week" ? weekStart(cursor) : weekStart(monthFirst);
  const count = mode === "week" ? 7 : 42;
  const days = Array.from({ length: count }, (_, i) => addDays(start, i));
  const move = (dir: 1 | -1) => {
    if (mode === "week") return setCursor(addDays(cursor, 7 * dir));
    const d = new Date(monthFirst + "T00:00:00Z");
    d.setUTCMonth(d.getUTCMonth() + dir);
    setCursor(d.toISOString().slice(0, 10));
  };
  const title = mode === "week" ? `${formatDay(days[0])} – ${formatDay(days[6])}` : monthFmt.format(new Date(monthFirst + "T00:00:00Z"));

  const entry = ({ order: o, item }: { order: Order; item: DueItem }) => (
    <button key={o.id} type="button" onClick={() => onOpen(o)} title={`${o.client} · ${item.label}`} className="flex w-full min-w-0 items-center gap-1.5 rounded-sm bg-surface-2 px-2 py-1 text-left text-footnote hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:min-h-tap">
      <UrgencyDot urgency={urgencyOf(item.date, today)} />
      <span className="min-w-0 flex-1 truncate"><span className="font-medium">{o.client}</span> <span className="text-muted-foreground">· {item.label}</span></span>
    </button>
  );

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center">
          <Button variant="ghost" size="icon" aria-label={`Previous ${mode}`} onClick={() => move(-1)}><ChevronLeft aria-hidden /></Button>
          <Button variant="ghost" size="icon" aria-label={`Next ${mode}`} onClick={() => move(1)}><ChevronRight aria-hidden /></Button>
        </div>
        <h2 className="text-headline" aria-live="polite">{title}</h2>
        <Button variant="ghost" size="sm" onClick={() => (setCursor(today), setPicked(today))}>Today</Button>
        <Tabs value={mode} onValueChange={(v) => setMode(v as "month" | "week")} className="ml-auto">
          <TabsList aria-label="Calendar range">
            <TabsTrigger value="month">Month</TabsTrigger>
            <TabsTrigger value="week">Week</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {mode === "week" ? (
        <div className="grid gap-2 lg:grid-cols-7">
          {days.map((d, i) => {
            const list = byDay.get(d) ?? [];
            return (
              <section key={d} aria-label={formatDay(d)} className={cn("grid content-start gap-1.5 rounded-lg border border-border bg-surface p-2 lg:min-h-48", d === today && "border-primary")}>
                <h3 className={cn("flex items-baseline gap-1.5 px-1 text-footnote text-muted-foreground", d === today && "font-semibold text-primary")}>
                  {WEEKDAYS[i]} <span className="tabular">{formatDay(d)}</span>
                </h3>
                {list.length ? list.map(entry) : <p className="px-1 text-caption text-muted-foreground">Nothing due</p>}
              </section>
            );
          })}
        </div>
      ) : (
        <>
          <div className="overflow-hidden rounded-lg border border-border bg-surface">
            <div className="grid grid-cols-7 border-b border-border bg-surface-2 text-center text-caption font-semibold text-muted-foreground">
              {WEEKDAYS.map((w) => <span key={w} className="py-2">{w}</span>)}
            </div>
            <div className="grid grid-cols-7">
              {days.map((d) => {
                const list = byDay.get(d) ?? [];
                const out = d.slice(0, 7) !== monthFirst.slice(0, 7);
                const worst = list.some((e) => urgencyOf(e.item.date, today) === "overdue") ? "overdue" : list.some((e) => urgencyOf(e.item.date, today) === "soon") ? "soon" : null;
                return (
                  <div key={d} className={cn("relative min-h-12 border-b border-r border-border p-1 [&:nth-child(7n)]:border-r-0 sm:min-h-28", out && "bg-background/60", picked === d && "bg-accent/60")}>
                    <button
                      type="button"
                      onClick={() => setPicked(d)}
                      aria-pressed={picked === d}
                      aria-label={`${formatDay(d)}, ${list.length} due`}
                      className="flex w-full items-center justify-center gap-1 rounded-sm py-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring sm:justify-start sm:px-1 [@media(pointer:coarse)]:min-h-tap sm:[@media(pointer:coarse)]:min-h-0"
                    >
                      <span className={cn("tabular flex size-6 items-center justify-center rounded-full text-footnote", out && "text-muted-foreground", d === today && "bg-primary font-semibold text-primary-foreground")}>{Number(d.slice(8))}</span>
                      {list.length > 0 && (
                        <span className="flex items-center gap-1 sm:hidden">
                          <UrgencyDot urgency={worst} />
                          <span className="tabular text-caption text-muted-foreground">{list.length}</span>
                        </span>
                      )}
                    </button>
                    <div className="hidden gap-1 sm:grid">
                      {list.slice(0, 3).map(entry)}
                      {list.length > 3 && <button type="button" onClick={() => setPicked(d)} className="rounded-sm px-2 text-left text-caption text-primary hover:underline">+{list.length - 3} more</button>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <section aria-label={`Due on ${formatDay(picked)}`} className="grid gap-1.5">
            <h3 className="text-footnote font-semibold text-muted-foreground">{picked === today ? "Today" : formatDay(picked)}</h3>
            {(byDay.get(picked) ?? []).length ? byDay.get(picked)!.map(entry) : <p className="text-callout text-muted-foreground">Nothing due on this day.</p>}
          </section>
        </>
      )}
      {undated > 0 && <p className="text-footnote text-muted-foreground">{undated} order{undated === 1 ? " has" : "s have"} no upcoming date and {undated === 1 ? "is" : "are"} not on the calendar. See List.</p>}
    </div>
  );
}

/* ---------- Timeline ---------- */

const KIND_STYLE: Record<DueItem["kind"], [string, string]> = {
  task: ["Task", "bg-primary"],
  measurement: ["Measurement", "bg-sky"],
  pdi: ["PDI", "bg-info"],
  dispatch: ["Dispatch", "bg-warning"],
  install: ["Installation", "bg-peach"],
  handover: ["Handover", "bg-success"],
};

/** One row per order with its key dates on a shared axis (two weeks back to the last date, at least 60 days). */
export function OrderTimeline({ orders, onOpen }: { orders: Order[]; onOpen: Open }) {
  const today = todayIST();
  const rows = useMemo(() => orders.map((order) => ({ order, items: dueItems(order) })), [orders]);
  const start = addDays(today, -14);
  const last = rows.flatMap((r) => r.items.map((i) => i.date)).sort().at(-1) ?? today;
  const end = last > addDays(today, 60) ? addDays(last, 7) : addDays(today, 60);
  const span = (Date.parse(end) - Date.parse(start)) / 86400000;
  const at = (day: string) => Math.min(100, Math.max(0, ((Date.parse(day) - Date.parse(start)) / 86400000 / span) * 100));
  const ticks = Array.from({ length: Math.floor(span / 14) + 1 }, (_, i) => addDays(start, i * 14));

  return (
    <div className="grid gap-3">
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted-foreground" aria-label="Legend">
        {Object.values(KIND_STYLE).map(([label, color]) => (
          <li key={label} className="flex items-center gap-1.5"><span aria-hidden className={cn("size-2.5 rounded-full", color)} />{label}</li>
        ))}
        <li className="flex items-center gap-1.5"><span aria-hidden className="h-3 w-px bg-primary/60" />Today</li>
        <li className="flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-full outline outline-2 outline-danger" />Overdue</li>
      </ul>
      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        <div className="min-w-[720px]">
          <div className="flex border-b border-border bg-surface-2">
            <div className="w-40 shrink-0 px-3 py-2 text-footnote font-semibold text-muted-foreground sm:w-52">Client</div>
            <div className="relative h-9 flex-1">
              {ticks.map((t) => <span key={t} className="tabular absolute top-2 -translate-x-1/2 whitespace-nowrap text-caption text-muted-foreground first:translate-x-0" style={{ left: `${at(t)}%` }}>{formatDay(t)}</span>)}
            </div>
          </div>
          {rows.map(({ order: o, items }) => (
            <div key={o.id} className="flex border-b border-border last:border-0">
              <button type="button" onClick={() => onOpen(o)} className="grid w-40 shrink-0 px-3 py-1.5 text-left hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring sm:w-52">
                <span className="truncate text-callout font-medium">{o.client}</span>
                <span className="truncate text-caption text-muted-foreground">{o.stageInfo?.label ?? o.reference}</span>
              </button>
              <div className="relative flex-1">
                <span aria-hidden className="absolute inset-y-0 w-px bg-primary/40" style={{ left: `${at(today)}%` }} />
                <span aria-hidden className="absolute inset-x-0 top-1/2 h-px bg-border" />
                {items.length === 0 && <span className="absolute left-2 top-1/2 -translate-y-1/2 bg-surface px-1 text-caption text-muted-foreground">No dates yet</span>}
                {items.map((i, n) => (
                  <span
                    key={n}
                    title={`${i.label} · ${formatDay(i.date)}`}
                    className={cn("absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-surface", KIND_STYLE[i.kind][1], i.date < today && i.kind !== "install" && i.kind !== "handover" && "outline outline-2 outline-danger")}
                    style={{ left: `${at(i.date)}%` }}
                  >
                    <span className="sr-only">{i.label}, {formatDay(i.date)}</span>
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
