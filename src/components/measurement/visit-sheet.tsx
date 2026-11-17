"use client";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { CalendarClock, CheckCircle2, FileText, Image as ImageIcon, MapPin, MessageSquareWarning, Navigation, Phone, Send, Video, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Notice } from "@/components/ui/states";
import { Textarea } from "@/components/ui/textarea";
import { FilePick } from "@/components/orders/drawings-panel";
import { ChecklistPdfButton } from "./checklist-pdf-button";
import { ReasonDialog } from "@/components/orders/measurement-panel";
import { Facts, Section, Steps, VISIT_STEPS, VisitBadge, visitStep, visitTimes } from "@/components/orders/parts";
import { SlotCalendar, type SlotChoice } from "@/components/orders/slot-calendar";
import { documentUrl, useUpload } from "@/hooks/use-uploads";
import { SITE_ASK_ITEMS, useSiteAsk, useVisitAction } from "@/hooks/use-visits";
import { useEditing } from "@/hooks/use-workspace";
import { formatDay, formatRelative, formatTime } from "@/lib/dates";
import { ALL_ITEMS, MEASUREMENT_CHECKLIST, type ChecklistValues, answered, fromLines, missing, toLines } from "@/lib/measurement-checklist";
import { cn } from "@/lib/utils";
import type { Order, Visit, Workspace } from "@/types/sunroof";
import { addressLine, mapsUrl, nextAction } from "./visits";

/** Reached site: sends the location only if the phone allows it within a few seconds; never blocks. */
export function arriveWithLocation(act: ReturnType<typeof useVisitAction>, orderId: string, visitId: string) {
  const send = (pos?: GeolocationPosition) =>
    act.mutate({ orderId, visitId, action: "arrive", ...(pos ? { latitude: pos.coords.latitude, longitude: pos.coords.longitude } : {}) });
  if (typeof navigator === "undefined" || !navigator.geolocation) return send();
  navigator.geolocation.getCurrentPosition(send, () => send(), { timeout: 6000, maximumAge: 60000, enableHighAccuracy: false });
}

export function VisitSheet({ ws, target, onClose }: { ws: Workspace; target: { orderId: string; visitId: string } | null; onClose: () => void }) {
  const order = ws.orders.find((o) => o.id === target?.orderId);
  const visit = order?.visits?.find((v) => v.id === target?.visitId);
  return (
    <Sheet open={!!(order && visit)} onOpenChange={(v) => !v && onClose()}>
      {order && visit && (
        <SheetContent
          width="sm:max-w-xl"
          aria-describedby={undefined}
          header={
            <div className="min-w-0">
              <SheetTitle className="truncate text-headline">{order.client}</SheetTitle>
              <SheetDescription className="tabular truncate text-footnote text-muted-foreground">
                {visit.kind === "pdi" ? "PDI" : "Measurement"} · {order.reference}
              </SheetDescription>
            </div>
          }
        >
          <VisitDetail order={order} visit={visit} ws={ws} />
        </SheetContent>
      )}
    </Sheet>
  );
}

