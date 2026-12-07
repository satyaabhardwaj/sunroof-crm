"use client";
import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { BadgeCheck, CircleDollarSign, Search, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { SkeletonList } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { StagePill } from "@/components/ui/stage-pill";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PaymentsPanel } from "@/components/orders/payments-panel";
import { useOrders } from "@/hooks/use-orders";
import { useUi } from "@/hooks/use-ui-store";
import { formatDay, formatRelative } from "@/lib/dates";
import { formatLakh, formatMoney } from "@/lib/money";
import { MILESTONE_LABEL } from "@/lib/schemas/sunroof";
import { cn } from "@/lib/utils";
import type { Order, Receipt, Workspace } from "@/types/sunroof";
import { MoneyForm } from "./money-form";
import { ReviewDialog } from "./review-dialog";

type Tab = "verify" | "orders" | "decided";
type Row = { order: Order; receipt: Receipt };
const FACTORY = ["handover", "production", "qc", "repair", "reproduce", "packing", "dispatch"];

/**
 * Accounts: verify or reject every payment Design sends (only confirmed money opens a gate), and set each order's
 * value and plan. Gates are worked out by the server; this screen only shows them.
 */
export function AccountsWorkspace() {
  const { data, orders, isPending, isError, error, refetch, isRefetching } = useOrders();
  const search = useUi((s) => s.search);
  const setSearch = useUi((s) => s.setSearch);
  const openId = useUi((s) => s.openOrderId);
  const openOrder = useUi((s) => s.openOrder);
  const [tab, setTab] = useState<Tab>("verify");
  const [reviewing, setReviewing] = useState<Row | null>(null);

  const all = useMemo(() => data?.orders ?? [], [data]);
  const toVerify = useMemo(
    () => orders.flatMap((order) => (order.receipts ?? []).filter((r) => r.status === "requested").map((receipt) => ({ order, receipt }))).sort((a, b) => (a.receipt.submittedAt ?? "").localeCompare(b.receipt.submittedAt ?? "")),
    [orders],
  );
  const decided = useMemo(
    () => orders.flatMap((order) => (order.receipts ?? []).filter((r) => r.status !== "requested").map((receipt) => ({ order, receipt }))).sort((a, b) => (b.receipt.reviewedAt ?? b.receipt.submittedAt ?? "").localeCompare(a.receipt.reviewedAt ?? a.receipt.submittedAt ?? "")).slice(0, 100),
    [orders],
  );
  const stats = useMemo(() => {
    const pendingSum = all.reduce((n, o) => n + (o.cashFlow?.pending ?? 0), 0);
    const noPlan = all.filter((o) => !o.value || !o.plan).length;
    const beforeFactory = all.filter((o) => ["assignment", "measurement", "drawings"].includes(o.stage)).reduce((n, o) => n + (o.balances?.production ?? 0), 0);
    const beforeDispatch = all.filter((o) => FACTORY.includes(o.stage)).reduce((n, o) => n + (o.balances?.dispatch ?? 0), 0);
    return { pendingSum, noPlan, beforeFactory, beforeDispatch };
  }, [all]);

  const header = (
    <div className="grid gap-4">
      <div>
        <h1 className="text-title-lg">Accounts</h1>
        <p className="text-callout text-muted-foreground">Only money you confirm counts towards a gate.</p>
      </div>
      {!isPending && !isError && (
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="To verify" value={`${toVerify.length}`} sub={formatMoney(stats.pendingSum)} tone={toVerify.length ? "warning" : undefined} />
          <Stat label="Value or plan missing" value={`${stats.noPlan}`} sub="orders" tone={stats.noPlan ? "danger" : undefined} />
          <Stat label="Due before factory" value={formatLakh(stats.beforeFactory)} sub="production gates" />
          <Stat label="Due before dispatch" value={formatLakh(stats.beforeDispatch)} sub="orders at the factory" />
        </dl>
      )}
    </div>
  );

  if (isPending) return <div className="grid gap-6">{header}<SkeletonList label="Loading payments" /></div>;
  if (isError) return <div className="grid gap-6">{header}<ErrorState message={error.message} onRetry={() => void refetch()} retrying={isRefetching} /></div>;

  const selected = all.find((o) => o.id === openId) ?? null;
  return (
    <div className="grid gap-6">
      {header}
      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TabsList aria-label="Accounts lists">
            <TabsTrigger value="verify">To verify {toVerify.length > 0 && <span className="tabular text-muted-foreground">{toVerify.length}</span>}</TabsTrigger>
            <TabsTrigger value="orders">Orders</TabsTrigger>
            <TabsTrigger value="decided">Decided</TabsTrigger>
          </TabsList>
          <div className="relative w-full sm:w-72">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" aria-label="Find a client" placeholder="Client, reference, phone…" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>
        <TabsContent value="verify">
          {toVerify.length ? (
            <ul className="grid gap-3 lg:grid-cols-2">
              {toVerify.map((row) => (
                <VerifyCard key={row.receipt.id} row={row} writable={data.writable} onReview={() => setReviewing(row)} onOpen={() => openOrder(row.order.id)} />
              ))}
            </ul>
          ) : (
            <EmptyState icon={BadgeCheck} title="Nothing to verify" description="Payments the designers record appear here, oldest first." />
          )}
        </TabsContent>
        <TabsContent value="orders">
          <OrdersTable orders={orders} onOpen={(o) => openOrder(o.id)} />
        </TabsContent>
        <TabsContent value="decided">
          {decided.length ? (
            <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
              {decided.map(({ order, receipt: r }) => (
                <li key={r.id}>
                  <button type="button" onClick={() => openOrder(order.id)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 p-3 text-left text-callout hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
                    <span className="tabular font-semibold">{formatMoney(r.amount)}</span>
                    <span>{order.client}</span>
                    <span className="tabular text-muted-foreground">{r.reference}</span>
                    <Badge className="ml-auto" tone={r.status === "confirmed" ? "success" : "danger"}>{r.status === "confirmed" ? "Confirmed" : "Rejected"}</Badge>
                    <span className="basis-full text-footnote text-muted-foreground">
                      {MILESTONE_LABEL[r.milestone]}{r.reviewedAt ? ` · decided ${formatRelative(r.reviewedAt)}` : ""}{r.reason ? ` · ${r.reason}` : ""}{r.notes ? ` · ${r.notes}` : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title="No decisions yet" description="Payments you confirm or reject are listed here." />
          )}
        </TabsContent>
      </Tabs>
      <MoneySheet order={selected} ws={data} onClose={() => openOrder(null)} onReview={(receipt) => selected && setReviewing({ order: selected, receipt })} />
      <ReviewDialog order={reviewing?.order ?? null} receipt={reviewing?.receipt ?? null} onClose={() => setReviewing(null)} />
    </div>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: "warning" | "danger" }) {
  return (
    <div className={cn("rounded-lg border bg-surface p-4 shadow-1", tone === "warning" ? "border-warning/40" : tone === "danger" ? "border-danger/40" : "border-border")}>
      <dt className="text-footnote text-muted-foreground">{label}</dt>
      <dd className="tabular text-title">{value}</dd>
      <dd className="text-footnote text-muted-foreground">{sub}</dd>
    </div>
  );
}

function VerifyCard({ row: { order: o, receipt: r }, writable, onReview, onOpen }: { row: Row; writable: boolean; onReview: () => void; onOpen: () => void }) {
  const noPlan = !o.value || !o.plan;
  return (
    <li>
      <Card className="grid gap-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="tabular text-title">{formatMoney(r.amount)}</p>
            <p className="truncate text-callout"><span className="font-medium">{o.client}</span> <span className="tabular text-muted-foreground">· {o.reference}</span></p>
          </div>
          <Badge tone="info">{MILESTONE_LABEL[r.milestone]}</Badge>
        </div>
        <p className="text-footnote text-muted-foreground">
          Ref <span className="tabular text-foreground">{r.reference}</span> · {r.mode ?? "mode not given"} · {r.destination === "management" ? "Management" : r.destination === "bank" ? "Bank" : "destination not given"} · received {formatDay(r.date)} · sent {formatRelative(r.submittedAt)}
        </p>
        {noPlan && <p className="text-footnote font-medium text-danger">Set the order value and plan so this payment counts towards a gate.</p>}
        <div className="flex flex-wrap gap-2">
          {writable && <Button onClick={onReview}><CircleDollarSign aria-hidden /> Verify</Button>}
          <Button variant="outline" onClick={onOpen}><Wallet aria-hidden /> Order money</Button>
        </div>
      </Card>
    </li>
  );
}

function OrdersTable({ orders, onOpen }: { orders: Order[]; onOpen: (o: Order) => void }) {
  const columns = useMemo<ColumnDef<Order, unknown>[]>(
    () => [
      { header: "Client", accessorKey: "client", cell: ({ row }) => <span className="font-medium">{row.original.client}</span> },
      { header: "Reference", accessorKey: "reference", cell: ({ row }) => <span className="tabular">{row.original.reference}</span> },
      { header: "Stage", id: "stage", accessorFn: (o) => o.stageInfo?.step ?? 0, cell: ({ row }) => row.original.stageInfo && <StagePill stageKey={row.original.stageInfo.key} label={row.original.stageInfo.label} step={row.original.stageInfo.step} /> },
      { header: "Plan", id: "plan", accessorFn: (o) => o.plan ?? "", cell: ({ row }) => row.original.plan ?? <Badge tone="danger">Not set</Badge> },
      { header: "Value", id: "value", accessorFn: (o) => o.value ?? 0, meta: { align: "right" }, cell: ({ row }) => formatMoney(row.original.value) },
      { header: "Confirmed", id: "received", accessorFn: (o) => o.cashFlow?.received ?? 0, meta: { align: "right" }, cell: ({ row }) => formatMoney((row.original.cashFlow?.received ?? 0) + (row.original.cashFlow?.beforeDesign ?? 0)) },
      { header: "With you", id: "pending", accessorFn: (o) => o.cashFlow?.pending ?? 0, meta: { align: "right" }, cell: ({ row }) => (row.original.cashFlow?.pending ? formatMoney(row.original.cashFlow.pending) : "—") },
      { header: "Bank due", id: "bankDue", accessorFn: (o) => o.cashFlow?.bankDue ?? -1, meta: { align: "right" }, cell: ({ row }) => (row.original.cashFlow?.split ? formatMoney(row.original.cashFlow.bankDue) : "—") },
      { header: "Mgmt due", id: "managementDue", accessorFn: (o) => o.cashFlow?.managementDue ?? -1, meta: { align: "right" }, cell: ({ row }) => (row.original.cashFlow?.split ? formatMoney(row.original.cashFlow.managementDue) : "—") },
      { header: "Due · production", id: "production", accessorFn: (o) => o.balances?.production ?? -1, meta: { align: "right" }, cell: ({ row }) => formatMoney(row.original.balances?.production) },
      { header: "Due · rafters", id: "rafter", accessorFn: (o) => o.balances?.rafter ?? -1, meta: { align: "right" }, cell: ({ row }) => formatMoney(row.original.balances?.rafter) },
      { header: "Due · consoles", id: "dispatch", accessorFn: (o) => o.balances?.dispatch ?? -1, meta: { align: "right" }, cell: ({ row }) => formatMoney(row.original.balances?.dispatch) },
    ],
    [],
  );
  return (
    <DataTable
      caption="Orders and their money"
      data={orders}
      columns={columns}
      onRowClick={onOpen}
      rowLabel={(o) => `Open money for ${o.client}, ${o.reference}`}
      empty={<EmptyState title="No orders match" />}
    />
  );
}

function MoneySheet({ order: o, ws, onClose, onReview }: { order: Order | null; ws: Workspace; onClose: () => void; onReview: (r: Receipt) => void }) {
  return (
    <Sheet open={!!o} onOpenChange={(v) => !v && onClose()}>
      {o && (
        <SheetContent
          aria-describedby={undefined}
          header={
            <div className="min-w-0">
              <SheetTitle className="truncate text-headline">{o.client}</SheetTitle>
              <SheetDescription className="tabular truncate text-footnote text-muted-foreground">{o.reference} · {o.stageInfo?.label}</SheetDescription>
            </div>
          }
        >
          <div className="grid gap-4">
            <MoneyForm order={o} writable={ws.writable} />
            <PaymentsPanel
              order={o}
              ws={ws}
              canRecord={false}
              renderReceiptAction={(r) =>
                r.status === "requested" && ws.writable ? (
                  <Button size="sm" className="ml-2" onClick={() => onReview(r)}>Verify</Button>
                ) : null
              }
            />
          </div>
        </SheetContent>
      )}
    </Sheet>
  );
}
