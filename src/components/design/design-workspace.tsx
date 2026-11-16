"use client";
import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Columns3, LayoutGrid, Search, Table2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { SkeletonList } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { StagePill } from "@/components/ui/stage-pill";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { OrderSheet } from "@/components/orders/order-sheet";
import { ViewPin } from "@/components/layout/view-pin";
import { useOrders } from "@/hooks/use-orders";
import { useUi, type ViewId } from "@/hooks/use-ui-store";
import { dueLabel, formatRelative } from "@/lib/dates";
import { formatLakh } from "@/lib/money";
import { STAGES } from "@/lib/stages";
import { cn } from "@/lib/utils";
import type { Order, Workspace } from "@/types/sunroof";

type Filter = "mine" | "others" | "all";

/** Whose move: the designer's when the stage is theirs or the open task is for them. */
/** The open task decides (e.g. V4+ waits on the Design Head even though the stage belongs to Design). */
const myMove = (o: Order) => (o.task ? o.task.to.startsWith("designer:") : o.stageInfo?.owner === "design");

/** Sort: overdue first, then due date, then longest waiting. */
function byUrgency(a: Order, b: Order) {
  const da = a.task?.due ?? "9999", db = b.task?.due ?? "9999";
  return da.localeCompare(db) || (a.history?.at(-1)?.at ?? "").localeCompare(b.history?.at(-1)?.at ?? "");
}

