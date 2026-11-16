"use client";
import { useEffect, useState } from "react";
import { AlertTriangle, Clock, MapPin } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { StagePill } from "@/components/ui/stage-pill";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useUi } from "@/hooks/use-ui-store";
import { designerName } from "@/hooks/use-orders";
import { dueLabel, formatRelative } from "@/lib/dates";
import { OWNER_LABEL, stageOwner } from "@/lib/stages";
import type { Order, Workspace } from "@/types/sunroof";
import { ClientPanel } from "./client-panel";
import { DrawingsPanel } from "./drawings-panel";
import { FactoryPanel } from "./factory-panel";
import { MeasurementPanel } from "./measurement-panel";
import { PaymentsPanel } from "./payments-panel";

type Tab = "work" | "client" | "money" | "activity";

/** Which part of the sheet the current stage is about, so it opens there and is highlighted. */
export function focusOf(o: Order): { tab: Tab; section: string } {
  const k = o.stageInfo?.key ?? "";
  if (k.includes("measurement")) return { tab: "work", section: "measurement" };
  if (["design_in_progress", "approval_pending"].includes(k)) return { tab: "work", section: "design" };
  if (k.includes("payment")) return { tab: "money", section: "payments" };
  if (["approved", "handover_to_factory", "request_dispatch"].includes(k) || k.startsWith("production") || ["qc", "ready_packed", "dispatch_pending", "ready_to_dispatch", "dispatched"].includes(k))
    return { tab: "work", section: "factory" };
  return { tab: "work", section: "" };
}

/** The order's full record for Design (and the Design Head): one sheet, four tabs, the current step highlighted. */
export function OrderSheet({ ws }: { ws: Workspace }) {
  const id = useUi((s) => s.openOrderId);
  const openOrder = useUi((s) => s.openOrder);
  const order = ws.orders.find((o) => o.id === id) ?? null;
  const [tab, setTab] = useState<Tab>("work");
  const focus = order ? focusOf(order) : null;
  useEffect(() => {
    if (focus) setTab(focus.tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return (
    <Sheet open={!!order} onOpenChange={(v) => !v && openOrder(null)}>
      {order && (
        <SheetContent
          aria-describedby={undefined}
          header={
            <div className="min-w-0">
              <SheetTitle className="truncate text-headline">{order.client}</SheetTitle>
              <SheetDescription className="tabular truncate text-footnote text-muted-foreground">
                {order.reference}{order.area ? ` · ${order.area}` : ""} · {order.location}{order.squareFeet ? ` · ${order.squareFeet} sq ft` : ""}
              </SheetDescription>
            </div>
          }
        >
          <div className="grid gap-4">
            <NextStep order={order} ws={ws} />
            <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
              <TabsList aria-label="Order sections" className="w-full justify-start">
                <TabsTrigger value="work">Work</TabsTrigger>
                <TabsTrigger value="client">
                  Client {(order.gaps ?? []).length > 0 && <Badge tone="warning">{order.gaps!.length}</Badge>}
                </TabsTrigger>
                {order.cashFlow && <TabsTrigger value="money">Money</TabsTrigger>}
                <TabsTrigger value="activity">Activity</TabsTrigger>
              </TabsList>
              <TabsContent value="work" className="grid gap-4">
                <MeasurementPanel order={order} ws={ws} kind="measurement" highlight={focus?.section === "measurement"} />
                <DrawingsPanel order={order} ws={ws} highlight={focus?.section === "design"} />
                {order.clientApproved && <MeasurementPanel order={order} ws={ws} kind="pdi" />}
                <FactoryPanel order={order} ws={ws} highlight={focus?.section === "factory"} />
              </TabsContent>
              <TabsContent value="client">
                <ClientPanel order={order} ws={ws} />
              </TabsContent>
              {order.cashFlow && (
                <TabsContent value="money">
                  <PaymentsPanel order={order} ws={ws} highlight={focus?.section === "payments"} />
                </TabsContent>
              )}
              <TabsContent value="activity">
                <Activity order={order} />
              </TabsContent>
            </Tabs>
          </div>
        </SheetContent>
      )}
    </Sheet>
  );
}

function NextStep({ order: o, ws }: { order: Order; ws: Workspace }) {
  const info = o.stageInfo;
  const due = dueLabel(o.task?.due);
  const owner = info ? OWNER_LABEL[stageOwner(info.key)] : "";
  return (
    <div className="grid gap-2 rounded-lg bg-accent/60 p-4">
      <div className="flex flex-wrap items-center gap-2">
        {info && <StagePill stageKey={info.key} label={info.label} step={info.step} of={info.of} />}
        {info?.detail && <span className="text-footnote text-muted-foreground">{info.detail}</span>}
      </div>
      {info && (
        <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-surface">
          <div className="h-full rounded-full bg-primary" style={{ width: `${(info.step / info.of) * 100}%` }} />
        </div>
      )}
      {o.task && (
        <p className="text-callout">
          <span className="font-semibold">Next: {o.task.title}</span>
          <span className="text-muted-foreground"> · {owner}{o.designerId ? ` · designer ${designerName(ws, o.designerId)}` : ""}</span>
          {due && <Badge tone={due.tone} className="ml-2 align-middle"><Clock aria-hidden />{due.text}</Badge>}
        </p>
      )}
      {(o.gaps ?? []).length > 0 && (
        <p className="flex items-center gap-1.5 text-footnote text-warning"><AlertTriangle className="size-3.5" aria-hidden />{o.gaps!.length} detail{o.gaps!.length > 1 ? "s" : ""} missing from Sales (Client tab)</p>
      )}
      {o.shippingAddress && <p className="flex items-center gap-1.5 text-footnote text-muted-foreground"><MapPin className="size-3.5" aria-hidden />{o.shippingAddress}</p>}
    </div>
  );
}

function Activity({ order: o }: { order: Order }) {
  const items = [...(o.history ?? [])].reverse();
  if (!items.length) return <p className="text-callout text-muted-foreground">Nothing recorded yet.</p>;
  return (
    <ol className="grid gap-3 border-l border-border pl-4" aria-label="Activity, newest first">
      {items.map((h, i) => (
        <li key={i} className="relative">
          <span aria-hidden className="absolute -left-[21px] top-1.5 size-2.5 rounded-full border-2 border-surface bg-primary" />
          <p className="text-callout">{h.text}</p>
          <p className="text-footnote text-muted-foreground"><time dateTime={h.at}>{formatRelative(h.at)}</time></p>
        </li>
      ))}
    </ol>
  );
}
