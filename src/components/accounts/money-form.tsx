"use client";
import { useForm, Controller } from "react-hook-form";
import { toast } from "@/components/ui/toaster";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";
import { Section } from "@/components/orders/parts";
import { useMoney } from "@/hooks/use-order-details";
import { useEditing } from "@/hooks/use-workspace";
import { formatMoney } from "@/lib/money";
import type { MoneySplit, Order } from "@/types/sunroof";

/** Plans as in shared/rules.js and backend sunroof_rules.PLANS (shares in order). Shown, never recalculated here. */
export const PLAN_SHARES: Record<string, string> = {
  SM: "50% booking · 30% production · 20% PDI",
  AVP: "25% booking · 25% EPT · 30% production · 20% PDI",
  Founder: "25% booking · 25% EPT · 30% production · 15% PDI · 5% EHOD",
  Custom: "Uses SM's shares unless you set amounts per gate",
};

type Values = {
  value: number | null; plan: string; receivedBeforeDesign: number | null;
  obv: number | null; bankPct: string; faPct: string; archPct: string;
};
const PCT = ["bankPct", "faPct", "archPct"] as const;
const pctOf = (v: string) => (v.trim() === "" || Number.isNaN(Number(v)) ? null : Math.min(100, Math.max(0, Number(v))));
const rupee = (p: number) => Math.round(p / 100) * 100;

/** Same maths as sunroof_rules.split (CRM-CLAUDE's Accounts sheet), for the live preview while typing. The server's answer wins. */
function preview(obv: number | null, bankPct: number | null, faPct: number | null, archPct: number | null): MoneySplit | null {
  if (!obv || bankPct == null) return null;
  const md = (obv * (100 - bankPct)) / 100, base = obv - md, gst = base * 0.18, fa = (md * (faPct ?? 0)) / 100;
  const bank = rupee(base + gst), management = rupee(md + fa), successFees = rupee((obv * (archPct ?? 0)) / 100);
  return {
    obv, bankPct, faPct: faPct ?? 0, archPct: archPct ?? 0, bankBase: rupee(base), gst: rupee(gst), bank,
    managementDiscount: rupee(md), freeAccessories: rupee(fa), management, total: bank + management, successFees,
    net: bank + management - rupee(gst) - successFees,
  };
}

/**
 * Accounts sets the money of an order. Either the total payable straight away, or (CRM-CLAUDE's way) the offer basic value
 * with the bank % (GST 18% on the bank part only; the rest is the management discount), free accessories % and success fees %:
 * then the total payable is worked out. Plus the plan and what Sales collected before Design (audit A-02).
 */
export function MoneyForm({ order: o, writable }: { order: Order; writable: boolean }) {
  const save = useMoney();
  const str = (n: number | undefined) => (n == null ? "" : String(n));
  const form = useForm<Values>({
    values: {
      value: o.value ?? null, plan: o.plan ?? "", receivedBeforeDesign: o.receivedBeforeDesign ?? null,
      obv: o.obv ?? null, bankPct: str(o.bankPct), faPct: str(o.faPct), archPct: str(o.archPct),
    },
    resetOptions: { keepDirtyValues: true },
  });
  useEditing(form.formState.isDirty);
  const [plan, value, before, obv, bankPct, faPct, archPct] = form.watch(["plan", "value", "receivedBeforeDesign", "obv", "bankPct", "faPct", "archPct"]);
  const split = preview(obv, pctOf(bankPct), pctOf(faPct), pctOf(archPct));
  const cf = o.cashFlow;

  return (
    <Section
      id="money-form"
      title="Order value and plan"
      description="The gates for production, rafter and console dispatch are worked out from these. Only you can change them."
      highlight={!o.value || !o.plan}
    >
      <form
        className="grid gap-4"
        onSubmit={form.handleSubmit(async (v) => {
          const dirty = form.formState.dirtyFields;
          const body: { value?: number; plan?: "SM" | "AVP" | "Founder" | "Custom"; receivedBeforeDesign?: number; obv?: number; bankPct?: number; faPct?: number; archPct?: number } = {};
          if (dirty.obv && v.obv != null) body.obv = v.obv;
          for (const k of PCT) if (dirty[k] && pctOf(v[k]) != null) body[k] = pctOf(v[k])!;
          if (dirty.value && v.value != null && !split) body.value = v.value;
          if (dirty.plan && v.plan) body.plan = v.plan as "SM";
          if (dirty.receivedBeforeDesign && v.receivedBeforeDesign != null) body.receivedBeforeDesign = v.receivedBeforeDesign;
          if (!Object.keys(body).length) {
            toast.info("Nothing to save. To remove an amount, enter 0.");
            form.reset(v);
            return;
          }
          await save.mutateAsync({ orderId: o.id, ...body }).then(() => form.reset(v), () => undefined);
        })}
      >
        <fieldset disabled={!writable} className="grid gap-3 sm:grid-cols-4">
          <legend className="mb-1 text-subhead font-semibold">Offer and split</legend>
          <Controller
            control={form.control}
            name="obv"
            render={({ field }) => (
              <Field label="Offer basic value (OBV)" hint={obv ? formatMoney(obv) : "What the client is shown"}>
                <MoneyInput value={field.value} onChange={field.onChange} onBlur={field.onBlur} />
              </Field>
            )}
          />
          <Field label="Bank %" hint="GST 18% on this part only">
            <Input inputMode="decimal" placeholder="e.g. 70" {...form.register("bankPct")} />
          </Field>
          <Field label="Free accessories %" hint="Of the management part">
            <Input inputMode="decimal" placeholder="0" {...form.register("faPct")} />
          </Field>
          <Field label="Success fees %" hint="Of the OBV, for net inflow">
            <Input inputMode="decimal" placeholder="0" {...form.register("archPct")} />
          </Field>
        </fieldset>

        {split && <SplitTable s={split} got={cf ? { bank: cf.bank, management: cf.management } : null} />}

        <fieldset disabled={!writable} className="grid gap-3 sm:grid-cols-3">
          <legend className="mb-1 text-subhead font-semibold">Plan</legend>
          <Controller
            control={form.control}
            name="value"
            rules={{ validate: (v) => !!split || (v != null && v > 0) || "Enter the total payable, or the OBV and bank %." }}
            render={({ field, fieldState }) => (
              <Field
                label="Order value (total payable)"
                required
                error={fieldState.error?.message}
                hint={split ? `Worked out from the split: ${formatMoney(split.total)}` : value ? formatMoney(value) : undefined}
              >
                <MoneyInput value={split ? split.total : field.value} onChange={field.onChange} onBlur={field.onBlur} disabled={!!split} />
              </Field>
            )}
          />
          <Field label="Payment plan" required hint={PLAN_SHARES[plan] ?? "Choose the plan Sales agreed"} error={form.formState.errors.plan?.message}>
            <Select {...form.register("plan", { required: "Choose the plan." })}>
              <option value="">Choose a plan</option>
              {Object.keys(PLAN_SHARES).map((p) => <option key={p} value={p}>{p}</option>)}
            </Select>
          </Field>
          <Controller
            control={form.control}
            name="receivedBeforeDesign"
            render={({ field }) => (
              <Field label="Collected by Sales before Design" hint={before ? formatMoney(before) : "Booking money already received; enter 0 if none"}>
                <MoneyInput value={field.value} onChange={field.onChange} onBlur={field.onBlur} />
              </Field>
            )}
          />
        </fieldset>
        {writable && (
          <div className="flex gap-2">
            <Button type="submit" disabled={!form.formState.isDirty} loading={save.isPending}>Save value and plan</Button>
            {form.formState.isDirty && <Button type="button" variant="ghost" onClick={() => form.reset()}>Undo</Button>}
          </div>
        )}
        {!!cf?.ledger?.length && <Ledger rows={cf.ledger} />}
      </form>
    </Section>
  );
}