function VisitDetail({ order: o, visit: v, ws }: { order: Order; visit: Visit; ws: Workspace }) {
  const act = useVisitAction();
  const worker = ws.workers.find((w) => w.id === v.workerId);
  const im = worker?.kind === "installation_manager";
  const next = ws.writable ? nextAction(v, im) : null;
  const [declining, setDeclining] = useState(false);
  const [moving, setMoving] = useState(false);
  const [asking, setAsking] = useState(false);
  const designer = ws.designers.find((d) => d.id === o.designerId)?.name;
  const canMove = ws.writable && ["pending", "confirmed"].includes(v.status);
  return (
    <div className="grid gap-4">
      <div className="grid gap-3 rounded-lg bg-accent/60 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <VisitBadge status={v.status} />
          {v.kind === "pdi" && <Badge tone="peach">PDI</Badge>}
        </div>
        <p className="flex items-center gap-2 text-headline">
          <CalendarClock className="size-5 text-primary" aria-hidden />
          {formatDay(v.start)}, {formatTime(v.start)}–{formatTime(v.end)}
        </p>
        <Steps label="Visit progress" steps={VISIT_STEPS} current={visitStep(v)} times={visitTimes(v)} />
      </div>

      {v.status === "corrections" && v.reviewNote && <Notice tone="danger">The designer asked for: {v.reviewNote}</Notice>}
      {v.flagged && <Notice tone="warning">This visit has been moved {v.reschedules} times; the designer has been told.</Notice>}

      {next === "confirm" && (
        <Section title="Confirm with the client" description="Call the client, then confirm the visit, move it to a time that suits them, or decline.">
          <div className="grid gap-2 sm:grid-cols-3">
            <Button loading={act.isPending && act.variables?.action === "accept"} onClick={() => act.mutate({ orderId: o.id, visitId: v.id, action: "accept" })}>
              <CheckCircle2 aria-hidden /> Confirm
            </Button>
            <Button variant="outline" onClick={() => setMoving(true)}>Move it</Button>
            <Button variant="outline" onClick={() => setDeclining(true)}><X aria-hidden /> Decline</Button>
          </div>
        </Section>
      )}
      {next === "depart" && (
        <Button size="lg" loading={act.isPending} onClick={() => act.mutate({ orderId: o.id, visitId: v.id, action: "depart" })}>
          <Navigation aria-hidden /> I&apos;m on the way
        </Button>
      )}
      {next === "arrive" && (
        <Button size="lg" loading={act.isPending} onClick={() => arriveWithLocation(act, o.id, v.id)}>
          <MapPin aria-hidden /> Reached site
        </Button>
      )}
      {(v.status === "confirmed" || v.status === "departed" || next === "results") && ws.writable && <Results order={o} visit={v} worker={worker?.name} designer={designer} />}
      {v.status === "submitted" && <Notice tone="info">Sent {formatRelative(v.submittedAt)}. The designer reviews it; you are told if anything needs correcting.</Notice>}
      {v.status === "approved" && <Notice tone="success">Approved by the designer.</Notice>}
      {(v.status === "submitted" || v.status === "approved") && v.checklist.length > 0 && (
        <ChecklistPdfButton className="justify-self-start" order={o} visit={v} worker={worker?.name} designer={designer} />
      )}
      {v.status === "rejected" && <Notice tone="danger">Declined{v.reason ? `: ${v.reason}` : ""}. The designer will rebook.</Notice>}

      <Section title="Site and client">
        {o.siteAsk && (
          <Notice tone={o.siteAsk.answeredAt ? "success" : "info"}>
            {o.siteAsk.answeredAt
              ? `The designer updated the details ${formatRelative(o.siteAsk.answeredAt)}.`
              : `Asked the designer ${formatRelative(o.siteAsk.at)} for: ${[...o.siteAsk.items, o.siteAsk.note].filter(Boolean).join(", ")}. Waiting for an answer.`}
          </Notice>
        )}
        <Facts
          items={[
            ["Address", addressLine(o)],
            ["Client phone", o.phone || "—"],
            ["Contact person", [o.poc, o.pocPhone].filter(Boolean).join(" · ") || "—"],
            ["Architect", o.architect || "—"],
            ["Size", o.squareFeet ? `${o.squareFeet} sq ft` : "—"],
            ["Models", o.models.map((m) => `${m.code} × ${m.quantity}`).join(", ") || "—"],
            ["Designer", designer || "—"],
            ["Visit person", worker?.name ?? "—"],
          ]}
        />
        <div className="flex flex-wrap gap-2">
          {o.phone && (
            <Button asChild variant="outline">
              <a href={`tel:${o.phone.replace(/\s/g, "")}`}><Phone aria-hidden /> Call client</a>
            </Button>
          )}
          {o.pocPhone && (
            <Button asChild variant="outline">
              <a href={`tel:${o.pocPhone.replace(/\s/g, "")}`}><Phone aria-hidden /> Call contact person</a>
            </Button>
          )}
          <Button asChild variant="outline">
            <a href={mapsUrl(o)} target="_blank" rel="noopener"><MapPin aria-hidden /> Open in Maps</a>
          </Button>
          {canMove && next !== "confirm" && <Button variant="ghost" onClick={() => setMoving(true)}>Move this visit</Button>}
          {ws.writable && o.designerId && !["approved", "rejected"].includes(v.status) && (
            <Button variant="secondary" onClick={() => setAsking(true)}>
              <MessageSquareWarning aria-hidden /> Ask the designer for details
            </Button>
          )}
        </div>
      </Section>
      <AskDesignerDialog order={o} open={asking} onClose={() => setAsking(false)} designer={designer} />

      {(v.log ?? []).length > 0 && (
        <Section title="Moves">
          <ul className="grid gap-1 text-callout">
            {(v.log ?? []).map((l, i) => (
              <li key={i}>{formatDay(l.from)} → {formatDay(l.to)} · spoke to {l.contact}: {l.reason}</li>
            ))}
          </ul>
        </Section>
      )}

      <ReasonDialog
        open={declining}
        onClose={() => setDeclining(false)}
        title="Decline this visit"
        description="It goes back to the designer to book someone else."
        label="Why can't you take it?"
        confirm="Decline"
        pending={act.isPending}
        onConfirm={(reason) => act.mutateAsync({ orderId: o.id, visitId: v.id, action: "reject", reason }).then(() => setDeclining(false), () => undefined)}
      />
      <MoveDialog open={moving} onClose={() => setMoving(false)} order={o} visit={v} />
    </div>
  );
}

