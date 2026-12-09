"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";
import { SkeletonList } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";
import { ApiError, createApiClient, apiError } from "@/lib/api-client";
import { formatMoney } from "@/lib/money";
import { PayProgress } from "./pay-progress";
import { DealMoney } from "./deal-money";
import { ProjectCard } from "./project-card";
import { ZohoSyncCard } from "./zoho-sync-card";
import { cn } from "@/lib/utils";

/** Amounts are paise, as in backend/sales_payments.py. */
type Parts = {
  obv: number | null; bankPct: number | null; faPct: number; archPct: number; bankBase: number; gst: number; bank: number;
  managementDiscount: number; freeAccessories: number; management: number; total: number;
  /** Success fees (the architect's commission) and what stays after GST and fees (sunroof_rules.split). */
  successFees?: number; net?: number;
};
type Receipt = {
  id: string; amount: number; date: string | null; mode: string | null; kind: "bank" | "md"; share: string | null; reference: string;
  /** The receipt files that came with it (the closure form's payment receipt), on the lead. */
  files: string[];
  note: string; status: "Requested" | "Approved" | "Confirmed" | "Rejected"; at: string | null; reason: string;
  /** "sales" = added here and approved by the Sales Head; anything else went straight to Accounts. */
  source: string;
};
type Money = {
  orderId: string; reference: string; client: string; value: number | null; plan: string | null; plans: Record<string, [string, number][]>;
  obv: number | null; bankPct: number | null; faPct: number | null; archPct: number | null; parts: Parts;
  ledger: { name: string; percent: number; amount: number; paid: number; due: number }[];
  received: { bank: number; md: number }; due: { bank: number; md: number }; receipts: Receipt[]; canEdit: boolean;
  /** A sales manager may add a payment on their own deal (the Sales Head approves it). */
  canAdd: boolean;
  /** Why Sales may not change this order's money (Accounts owns it), or null. */
  splitLocked: string | null;
};
type Pi = {
  no: string; date: string; share: string; pct: number; obv: number | null; bankBase: number; gst: number; bank: number;
  managementDiscount: number; freeAccessories: number; management: number; managementReceived: number; managementDue: number;
  due: number; received: number; net: number; netBase: number; netGst: number; client: string; billingName: string;
  address: string; city: string; phone: string; reference: string; plan: string;
};

const api = createApiClient();
const MODES = ["Bank transfer", "UPI", "Cheque", "PDC", "Cash", "Card", "Other"];
const SHARES: [string, string][] = [["booking", "Booking"], ["production", "Production"], ["rafter", "Rafter dispatch"], ["dispatch", "Console dispatch"]];
const TONE = { Requested: "warning", Approved: "info", Confirmed: "success", Rejected: "danger" } as const;
/** Today on the user's own calendar (toISOString is UTC: after midnight in India it still says yesterday). */
const today = () => new Date().toLocaleDateString("en-CA");

/**
 * CRM-CLAUDE's accounts flow for a closed deal: where the money goes (bank with GST / management), the plan's shares,
 * payments added by Sales, the Sales Head's approval (Accounts then confirms), and a PI for each share.
 */
