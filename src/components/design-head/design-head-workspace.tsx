"use client";
import { useMemo, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import { SkeletonList } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";
import { StagePill } from "@/components/ui/stage-pill";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { OrderSheet } from "@/components/orders/order-sheet";
import { useOrders } from "@/hooks/use-orders";
import { useUi } from "@/hooks/use-ui-store";
import { dueLabel } from "@/lib/dates";
import { formatLakh } from "@/lib/money";
import type { Order, Workspace } from "@/types/sunroof";
import { RulesTab } from "./rules";
import { TeamTab } from "./team";
import { TodoTab } from "./todo";

type Tab = "todo" | "orders" | "team" | "rules";

/** Design Head (Shivang): assign designers, approve V4+, resolve factory issues, run the team and the allocation rules. */
export function DesignHeadWorkspace() {
  const { data, orders, isPending, isError, error, refetch, isRefetching } = useOrders();
  const [tab, setTab] = useState<Tab>("todo");
  const openOrder = useUi((s) => s.openOrder);
  const search = useUi((s) => s.search);
  const setSearch = useUi((s) => s.setSearch);
  const waiting = useMemo(() => {
    const all = data?.orders ?? [];
    return (
      all.filter((o) => !o.designerId || o.stage === "assignment").length +
      all.filter((o) => o.drawings?.at(-1)?.status === "awaiting_head").length +
      all.reduce((n, o) => n + (o.issues ?? []).filter((i) => i.status === "open").length, 0)
    );
  }, [data]);

  const header = (
    <div>
      <h1 className="text-title-lg">Design Head</h1>
      <p className="text-callout text-muted-foreground">{isPending ? "Loading…" : `${waiting} waiting for you · ${data?.designers.length ?? 0} designers · ${data?.orders.length ?? 0} orders`}</p>
    </div>
  );
  if (isPending) return <div className="grid gap-6">{header}<SkeletonList /></div>;
  if (isError) return <div className="grid gap-6">{header}<ErrorState message={error.message} onRetry={() => void refetch()} retrying={isRefetching} /></div>;

  return (
    <div className="grid gap-6">
      {header}
      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
        <TabsList aria-label="Design Head sections" className="w-full justify-start sm:w-auto">
          <TabsTrigger value="todo">To do {waiting > 0 && <span className="tabular text-muted-foreground">{waiting}</span>}</TabsTrigger>
          <TabsTrigger value="orders">Orders</TabsTrigger>
          <TabsTrigger value="team">Team</TabsTrigger>
          <TabsTrigger value="rules">Rules</TabsTrigger>
        </TabsList>
        <TabsContent value="todo"><TodoTab ws={data} onOpen={openOrder} /></TabsContent>
        <TabsContent value="orders" className="grid gap-3">
          <div className="relative w-full sm:max-w-sm">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" aria-label="Find a client" placeholder="Client, phone, email, architect, reference…" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <AllOrders orders={orders} ws={data} onOpen={(o) => openOrder(o.id)} />
        </TabsContent>
        <TabsContent value="team"><TeamTab ws={data} /></TabsContent>
        <TabsContent value="rules"><RulesTab ws={data} /></TabsContent>
      </Tabs>
      <OrderSheet ws={data} />
    </div>
  );
}

function AllOrders({ orders, ws, onOpen }: { orders: Order[]; ws: Workspace; onOpen: (o: Order) => void }) {
  const columns = useMemo<ColumnDef<Order, unknown>[]>(
    () => [
      { header: "Client", accessorKey: "client", cell: ({ row }) => <span className="font-medium">{row.original.client}</span> },
      { header: "Reference", accessorKey: "reference", cell: ({ row }) => <span className="tabular">{row.original.reference}</span> },
      { header: "Designer", id: "designer", accessorFn: (o) => ws.designers.find((d) => d.id === o.designerId)?.name ?? "", cell: ({ getValue }) => (getValue() as string) || <Badge tone="warning">Not assigned</Badge> },
      { header: "Stage", id: "stage", accessorFn: (o) => o.stageInfo?.step ?? 0, cell: ({ row }) => row.original.stageInfo && <StagePill stageKey={row.original.stageInfo.key} label={row.original.stageInfo.label} step={row.original.stageInfo.step} /> },
      { header: "Next", id: "task", accessorFn: (o) => o.task?.title ?? "", cell: ({ row }) => <span className="text-muted-foreground">{row.original.task?.title}</span> },
      { header: "Due", id: "due", accessorFn: (o) => o.task?.due ?? "9999", cell: ({ row }) => { const d = dueLabel(row.original.task?.due); return d ? <Badge tone={d.tone}>{d.text}</Badge> : null; } },
      { header: "City", id: "city", accessorFn: (o) => o.city || o.location },
      { header: "Value", id: "value", accessorFn: (o) => o.value ?? 0, meta: { align: "right" }, cell: ({ row }) => formatLakh(row.original.value) },
    ],
    [ws],
  );
  return <DataTable caption="All orders" data={orders} columns={columns} onRowClick={onOpen} rowLabel={(o) => `Open ${o.client}, ${o.reference}`} />;
}
