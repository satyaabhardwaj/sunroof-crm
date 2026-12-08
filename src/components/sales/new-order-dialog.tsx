"use client";
import { useMemo, useState } from "react";
import { ArrowRight, Search, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { createApiClient, apiError } from "@/lib/api-client";
import { matches, textOf } from "@/lib/query-match";
import { cn } from "@/lib/utils";
import { allRows, stageOf, useSalesSheet } from "./sales-data";
import { useStageMove } from "./stage-dialog";
import { flowSteps, StageFlow } from "./stage-flow";
import { tone } from "./tones";

const api = createApiClient();
const select = "h-10 w-full rounded-md border border-input bg-surface px-3 text-callout";
const CLIENT = "Client";

/**
 * Sameer's New order (8 Dec 2026, owner: "a flow … on the side like a line graph, jump wherever we want"): pick a lead or add a new
 * client (who lands in New leads), then walk it along the stages on the left. Each step opens the same form as the leads table
 * (what Zoho asks on that move; Closed opens the order closure form).
 */
export function NewOrderDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const sheet = useSalesSheet({ enabled: open });
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<"find" | "new">("find");
  const [client, setClient] = useState({ name: "", mobile: "", city: "", sm: "", value: "" });
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const [dealId, setDealId] = useState<string | null>(null);
  const stage = useStageMove(sheet.reload);

  const leads = useMemo(() => allRows(sheet.data), [sheet.data]);
  const found = useMemo(() => (q.trim() ? leads.filter((lead) => matches(textOf(lead), q)).slice(0, 40) : []), [leads, q]);
  const sms = Object.keys(sheet.data?.smIds ?? {});
  const lead = dealId ? leads.find((l) => l.dealId === dealId) : undefined;
  const { path, side } = flowSteps(sheet.data);
  const now = lead ? stageOf(lead) : CLIENT;
  const at = path.indexOf(now);
  const next = lead && at >= 0 && at < path.length - 1 ? path[at + 1] : lead && side.includes(now) ? path[1] : null;
  const tones = sheet.data?.config.stageTones ?? {};

  const reset = () => {
    setQ(""); setMode("find"); setProblem(""); setDealId(null); setClient({ name: "", mobile: "", city: "", sm: "", value: "" });
  };
  const close = () => { reset(); onClose(); };

  async function addClient() {
    setSaving(true);
    try {
      const r = await api.post<{ dealId: string }>("/api/sales/leads", {
        name: client.name, sm: client.sm, mobile: client.mobile, city: client.city, value: client.value ? Number(client.value.replace(/[₹,\s]/g, "")) : null,
      });
      await sheet.reload();
      toast.success(`${client.name.trim()} added to New leads`);
      setClient({ name: "", mobile: "", city: "", sm: "", value: "" });
      setProblem("");
      setDealId(r.data.dealId);
    } catch (e) {
      setProblem(apiError(e));
    } finally {
      setSaving(false);
    }
  }

  /** Jump to a step: the client step goes back to picking; a stage opens what that move asks (Closed: the closure form). */
  async function jump(to: string) {
    setProblem("");
    if (to === CLIENT) { setDealId(null); return; }
    if (!lead || to === now) return;
    try { // each step opens what that move asks (Closed: the order closure form)
      await stage.move({ dealId: lead.dealId, name: lead.Client_Name ?? "Lead", value: to });
    } catch (e) {
      setProblem(apiError(e));
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !o && close()}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>New order</DialogTitle>
            <DialogDescription>Pick the lead or add a new client, then take it along the steps. Click any step on the left to jump there.</DialogDescription>
          </DialogHeader>
          <div className="grid min-w-0 gap-5 sm:grid-cols-[13rem_minmax(0,1fr)]">
            <StageFlow dealId={lead?.dealId ?? null} first={CLIENT} onJump={(s) => void jump(s)} />
            <div className="grid min-w-0 content-start gap-3">
              {lead ? (
                <LeadStep lead={lead} now={now} next={next} pill={tone(tones[now]).pill} onNext={() => next && void jump(next)} onOther={() => setDealId(null)} />
              ) : (
                <>
                  <div role="tablist" aria-label="Client" className="flex gap-1 rounded-full bg-surface-2 p-1">
                    {(["find", "new"] as const).map((m) => (
                      <button key={m} role="tab" aria-selected={mode === m} onClick={() => setMode(m)}
                        className={"flex-1 rounded-full py-1.5 text-callout " + (mode === m ? "bg-surface font-semibold shadow-1" : "text-muted-foreground")}>
                        {m === "find" ? "Existing lead" : "New client"}
                      </button>
                    ))}
                  </div>
                  {mode === "find" ? (
                    <div className="grid gap-2">
                      <label className="relative">
                        <span className="sr-only">Find the lead</span>
                        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                        <Input autoFocus className="pl-9" placeholder="Name, city, phone, SM… e.g. Mohan Chandigarh" value={q} onChange={(e) => setQ(e.target.value)} />
                      </label>
                      <ul className="max-h-[46vh] divide-y divide-border overflow-auto rounded-lg border border-border">
                        {sheet.isError && (
                          <li role="alert" className="flex items-center justify-between gap-2 p-3 text-footnote text-danger">
                            {apiError(sheet.error)}
                            <Button size="sm" variant="outline" onClick={() => sheet.refetch()}>Try again</Button>
                          </li>
                        )}
                        {!q.trim() && !sheet.isError && <li className="p-3 text-footnote text-muted-foreground">{leads.length ? `${leads.length} leads on the sheet. Type to find one.` : "Loading the sheet…"}</li>}
                        {q.trim() && !found.length && <li className="p-3 text-footnote text-muted-foreground">No lead matches. Add it as a new client.</li>}
                        {found.map((l) => (
                          <li key={l.dealId}>
                            <button onClick={() => setDealId(l.dealId)} className="flex w-full items-center gap-2 p-2.5 text-left text-callout hover:bg-surface-2">
                              <span aria-hidden className={cn("size-2 shrink-0 rounded-full", tone(tones[stageOf(l)]).dot)} />
                              <b className="font-medium">{l.Client_Name ?? "—"}</b>
                              <span className="truncate text-footnote text-muted-foreground">{[l.Area, stageOf(l), l.sm].filter(Boolean).join(" · ")}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="grid gap-1 sm:col-span-2"><span className="text-footnote text-muted-foreground">Client name *</span>
                        <Input autoFocus value={client.name} onChange={(e) => setClient({ ...client, name: e.target.value })} /></label>
                      <label className="grid gap-1"><span className="text-footnote text-muted-foreground">Sales manager *</span>
                        <select className={select} value={client.sm} onChange={(e) => setClient({ ...client, sm: e.target.value })}>
                          <option value="">Choose…</option>
                          {sms.map((s) => <option key={s}>{s}</option>)}
                        </select></label>
                      <label className="grid gap-1"><span className="text-footnote text-muted-foreground">Mobile *</span>
                        <Input type="tel" value={client.mobile} onChange={(e) => setClient({ ...client, mobile: e.target.value })} /></label>
                      <label className="grid gap-1"><span className="text-footnote text-muted-foreground">City *</span>
                        <Input value={client.city} onChange={(e) => setClient({ ...client, city: e.target.value })} /></label>
                      <label className="grid gap-1"><span className="text-footnote text-muted-foreground">Order value (₹)</span>
                        <Input inputMode="decimal" value={client.value} onChange={(e) => setClient({ ...client, value: e.target.value })} /></label>
                      <p className="text-footnote text-muted-foreground sm:col-span-2">The client goes to New leads on the sales manager&apos;s tab. Take it further from there, one step at a time.</p>
                    </div>
                  )}
                </>
              )}
              {problem && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-footnote text-danger">{problem}</p>}
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={close}>{lead ? "Done" : "Cancel"}</Button>
            {!lead && mode === "new" && (
              <Button onClick={addClient} disabled={saving || client.name.trim().length < 2 || !client.sm || client.mobile.replace(/\D/g, "").length < 7 || !client.city.trim()}>
                <UserPlus aria-hidden /> {saving ? "Adding…" : "Add to New leads"}
              </Button>
            )}
          </DialogFooter>
          {stage.dialog}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The chosen lead: where it is now and the one obvious next step. */
function LeadStep({ lead, now, next, pill, onNext, onOther }: {
  lead: { Client_Name?: string | null; Area?: string | null; sm: string; Value?: unknown }; now: string; next: string | null; pill: string; onNext: () => void; onOther: () => void;
}) {
  return (
    <div className="grid gap-4 rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-headline">{lead.Client_Name ?? "—"}</p>
          <p className="text-footnote text-muted-foreground">{[lead.Area, lead.sm].filter(Boolean).join(" · ")}</p>
        </div>
        <span className={cn("rounded-full px-3 py-1 text-footnote font-semibold", pill)}>{now || "—"}</span>
      </div>
      {next ? (
        <div className="grid gap-2">
          <p className="text-footnote text-muted-foreground">Next step</p>
          <Button onClick={onNext} className="justify-between">
            {next} <ArrowRight aria-hidden />
          </Button>
          <p className="text-footnote text-muted-foreground">It asks what Zoho asks on that move. Or click any step on the left.</p>
        </div>
      ) : (
        <p className="text-footnote text-muted-foreground">This lead is at the end of the flow. Click a step on the left to move it.</p>
      )}
      <button type="button" onClick={onOther} className="justify-self-start text-footnote text-muted-foreground underline-offset-2 hover:underline">
        Choose another client
      </button>
    </div>
  );
}