export function DesignWorkspace() {
  const { data, orders, isPending, isError, error, refetch, isRefetching } = useOrders();
  const search = useUi((s) => s.search);
  const setSearch = useUi((s) => s.setSearch);
  const person = useUi((s) => s.person);
  const setPerson = useUi((s) => s.setPerson);
  const openOrder = useUi((s) => s.openOrder);
  const view = useUi((s) => s.views.design ?? "cards");
  const setView = useUi((s) => s.setView);
  const [filter, setFilter] = useState<Filter>("mine");

  const counts = useMemo(() => ({ mine: orders.filter(myMove).length, others: orders.filter((o) => !myMove(o) && o.stage !== "dispatched").length, all: orders.length }), [orders]);
  const shown = useMemo(
    () => orders.filter((o) => (filter === "all" ? true : filter === "mine" ? myMove(o) : !myMove(o) && o.stage !== "dispatched")).sort(byUrgency),
    [orders, filter],
  );

  const header = (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-title-lg">Design</h1>
          <p className="text-callout text-muted-foreground">
            {isPending ? "Loading your orders…" : `${counts.mine} need you · ${counts.others} with other teams`}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Tabs value={view} onValueChange={(v) => setView("design", v as ViewId)}>
            <TabsList aria-label="View">
              <TabsTrigger value="cards"><LayoutGrid aria-hidden /> Cards</TabsTrigger>
              <TabsTrigger value="table"><Table2 aria-hidden /> Table</TabsTrigger>
              <TabsTrigger value="kanban"><Columns3 aria-hidden /> Board</TabsTrigger>
            </TabsList>
          </Tabs>
          <ViewPin screen="design" view={view} label={{ cards: "Cards", table: "Table", kanban: "Board" }[view as "cards"] ?? "this view"} screenLabel="Design" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-sm">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" aria-label="Find a client" placeholder="Client, phone, email, architect, reference…" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
          <TabsList aria-label="Show">
            <TabsTrigger value="mine">Needs me <Count n={counts.mine} /></TabsTrigger>
            <TabsTrigger value="others">With others <Count n={counts.others} /></TabsTrigger>
            <TabsTrigger value="all">All</TabsTrigger>
          </TabsList>
        </Tabs>
        {data && data.access !== "design" && data.designers.length > 0 && (
          <div className="w-48">
            <Select aria-label="Designer" value={person} onChange={(e) => setPerson(e.target.value)}>
              <option value="">All designers</option>
              {data.designers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </div>
        )}
      </div>
    </div>
  );

  if (isPending) return <div className="grid gap-6">{header}<SkeletonList label="Loading your orders" /></div>;
  if (isError) return <div className="grid gap-6">{header}<ErrorState message={error.message} onRetry={() => void refetch()} retrying={isRefetching} /></div>;

  const empty = (
    <EmptyState
      title={search ? "No orders match your search" : filter === "mine" ? "Nothing needs you right now" : "No orders here"}
      description={search ? "Search covers client, phone, email, architect, contact person, billing name, IDs and old names." : filter === "mine" ? "Orders come back here when it is your move. See With others for the rest." : "Orders reach Design once Sales books them and a designer is assigned."}
      action={search ? <Button variant="outline" onClick={() => setSearch("")}>Clear search</Button> : undefined}
    />
  );

  return (
    <div className="grid gap-6">
      {header}
      {!shown.length ? empty : view === "table" ? (
        <OrderTable orders={shown} ws={data} onOpen={(o) => openOrder(o.id)} />
      ) : view === "kanban" ? (
        <Board orders={shown} onOpen={(o) => openOrder(o.id)} />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
          {shown.map((o) => <OrderCard key={o.id} order={o} onOpen={() => openOrder(o.id)} />)}
        </ul>
      )}
      <OrderSheet ws={data} />
    </div>
  );
}

function Count({ n }: { n: number }) {
  return n ? <span className="tabular text-muted-foreground">{n}</span> : null;
}

function OrderCard({ order: o, onOpen }: { order: Order; onOpen: () => void }) {
  const due = dueLabel(o.task?.due);
  const last = o.history?.at(-1);
  return (
    <li>
      <Card className={cn("h-full transition-shadow duration-fast hover:shadow-2", due?.tone === "danger" && "border-danger/40")}>
        <button type="button" onClick={onOpen} className="grid h-full w-full gap-3 rounded-lg p-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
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
            {last && <span className="truncate">{last.text} · {formatRelative(last.at)}</span>}
          </div>
        </button>
      </Card>
    </li>
  );
}

function OrderTable({ orders, ws, onOpen }: { orders: Order[]; ws: Workspace; onOpen: (o: Order) => void }) {
  const columns = useMemo<ColumnDef<Order, unknown>[]>(
    () => [
      { header: "Client", accessorKey: "client", cell: ({ row }) => <span className="font-medium">{row.original.client}</span> },
      { header: "Reference", accessorKey: "reference", cell: ({ row }) => <span className="tabular">{row.original.reference}</span> },
      { header: "Stage", id: "stage", accessorFn: (o) => o.stageInfo?.step ?? 0, cell: ({ row }) => row.original.stageInfo && <StagePill stageKey={row.original.stageInfo.key} label={row.original.stageInfo.label} step={row.original.stageInfo.step} /> },
      { header: "Next", id: "task", accessorFn: (o) => o.task?.title ?? "", cell: ({ row }) => <span className="text-muted-foreground">{row.original.task?.title}</span> },
      { header: "Due", id: "due", accessorFn: (o) => o.task?.due ?? "9999", cell: ({ row }) => { const d = dueLabel(row.original.task?.due); return d ? <Badge tone={d.tone}>{d.text}</Badge> : null; } },
      { header: "City", accessorKey: "location" },
      ...(ws.access !== "design" ? [{ header: "Designer", id: "designer", accessorFn: (o: Order) => ws.designers.find((d) => d.id === o.designerId)?.name ?? "" } as ColumnDef<Order, unknown>] : []),
      { header: "Value", id: "value", accessorFn: (o) => o.value ?? 0, meta: { align: "right" }, cell: ({ row }) => formatLakh(row.original.value) },
    ],
    [ws],
  );
  return <DataTable caption="Design orders" data={orders} columns={columns} onRowClick={onOpen} rowLabel={(o) => `Open ${o.client}, ${o.reference}`} />;
}

/** One column per stage (only stages with orders), tagged with whose move it is. Stages change through actions, not dragging. */
function Board({ orders, onOpen }: { orders: Order[]; onOpen: (o: Order) => void }) {
  const columns = STAGES.map(([key, label]) => ({ key, label, items: orders.filter((o) => o.stageInfo?.key === key) })).filter((c) => c.items.length);
  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0">
      <div className="flex gap-3" role="list" aria-label="Orders by stage">
        {columns.map((c) => (
          <section key={c.key} role="listitem" aria-label={`${c.label}, ${c.items.length}`} className="flex w-72 shrink-0 flex-col gap-2 rounded-lg bg-surface-2 p-2">
            <div className="flex items-center justify-between px-1 pt-1">
              <StagePill stageKey={c.key} label={c.label} showOwner />
              <span className="tabular text-footnote text-muted-foreground">{c.items.length}</span>
            </div>
            {c.items.map((o) => {
              const due = dueLabel(o.task?.due);
              return (
                <button key={o.id} type="button" onClick={() => onOpen(o)} className="grid gap-1 rounded border border-border bg-surface p-3 text-left shadow-1 hover:shadow-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                  <span className="truncate font-medium">{o.client}</span>
                  <span className="tabular text-footnote text-muted-foreground">{o.reference} · {o.location}</span>
                  {due && <Badge tone={due.tone} className="justify-self-start">{due.text}</Badge>}
                </button>
              );
            })}
          </section>
        ))}
      </div>
    </div>
  );
}
