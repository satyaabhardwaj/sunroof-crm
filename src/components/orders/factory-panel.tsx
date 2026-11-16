"use client";
import { useState } from "react";
import { CheckCircle2, CircleAlert, Circle, Factory, Truck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Notice } from "@/components/ui/states";
import { useHandover } from "@/hooks/use-drawings";
import { useDispatchAction } from "@/hooks/use-factory";
import { formatDay, formatRelative } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { Order, Part, Workspace } from "@/types/sunroof";
import { Section } from "./parts";

/** What must be true before Send to factory (backend handover rules). */
export function handoverChecks(o: Order) {
  return [
    { ok: !!o.clientApproved, text: "Client approved a drawing version" },
    { ok: o.balances?.production === 0, text: o.balances?.production == null ? "Production amount recorded by Accounts" : "Production payment confirmed by Accounts" },
    { ok: !!o.dates?.requiredDispatch, text: "Date the client needs it (Client tab → Dates)" },
    { ok: !!o.shippingAddress?.trim(), text: "Shipping address (Client tab)" },
  ];
}

export function FactoryPanel({ order: o, ws, highlight }: { order: Order; ws: Workspace; highlight?: boolean }) {
  if (o.stage === "drawings") return <HandoverCard order={o} ws={ws} highlight={highlight} />;
  if (["assignment", "measurement"].includes(o.stage)) return null;
  return <ProgressCard order={o} ws={ws} highlight={highlight} />;
}

function HandoverCard({ order: o, ws, highlight }: { order: Order; ws: Workspace; highlight?: boolean }) {
  const [open, setOpen] = useState(false);
  const [pdi, setPdi] = useState(false);
  const handover = useHandover();
  const checks = handoverChecks(o);
  const ready = checks.every((c) => c.ok);
  const pdiApproved = (o.visits ?? []).some((v) => v.kind === "pdi" && v.status === "approved");
  return (
    <Section id="factory-section" title="Send to factory" highlight={highlight} description="The factory is emailed and notified with the required date, the models and whether PDI is needed.">
      <ul className="grid gap-1.5">
        {checks.map((c) => (
          <li key={c.text} className="flex items-center gap-2 text-callout">
            {c.ok ? <CheckCircle2 className="size-4 text-success" aria-hidden /> : <Circle className="size-4 text-muted-foreground" aria-hidden />}
            <span className={cn(!c.ok && "text-muted-foreground")}>{c.text}</span>
            <span className="sr-only">{c.ok ? "done" : "not done yet"}</span>
          </li>
        ))}
      </ul>
      {ws.writable && (
        <Button className="justify-self-start" disabled={!ready} onClick={() => (setPdi(false), setOpen(true))}>
          <Factory aria-hidden /> Send to factory
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Send {o.reference} to the factory?</DialogTitle>
            <DialogDescription>Needed by {formatDay(o.dates?.requiredDispatch)}. The factory gets an email and a notification.</DialogDescription>
          </DialogHeader>
          <label className="flex min-h-tap items-center gap-3 rounded border border-border px-3 text-callout">
            <Checkbox checked={pdi} onCheckedChange={(v) => setPdi(v === true)} />
            PDI required
          </label>
          {pdi && !pdiApproved && <Notice tone="warning">PDI is required: book it and approve it first (Work tab → PDI visit).</Notice>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              disabled={pdi && !pdiApproved}
              loading={handover.isPending}
              onClick={() => handover.mutate({ orderId: o.id, pdiRequired: pdi }, { onSuccess: () => setOpen(false) })}
            >
              Send {pdi ? "with PDI" : "without PDI"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Section>
  );
}

const PART_STATUS: Record<string, string> = { requested: "Requested", ready: "Ready to dispatch", dispatched: "Dispatched" };

const FACTORY_STEPS: [string, (o: Order) => string | undefined][] = [
  ["Handed over", (o) => o.handedOverAt],
  ["Accepted", (o) => o.factoryAccepted],
  ["Production started", (o) => o.productionStartedAt],
  ["Production complete", (o) => o.productionCompletedAt],
  ["QC passed", (o) => o.qcPassedAt],
  ["Packed", (o) => o.packedAt],
];

function ProgressCard({ order: o, ws, highlight }: { order: Order; ws: Workspace; highlight?: boolean }) {
  const dispatch = useDispatchAction();
  const openIssues = (o.issues ?? []).filter((i) => i.status === "open");
  const lastQc = (o.qc ?? []).at(-1);
  const part = (p: Part) => o.dispatch?.[p]?.status;
  const canRequest = (p: Part) =>
    ws.writable && o.stage === "dispatch" && !part(p) && (p === "rafter" || part("rafter") === "dispatched") &&
    o.balances?.[p === "rafter" ? "rafter" : "dispatch"] === 0;
  return (
    <Section id="factory-section" title="Factory and dispatch" highlight={highlight} status={o.stage === "dispatched" ? <Badge tone="success">Dispatched</Badge> : undefined}>
      <ol className="grid gap-1.5" aria-label="Factory progress">
        {FACTORY_STEPS.map(([label, at]) => {
          const when = at(o);
          return (
            <li key={label} className="flex items-center gap-2 text-callout">
              {when ? <CheckCircle2 className="size-4 text-success" aria-hidden /> : <Circle className="size-4 text-muted-foreground" aria-hidden />}
              <span className={cn(!when && "text-muted-foreground")}>{label}</span>
              {when && <span className="text-footnote text-muted-foreground">{formatRelative(when)}</span>}
            </li>
          );
        })}
      </ol>
      {lastQc && !lastQc.passed && o.stage !== "packing" && !o.qcPassedAt && (
        <Notice tone="warning">QC failed ({lastQc.remedy}): {lastQc.reason}. Back in production.</Notice>
      )}
      {openIssues.map((i) => (
        <Notice key={i.id} tone="danger">
          <span className="inline-flex items-center gap-1 font-medium"><CircleAlert className="size-4" aria-hidden /> Factory issue</span>: {i.text}. Production waits until the factory or the Design Head resolves it.
        </Notice>
      ))}
      {(o.stage === "dispatch" || o.stage === "dispatched") && (
        <div className="grid gap-2 sm:grid-cols-2">
          {(["rafter", "console"] as const).map((p) => (
            <div key={p} className="grid gap-2 rounded border border-border p-3">
              <div className="flex items-center justify-between">
                <p className="font-medium">{p === "rafter" ? "Rafters" : "Consoles"} <span className="tabular text-footnote text-muted-foreground">{o.partCodes?.[p]}</span></p>
                <Badge tone={part(p) === "dispatched" ? "success" : part(p) ? "info" : "neutral"}>
                  {PART_STATUS[part(p) ?? ""] ?? "Not requested"}
                </Badge>
              </div>
              <p className="text-footnote text-muted-foreground">
                Planned {formatDay(o.dates?.[p === "rafter" ? "rafterDispatch" : "consoleDispatch"])}
                {p === "console" && part("rafter") !== "dispatched" ? " · after the rafters" : ""}
                {o.balances?.[p === "rafter" ? "rafter" : "dispatch"] ? " · payment still due" : ""}
              </p>
              {canRequest(p) && (
                <Button size="sm" className="justify-self-start" loading={dispatch.isPending && dispatch.variables?.part === p} onClick={() => dispatch.mutate({ orderId: o.id, part: p, action: "request", note: "" })}>
                  <Truck aria-hidden /> Request dispatch
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}
