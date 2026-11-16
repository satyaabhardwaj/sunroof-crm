"use client";
import type * as React from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";
import { useState } from "react";
import { useSubmitReceipt } from "@/hooks/use-payments";
import { useEditing } from "@/hooks/use-workspace";
import { formatDay } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { MILESTONE_LABEL, MODES, receiptSchema } from "@/lib/schemas/sunroof";
import { todayIST } from "@/lib/dates";
import type { Gate, Milestone, Order, Workspace } from "@/types/sunroof";
import { Section } from "./parts";

export const GATES: Milestone[] = ["production", "rafter", "dispatch"];
export const GATE_HINT: Record<Milestone, string> = {
  production: "Needed before sending to the factory",
  rafter: "Needed before rafters are dispatched",
  dispatch: "Needed before consoles are dispatched (100%)",
};

/**
 * Money on this order. Gates are cumulative: what must be confirmed by each gate, minus everything confirmed so far
 * (including what Sales collected before Design). Only confirmed money counts; the designer records, Accounts confirms.
 */
export function PaymentsPanel({
  order: o,
  ws,
  highlight,
  canRecord = true,
  renderReceiptAction,
}: {
  order: Order;
  ws: Workspace;
  highlight?: boolean;
  /** Only Design records payments; Accounts reviews them. */
  canRecord?: boolean;
  renderReceiptAction?: (r: NonNullable<Order["receipts"]>[number]) => React.ReactNode;
}) {
  const c = o.cashFlow;
  const [adding, setAdding] = useState(false);
  const plan = o.plan ? `${o.plan} plan` : "No plan yet";
  return (
    <Section
      id="payments-section"
      title="Payments"
      highlight={highlight}
      description={o.value ? `Order value ${formatMoney(o.value)} · ${plan}${o.receivedBeforeDesign ? ` · ${formatMoney(o.receivedBeforeDesign)} collected by Sales` : ""}` : "Accounts has not set the order value and plan yet."}
    >
      {c && (
        <div className="grid gap-2 sm:grid-cols-3">
          {GATES.map((g) => (
            <GateCard key={g} name={MILESTONE_LABEL[g]} hint={GATE_HINT[g]} gate={c[g]} />
          ))}
        </div>
      )}
      {(o.receipts ?? []).length > 0 && (
        <ul className="divide-y divide-border rounded border border-border" aria-label="Payments recorded">
          {[...(o.receipts ?? [])].reverse().map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3 text-callout">
              <span className="tabular font-semibold">{formatMoney(r.amount)}</span>
              <span className="text-muted-foreground">{MILESTONE_LABEL[r.milestone]}</span>
              <span className="tabular text-muted-foreground">{r.reference}</span>
              {r.date && <span className="text-muted-foreground">{formatDay(r.date)}</span>}
              <Badge className="ml-auto" tone={r.status === "confirmed" ? "success" : r.status === "rejected" ? "danger" : "warning"}>
                {r.status === "confirmed" ? "Confirmed" : r.status === "rejected" ? "Rejected" : "With Accounts"}
              </Badge>
              {r.status === "rejected" && r.reason && <p className="basis-full text-footnote text-danger">Accounts: {r.reason}</p>}
              {r.notes && <p className="basis-full text-footnote text-muted-foreground">Note: {r.notes}</p>}
              {renderReceiptAction?.(r)}
            </li>
          ))}
        </ul>
      )}
      {ws.writable && canRecord && (adding ? <ReceiptForm order={o} onDone={() => setAdding(false)} /> : (
        <Button variant="outline" className="justify-self-start" onClick={() => setAdding(true)}>
          <Plus aria-hidden /> Record a payment
        </Button>
      ))}
    </Section>
  );
}

export function GateCard({ name, hint, gate }: { name: string; hint: string; gate?: Gate }) {
  const paid = gate?.balance === 0;
  return (
    <div className="grid gap-1 rounded border border-border p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-callout font-medium">{name}</p>
        <Badge tone={gate?.balance == null ? "neutral" : paid ? "success" : "warning"}>{gate?.balance == null ? "Not set" : paid ? "Met" : "Due"}</Badge>
      </div>
      <p className="tabular text-title">{gate?.balance == null ? "—" : formatMoney(gate.balance)}</p>
      <p className="text-footnote text-muted-foreground">
        {gate?.due != null ? `of ${formatMoney(gate.due)} by this gate` : hint}
        {gate?.pending ? ` · ${formatMoney(gate.pending)} with Accounts` : ""}
      </p>
    </div>
  );
}

type In = z.input<typeof receiptSchema>;

function ReceiptForm({ order: o, onDone }: { order: Order; onDone: () => void }) {
  const submit = useSubmitReceipt();
  const next: Milestone = (o.balances?.production ?? 0) > 0 ? "production" : (o.balances?.rafter ?? 0) > 0 ? "rafter" : "dispatch";
  const form = useForm<In>({
    resolver: zodResolver(receiptSchema),
    defaultValues: { milestone: next, reference: "", date: todayIST(), destination: "bank", mode: "Bank transfer" },
  });
  useEditing(form.formState.isDirty);
  const e = form.formState.errors;
  return (
    <form
      className="grid gap-3 rounded border border-border p-3"
      onSubmit={form.handleSubmit(async (v) => {
        await submit.mutateAsync({ orderId: o.id, ...(v as z.output<typeof receiptSchema>), date: v.date || null }).then(onDone, () => undefined);
      })}
    >
      <p className="font-medium">Record a payment</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Controller control={form.control} name="amount" render={({ field }) => (
          <Field label="Amount" required error={e.amount?.message}>
            <MoneyInput value={field.value ?? null} onChange={(p) => field.onChange(p ?? undefined)} onBlur={field.onBlur} />
          </Field>
        )} />
        <Field label="For" required error={e.milestone?.message}>
          <Select {...form.register("milestone")}>
            {Object.entries(MILESTONE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </Field>
        <Field label="Reference" required hint="UTR, cheque number or receipt number" error={e.reference?.message}>
          <Input {...form.register("reference")} autoComplete="off" maxLength={160} />
        </Field>
        <Field label="Date received" error={e.date?.message}>
          <Input type="date" max={todayIST()} {...form.register("date")} />
        </Field>
        <Field label="Mode">
          <Select {...form.register("mode")}>{MODES.map((m) => <option key={m}>{m}</option>)}</Select>
        </Field>
        <Field label="Received in" hint="Ask Accounts if unsure">
          <Select {...form.register("destination")}>
            <option value="bank">Bank</option>
            <option value="management">Management</option>
          </Select>
        </Field>
      </div>
      <div className="flex gap-2">
        <Button type="submit" loading={submit.isPending}>Send to Accounts</Button>
        <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
      </div>
      <p className="text-footnote text-muted-foreground">It counts only after Accounts confirms it.</p>
    </form>
  );
}
