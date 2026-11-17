"use client";
import { useEffect, useState } from "react";
import { AlertTriangle, Check, FileText, Timer, UserPlus, Wand2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState, Notice } from "@/components/ui/states";
import { ReasonDialog } from "@/components/orders/measurement-panel";
import { Section } from "@/components/orders/parts";
import { useHeadReview } from "@/hooks/use-drawings";
import { useFactoryAction } from "@/hooks/use-factory";
import { useAssign, useAutoAssign, useAutoAssignAll, useDesignerRanking } from "@/hooks/use-staff";
import { documentUrl } from "@/hooks/use-uploads";
import { formatRelative } from "@/lib/dates";
import { formatLakh } from "@/lib/money";
import { SKILL_LABEL } from "@/lib/schemas/sunroof";
import { cn } from "@/lib/utils";
import type { Order, Workspace } from "@/types/sunroof";

/** Everything waiting on the Design Head: orders to assign, V4+ versions to approve, open factory issues. */
export function TodoTab({ ws, onOpen }: { ws: Workspace; onOpen: (id: string) => void }) {
  const unassigned = ws.orders.filter((o) => !o.designerId || o.stage === "assignment");
  const approvals = ws.orders.filter((o) => o.drawings?.at(-1)?.status === "awaiting_head");
  const issues = ws.orders.flatMap((o) => (o.issues ?? []).filter((i) => i.status === "open").map((issue) => ({ order: o, issue })));
  const all = useAutoAssignAll();
  // Only the Design Head assigns designers (owner, 17 Nov): everyone else, admins included, only watches.
  const canAssign = ws.writable && ws.access === "design-head";
  if (!unassigned.length && !approvals.length && !issues.length)
    return <EmptyState icon={Check} title="Nothing is waiting for you" description="Orders to assign, V4+ drawings and factory issues appear here." />;
  return (
    <div className="grid gap-4">
      <Section
        title="Designers to assign"
        status={<Badge tone={unassigned.length ? "warning" : "success"}>{unassigned.length}</Badge>}
        description={canAssign ? "Skill first (every needed skill at the minimum), then most room under the monthly revenue target. Not assigned within 30 minutes: it is assigned automatically." : "Only the Design Head assigns designers. Anything not assigned within 30 minutes is assigned automatically."}
      >
        {unassigned.length > 1 && canAssign && (
          <Button variant="secondary" className="justify-self-start" loading={all.isPending} onClick={() => all.mutate()}>
            <Wand2 aria-hidden /> Assign all automatically
          </Button>
        )}
        {unassigned.length ? (
          <ul className="grid gap-3 lg:grid-cols-2">{unassigned.map((o) => <AssignCard key={o.id} order={o} canAssign={canAssign} onOpen={() => onOpen(o.id)} />)}</ul>
        ) : (
          <p className="text-callout text-muted-foreground">Every order has a designer.</p>
        )}
      </Section>
      <Section title="Drawings to approve (V4 and later)" status={<Badge tone={approvals.length ? "warning" : "success"}>{approvals.length}</Badge>}>
        {approvals.length ? <ul className="grid gap-3 lg:grid-cols-2">{approvals.map((o) => <ApprovalCard key={o.id} order={o} ws={ws} onOpen={() => onOpen(o.id)} />)}</ul> : <p className="text-callout text-muted-foreground">No version is waiting for you.</p>}
      </Section>
      <Section title="Factory issues" status={<Badge tone={issues.length ? "danger" : "success"}>{issues.length}</Badge>} description="An open issue holds back the start of production.">
        {issues.length ? (
          <ul className="grid gap-3 lg:grid-cols-2">{issues.map(({ order, issue }) => <IssueCard key={issue.id} order={order} issueId={issue.id} text={issue.text} at={issue.at} ws={ws} onOpen={() => onOpen(order.id)} />)}</ul>
        ) : (
          <p className="text-callout text-muted-foreground">No open issues.</p>
        )}
      </Section>
    </div>
  );
}

