"use client";
import { useState } from "react";
import { AlertTriangle, CalendarDays, CheckCircle2, Circle, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { StagePill } from "@/components/ui/stage-pill";
import { Notice } from "@/components/ui/states";
import { ReasonDialog } from "@/components/orders/measurement-panel";
import { Facts, Section } from "@/components/orders/parts";
import { useFactoryAction } from "@/hooks/use-factory";
import { useKeyDates } from "@/hooks/use-order-details";
import { dueLabel, formatDay, formatRelative } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { Order, Part, Workspace } from "@/types/sunroof";
import { nextMove } from "./flow";
import type { useFactoryMoves } from "./use-factory-moves";

const PART_STATUS: Record<string, string> = { requested: "Requested", ready: "Ready to dispatch", dispatched: "Dispatched" };

/** One order for the factory: what to make, by when, the next step, issues, QC and dispatch. Totals only, no payment details. */
export function FactorySheet({ order: o, ws, moves, onClose }: { order: Order | null; ws: Workspace; moves: ReturnType<typeof useFactoryMoves>; onClose: () => void }) {
  return (
    <Sheet open={!!o} onOpenChange={(v) => !v && onClose()}>
      {o && (
        <SheetContent
          aria-describedby={undefined}
          header={
            <div className="min-w-0">
              <SheetTitle className="truncate text-headline">{o.client}</SheetTitle>
              <SheetDescription className="tabular truncate text-footnote text-muted-foreground">{o.reference}{o.area ? ` · ${o.area}` : ""} · {o.city || o.location}</SheetDescription>
            </div>
          }
        >
          <Detail order={o} ws={ws} moves={moves} />
        </SheetContent>
      )}
    </Sheet>
  );
}

function Detail({ order: o, ws, moves }: { order: Order; ws: Workspace; moves: ReturnType<typeof useFactoryMoves> }) {
  const act = useFactoryAction();
  const [reporting, setReporting] = useState(false);
  const [resolving, setResolving] = useState<string | null>(null);
  const move = ws.writable ? nextMove(o) : null;
  const openIssues = (o.issues ?? []).filter((i) => i.status === "open");
  const due = dueLabel(o.dates?.requiredDispatch);
  const isFactory = ws.access === "factory" || ws.access === "admin";
  return (
    <div className="grid gap-4">
      <div className="grid gap-2 rounded-lg bg-accent/60 p-4">
        {o.stageInfo && <StagePill stageKey={o.stageInfo.key} label={o.stageInfo.label} step={o.stageInfo.step} of={o.stageInfo.of} />}
        {o.stageInfo?.detail && <p className="text-footnote text-muted-foreground">{o.stageInfo.detail}</p>}
        <p className="flex items-center gap-2 text-callout">
          <CalendarDays className="size-4" aria-hidden /> Needed by <span className="font-semibold">{formatDay(o.dates?.requiredDispatch)}</span>
          {due && due.tone !== "neutral" && <Badge tone={due.tone}>{due.text}</Badge>}
        </p>
        <div className="flex flex-wrap gap-2">
          {move && isFactory && (
            <Button loading={moves.busy(o.id)} onClick={() => moves.run(o, move)}>{move.label}</Button>
          )}
          {o.stageInfo?.key === "qc" && isFactory && ws.writable && (
            <Button variant="outline" onClick={() => moves.setFailing(o)}><XCircle aria-hidden /> QC failed</Button>
          )}
        </div>
        {o.stageInfo?.key === "production_pending" && openIssues.length > 0 && (
          <p className="text-footnote font-medium text-danger">Start waits until the open issue is resolved.</p>
        )}
      </div>

      <Section title="What to make">
        <Facts
          items={[
            ["Models", o.models.map((m) => `${m.code} × ${m.quantity}`).join(", ") || "—"],
            ["Part codes", [o.partCodes?.rafter, o.partCodes?.console].filter(Boolean).join(" · ") || "—"],
            ["PDI required", o.pdiRequired ? "Yes" : "No"],
            ["Size", o.squareFeet ? `${o.squareFeet} sq ft` : "—"],
            ["Ship to", [o.shippingAddress, o.city, o.state].filter(Boolean).join(", ") || "—"],
            ["Handed over", o.handedOverAt ? formatRelative(o.handedOverAt) : "—"],
            ["Designer", ws.designers.find((d) => d.id === o.designerId)?.name ?? "—"],
            ["Ships with", o.parentId ? (ws.orders.find((x) => x.id === o.parentId)?.reference ?? "the main order") : "—"],
          ]}
        />
      </Section>

      {isFactory && ws.writable && <RequiredDate order={o} />}

      <Section
        title="Issues"
        description="Report anything Design must look at. An open issue holds back the start of production until the factory or the Design Head resolves it."
        status={openIssues.length ? <Badge tone="danger">{openIssues.length} open</Badge> : undefined}
      >
        {(o.issues ?? []).length ? (
          <ul className="grid gap-2">
            {(o.issues ?? []).map((i) => (
              <li key={i.id} className={cn("grid gap-1 rounded border p-3", i.status === "open" ? "border-danger/40 bg-danger-soft" : "border-border")}>
                <p className="flex items-start gap-2 text-callout">
                  {i.status === "open" ? <AlertTriangle className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden /> : <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />}
                  <span>{i.text}</span>
                </p>
                <p className="text-footnote text-muted-foreground">
                  {i.at ? `Reported ${formatRelative(i.at)}` : ""}
                  {i.status === "resolved" && ` · resolved by ${i.resolvedBy ?? "—"}: ${i.resolution}`}
                </p>
                {i.status === "open" && ws.writable && (
                  <Button size="sm" variant="outline" className="justify-self-start" onClick={() => setResolving(i.id)}>Resolve</Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-callout text-muted-foreground">No issues reported.</p>
        )}
        {isFactory && ws.writable && (
          <Button variant="outline" className="justify-self-start" onClick={() => setReporting(true)}><AlertTriangle aria-hidden /> Report an issue</Button>
        )}
      </Section>

      {(o.qc ?? []).length > 0 && (
        <Section title="QC history">
          <ul className="grid gap-1 text-callout">
            {(o.qc ?? []).map((q, n) => (
              <li key={n} className="flex flex-wrap items-center gap-2">
                <Badge tone={q.passed ? "success" : "danger"}>{q.passed ? "Passed" : `Failed · ${q.remedy}`}</Badge>
                <span className="text-muted-foreground">{formatRelative(q.at)}</span>
                {q.reason && <span>{q.reason}</span>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      {["dispatch", "dispatched"].includes(o.stage) && (
        <Section title="Dispatch" description="Rafters go first, then consoles. Each needs its payment verified and a request from Design.">
          <div className="grid gap-2 sm:grid-cols-2">
            {(["rafter", "console"] as Part[]).map((p) => {
              const s = o.dispatch?.[p];
              return (
                <div key={p} className="grid gap-1 rounded border border-border p-3">
                  <p className="flex items-center justify-between gap-2 font-medium">
                    {p === "rafter" ? "Rafters" : "Consoles"} <span className="tabular text-footnote text-muted-foreground">{o.partCodes?.[p]}</span>
                  </p>
                  <p className="flex items-center gap-1.5 text-callout">
                    {s?.status === "dispatched" ? <CheckCircle2 className="size-4 text-success" aria-hidden /> : <Circle className="size-4 text-muted-foreground" aria-hidden />}
                    {s?.status ? PART_STATUS[s.status] : "Waiting for payment and request"}
                  </p>
                  <p className="text-footnote text-muted-foreground">Planned {formatDay(o.dates?.[p === "rafter" ? "rafterDispatch" : "consoleDispatch"])}</p>
                </div>
              );
            })}
          </div>
        </Section>
      )}

      {!isFactory && <Notice tone="info">Only the factory moves orders here. You can resolve issues.</Notice>}

      <ReasonDialog
        open={reporting}
        onClose={() => setReporting(false)}
        title="Report an issue"
        description="The designer and the Design Head are told."
        label="What is the issue?"
        confirm="Report issue"
        pending={act.isPending}
        onConfirm={(reason) => act.mutateAsync({ orderId: o.id, action: "issue", reason, issueId: "" }).then(() => setReporting(false), () => undefined)}
      />
      <ReasonDialog
        open={!!resolving}
        onClose={() => setResolving(null)}
        title="Resolve this issue"
        label="How was it resolved?"
        confirm="Resolve"
        destructive={false}
        pending={act.isPending}
        onConfirm={(reason) => act.mutateAsync({ orderId: o.id, action: "resolve", reason, issueId: resolving ?? "" }).then(() => setResolving(null), () => undefined)}
      />
    </div>
  );
}

/** The factory may move only the required date (owner, 14 Nov). */
function RequiredDate({ order: o }: { order: Order }) {
  const save = useKeyDates();
  const [value, setValue] = useState(o.dates?.requiredDispatch ?? "");
  const changed = value && value !== (o.dates?.requiredDispatch ?? "");
  return (
    <Section title="Required date" description="Move it if the factory cannot make the date; the designer is told.">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (changed) save.mutate({ orderId: o.id, requiredDispatch: value });
        }}
      >
        <Field label="Client needs it by" className="w-48">
          <Input type="date" value={value} onChange={(e) => setValue(e.target.value)} required />
        </Field>
        <Button type="submit" variant="outline" disabled={!changed} loading={save.isPending}>Save date</Button>
      </form>
    </Section>
  );
}