/** Where the money goes: bank (with GST) and management (no GST), and how much of each has come in. */
function SplitTable({ s, got }: { s: MoneySplit; got: { bank: number; management: number } | null }) {
  const row = (label: string, amount: number, note?: string, strong?: boolean) => (
    <tr className={strong ? "font-semibold" : undefined}>
      <th scope="row" className="py-1 pr-3 text-left font-normal">{label}{note && <span className="text-muted-foreground"> · {note}</span>}</th>
      <td className="tabular py-1 text-right">{formatMoney(amount)}</td>
    </tr>
  );
  return (
    <div className="grid gap-3 rounded-lg border border-border bg-surface-2 p-3 sm:grid-cols-2">
      <table className="text-callout">
        <caption className="mb-1 text-left text-footnote font-semibold uppercase tracking-wide text-muted-foreground">Bank · {s.bankPct}%</caption>
        <tbody>
          {row("Bank part", s.bankBase)}
          {row("GST", s.gst, "18%")}
          {row("To collect in the bank", s.bank, undefined, true)}
          {got && row("Confirmed in the bank", got.bank)}
        </tbody>
      </table>
      <table className="text-callout">
        <caption className="mb-1 text-left text-footnote font-semibold uppercase tracking-wide text-muted-foreground">Management · {100 - s.bankPct}%</caption>
        <tbody>
          {row("Management discount", s.managementDiscount, "no GST")}
          {row("Free accessories", s.freeAccessories, `${s.faPct}%`)}
          {row("To collect as management", s.management, undefined, true)}
          {got && row("Confirmed as management", got.management)}
        </tbody>
      </table>
      <p className="text-footnote text-muted-foreground sm:col-span-2">
        Total payable <span className="tabular font-semibold text-foreground">{formatMoney(s.total)}</span> · success fees {formatMoney(s.successFees)} · net inflow{" "}
        <span className="tabular">{formatMoney(s.net)}</span> (after GST and success fees)
      </p>
    </div>
  );
}

/** The plan's shares, filled in order by the money confirmed so far. */
function Ledger({ rows }: { rows: NonNullable<NonNullable<Order["cashFlow"]>["ledger"]> }) {
  return (
    <table className="w-full text-callout">
      <caption className="mb-1 text-left text-footnote font-semibold uppercase tracking-wide text-muted-foreground">Stage by stage</caption>
      <thead className="text-footnote text-muted-foreground">
        <tr>
          <th scope="col" className="py-1 text-left font-normal">Share</th>
          <th scope="col" className="py-1 text-right font-normal">Amount</th>
          <th scope="col" className="py-1 text-right font-normal">Paid</th>
          <th scope="col" className="py-1 text-right font-normal">Due</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.name} className="border-t border-border">
            <th scope="row" className="py-1 text-left font-normal">{r.name} <span className="text-muted-foreground">· {r.percent}%</span></th>
            <td className="tabular py-1 text-right">{formatMoney(r.amount)}</td>
            <td className="tabular py-1 text-right">{formatMoney(r.paid)}</td>
            <td className={"tabular py-1 text-right " + (r.due ? "font-semibold" : "text-success")}>{r.due ? formatMoney(r.due) : "Paid"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
