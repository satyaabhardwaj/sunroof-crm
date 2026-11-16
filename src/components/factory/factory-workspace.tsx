"use client";
import { useMemo } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { AlertTriangle, Columns3, Search, Table2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { SkeletonList } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { StagePill } from "@/components/ui/stage-pill";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PipelineBoard } from "@/components/kanban/pipeline-board";
import { ViewPin } from "@/components/layout/view-pin";
import { useOrders } from "@/hooks/use-orders";
import { useUi, type ViewId } from "@/hooks/use-ui-store";
import { dueLabel, formatDay } from "@/lib/dates";
import type { Order, Workspace } from "@/types/sunroof";
import { COLUMNS, columnOf, moveFor, nextMove, type ColumnKey } from "./flow";
import { QcFailDialog } from "./factory-dialogs";
import { FactorySheet } from "./factory-sheet";
import { useFactoryMoves } from "./use-factory-moves";

/**
 * Factory (and, until it has its own login, the dispatch team): a pipeline from handover to dispatched.
 * Drag a card to the next column, or use its button; only the next step is allowed, and QC can fail back to production.
 */
export function FactoryWorkspace() {
  const { data, orders, isPending, isError, error, refetch, isRefetching } = useOrders();
  const search = useUi((s) => s.search);
  const setSearch = useUi((s) => s.setSearch);
  const openId = useUi((s) => s.openOrderId);
  const openOrder = useUi((s) => s.openOrder);
  const view = useUi((s) => (s.views.factory === "table" ? "table" : "kanban"));
  const setView = useUi((s) => s.setView);
  const moves = useFactoryMoves();
  const inFlow = useMemo(() => orders.filter((o) => columnOf(o)), [orders]);
  const isFactory = data?.access === "factory" || data?.access === "admin";
  const canAct = !!data?.writable && isFactory;

  const counts = useMemo(() => {
    const c: Partial<Record<ColumnKey, number>> = {};
    inFlow.forEach((o) => (c[columnOf(o)!] = (c[columnOf(o)!] ?? 0) + 1));
    return c;
  }, [inFlow]);
  const overdue = inFlow.filter((o) => o.stage !== "dispatched" && dueLabel(o.dates?.requiredDispatch)?.tone === "danger").length;

  const header = (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-title-lg">Factory</h1>
          <p className="text-callout text-muted-foreground">
            {isPending ? "Loading orders…" : `${counts.handover ?? 0} new · ${(counts.production ?? 0) + (counts.accepted ?? 0)} in production · ${counts.qc ?? 0} in QC · ${(counts.requested ?? 0) + (counts.ready ?? 0)} to dispatch${overdue ? ` · ${overdue} past the required date` : ""}`}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <Tabs value={view} onValueChange={(v) => setView("factory", v as ViewId)}>
            <TabsList aria-label="View">
              <TabsTrigger value="kanban"><Columns3 aria-hidden /> Pipeline</TabsTrigger>
              <TabsTrigger value="table"><Table2 aria-hidden /> Table</TabsTrigger>
            </TabsList>
          </Tabs>
          <ViewPin screen="factory" view={view} label={view === "table" ? "Table" : "Pipeline"} screenLabel="Factory" />
        </div>
      </div>
      <div className="relative w-full sm:max-w-sm">
        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" aria-label="Find an order" placeholder="Client, reference, part code…" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {view === "kanban" && canAct && (
        <p className="text-footnote text-muted-foreground">Drag a card by its handle to the next column (press and hold on a phone), or open it and use the button. Keyboard: focus the handle, Space, arrow keys, Space.</p>
      )}
    </div>
  );

  if (isPending) return <div className="grid gap-6">{header}<SkeletonList label="Loading factory orders" /></div>;
  if (isError) return <div className="grid gap-6">{header}<ErrorState message={error.message} onRetry={() => void refetch()} retrying={isRefetching} /></div>;

  const selected = data.orders.find((o) => o.id === openId) ?? null;
  return (
    <div className="grid gap-6">
      {header}
      {!inFlow.length ? (
        <EmptyState title={search ? "No orders match your search" : "Nothing at the factory yet"} description={search ? "Try a client name, reference or part code." : "Orders appear here when a designer sends them to the factory."} />
      ) : view === "table" ? (
        <FactoryTable orders={inFlow} ws={data} onOpen={(o) => openOrder(o.id)} />
      ) : (
        <PipelineBoard
          label="Factory pipeline"
          columns={COLUMNS}
          items={inFlow}
          pending={moves.pending}
          columnOf={(o) => columnOf(o)}
          itemLabel={(o) => `${o.client}, ${o.reference}`}
          canDrop={(o, from, to) => (canAct ? (moveFor(o, from as ColumnKey, to as ColumnKey)?.label ?? null) : null)}
          onMove={(o, from, to) => {
            const m = moveFor(o, from as ColumnKey, to as ColumnKey);
            if (m) moves.run(o, m, m.kind === "qc_fail" ? undefined : (to as ColumnKey));
          }}
          renderCard={(o) => <PipelineCard order={o} canAct={canAct} moves={moves} onOpen={() => openOrder(o.id)} />}
        />
      )}
      <FactorySheet order={selected} ws={data} moves={moves} onClose={() => openOrder(null)} />
      <QcFailDialog order={moves.failing} onClose={() => moves.setFailing(null)} />
    </div>
  );
}

