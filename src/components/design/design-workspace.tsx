"use client";
import { useMemo } from "react";
import { CalendarDays, Check, ChevronDown, Columns3, GanttChart, LayoutGrid, List, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { SkeletonBoard, SkeletonList } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { StagePill } from "@/components/ui/stage-pill";
import { OrderFilterBar, UrgencyDot } from "@/components/orders/order-filter-bar";
import { ViewPin } from "@/components/layout/view-pin";
import { OrderSheet } from "@/components/orders/order-sheet";
import { OrderCalendar, OrderList, OrderTimeline } from "@/components/orders/order-views";
import { useOrders } from "@/hooks/use-orders";
import { NO_FILTERS, useUi, type ViewId } from "@/hooks/use-ui-store";
import { dueLabel, formatRelative, todayIST } from "@/lib/dates";
import { formatLakh } from "@/lib/money";
import { applyFilters, nextDue, urgencyOf } from "@/lib/order-due";
import { OWNER_TONE, STAGES, stageOwner } from "@/lib/stages";
import { cn } from "@/lib/utils";
import type { Order } from "@/types/sunroof";

/** The View menu holds the order layouts; Calendar and Timeline have their own buttons (owner, 17 Nov). */
const VIEWS = [
  ["cards", "Cards", LayoutGrid],
  ["kanban", "Kanban", Columns3],
  ["table", "List", List],
] as const;
const PLANS = [
  ["calendar", "Calendar", CalendarDays],
  ["timeline", "Timeline", GanttChart],
] as const;
const ALL_VIEWS = [...VIEWS, ...PLANS];
type DesignView = (typeof ALL_VIEWS)[number][0];

/** Sort: overdue first, then due date, then longest waiting. */
function byUrgency(a: Order, b: Order) {
  const da = nextDue(a)?.date ?? "9999", db = nextDue(b)?.date ?? "9999";
  return da.localeCompare(db) || (a.history?.at(-1)?.at ?? "").localeCompare(b.history?.at(-1)?.at ?? "");
}

/**
 * The designer's orders in five views (Cards, Board, List, Calendar, Timeline) under one filter bar.
 * Every view reads the same workspace query; the view and filters are remembered per person.
 */
export function DesignWorkspace() {
  const { data, orders, isPending, isError, error, refetch, isRefetching } = useOrders();
  const search = useUi((s) => s.search);
  const setSearch = useUi((s) => s.setSearch);
  const person = useUi((s) => s.person);
  const setPerson = useUi((s) => s.setPerson);
  const openOrder = useUi((s) => s.openOrder);
  const stored = useUi((s) => s.views.design);
  const view: DesignView = ALL_VIEWS.some(([v]) => v === stored) ? (stored as DesignView) : "kanban";
  const setView = useUi((s) => s.setView);
  const layout = VIEWS.find(([v]) => v === view);
  const [, viewLabel] = ALL_VIEWS.find(([v]) => v === view)!;
  const [, layoutLabel, LayoutIcon] = layout ?? ["", "View", LayoutGrid];
  const filters = useUi((s) => s.filters.design) ?? NO_FILTERS;
  const setFilters = useUi((s) => s.setFilters);

  const shown = useMemo(() => applyFilters(orders, filters).sort(byUrgency), [orders, filters]);
  const overdue = useMemo(() => {
    const today = todayIST();
    return shown.filter((o) => urgencyOf(nextDue(o, today)?.date, today) === "overdue").length;
  }, [shown]);
  const filtered = filters.scope !== "all" || filters.due.length > 0 || !!filters.where || !!filters.when;
  const open = (o: Order) => openOrder(o.id);

  const header = (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end gap-x-3 gap-y-3">
        <div className="grid gap-0.5">
          <h1 className="text-display tracking-tight">Design</h1>
          <p className="tabular whitespace-nowrap text-callout text-muted-foreground" aria-live="polite">
            {isPending ? "Loading your orders…" : isError ? "" : !orders.length && !search ? "Your orders will show here" : <>{shown.length} order{shown.length === 1 ? "" : "s"}{overdue > 0 && <> · <span className="font-medium text-danger">{overdue} overdue</span></>}</>}
          </p>
        </div>
        <div className="order-last flex w-full min-w-0 items-center gap-2 sm:order-none sm:ml-auto sm:w-auto">
          <div className="relative min-w-0 flex-1 sm:w-72 sm:flex-none">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" aria-label="Find a client" placeholder="Search client, phone, reference…" className="rounded-full border-border bg-surface pl-9 shadow-1" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {data && data.access !== "design" && data.designers.length > 0 && (
            <div className="w-44 shrink-0">
              <Select aria-label="Designer" className="rounded-full border-border bg-surface shadow-1" value={person} onChange={(e) => setPerson(e.target.value)}>
                <option value="">All designers</option>
                {data.designers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </Select>
            </div>
          )}
        </div>
        <div className="ml-auto flex items-center gap-1 sm:ml-0">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" aria-label={layout ? `View: ${layoutLabel}. Change view` : "Choose a view"} className={cn("rounded-full border-border shadow-1", layout && "border-primary/50")}>
                <LayoutIcon aria-hidden />
                {layoutLabel}
                <ChevronDown aria-hidden className="text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>View</DropdownMenuLabel>
              {VIEWS.map(([value, label, Icon]) => (
                <DropdownMenuItem key={value} onSelect={() => setView("design", value as ViewId, true)}>
                  <Icon aria-hidden />
                  <span className="flex-1">{label}</span>
                  {value === view && <Check aria-hidden />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {PLANS.map(([value, label, Icon]) => (
            <Button
              key={value}
              variant="outline"
              aria-pressed={view === value}
              onClick={() => setView("design", value as ViewId, true)}
              className={cn("rounded-full border-border shadow-1", view === value && "border-primary bg-accent text-accent-foreground")}
            >
              <Icon aria-hidden />
              <span className="hidden sm:inline">{label}</span>
              <span className="sr-only sm:hidden">{label}</span>
            </Button>
          ))}
          <ViewPin screen="design" view={view} label={viewLabel} screenLabel="Design" />
        </div>
      </div>
      {!isPending && !isError && (orders.length > 0 || !!search) && <OrderFilterBar orders={orders} filters={filters} onChange={(f) => setFilters("design", f)} shown={shown.length} />}
    </div>
  );

  if (isPending) return <div className="grid gap-5">{header}{view === "kanban" ? <SkeletonBoard label="Loading your orders" /> : <SkeletonList label="Loading your orders" />}</div>;
  if (isError) return <div className="grid gap-5">{header}<ErrorState message={error.message} onRetry={() => void refetch()} retrying={isRefetching} /></div>;

  const empty = (
    <EmptyState
      title={search ? "No orders match your search" : filtered ? "No orders match these filters" : "No orders yet"}
      description={
        search ? "Search covers client, phone, email, architect, contact person, billing name, IDs and old names."
        : filters.scope === "needs" && !filters.due.length && !filters.where && !filters.when ? "Nothing needs you right now. Orders come back here when it is your move."
        : filtered ? "Try fewer filters, or clear them to see every order."
        : "Orders reach Design once Sales books them and a designer is assigned."
      }
      action={
        search ? <Button variant="outline" onClick={() => setSearch("")}>Clear search</Button>
        : filtered ? <Button variant="outline" onClick={() => setFilters("design", NO_FILTERS)}>Clear filters</Button>
        : undefined
      }
    />
  );

  return (
    <div className="grid gap-5">
      {header}
      {!shown.length ? empty
        : view === "table" ? <OrderList orders={shown} ws={data} onOpen={open} />
        : view === "calendar" ? <OrderCalendar orders={shown} onOpen={open} />
        : view === "cards" ? <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{shown.map((o) => <OrderCard key={o.id} order={o} onOpen={() => open(o)} />)}</ul>
        : view === "timeline" ? <OrderTimeline orders={shown} onOpen={open} />
        : <Board orders={shown} onOpen={open} />}
      <OrderSheet ws={data} />
    </div>
  );
}

function OrderCard({ order: o, onOpen }: { order: Order; onOpen: () => void }) {
  const due = dueLabel(o.task?.due);
  const last = o.history?.at(-1);
  return (
    <li className="min-w-0">
      <Card className={cn("h-full min-w-0 transition-shadow duration-fast hover:shadow-2", due?.tone === "danger" && "border-danger/40")}>
        <button type="button" onClick={onOpen} className="grid h-full w-full min-w-0 gap-3 rounded-lg p-4 text-left [&>*]:min-w-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-headline">{o.client}</p>
              <p className="tabular truncate text-footnote text-muted-foreground">{o.reference}{o.area ? ` · ${o.area}` : ""} · {o.location}</p>
            </div>
            {o.value ? <span className="tabular shrink-0 text-footnote text-muted-foreground">{formatLakh(o.value)}</span> : null}
          </div>
          {o.stageInfo && (
            <div className="grid gap-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <StagePill stageKey={o.stageInfo.key} label={o.stageInfo.label} step={o.stageInfo.step} of={o.stageInfo.of} />
                {o.stageInfo.detail && <span className="truncate text-footnote text-muted-foreground">{o.stageInfo.detail}</span>}
              </div>
              <div aria-hidden className="h-1 overflow-hidden rounded-full bg-surface-2">
                <div className="h-full rounded-full bg-primary/70" style={{ width: `${(o.stageInfo.step / o.stageInfo.of) * 100}%` }} />
              </div>
            </div>
          )}
          {o.task && (
            <p className="text-callout">
              <span className="font-medium">{o.task.title}</span>
              {due && <Badge tone={due.tone} className="ml-2 align-middle">{due.text}</Badge>}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2 text-footnote text-muted-foreground">
            {(o.gaps ?? []).length > 0 && <Badge tone="warning">{o.gaps!.length} missing from Sales</Badge>}
            {(o.visits ?? []).some((v) => v.flagged) && <Badge tone="danger">Rescheduled 3+ times</Badge>}
            {last && <span className="min-w-0 truncate">{last.text} · {formatRelative(last.at)}</span>}
          </div>
        </button>
      </Card>
    </li>
  );
}

/** A thin stripe on each column in its owner's colour, so whose move it is reads at a glance. */
const STRIPE: Record<string, string> = { primary: "border-t-primary", sky: "border-t-sky", peach: "border-t-peach", warning: "border-t-warning", info: "border-t-info", success: "border-t-success" };

/** One column per stage (only stages with orders), tagged with whose move it is. Stages change through actions, not dragging. */
function Board({ orders, onOpen }: { orders: Order[]; onOpen: (o: Order) => void }) {
  const columns = STAGES.map(([key, label]) => ({ key, label, items: orders.filter((o) => o.stageInfo?.key === key) })).filter((c) => c.items.length);
  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0">
      <div className="flex gap-2.5" role="list" aria-label="Orders by stage">
        {columns.map((c) => (
          <section key={c.key} role="listitem" aria-label={`${c.label}, ${c.items.length}`} className={cn("flex min-w-60 max-w-80 flex-1 shrink-0 flex-col gap-1.5 rounded-lg border border-t-[3px] border-surface/70 bg-surface/50 p-1.5", STRIPE[OWNER_TONE[stageOwner(c.key)]])}>
            <div className="flex items-center justify-between gap-2 px-1 py-0.5">
              <StagePill stageKey={c.key} label={c.label} showOwner />
              <span className="tabular text-footnote text-muted-foreground">{c.items.length}</span>
            </div>
            {c.items.map((o) => {
              const next = nextDue(o);
              const due = dueLabel(next?.date);
              return (
                <button key={o.id} type="button" onClick={() => onOpen(o)} className="grid gap-1 rounded-sm border border-border bg-surface px-2.5 py-2 text-left shadow-1 transition-shadow duration-fast hover:shadow-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                  <span className="flex items-center gap-2">
                    <UrgencyDot urgency={urgencyOf(next?.date)} />
                    <span className="truncate font-medium">{o.client}</span>
                  </span>
                  <span className="tabular truncate text-footnote text-muted-foreground">{o.reference} · {o.location}</span>
                  {next && <span className="truncate text-footnote">{next.label}</span>}
                  <span className="flex flex-wrap items-center gap-1.5">
                    {due && <Badge tone={due.tone}>{due.text}</Badge>}
                    {(o.gaps ?? []).length > 0 && <Badge tone="warning">{o.gaps!.length} missing from Sales</Badge>}
                  </span>
                </button>
              );
            })}
          </section>
        ))}
      </div>
    </div>
  );
}
