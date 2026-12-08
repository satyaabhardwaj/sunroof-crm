"use client";
import type { ReactNode } from "react";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SkeletonList } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";
import { Textarea } from "@/components/ui/textarea";
import { WithFlow } from "./stage-flow";
import { createApiClient, apiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { rupees } from "./sales-data";
import { WhenInput, type Move } from "./stage-dialog";

/*
 * Payment Awaited (8 Dec 2026, owner: "how will the payment come, 20-25-50, decided at payment awaited; the management
 * discount, the cash part, plus the accessories %"): Zoho's milestone form made short. The plan and the management
 * discount stay in the CRM (never sent to Zoho); the closure form starts from them. The breakdown is a preview; the
 * server works it out again when saving (backend/sales_quote.py plan_breakdown).
 */

type Form = { client: string; indian: boolean; plans: string[]; milestones: string[]; accessoriesPct: number; gstPct: number; value: number | null; saved: { plan: string; value: number; managementDiscount: number; accessoriesPct: number } | null };

const api = createApiClient();
const amount = (s: string) => Number(s.replace(/[^\d.]/g, "")) || 0;
const shares = (plan: string) => (plan.match(/\d+/g) ?? []).map(Number);

export function PlanDialog({ move, flow, onCancel, onSaved }: { move: Move; flow?: ReactNode; onCancel: () => void; onSaved: () => Promise<void> }) {
  const q = useQuery({ queryKey: ["plan", move.dealId], queryFn: async () => (await api.get<Form>(`/api/sales/plan/${move.dealId}`)).data, staleTime: 0 });
  return (
    <Dialog open onOpenChange={(o) => !o && onCancel()}>
      <DialogContent className={cn("max-h-[94dvh] overflow-y-auto sm:max-w-2xl", flow && "md:max-w-4xl")}>
        <DialogHeader>
          <DialogTitle>Payment Awaited</DialogTitle>
          <DialogDescription>{move.name} · how the client pays</DialogDescription>
        </DialogHeader>
        <WithFlow flow={flow}>
          {q.isError ? <ErrorState message={apiError(q.error)} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList rows={4} label="Opening the payment plan" /> : <Body move={move} form={q.data} onCancel={onCancel} onSaved={onSaved} />}
        </WithFlow>
      </DialogContent>
    </Dialog>
  );
}

function Body({ move, form, onCancel, onSaved }: { move: Move; form: Form; onCancel: () => void; onSaved: () => Promise<void> }) {
  const s = form.saved;
  const [plan, setPlan] = useState(s?.plan ?? form.plans[0]);
  const [value, setValue] = useState(String(s?.value ?? form.value ?? ""));
  const [mgmt, setMgmt] = useState(String(s?.managementDiscount ?? ""));
  const [pct, setPct] = useState(String(s?.accessoriesPct ?? form.accessoriesPct));
  const [followUp, setFollowUp] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  const v = amount(value), m = Math.min(amount(mgmt), v), a = (m * amount(pct)) / 100;
  const gst = form.indian ? form.gstPct : 0;
  const bank = Math.max(0, v - m) * (1 + gst / 100);
  const missing = [...(v ? [] : ["the order value"]), ...(notes.trim() ? [] : ["a note"])];

  async function save() {
    if (missing.length || busy) return;
    setBusy(true);
    try {
      await api.post("/api/sales/plan", { dealId: move.dealId, plan, value: v, managementDiscount: m, accessoriesPct: amount(pct), followUp: followUp || null, notes, stay: !!move.stay });
      await onSaved();
    } catch (e) {
      toast.error(apiError(e));
      setBusy(false);
    }
  }

  return (
    <form
      className="grid min-w-0 gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div role="radiogroup" aria-label="Payment plan" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {form.plans.map((p) => (
          <button key={p} type="button" role="radio" aria-checked={plan === p} onClick={() => setPlan(p)} className={cn("rounded-2xl border p-3 text-left transition-colors", plan === p ? "border-brand bg-brand/5 shadow-1" : "border-border bg-surface hover:bg-surface-2")}>
            <span className="block text-footnote text-muted-foreground">{shares(p).length} milestones</span>
            <span className="tabular text-headline font-semibold">{p.replace(/ /g, "")}</span>
          </button>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="grid gap-1.5 text-footnote font-medium text-muted-foreground">
          Order value (₹){!v && <span className="text-danger">needed</span>}
          <Input inputMode="decimal" className="h-11 rounded-xl" value={value} onChange={(e) => setValue(e.target.value)} />
        </label>
        <label className="grid gap-1.5 text-footnote font-medium text-muted-foreground">
          Management discount (₹, cash)
          <Input inputMode="decimal" className="h-11 rounded-xl" placeholder="0" value={mgmt} onChange={(e) => setMgmt(e.target.value)} />
        </label>
        <label className="grid gap-1.5 text-footnote font-medium text-muted-foreground">
          Accessories (%)
          <Input inputMode="decimal" className="h-11 rounded-xl" value={pct} onChange={(e) => setPct(e.target.value)} />
        </label>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-border bg-surface shadow-1">
        <table className="w-full text-callout">
          <caption className="px-3 pt-3 text-left text-footnote text-muted-foreground">
            Bank part {gst ? `with ${gst}% GST` : "(no tax: number outside India)"} over the milestones; the management part ({rupees(m)} + {rupees(a)} accessories) on the first.
          </caption>
          <thead className="text-footnote text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left font-medium">Milestone</th>
              <th className="px-3 py-2 text-right font-medium">%</th>
              <th className="px-3 py-2 text-right font-medium">{gst ? `Bank, ${gst}% GST included` : "Bank"}</th>
              <th className="px-3 py-2 text-right font-medium">Management</th>
            </tr>
          </thead>
          <tbody>
            {shares(plan).map((share, i) => (
              <tr key={i} className="border-t border-border/60">
                <td className="px-3 py-2">{form.milestones[i] ?? `Milestone ${i + 1}`}</td>
                <td className="tabular px-3 py-2 text-right">{share}%</td>
                <td className="tabular px-3 py-2 text-right">
                  {rupees(Math.round((bank * share) / 100))}
                  {!!gst && <span className="ml-1 text-caption font-normal text-muted-foreground">incl. GST</span>}
                </td>
                <td className="tabular px-3 py-2 text-right">{i === 0 && m ? rupees(Math.round(m + a)) : "—"}</td>
              </tr>
            ))}
            <tr className="border-t border-border font-semibold">
              <td className="px-3 py-2">Total</td>
              <td />
              <td className="tabular px-3 py-2 text-right">{rupees(Math.round(bank))}</td>
              <td className="tabular px-3 py-2 text-right">{rupees(Math.round(m + a))}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="grid gap-1.5">
        <span className="text-footnote font-medium text-muted-foreground">Follow-up</span>
        <WhenInput id="plan-follow" label="Follow-up" withTime value={followUp} onChange={setFollowUp} />
      </div>
      <div className="grid gap-1.5">
        <label htmlFor="plan-notes" className="text-footnote font-medium text-muted-foreground">
          Notes{!notes.trim() && <span className="text-danger"> · needed</span>}
        </label>
        <Textarea id="plan-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What was agreed" />
      </div>
      {!!missing.length && <p className="text-footnote text-muted-foreground">Still needed: {missing.join(", ")}</p>}
      <DialogFooter className="gap-2">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || !!missing.length} className="bg-brand hover:bg-brand/90">
          {busy ? "Saving…" : move.stay ? "Save changes" : "Move to Payment Awaited"}
        </Button>
      </DialogFooter>
    </form>
  );
}