function OrderLine({ order: o, onOpen }: { order: Order; onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="grid gap-0.5 rounded-sm text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
      <span className="font-semibold">{o.client}</span>
      <span className="tabular text-footnote text-muted-foreground">
        {o.reference} · {o.city || o.location}{o.value ? ` · ${formatLakh(o.value)}` : ""}
        {o.clientType && o.clientType !== "normal" ? ` · ${o.clientType === "hni" ? "HNI" : "Celebrity"}` : ""}{o.projectType ? ` · ${o.projectType}` : ""}
      </span>
    </button>
  );
}

/** Minutes left before the 30-minute auto-assign, ticking every 30 s; null when the clock has not started. */
function useMinutesLeft(until?: string) {
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setAt(Date.now());
    tick();
    const id = setInterval(tick, 30000);
    return () => clearInterval(id);
  }, []);
  if (!until || at === null) return null;
  return Math.max(0, Math.ceil((Date.parse(until) - at) / 60000));
}

function AssignCard({ order: o, canAssign, onOpen }: { order: Order; canAssign: boolean; onOpen: () => void }) {
  const [choosing, setChoosing] = useState(false);
  const auto = useAutoAssign();
  const left = useMinutesLeft(o.assignBy);
  return (
    <li>
      <Card className="grid gap-3 p-4">
        <OrderLine order={o} onOpen={onOpen} />
        {o.assignStuck ? (
          <Badge tone="danger" className="justify-self-start">30 minutes passed: no designer can take it</Badge>
        ) : left !== null && (
          <p className={cn("flex items-center gap-1.5 text-footnote font-medium", left <= 5 ? "text-danger" : "text-warning")}>
            <Timer className="size-4" aria-hidden />
            {left > 0 ? `Assigned automatically in ${left} min` : "Being assigned automatically…"}
          </p>
        )}
        {canAssign && (
          <div className="flex flex-wrap gap-2">
            <Button loading={auto.isPending} onClick={() => auto.mutate(o.id)}><Wand2 aria-hidden /> Assign automatically</Button>
            <Button variant="outline" onClick={() => setChoosing(true)}><UserPlus aria-hidden /> See ranking</Button>
          </div>
        )}
      </Card>
      <RankingDialog order={choosing ? o : null} onClose={() => setChoosing(false)} />
    </li>
  );
}