/** `onClosure` opens the order closure form, offered when the deal has no CRM order yet (the API answers 404). */
export function SalesPayments({ dealId, onClosure }: { dealId: string; onClosure?: () => void }) {
  const qc = useQueryClient();
  const key = ["sales-money", dealId];
  const q = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get<Money>(`/api/sales/orders/${dealId}/money`)).data,
    retry: (n, e) => !(e instanceof ApiError && e.status === 404) && n < 2,
  });
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [pi, setPi] = useState<Pi | null>(null);
  const done = (m: Money, text: string) => {
    qc.setQueryData(key, (old: Money | undefined) => ({ ...m, canEdit: old?.canEdit ?? m.canEdit, canAdd: old?.canAdd ?? m.canAdd }));
    qc.invalidateQueries({ queryKey: ["zoho-sync", dealId] });
    toast.success(text);
  };
  const decide = useMutation({
    mutationFn: async (v: { id: string; approve: boolean; reason: string }) =>
      (await api.post<Money>(`/api/sales/orders/${dealId}/payments/${v.id}/approve`, { approve: v.approve, reason: v.reason })).data,
    onSuccess: (m, v) => done(m, v.approve ? "Approved. Accounts confirms it next." : "Payment rejected."),
    onError: (e) => toast.error(apiError(e)),
  });
  const openPi = async (share: string) => {
    try {
      setPi((await api.get<Pi>(`/api/sales/orders/${dealId}/pi?share=${encodeURIComponent(share)}`)).data);
    } catch (e) {
      toast.error(apiError(e));
    }
  };

  // No order yet: the whole breakdown worked out from the deal, and the closure form that opens the order.
  if (q.error instanceof ApiError && q.error.status === 404) return <DealMoney dealId={dealId} onClosure={onClosure} />;
  if (q.isError) return <ErrorState message={apiError(q.error)} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList rows={4} label="Loading the money" />;
  const m = q.data;
  const p = m.parts;
  // Added but not confirmed yet (waiting for the Sales Head, then Accounts), per part.
  const waiting = (kind: Receipt["kind"]) => m.receipts.filter((r) => r.kind === kind && (r.status === "Requested" || r.status === "Approved")).reduce((s, r) => s + r.amount, 0);

  return (
    <section aria-labelledby="sp-title" className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 id="sp-title" className="text-headline">Payments</h3>
          <p className="text-footnote text-muted-foreground">
            {m.reference} · {m.plan ?? "SM"} plan · total {formatMoney(p.total)}
          </p>
        </div>
        {(m.canEdit || m.canAdd) && (
          <div className="flex gap-2">
            {m.canEdit && !m.splitLocked && <Button variant="outline" size="sm" onClick={() => setEditing(true)}>Edit split</Button>}
            <Button size="sm" onClick={() => setAdding(true)}>Add payment</Button>
          </div>
        )}
      </div>
      {m.canEdit && m.splitLocked && <p className="-mt-2 mb-3 text-footnote text-muted-foreground">{m.splitLocked}</p>}
      <ProjectCard dealId={dealId} canAdd={m.canEdit || m.canAdd} />
      <ZohoSyncCard dealId={dealId} />
      {/* The order's money at a glance: what the client pays, in the bank (with GST) and in cash / PDC, and what stays after GST and fees. */}
      <div className="grid gap-3 sm:grid-cols-4">
        {[
          ["The client pays in all", p.total, "bank and cash together", "border-l-[#0f1733]"],
          ["Into the bank", p.bank, p.gst ? `includes ${formatMoney(p.gst)} GST` : "no GST", "border-l-sky-500"],
          ["In cash / PDC", p.management, p.freeAccessories ? `management discount + ${formatMoney(p.freeAccessories)} accessories` : "management discount", "border-l-violet-500"],
          ["Sunrooof keeps", p.net ?? p.total - p.gst - (p.successFees ?? 0), p.successFees ? `after GST and ${formatMoney(p.successFees)} fees` : "after GST", "border-l-emerald-500"],
        ].map(([label, v, note, tone]) => (
          <div key={label as string} className={cn("rounded-2xl border border-l-4 border-border bg-surface p-3.5 shadow-1", tone as string)}>
            <p className="text-footnote text-muted-foreground">{label}</p>
            <p className="tabular text-headline">{formatMoney(v as number)}</p>
            {note && <p className="text-caption text-muted-foreground">{note}</p>}
          </div>
        ))}
      </div>
      <PayProgress label="Paid so far, all of it" got={m.received.bank + m.received.md} total={p.bank + p.management} waiting={waiting("bank") + waiting("md")} />

      <div className="grid gap-3 sm:grid-cols-2">
        <Split
          title={p.bankPct != null ? `Bank · ${p.bankPct}%` : "Bank"}
          rows={[["Bank part", p.bankBase], ["GST 18%", p.gst]]}
          total={["To collect in the bank", p.bank]}
          got={m.received.bank}
          due={m.due.bank}
          waiting={waiting("bank")}
        />
        <Split
          title={p.bankPct != null ? `Management · ${100 - p.bankPct}%` : "Management"}
          rows={[["Management discount", p.managementDiscount], [`Free accessories ${p.faPct}%`, p.freeAccessories]]}
          total={["To collect as management", p.management]}
          got={m.received.md}
          due={m.due.md}
          waiting={waiting("md")}
        />
      </div>

      {m.ledger.length > 0 && (
        <table className="w-full text-callout">
          <caption className="mb-1 text-left text-footnote font-semibold uppercase tracking-wide text-muted-foreground">Plan, share by share</caption>
          <thead className="text-footnote text-muted-foreground">
            <tr>
              <th scope="col" className="py-1 text-left font-normal">Share</th>
              <th scope="col" className="py-1 text-right font-normal">Amount</th>
              <th scope="col" className="py-1 text-right font-normal">Paid</th>
              <th scope="col" className="py-1 text-right font-normal">Due</th>
              <th scope="col" className="py-1 text-right font-normal"><span className="sr-only">PI</span></th>
            </tr>
          </thead>
          <tbody>
            {m.ledger.map((r) => (
              <tr key={r.name} className="border-t border-border">
                <th scope="row" className="py-1.5 text-left font-normal">
                  {r.name} <span className="text-muted-foreground">· {r.percent}%</span>
                  <span className="mt-1 block max-w-40">
                    <PayProgress compact label={`${r.name} paid`} got={r.paid} total={r.amount} />
                  </span>
                </th>
                <td className="tabular py-1.5 text-right">{formatMoney(r.amount)}</td>
                <td className="tabular py-1.5 text-right">{formatMoney(r.paid)}</td>
                <td className={cn("tabular py-1.5 text-right", r.due ? "font-semibold" : "text-success")}>{r.due ? formatMoney(r.due) : "Paid"}</td>
                <td className="py-1.5 text-right">
                  <Button variant="link" size="sm" onClick={() => openPi(r.name)} aria-label={`PI for the ${r.name} share`}>PI</Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div className="grid gap-2">
        <h4 className="text-footnote font-semibold uppercase tracking-wide text-muted-foreground">Payments received</h4>
        {m.receipts.length === 0 ? (
          <p className="text-footnote text-muted-foreground">No payments yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
            {m.receipts.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3 text-callout">
                <span className="tabular font-semibold">{formatMoney(r.amount)}</span>
                <span className={cn("rounded-full px-2 text-caption", r.kind === "md" ? "bg-peach text-peach-foreground" : "bg-sky text-sky-foreground")}>
                  {r.kind === "md" ? "Management" : "Bank"}
                </span>
                <span className="text-footnote text-muted-foreground">
                  {SHARES.find(([k]) => k === r.share)?.[1] ?? r.share ?? "—"} · {r.mode ?? "—"} · {r.reference} · {r.date ?? ""}
                  {r.files.map((id, k) => (
                    <a key={id} href={`/api/sales/files/${encodeURIComponent(dealId)}/${id}`} target="_blank" rel="noopener noreferrer" className="ml-2 font-medium text-brand-ink underline">
                      Receipt{r.files.length > 1 ? ` ${k + 1}` : ""}
                    </a>
                  ))}
                </span>
                <Badge className="ml-auto" tone={TONE[r.status]}>{r.status === "Approved" ? "Approved · with Accounts" : r.status}</Badge>
                {r.status === "Requested" && r.source === "sales" && m.canEdit && (
                  <span className="flex gap-1">
                    <Button size="sm" onClick={() => decide.mutate({ id: r.id, approve: true, reason: "" })} disabled={decide.isPending}>Approve</Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={decide.isPending}
                      onClick={() => {
                        const reason = window.prompt("Why is this payment rejected?")?.trim();
                        if (reason) decide.mutate({ id: r.id, approve: false, reason });
                      }}
                    >
                      Reject
                    </Button>
                  </span>
                )}
                {(r.note || r.reason) && <span className="basis-full text-footnote text-muted-foreground">{r.reason || r.note}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>

      <AddPayment open={adding} dealId={dealId} onClose={() => setAdding(false)} onDone={(x) => done(x, "Payment added. Waiting for the Sales Head's approval.")} />
      <EditSplit open={editing} money={m} dealId={dealId} onClose={() => setEditing(false)} onDone={(x) => done(x, "Split saved.")} />
      <PiView pi={pi} onClose={() => setPi(null)} />
    </section>
  );
}

function Split({ title, rows, total, got, due, waiting }: { title: string; rows: [string, number][]; total: [string, number]; got: number; due: number; waiting: number }) {
  return (
    <div className="grid content-start gap-2 rounded-lg border border-border bg-surface-2 pb-3">
    <table className="text-callout">
      <caption className="px-3 pt-2 text-left text-footnote font-semibold uppercase tracking-wide text-muted-foreground">{title}</caption>
      <tbody>
        {rows.map(([label, v]) => (
          <tr key={label}>
            <th scope="row" className="px-3 py-0.5 text-left font-normal">{label}</th>
            <td className="tabular px-3 py-0.5 text-right">{formatMoney(v)}</td>
          </tr>
        ))}
        <tr className="font-semibold">
          <th scope="row" className="px-3 py-0.5 text-left">{total[0]}</th>
          <td className="tabular px-3 py-0.5 text-right">{formatMoney(total[1])}</td>
        </tr>
        <tr>
          <th scope="row" className="px-3 py-0.5 text-left font-normal text-muted-foreground">Confirmed</th>
          <td className="tabular px-3 py-0.5 text-right text-success">{formatMoney(got)}</td>
        </tr>
        <tr>
          <th scope="row" className="px-3 pb-2 pt-0.5 text-left font-normal text-muted-foreground">Still due</th>
          <td className={cn("tabular px-3 pb-2 pt-0.5 text-right", due ? "font-semibold" : "text-success")}>{due ? formatMoney(due) : "Nothing"}</td>
        </tr>
      </tbody>
    </table>
      <div className="px-3">
        <PayProgress label={total[0]} got={got} total={total[1]} waiting={waiting} />
      </div>
    </div>
  );
}

function AddPayment({ open, dealId, onClose, onDone }: { open: boolean; dealId: string; onClose: () => void; onDone: (m: Money) => void }) {
  const blank = { amount: null as number | null, date: today(), mode: "Bank transfer", kind: "bank", share: "booking", reference: "", note: "" };
  const [v, setV] = useState(blank);
  const [problem, setProblem] = useState("");
  const set = (k: keyof typeof blank, x: unknown) => {
    setV((o) => ({ ...o, [k]: x }));
    setProblem("");
  };
  const save = useMutation({
    mutationFn: async () => (await api.post<Money>(`/api/sales/orders/${dealId}/payments`, v)).data,
    onSuccess: (m) => {
      onDone(m);
      setV(blank);
      onClose();
    },
    onError: (e) => setProblem(apiError(e)),
  });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Add payment</DialogTitle>
          <DialogDescription>The Sales Head approves it, then Accounts confirms it. Only confirmed money counts.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!v.amount) return setProblem("Enter the amount received.");
            if (!v.reference.trim()) return setProblem("Enter the payment reference (UTR, cheque no.).");
            save.mutate();
          }}
        >
          <Field label="Amount" required>
            <MoneyInput value={v.amount} onChange={(x) => set("amount", x)} />
          </Field>
          <Field label="Date received" required>
            <Input type="date" max={today()} value={v.date} onChange={(e) => set("date", e.target.value)} />
          </Field>
          <Field label="Where it goes" required>
            <div role="radiogroup" aria-label="Where it goes" className="flex rounded-md border border-input bg-surface p-0.5">
              {[["bank", "Bank"], ["md", "Management"]].map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={v.kind === k}
                  onClick={() => set("kind", k)}
                  className={cn("h-9 flex-1 rounded px-3 text-callout", v.kind === k ? "bg-primary text-primary-foreground" : "hover:bg-surface-2")}
                >
                  {label}
                </button>
              ))}
            </div>
          </Field>
          <Field label="How it was paid" required>
            <Select value={v.mode} onChange={(e) => set("mode", e.target.value)}>
              {MODES.map((x) => <option key={x}>{x}</option>)}
            </Select>
          </Field>
          <Field label="For which share" required>
            <Select value={v.share} onChange={(e) => set("share", e.target.value)}>
              {SHARES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </Select>
          </Field>
          <Field label="Reference" required hint="UTR, cheque or receipt number">
            <Input value={v.reference} onChange={(e) => set("reference", e.target.value)} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Note">
              <Input value={v.note} onChange={(e) => set("note", e.target.value)} />
            </Field>
          </div>
          {problem && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-footnote text-danger sm:col-span-2">{problem}</p>}
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Add payment"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditSplit({ open, money: m, dealId, onClose, onDone }: { open: boolean; money: Money; dealId: string; onClose: () => void; onDone: (m: Money) => void }) {
  const [obv, setObv] = useState<number | null>(m.obv);
  const [pct, setPct] = useState({ bankPct: String(m.bankPct ?? ""), faPct: String(m.faPct ?? ""), archPct: String(m.archPct ?? "") });
  const [plan, setPlan] = useState(m.plan ?? "SM");
  const [problem, setProblem] = useState("");
  const num = (s: string) => (s.trim() === "" || Number.isNaN(Number(s)) ? undefined : Math.min(100, Math.max(0, Number(s))));
  const save = useMutation({
    mutationFn: async () =>
      (await api.post<Money>(`/api/sales/orders/${dealId}/money`, {
        obv: obv ?? undefined, bankPct: num(pct.bankPct), faPct: num(pct.faPct), archPct: num(pct.archPct), plan,
      })).data,
    onSuccess: (x) => {
      onDone(x);
      onClose();
    },
    onError: (e) => setProblem(apiError(e)),
  });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit split</DialogTitle>
          <DialogDescription>GST 18% applies to the bank part only; the rest is the management discount. The total payable is worked out.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Offer basic value (OBV)">
            <MoneyInput value={obv} onChange={setObv} />
          </Field>
          <Field label="Payment plan">
            <Select value={plan} onChange={(e) => setPlan(e.target.value)}>
              {Object.keys(m.plans).map((k) => (
                <option key={k} value={k}>{k} · {m.plans[k].map((s) => s[1]).join(" / ")}</option>
              ))}
            </Select>
          </Field>
          {([["bankPct", "Bank %"], ["faPct", "Free accessories %"], ["archPct", "Success fees %"]] as const).map(([k, label]) => (
            <Field key={k} label={label}>
              <Input inputMode="decimal" value={pct[k]} onChange={(e) => setPct((o) => ({ ...o, [k]: e.target.value }))} />
            </Field>
          ))}
        </div>
        {problem && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-footnote text-danger">{problem}</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={() => save.mutate()} disabled={save.isPending}>{save.isPending ? "Saving…" : "Save split"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** A print-ready PI (CRM-CLAUDE's layout): Print / Save as PDF prints only this sheet. */
function PiView({ pi, onClose }: { pi: Pi | null; onClose: () => void }) {
  const row = (label: string, value: number | null, strong?: boolean) => (
    <tr className={strong ? "font-semibold" : undefined}>
      <th scope="row" className="border-b border-border py-1 text-left font-normal">{label}</th>
      <td className="tabular border-b border-border py-1 text-right">{value == null ? "" : formatMoney(value)}</td>
    </tr>
  );
  return (
    <Dialog open={!!pi} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <style>{`@media print { body * { visibility: hidden !important; } .pi-sheet, .pi-sheet * { visibility: visible !important; } .pi-sheet { position: absolute; inset: 0; padding: 32px; background: white; color: black; } .pi-noprint { display: none !important; } }`}</style>
        {pi && (
          <>
            <DialogHeader className="pi-noprint">
              <DialogTitle>Proforma invoice · {pi.share}</DialogTitle>
              <DialogDescription>{pi.no}</DialogDescription>
            </DialogHeader>
            <div className="pi-sheet grid gap-4 text-callout">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-title font-semibold tracking-wide">SUNROOOF</p>
                  <p className="text-footnote text-muted-foreground">Proforma invoice</p>
                </div>
                <dl className="text-right text-footnote">
                  <div><dt className="inline text-muted-foreground">PI no. </dt><dd className="tabular inline">{pi.no}</dd></div>
                  <div><dt className="inline text-muted-foreground">Date </dt><dd className="tabular inline">{pi.date}</dd></div>
                  <div><dt className="inline text-muted-foreground">Order </dt><dd className="tabular inline">{pi.reference}</dd></div>
                </dl>
              </div>
              <div>
                <p className="font-semibold">{pi.billingName}</p>
                <p className="text-footnote text-muted-foreground">{[pi.address, pi.city, pi.phone].filter(Boolean).join(" · ")}</p>
              </div>
              <table className="w-full">
                <tbody>
                  {pi.obv != null && row("Offer price (OBV)", pi.obv)}
                  {row("Less: management discount", pi.managementDiscount)}
                  {row("Final price (bank part)", pi.bankBase)}
                  {row("Add: GST @ 18%", pi.gst)}
                  {pi.freeAccessories > 0 && row("Free accessories", pi.freeAccessories)}
                  {row("Total (bank, with GST)", pi.bank, true)}
                  {row("Less: discount approved (management received)", pi.managementReceived)}
                  {row("Discount to be discussed (management due)", pi.managementDue)}
                  {row(`Payable at this stage: ${pi.pct}% (${pi.plan} plan)`, pi.due, true)}
                  {row("Less: payment received", pi.received)}
                  {row("Balance due", pi.net, true)}
                  {row("of which taxable value", pi.netBase)}
                  {row("of which GST", pi.netGst)}
                </tbody>
              </table>
              <p className="text-footnote text-muted-foreground">GST at 18% applies to the bank part only. This is a proforma invoice, not a tax invoice.</p>
            </div>
            <DialogFooter className="pi-noprint">
              <Button variant="ghost" onClick={onClose}>Close</Button>
              <Button onClick={() => window.print()}>Print / Save as PDF</Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
