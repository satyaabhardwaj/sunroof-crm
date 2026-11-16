"use client";
import { useRef, useState } from "react";
import { Check, Copy, FileUp, Mail, MessageCircle, PenTool, Send } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/states";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toaster";
import { useClientDecision, useSendDrawing, useStartDesign, useSubmitDrawing } from "@/hooks/use-drawings";
import { documentUrl, useUpload } from "@/hooks/use-uploads";
import { formatDay, formatRelative } from "@/lib/dates";
import type { DrawingVersion, Order, Workspace } from "@/types/sunroof";
import { ReasonDialog } from "./measurement-panel";
import { DRAWING_STATUS, Section } from "./parts";

/**
 * Design → client approval (owner, 14 Nov; meeting B): start design, each version needs a new CAD file and a new
 * client PDF, V4 and later go to the Design Head first, send to the client by email with a link to that exact
 * version (copy it, or WhatsApp), and the client approves or asks for changes, or the designer records it.
 */
export function DrawingsPanel({ order: o, ws, highlight }: { order: Order; ws: Workspace; highlight?: boolean }) {
  const start = useStartDesign();
  const drawings = o.drawings ?? [];
  const last = drawings.at(-1);
  const inDesign = o.stage === "drawings";
  const status = o.clientApproved ? <Badge tone="success">Client approved V{drawings.find((d) => d.status === "approved")?.version}</Badge> : last ? <Badge tone={DRAWING_STATUS[last.status]?.tone}>V{last.version} · {DRAWING_STATUS[last.status]?.text}</Badge> : undefined;

  if (!inDesign && !drawings.length)
    return (
      <Section id="design-section" title="Design" status={status}>
        <p className="text-callout text-muted-foreground">Design opens once you approve the measurement.</p>
      </Section>
    );

  const canSubmit = ws.writable && inDesign && !o.clientApproved && (!last || ["rejected", "returned"].includes(last.status));
  return (
    <Section id="design-section" title="Design" status={status} highlight={highlight}>
      {inDesign && !o.designStartedAt && !drawings.length && (
        <div className="grid gap-2">
          <p className="text-callout text-muted-foreground">The measurement is approved. Start the design when you begin work, so waiting time and design time stay visible.</p>
          {ws.writable && (
            <Button className="justify-self-start" loading={start.isPending} onClick={() => start.mutate(o.id)}>
              <PenTool aria-hidden /> Start design
            </Button>
          )}
        </div>
      )}
      {drawings.length > 0 && (
        <ol className="grid gap-2" aria-label="Drawing versions" reversed>
          {[...drawings].reverse().map((d) => (
            <VersionRow key={d.version} order={o} ws={ws} drawing={d} current={d === last} />
          ))}
        </ol>
      )}
      {canSubmit && (o.designStartedAt || drawings.length > 0) && <NewVersion order={o} />}
    </Section>
  );
}

function VersionRow({ order: o, ws, drawing: d, current }: { order: Order; ws: Workspace; drawing: DrawingVersion; current: boolean }) {
  const s = DRAWING_STATUS[d.status];
  return (
    <li className="grid gap-3 rounded border border-border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold">V{d.version}</p>
        <Badge tone={s?.tone}>{s?.text ?? d.status}</Badge>
        <span className="text-footnote text-muted-foreground">submitted {formatRelative(d.submittedAt)}</span>
        <span className="ml-auto flex gap-1">
          <a className="inline-flex min-h-10 items-center rounded-sm px-2 text-footnote text-primary underline-offset-4 hover:underline [@media(pointer:coarse)]:min-h-tap" href={documentUrl(o.id, d.pdf)} target="_blank" rel="noopener">Client PDF</a>
          <a className="inline-flex min-h-10 items-center rounded-sm px-2 text-footnote text-primary underline-offset-4 hover:underline [@media(pointer:coarse)]:min-h-tap" href={documentUrl(o.id, d.cad)} target="_blank" rel="noopener">CAD</a>
        </span>
      </div>
      {d.note && <p className="text-callout text-muted-foreground">{d.note}</p>}
      {d.headNote && <Notice tone={d.status === "returned" ? "danger" : "info"}>Design Head: {d.headNote}</Notice>}
      {d.clientReason && <Notice tone="danger">Client: {d.clientReason}</Notice>}
      {current && d.status === "awaiting_head" && <p className="text-callout text-muted-foreground">Version 4 and later are approved by the Design Head before the client sees them.</p>}
      {current && d.status === "ready" && ws.writable && <ShareAndDecide order={o} drawing={d} />}
    </li>
  );
}