function PipelineCard({ order: o, canAct, moves, onOpen }: { order: Order; canAct: boolean; moves: ReturnType<typeof useFactoryMoves>; onOpen: () => void }) {
  const due = dueLabel(o.dates?.requiredDispatch);
  const move = canAct ? nextMove(o) : null;
  const issues = (o.issues ?? []).filter((i) => i.status === "open").length;
  const failed = (o.qc ?? []).at(-1);
  return (
    <div className="grid gap-2 p-3 pr-12">
      <button type="button" onClick={onOpen} className="grid gap-0.5 rounded-sm text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
        <span className="truncate font-medium">{o.client}</span>
        <span className="tabular truncate text-footnote text-muted-foreground">{o.reference} · {o.city || o.location}</span>
        <span className="truncate text-footnote text-muted-foreground">{o.models.map((m) => `${m.code}×${m.quantity}`).join(", ")}</span>
      </button>
      <div className="flex flex-wrap gap-1.5">
        {o.stage !== "dispatched" && o.dates?.requiredDispatch && <Badge tone={due?.tone === "danger" ? "danger" : due?.tone === "warning" ? "warning" : "neutral"}>Needed {formatDay(o.dates.requiredDispatch)}</Badge>}
        {o.stageInfo?.detail && ["dispatch_pending", "ready_to_dispatch", "rafter_payment_pending", "rafter_payment_verification", "request_dispatch"].includes(o.stageInfo.key) && <Badge tone="info">{o.stageInfo.detail}</Badge>}
        {o.pdiRequired && <Badge tone="peach">PDI</Badge>}
        {issues > 0 && <Badge tone="danger"><AlertTriangle aria-hidden />{issues} issue{issues > 1 ? "s" : ""}</Badge>}
        {failed && !failed.passed && o.stage === "production" && <Badge tone="warning">QC failed · {failed.remedy}</Badge>}
      </div>
      {move && (
        <Button size="sm" variant="secondary" className="justify-self-start" loading={moves.busy(o.id)} onClick={() => moves.run(o, move)}>
          {move.label}
        </Button>
      )}
    </div>
  );
}

function FactoryTable({ orders, ws, onOpen }: { orders: Order[]; ws: Workspace; onOpen: (o: Order) => void }) {
  const columns = useMemo<ColumnDef<Order, unknown>[]>(
    () => [
      { header: "Client", accessorKey: "client", cell: ({ row }) => <span className="font-medium">{row.original.client}</span> },
      { header: "Reference", accessorKey: "reference", cell: ({ row }) => <span className="tabular">{row.original.reference}</span> },
      { header: "Stage", id: "stage", accessorFn: (o) => o.stageInfo?.step ?? 0, cell: ({ row }) => row.original.stageInfo && <StagePill stageKey={row.original.stageInfo.key} label={row.original.stageInfo.label} step={row.original.stageInfo.step} /> },
      { header: "Needed by", id: "due", accessorFn: (o) => o.dates?.requiredDispatch ?? "9999", cell: ({ row }) => { const d = dueLabel(row.original.dates?.requiredDispatch); return row.original.dates?.requiredDispatch ? <Badge tone={row.original.stage === "dispatched" ? "neutral" : d?.tone ?? "neutral"}>{formatDay(row.original.dates.requiredDispatch)}</Badge> : "—"; } },
      { header: "Models", id: "models", accessorFn: (o) => o.models.map((m) => `${m.code}×${m.quantity}`).join(", ") },
      { header: "City", id: "city", accessorFn: (o) => o.city || o.location },
      { header: "Issues", id: "issues", accessorFn: (o) => (o.issues ?? []).filter((i) => i.status === "open").length, meta: { align: "right" }, cell: ({ getValue }) => (getValue() as number) || "—" },
      { header: "Designer", id: "designer", accessorFn: (o) => ws.designers.find((d) => d.id === o.designerId)?.name ?? "" },
    ],
    [ws],
  );
  return <DataTable caption="Factory orders" data={orders} columns={columns} onRowClick={onOpen} rowLabel={(o) => `Open ${o.client}, ${o.reference}`} />;
}
