"use client";
import { useMemo, useState } from "react";
import { Search, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { createApiClient, apiError } from "@/lib/api-client";
import { matches, textOf } from "@/lib/query-match";
import { ClosureDialog } from "./closure-dialog";
import { allRows, stageOf, useSalesSheet } from "./sales-data";

const api = createApiClient();
const select = "h-10 w-full rounded-md border border-input bg-surface px-3 text-callout";

/**
 * Sameer's own order (8 Dec 2026): pick any lead on the sheet, or add a new client to an SM's tab, then fill the order closure form.
 * The closure form saves the order in the CRM and queues it for Zoho, exactly as closing from the sheet does.
 */
export function NewOrderDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const sheet = useSalesSheet({ enabled: open });
  const [q, setQ] = useState("");
  const [mode, setMode] = useState<"find" | "new">("find");
  const [client, setClient] = useState({ name: "", mobile: "", city: "", sm: "", value: "" });
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const [closing, setClosing] = useState<string | null>(null);

  const leads = useMemo(() => allRows(sheet.data), [sheet.data]);
  const found = useMemo(() => (q.trim() ? leads.filter((lead) => matches(textOf(lead), q)).slice(0, 40) : []), [leads, q]);
  const sms = Object.keys(sheet.data?.smIds ?? {});

  const reset = () => {
    setQ(""); setMode("find"); setProblem(""); setClient({ name: "", mobile: "", city: "", sm: "", value: "" });
  };
  const close = () => { reset(); onClose(); };
  const pick = (dealId: string) => { setClosing(dealId); onClose(); };

  async function addClient() {
    setSaving(true);
    try {
      const r = await api.post<{ dealId: string }>("/api/sales/leads", {
        name: client.name, sm: client.sm, mobile: client.mobile, city: client.city, value: client.value ? Number(client.value.replace(/[₹,\s]/g, "")) : null,
      });
      await sheet.reload();
      reset();
      pick(r.data.dealId);
    } catch (e) {
      setProblem(apiError(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !o && close()}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>New order</DialogTitle>
            <DialogDescription>Pick the lead, or add a new client, then fill the order closure form.</DialogDescription>
          </DialogHeader>
          <div role="tablist" aria-label="New order" className="flex gap-1 rounded-full bg-surface-2 p-1">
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
                {found.map((lead) => (
                  <li key={lead.dealId}>
                    <button onClick={() => pick(lead.dealId)} className="flex w-full items-baseline gap-2 p-2.5 text-left text-callout hover:bg-surface-2">
                      <b className="font-medium">{lead.Client_Name ?? "—"}</b>
                      <span className="truncate text-footnote text-muted-foreground">{[lead.Area, stageOf(lead), lead.sm].filter(Boolean).join(" · ")}</span>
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
            </div>
          )}
          {problem && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-footnote text-danger">{problem}</p>}
          <DialogFooter>
            <Button variant="ghost" onClick={close}>Cancel</Button>
            {mode === "new" && (
              <Button onClick={addClient} disabled={saving || client.name.trim().length < 2 || !client.sm || client.mobile.replace(/\D/g, "").length < 7 || !client.city.trim()}>
                <UserPlus aria-hidden /> {saving ? "Adding…" : "Add and fill the closure form"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ClosureDialog dealId={closing} onClose={() => setClosing(null)} onSaved={() => void sheet.reload()} />
    </>
  );
}