/** Who would get the order and why; the Design Head can always pick by hand. */
export function RankingDialog({ order, onClose }: { order: Order | null; onClose: () => void }) {
  const ranking = useDesignerRanking(order?.id ?? null);
  const assign = useAssign();
  return (
    <Dialog open={!!order} onOpenChange={(v) => !v && onClose()}>
      {order && (
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Assign {order.client}</DialogTitle>
            <DialogDescription>
              Needs {ranking.data?.ranking[0]?.traits.map((t) => SKILL_LABEL[t]).join(", ") || "…"}. Best first: eligible on skill, then most room under the monthly target.
            </DialogDescription>
          </DialogHeader>
          {ranking.isPending ? (
            <Skeleton className="h-40" />
          ) : ranking.isError ? (
            <ErrorState message={ranking.error.message} onRetry={() => void ranking.refetch()} />
          ) : !ranking.data.ranking.length ? (
            <Notice tone="warning">No designer can take this order. Add designers or raise their capacity.</Notice>
          ) : (
            <ol className="grid gap-2">
              {ranking.data.ranking.map((r, i) => (
                <li key={r.designerId} className={cn("grid gap-2 rounded border p-3 sm:grid-cols-[1fr_auto] sm:items-center", i === 0 && r.eligible ? "border-primary/50 bg-accent/40" : "border-border")}>
                  <div className="grid gap-1">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {r.name}
                      {i === 0 && r.eligible && <Badge tone="primary">Best match</Badge>}
                      {!r.eligible && <Badge tone="neutral">Below the skill bar</Badge>}
                      {r.available && <Badge tone="success">Punched in</Badge>}
                    </p>
                    <p className="text-footnote text-muted-foreground">
                      Lowest needed skill {r.lowest}/5 · {formatLakh(r.assigned)} of {formatLakh(r.target)} this month · {r.load} open order{r.load === 1 ? "" : "s"}
                    </p>
                    <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-surface-2">
                      <div className={cn("h-full rounded-full", r.assigned > r.target ? "bg-warning" : "bg-primary")} style={{ width: `${Math.min(100, (r.assigned / Math.max(r.target, 1)) * 100)}%` }} />
                    </div>
                  </div>
                  <Button
                    variant={i === 0 && r.eligible ? "default" : "outline"}
                    loading={assign.isPending && assign.variables?.designerId === r.designerId}
                    onClick={() => assign.mutate({ orderId: order.id, designerId: r.designerId }, { onSuccess: onClose })}
                  >
                    Assign
                  </Button>
                </li>
              ))}
            </ol>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>Close</Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}

function ApprovalCard({ order: o, ws, onOpen }: { order: Order; ws: Workspace; onOpen: () => void }) {
  const review = useHeadReview();
  const [returning, setReturning] = useState(false);
  const d = o.drawings!.at(-1)!;
  const earlier = o.drawings!.slice(0, -1).filter((x) => x.clientReason || x.headNote);
  return (
    <li>
      <Card className="grid gap-3 p-4">
        <OrderLine order={o} onOpen={onOpen} />
        <p className="text-callout"><span className="font-semibold">V{d.version}</span> · submitted {formatRelative(d.submittedAt)} by {ws.designers.find((x) => x.id === o.designerId)?.name ?? "the designer"}</p>
        {d.note && <p className="text-callout text-muted-foreground">“{d.note}”</p>}
        {earlier.length > 0 && <p className="text-footnote text-muted-foreground">Last feedback: {earlier.at(-1)!.clientReason || earlier.at(-1)!.headNote}</p>}
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline"><a href={documentUrl(o.id, d.pdf)} target="_blank" rel="noopener"><FileText aria-hidden /> Client PDF</a></Button>
          <Button asChild variant="ghost"><a href={documentUrl(o.id, d.cad)} target="_blank" rel="noopener">CAD</a></Button>
        </div>
        {ws.writable && (
          <div className="flex flex-wrap gap-2">
            <Button loading={review.isPending && review.variables?.approve} onClick={() => review.mutate({ orderId: o.id, version: d.version, approve: true, reason: "" })}><Check aria-hidden /> Approve for the client</Button>
            <Button variant="outline" onClick={() => setReturning(true)}>Return to designer</Button>
          </div>
        )}
      </Card>
      <ReasonDialog
        open={returning}
        onClose={() => setReturning(false)}
        title={`Return V${d.version}`}
        label="What must the designer change?"
        confirm="Return"
        pending={review.isPending}
        onConfirm={(reason) => review.mutateAsync({ orderId: o.id, version: d.version, approve: false, reason }).then(() => setReturning(false), () => undefined)}
      />
    </li>
  );
}

function IssueCard({ order: o, issueId, text, at, ws, onOpen }: { order: Order; issueId: string; text: string; at?: string; ws: Workspace; onOpen: () => void }) {
  const act = useFactoryAction();
  const [resolving, setResolving] = useState(false);
  return (
    <li>
      <Card className="grid gap-3 border-danger/40 p-4">
        <OrderLine order={o} onOpen={onOpen} />
        <p className="flex items-start gap-2 text-callout"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />{text}</p>
        {at && <p className="text-footnote text-muted-foreground">Reported {formatRelative(at)}</p>}
        {ws.writable && <Button variant="outline" className="justify-self-start" onClick={() => setResolving(true)}>Resolve</Button>}
      </Card>
      <ReasonDialog
        open={resolving}
        onClose={() => setResolving(false)}
        title="Resolve this issue"
        label="How was it resolved?"
        confirm="Resolve"
        destructive={false}
        pending={act.isPending}
        onConfirm={(reason) => act.mutateAsync({ orderId: o.id, action: "resolve", reason, issueId }).then(() => setResolving(false), () => undefined)}
      />
    </li>
  );
}