function ShareAndDecide({ order: o, drawing: d }: { order: Order; drawing: DrawingVersion }) {
  const send = useSendDrawing();
  const decide = useClientDecision();
  const [email, setEmail] = useState(o.email ?? "");
  const [rejecting, setRejecting] = useState(false);
  const [copied, setCopied] = useState(false);
  const share = d.share;
  const valid = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());
  const copy = async () => {
    if (!share) return;
    try {
      await navigator.clipboard.writeText(share.link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy. Select the link and copy it.");
    }
  };
  return (
    <div className="grid gap-3 border-t border-border pt-3">
      <form
        className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid || !email.trim()) send.mutate({ orderId: o.id, version: d.version, email: valid ? email.trim() : "" });
        }}
      >
        <Field label="Client email" hint="They get a link to this exact version (30 days). Leave empty to only create the link for WhatsApp or copying." error={email && !valid ? "Enter a valid email address." : undefined}>
          <Input type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="client@example.com" />
        </Field>
        <Button type="submit" disabled={!!email.trim() && !valid} loading={send.isPending}>
          <Mail aria-hidden /> {!email.trim() ? (share ? "New link" : "Create link only") : share ? "Send again" : "Email the client"}
        </Button>
      </form>
      {share && (
        <div className="grid gap-2 rounded bg-surface-2 p-3">
          <p className="text-footnote text-muted-foreground">
            Sent {formatRelative(share.sentAt)} to {share.email || "no email"} · email {share.mail} · link works until {formatDay(share.expires)}
          </p>
          <div className="flex gap-2">
            <Input readOnly value={share.link} aria-label="Client approval link" onFocus={(e) => e.currentTarget.select()} className="font-mono text-footnote" />
            <Button variant="outline" onClick={copy} aria-label="Copy the link">
              {copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? "Copied" : "Copy"}
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <a href={share.whatsapp}>
                <MessageCircle aria-hidden /> WhatsApp (desktop app)
              </a>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <a href={share.whatsappWeb} target="_blank" rel="noopener">WhatsApp Web</a>
            </Button>
          </div>
        </div>
      )}
      <div className="grid gap-2">
        <p className="text-callout text-muted-foreground">Client answered by phone or WhatsApp? Record it here.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" loading={decide.isPending && !rejecting} onClick={() => decide.mutate({ orderId: o.id, version: d.version, approve: true, reason: "" })}>
            <Check aria-hidden /> Approved by client
          </Button>
          <Button variant="outline" onClick={() => setRejecting(true)}>Client wants changes</Button>
        </div>
      </div>
      <ReasonDialog
        open={rejecting}
        onClose={() => setRejecting(false)}
        title={`Client wants changes to V${d.version}`}
        label="What does the client want changed?"
        confirm="Record"
        pending={decide.isPending}
        onConfirm={(reason) => decide.mutateAsync({ orderId: o.id, version: d.version, approve: false, reason }).then(() => setRejecting(false), () => undefined)}
      />
    </div>
  );
}

function NewVersion({ order: o }: { order: Order }) {
  const upload = useUpload();
  const submit = useSubmitDrawing();
  const [note, setNote] = useState("");
  const used = new Set((o.drawings ?? []).flatMap((d) => [d.cad, d.pdf]));
  const fresh = (o.documents ?? []).filter((d) => !d.visitId && !used.has(d.id));
  const cad = fresh.filter((d) => d.kind === "cad").at(-1);
  const pdf = fresh.filter((d) => d.kind === "client_pdf").at(-1);
  const version = (o.drawings?.length ?? 0) + 1;
  return (
    <div className="grid gap-3 rounded border border-dashed border-border p-3">
      <p className="font-medium">Version {version}{version >= 4 && <span className="font-normal text-muted-foreground"> · goes to the Design Head first</span>}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <FilePick label="CAD file (DWG or PDF)" accept=".dwg,.pdf" done={cad?.filename} busy={upload.isPending && upload.variables?.kind === "cad"} disabled={upload.isPending} progress={upload.progress}
          onFile={(file) => upload.mutate({ orderId: o.id, kind: "cad", file })} />
        <FilePick label="Client PDF" accept=".pdf,application/pdf" done={pdf?.filename} busy={upload.isPending && upload.variables?.kind === "client_pdf"} disabled={upload.isPending} progress={upload.progress}
          onFile={(file) => upload.mutate({ orderId: o.id, kind: "client_pdf", file })} />
      </div>
      <Field label="Note for this version (optional)">
        <Textarea value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} rows={2} />
      </Field>
      <Button
        className="justify-self-start"
        disabled={!cad || !pdf}
        loading={submit.isPending}
        onClick={() => cad && pdf && submit.mutate({ orderId: o.id, cad: cad.id, pdf: pdf.id, note }, { onSuccess: () => setNote("") })}
      >
        <Send aria-hidden /> Submit V{version}
      </Button>
      {(!cad || !pdf) && <p className="text-footnote text-muted-foreground">Each version needs a new CAD file and a new client PDF.</p>}
    </div>
  );
}

export function FilePick({
  label, accept, done, busy, progress, onFile, capture, disabled,
}: {
  label: string; accept: string; done?: string; busy?: boolean; progress?: number; onFile: (f: File) => void; capture?: "environment";
  /** Another upload on this order is running (one at a time, so the second is not refused as stale). */
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="grid gap-1">
      <input ref={input} type="file" accept={accept} capture={capture} className="sr-only" tabIndex={-1} aria-hidden
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onFile(f); }} />
      <Button type="button" variant={done ? "secondary" : "outline"} className="justify-start" loading={busy} disabled={disabled && !busy} onClick={() => input.current?.click()}>
        {done ? <Check aria-hidden /> : <FileUp aria-hidden />}
        <span className="truncate">{busy ? `Uploading ${Math.round((progress ?? 0) * 100)}%` : done ? `${label}: uploaded` : `Upload ${label.toLowerCase()}`}</span>
      </Button>
      {busy && (
        <div role="progressbar" aria-label={`Uploading ${label}`} aria-valuenow={Math.round((progress ?? 0) * 100)} aria-valuemin={0} aria-valuemax={100} className="h-1 overflow-hidden rounded-full bg-surface-2">
          <div className="h-full bg-primary transition-[width]" style={{ width: `${(progress ?? 0) * 100}%` }} />
        </div>
      )}
    </div>
  );
}
