"use client";
import { useEffect, useState } from "react";
import { CalendarCheck, FileText, Image as ImageIcon, Wand2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Notice } from "@/components/ui/states";
import { Textarea } from "@/components/ui/textarea";
import { useAutoBookVisit, useBookVisit, useReviewVisit } from "@/hooks/use-visits";
import { documentUrl } from "@/hooks/use-uploads";
import { workerName } from "@/hooks/use-orders";
import { formatDay, formatTime } from "@/lib/dates";
import type { Order, Visit, Workspace } from "@/types/sunroof";
import { ChecklistPdfButton } from "@/components/measurement/checklist-pdf-button";
import { Section, Steps, VISIT_STEPS, VisitBadge, openVisit, visitStep, visitTimes } from "./parts";
import { SlotCalendar, type SlotChoice } from "./slot-calendar";

/** Book the measurement (or PDI), follow it, and approve it or ask for corrections. */
export function MeasurementPanel({ order: o, ws, kind, highlight }: { order: Order; ws: Workspace; kind: "measurement" | "pdi"; highlight?: boolean }) {
  const visit = openVisit(o, kind);
  const past = (o.visits ?? []).filter((v) => v.kind === kind && v !== visit);
  const canBook = ws.writable && !visit && (kind === "measurement" ? o.stage === "measurement" : !!o.clientApproved && !(o.visits ?? []).some((v) => v.kind === "pdi" && v.status === "approved"));
  const title = kind === "pdi" ? "PDI visit" : "Measurement";
  const status = visit ? <VisitBadge status={visit.status} /> : past.some((v) => v.status === "approved") ? <Badge tone="success">Approved</Badge> : undefined;
  return (
    <Section id={kind + "-section"} title={title} status={status} highlight={highlight}>
      {visit && <VisitCard order={o} visit={visit} ws={ws} />}
      {canBook && <Booking order={o} kind={kind} />}
      {!visit && !canBook && !past.length && (
        <p className="text-callout text-muted-foreground">{kind === "pdi" ? "PDI can be booked once the client has approved a drawing." : "Booking opens when the order is waiting for measurement."}</p>
      )}
      {past.length > 0 && (
        <details className="text-callout">
          <summary className="cursor-pointer text-muted-foreground">Earlier visits ({past.length})</summary>
          <ul className="mt-2 grid gap-1">
            {past.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center gap-2">
                <VisitBadge status={v.status} /> {workerName(ws, v.workerId)} · {formatDay(v.start)}
                {v.reason && <span className="text-muted-foreground">· {v.reason}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </Section>
  );
}

function VisitCard({ order: o, visit: v, ws }: { order: Order; visit: Visit; ws: Workspace }) {
  const review = useReviewVisit();
  const [asking, setAsking] = useState(false);
  const files = (o.documents ?? []).filter((d) => d.visitId === v.id);
  return (
    <div className="grid gap-3">
      <Steps label="Visit progress" steps={VISIT_STEPS} current={visitStep(v)} times={visitTimes(v)} />
      <p className="text-callout">
        <span className="font-medium">{workerName(ws, v.workerId)}</span> · {formatDay(v.start)}, {formatTime(v.start)}–{formatTime(v.end)}
        {v.lateMinutes ? <span className="text-warning"> · reached {v.lateMinutes} min late</span> : null}
      </p>
      {v.flagged && <Notice tone="warning">Rescheduled {v.reschedules} times. Check with the client and the visit person.</Notice>}
      {(v.log ?? []).length > 0 && (
        <ul className="grid gap-1 text-footnote text-muted-foreground">
          {(v.log ?? []).map((l, i) => (
            <li key={i}>
              Moved from {formatDay(l.from)} to {formatDay(l.to)} after speaking to {l.contact}: {l.reason}
            </li>
          ))}
        </ul>
      )}
      {v.status === "corrections" && v.reviewNote && <Notice tone="danger">You asked for: {v.reviewNote}</Notice>}
      {files.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Visit files">
          {files.map((d) => (
            <li key={d.id}>
              <a href={documentUrl(o.id, d.id)} target="_blank" rel="noopener" className="inline-flex min-h-10 items-center gap-1.5 rounded-sm border border-border px-3 text-callout hover:bg-surface-2 [@media(pointer:coarse)]:min-h-tap">
                {d.kind === "photo" ? <ImageIcon className="size-4" aria-hidden /> : <FileText className="size-4" aria-hidden />}
                {d.kind === "photo" ? "Site photo" : d.kind === "video" ? "Site video" : "Rough sketch"}
              </a>
            </li>
          ))}
        </ul>
      )}
      {v.checklist.length > 0 && v.status === "submitted" && (
        <ul className="list-inside list-disc text-callout">{v.checklist.map((c, i) => <li key={i}>{c}</li>)}</ul>
      )}
      {v.checklist.length > 0 && ["submitted", "approved", "corrections"].includes(v.status) && (
        <ChecklistPdfButton className="justify-self-start" order={o} visit={v} worker={workerName(ws, v.workerId)} designer={ws.designers.find((d) => d.id === o.designerId)?.name} />
      )}
      {v.status === "submitted" && ws.writable && (
        <div className="flex flex-wrap gap-2">
          <Button loading={review.isPending && !asking} onClick={() => review.mutate({ orderId: o.id, visitId: v.id, approve: true, reason: "" })}>
            <CalendarCheck aria-hidden /> Approve {v.kind === "pdi" ? "PDI" : "measurement"}
          </Button>
          <Button variant="outline" onClick={() => setAsking(true)}>Ask for corrections</Button>
        </div>
      )}
      <ReasonDialog
        open={asking}
        onClose={() => setAsking(false)}
        title="Ask for corrections"
        description={`${workerName(ws, v.workerId)} is told what to fix.`}
        label="What needs correcting?"
        confirm="Send back"
        pending={review.isPending}
        onConfirm={(reason) => review.mutateAsync({ orderId: o.id, visitId: v.id, approve: false, reason }).then(() => setAsking(false), () => undefined)}
      />
    </div>
  );
}

function Booking({ order: o, kind }: { order: Order; kind: "measurement" | "pdi" }) {
  const [choice, setChoice] = useState<SlotChoice | null>(null);
  const book = useBookVisit();
  const auto = useAutoBookVisit();
  return (
    <div className="grid gap-3">
      <p className="text-callout text-muted-foreground">
        Choose who goes and when. Executives are confirmed straight away; installation managers confirm with the client first.
      </p>
      <SlotCalendar orderId={o.id} value={choice} onChange={setChoice} />
      <div className="sticky bottom-0 -mx-4 flex flex-wrap gap-2 border-t border-border bg-surface px-4 py-3 sm:static sm:mx-0 sm:border-0 sm:p-0">
        <Button
          disabled={!choice}
          loading={book.isPending}
          onClick={() => choice && book.mutate({ orderId: o.id, kind, workerId: choice.workerId, date: choice.date, slot: choice.slot, slots: 1 }, { onSuccess: () => setChoice(null) })}
        >
          <CalendarCheck aria-hidden /> {choice ? "Book this slot" : "Choose a slot"}
        </Button>
        <Button variant="outline" loading={auto.isPending} onClick={() => auto.mutate({ orderId: o.id, kind })}>
          <Wand2 aria-hidden /> Book the earliest automatically
        </Button>
      </div>
    </div>
  );
}

/** A small dialog that needs a reason before it confirms. */
export function ReasonDialog({
  open, onClose, title, description, label, confirm, pending, onConfirm, destructive = true,
}: {
  open: boolean; onClose: () => void; title: string; description?: string; label: string; confirm: string; pending?: boolean;
  onConfirm: (reason: string) => void; destructive?: boolean;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) {
      setReason("");
      setError("");
    }
  }, [open]);
  const close = () => onClose();
  return (
    <Dialog open={open} onOpenChange={(v) => !v && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!reason.trim()) return setError("A reason is required.");
            onConfirm(reason.trim());
          }}
        >
          <Field label={label} required error={error}>
            <Textarea value={reason} maxLength={2000} onChange={(e) => (setReason(e.target.value), setError(""))} autoFocus />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>Cancel</Button>
            <Button type="submit" variant={destructive ? "destructive" : "default"} loading={pending}>{confirm}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