const moveSchema = z.object({
  contact: z.string().trim().min(1, "Say who you spoke to.").max(200),
  reason: z.string().trim().min(1, "Say why the visit moves.").max(2000),
});

/** Moving a visit needs who was spoken to and why; every move is counted and the third is flagged (owner, 14 Nov). */
function MoveDialog({ open, onClose, order: o, visit: v }: { open: boolean; onClose: () => void; order: Order; visit: Visit }) {
  const act = useVisitAction();
  const [slot, setSlot] = useState<SlotChoice | null>(null);
  const [slotError, setSlotError] = useState("");
  const form = useForm<z.infer<typeof moveSchema>>({ resolver: zodResolver(moveSchema), defaultValues: { contact: "", reason: "" } });
  useEditing(open && form.formState.isDirty);
  const close = () => (form.reset(), setSlot(null), setSlotError(""), onClose());
  return (
    <Dialog open={open} onOpenChange={(x) => !x && close()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Move this visit</DialogTitle>
          <DialogDescription>Choose one of your free slots. The designer sees who you spoke to and why.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={form.handleSubmit(async (values) => {
            if (!slot) return setSlotError("Choose the new slot.");
            await act
              .mutateAsync({ orderId: o.id, visitId: v.id, action: "reschedule", date: slot.date, slot: slot.slot, slots: 1, ...values })
              .then(close, () => undefined);
          })}
        >
          <SlotCalendar orderId={o.id} onlyWorker={v.workerId} value={slot} onChange={(c) => (setSlot(c), setSlotError(""))} />
          {slotError && <p role="alert" className="text-footnote font-medium text-danger">{slotError}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Who did you speak to?" required error={form.formState.errors.contact?.message}>
              <Input {...form.register("contact")} placeholder="Client, architect, site supervisor…" autoComplete="off" />
            </Field>
            <Field label="Why does it move?" required error={form.formState.errors.reason?.message}>
              <Textarea rows={2} {...form.register("reason")} />
            </Field>
          </div>
          {(v.reschedules ?? 0) >= 2 && <Notice tone="warning">This will be move number {(v.reschedules ?? 0) + 1}; the designer is alerted from the third.</Notice>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>Cancel</Button>
            <Button type="submit" loading={act.isPending}>Move visit</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Results, as in the Sunrooof Site Measurement Requirements Checklist (owner's PDF, 17 Nov 2026): the rough sketch,
 * site photos and a site video (camera on phones), then the checklist and the sign-off. Mandatory per the owner's
 * meeting: sketch, photos, video and the Google Maps location (src/lib/measurement-checklist.ts).
 */
function Results({ order: o, visit: v, worker, designer }: { order: Order; visit: Visit; worker?: string; designer?: string }) {
  const upload = useUpload();
  const act = useVisitAction();
  const [start] = useState(() => fromLines(v.checklist, o));
  const [values, setValues] = useState<ChecklistValues>(start.values);
  const [notes, setNotes] = useState(start.notes);
  const [signed, setSigned] = useState(start.signed);
  const [error, setError] = useState("");
  useEditing(toLines(values, notes, signed).join("\n") !== v.checklist.join("\n"));
  const set = (key: string, part: "value" | "remark", text: string) => (
    setValues((x) => ({ ...x, [key]: { value: x[key]?.value ?? "", remark: x[key]?.remark ?? "", [part]: text } })), setError("")
  );
  const files = (o.documents ?? []).filter((d) => d.visitId === v.id);
  const of = (kind: string) => files.filter((d) => d.kind === kind);
  const canUpload = ["confirmed", "departed", "arrived", "corrections"].includes(v.status);
  const submit = () => {
    const gaps = [!of("drawing").length && "rough sketch", !of("photo").length && "site photo", !of("video").length && "site video"].filter(Boolean);
    if (gaps.length) return setError("Upload: " + gaps.join(", ") + ".");
    const empty = missing(values);
    if (empty.length) return setError("Fill in: " + empty.join(", ") + ".");
    if (!signed) return setError("Tick the sign-off at the end.");
    setError("");
    act.mutate({ orderId: o.id, visitId: v.id, action: "submit", checklist: toLines(values, notes, signed), documents: files.map((d) => d.id) });
  };
  const busyKind = upload.isPending ? upload.variables?.kind : undefined;
  const pick = (kind: "drawing" | "photo" | "video", label: string, accept: string, capture?: "environment") => (
    <FilePick label={label} accept={accept} capture={capture} busy={busyKind === kind} disabled={upload.isPending} progress={upload.progress}
      done={of(kind).length ? `${of(kind).length}` : undefined}
      onFile={(file) => canUpload && upload.mutate({ orderId: o.id, kind, file, visitId: v.id })} />
  );
  return (
    <Section title={v.status === "corrections" ? "Fix and resubmit" : "Results"} description="Filled on site. Everything goes only to this order's designer.">
      <p className="text-footnote text-muted-foreground">Required: rough sketch, at least one site photo, a site video (up to 25 MB) and the Google Maps location.</p>
      <div className="grid gap-2 sm:grid-cols-3">
        {pick("drawing", "Rough sketch *", ".pdf,.png,.jpg,.jpeg")}
        {pick("photo", "Site photo *", "image/png,image/jpeg", "environment")}
        {pick("video", "Site video *", "video/mp4,video/quicktime,.mp4,.mov", "environment")}
      </div>
      {files.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Uploaded files">
          {files.map((d, i) => (
            <li key={d.id}>
              <a href={documentUrl(o.id, d.id)} target="_blank" rel="noopener" className="inline-flex min-h-tap items-center gap-1.5 rounded-sm border border-border px-3 text-callout hover:bg-surface-2">
                {d.kind === "photo" ? <ImageIcon className="size-4" aria-hidden /> : d.kind === "video" ? <Video className="size-4" aria-hidden /> : <FileText className="size-4" aria-hidden />}
                {d.kind === "photo" ? "Photo" : d.kind === "video" ? "Video" : "Sketch"} {i + 1}
              </a>
            </li>
          ))}
        </ul>
      )}
      <p className="text-footnote text-muted-foreground" aria-live="polite">{answered(values)} of {ALL_ITEMS.length} checklist items answered.</p>
      {MEASUREMENT_CHECKLIST.map((section) => (
        <fieldset key={section.key} className="grid gap-2 rounded border border-border p-3">
          <legend className="px-1 text-headline">{section.title}</legend>
          {section.items.map((item) => (
            <div key={item.key} className="grid gap-2 border-b border-border/60 pb-2 last:border-0 last:pb-0 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] sm:items-start">
              {item.kind === "reading" ? (
                <Field label={item.label} required={item.required} hint={item.hint}>
                  <Input type={item.type ?? "text"} inputMode={item.type === "tel" ? "tel" : undefined} value={values[item.key]?.value ?? ""} maxLength={500} onChange={(e) => set(item.key, "value", e.target.value)} />
                </Field>
              ) : (
                <div className="grid gap-1.5">
                  <p className="text-callout">{item.label}</p>
                  <div role="radiogroup" aria-label={item.label} className="flex gap-1.5">
                    {(["Y", "N", "NA"] as const).map((a) => (
                      <button
                        key={a}
                        type="button"
                        role="radio"
                        aria-checked={values[item.key]?.value === a}
                        onClick={() => set(item.key, "value", values[item.key]?.value === a ? "" : a)}
                        className={cn(
                          "min-h-tap min-w-12 rounded-sm border px-3 text-callout font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring",
                          values[item.key]?.value === a ? "border-primary bg-primary text-primary-foreground" : "border-input hover:bg-surface-2",
                        )}
                      >
                        {a}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <Field label="Remark" className="sm:pt-0">
                <Input value={values[item.key]?.remark ?? ""} maxLength={500} onChange={(e) => set(item.key, "remark", e.target.value)} />
              </Field>
            </div>
          ))}
        </fieldset>
      ))}
      <Field label="Anything else" hint="Optional. One item per line.">
        <Textarea rows={3} value={notes} maxLength={20000} onChange={(e) => (setNotes(e.target.value), setError(""))} />
      </Field>
      <label className="flex min-h-tap cursor-pointer items-start gap-3 rounded-sm border border-border p-3 text-callout">
        <Checkbox className="mt-0.5" checked={signed} onCheckedChange={(c) => (setSigned(c === true), setError(""))} />
        <span>I confirm the above was captured accurately at site and is submitted with the rough sketch, photos and videos for the designer.</span>
      </label>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <Button size="lg" loading={act.isPending} onClick={submit}>
          <Send aria-hidden /> Send to the designer
        </Button>
        <ChecklistPdfButton order={o} visit={v} worker={worker} designer={designer} draft={{ values, notes, signed }} />
      </div>
      {v.status === "confirmed" && <p className="text-footnote text-muted-foreground">You can add results now; marking “on the way” and “reached” helps the designer follow the visit.</p>}
    </Section>
  );
}

/**
 * Send the order back to its designer for what is missing before or during the visit (owner, 17 Nov).
 * What the order lacks is ticked already; the designer gets a notification and a note on the client details.
 */
function AskDesignerDialog({ order: o, open, onClose, designer }: { order: Order; open: boolean; onClose: () => void; designer?: string }) {
  const ask = useSiteAsk();
  const missing = (): string[] => [
    !o.poc && "Contact person", !o.pocPhone && "Contact person phone", !o.site?.inChargePhone && "Site in-charge phone",
    !o.shippingAddress && "Exact address", !o.site?.map && "Google Maps location", !o.squareFeet && "Site size",
  ].filter(Boolean) as string[];
  const [items, setItems] = useState<string[]>(missing);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  useEditing(open && (note !== "" || items.join() !== missing().join()));
  const close = () => (setItems(missing()), setNote(""), setError(""), onClose());
  const toggle = (item: string, on: boolean) => (setItems((x) => (on ? [...x, item] : x.filter((i) => i !== item))), setError(""));
  const send = () => {
    if (!items.length && !note.trim()) return setError("Tick what is missing or write a note.");
    ask.mutate({ orderId: o.id, items, note: note.trim() }, { onSuccess: close });
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Ask {designer || "the designer"} for details</DialogTitle>
          <DialogDescription>{o.client} · {o.reference}. What is missing is ticked already. The designer is told straight away, and you are told when it is filled in.</DialogDescription>
        </DialogHeader>
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend className="sr-only">What is missing</legend>
          {SITE_ASK_ITEMS.map((item) => (
            <label key={item} className="flex min-h-tap cursor-pointer items-center gap-3 rounded-sm border border-border px-3 text-callout has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring">
              <Checkbox checked={items.includes(item)} onCheckedChange={(v) => toggle(item, v === true)} />
              {item}
            </label>
          ))}
        </fieldset>
        <Field label="Anything else" hint="Optional, for example: gate code, best time to reach the site." error={error}>
          <Textarea rows={3} value={note} maxLength={1000} onChange={(e) => (setNote(e.target.value), setError(""))} />
        </Field>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close}>Cancel</Button>
          <Button onClick={send} loading={ask.isPending}><Send aria-hidden /> Send to the designer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
