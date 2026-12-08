"use client";
import { useQuery } from "@tanstack/react-query";
import { FileSignature } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SkeletonList } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { apiError, createApiClient } from "@/lib/api-client";
import { moneyFlow } from "@/lib/closure-money";
import { formatMoney } from "@/lib/money";
import { FlowCard } from "./money-flow-card";

/*
 * A deal's money before its order exists (9 Dec 2026, owner: "after the order is closed, the whole payment breakdown in
 * Payments and accounts, very clearly, with accurate precision, as in CRM Claude"). Worked out from what the deal already
 * holds (the closure form's starting values: its payment plan, value, management discount, accessories, tax — see
 * sales_sheet.earlier_values), with the same sums as the closure form (src/lib/closure-money.ts): the bank part with GST,
 * the cash / PDC part, each milestone, what goes out and what stays. Nothing is collected until the order opens.
 */
type Closure = { values: Record<string, unknown>; taxRates: Record<string, number>; milestones: string[] };
const api = createApiClient();
const money = (rupees: number) => formatMoney(Math.round(rupees * 100));

export function DealMoney({ dealId, onClosure }: { dealId: string; onClosure?: () => void }) {
  const q = useQuery({ queryKey: ["closure", dealId], queryFn: async () => (await api.get<Closure>(`/api/sales/closure/${dealId}`)).data });
  if (q.isError) return <ErrorState message={apiError(q.error)} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList rows={4} label="Working out the money" />;
  const { values, taxRates, milestones } = q.data;
  // Tax as the deal says; an Indian client without one is charged GST, as the closure form would.
  const tax = (values.Tax_Type as string) || Object.keys(taxRates).find((k) => taxRates[k] > 0) || "";
  const f = moneyFlow({ ...values, Tax_Type: tax }, taxRates);
  const button = onClosure && (
    <Button onClick={onClosure}>
      <FileSignature aria-hidden /> Fill the order closure form
    </Button>
  );
  if (!f.value)
    return <EmptyState icon={FileSignature} title="No order value yet" description="The breakdown appears once the deal has a value or a payment plan; the order opens when the closure form is saved." action={button} />;
  // The same colours as the breakdown below: the total navy, the bank part sky, cash / PDC violet.
  const stat = (label: string, v: number, note: string, tone: string) => (
    <div className={`rounded-2xl border-l-4 border border-border bg-surface p-4 shadow-1 ${tone}`}>
      <p className="text-footnote text-muted-foreground">{label}</p>
      <p className="tabular text-title font-semibold">{money(v)}</p>
      <p className="text-caption text-muted-foreground">{note}</p>
    </div>
  );
  return (
    <section aria-labelledby="dm-title" className="grid gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id="dm-title" className="text-headline">Payment breakdown</h3>
          <p className="text-footnote text-muted-foreground">
            Worked out from the deal{values.Selected_Milestone ? ` · ${values.Selected_Milestone} plan` : ""} · nothing is collected until the order opens with the closure form.
          </p>
        </div>
        {button}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {stat("The client pays in all", f.inflow, "bank and cash together", "border-l-[#0f1733]")}
        {stat("Into the bank", f.bank, f.gstPct ? `includes ${money(f.gst)} GST (${f.gstPct}%)` : "no GST", "border-l-sky-500")}
        {stat("In cash / PDC", f.cash, f.cash ? `management discount${f.accessories ? ` + ${money(f.accessories)} accessories` : ""}` : "none on this order", "border-l-violet-500")}
      </div>
      {f.milestones.length > 0 && (
        <div className="overflow-x-auto rounded-2xl border border-border bg-surface shadow-1">
          <table className="w-full text-callout">
            <caption className="px-4 pt-3 text-left text-footnote font-semibold uppercase tracking-wide text-muted-foreground">Milestones</caption>
            <thead className="text-footnote text-muted-foreground">
              <tr>
                {["Milestone", "Share", f.gstPct ? "Bank, GST included" : "Bank", "Cash / PDC"].map((h, i) => (
                  <th key={h} className={i ? "px-4 py-2 text-right font-medium" : "px-4 py-2 text-left font-medium"}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {f.milestones.map((m, i) => (
                <tr key={i} className="border-t border-border/60">
                  <th scope="row" className="px-4 py-2 text-left font-normal">{milestones[i] ?? `Milestone ${i + 1}`}</th>
                  <td className="tabular px-4 py-2 text-right">{m.share}%</td>
                  <td className="tabular px-4 py-2 text-right">{money(m.bank)}</td>
                  <td className="tabular px-4 py-2 text-right text-muted-foreground">{i === 0 && f.cash ? money(f.cash) : "—"}</td>
                </tr>
              ))}
              <tr className="border-t border-border font-semibold">
                <th scope="row" className="px-4 py-2 text-left">Total</th>
                <td className="tabular px-4 py-2 text-right">100%</td>
                <td className="tabular px-4 py-2 text-right">{money(f.bank)}</td>
                <td className="tabular px-4 py-2 text-right">{money(f.cash)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      <FlowCard f={f} />
    </section>
  );
}
