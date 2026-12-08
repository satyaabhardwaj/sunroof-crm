"use client";
import type { MoneyFlow } from "@/lib/closure-money";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { PayProgress } from "./pay-progress";

/** Rupees to the exact amount: whole rupees, or with paise when there are any (₹94,207.80). */
const rupees = (n: number) => formatMoney(Math.round(n * 100));

/** The order's money from start to finish: what the client pays in bank and in cash / PDC, what goes out, what stays. */
export function FlowCard({ f }: { f: MoneyFlow }) {
  if (!f.value) return <p className="text-footnote text-muted-foreground">Enter the order value to see the money flow.</p>;
  const row = (label: string, n: number, opts: { sub?: boolean; minus?: boolean; strong?: boolean; note?: string } = {}) => (
    <div className={cn("flex items-baseline justify-between gap-3 py-1", opts.sub && "pl-4 text-muted-foreground", opts.strong && "font-semibold")}>
      <span>
        {label}
        {opts.note && <span className="ml-1.5 text-caption text-muted-foreground">{opts.note}</span>}
      </span>
      <span className="tabular">{(opts.minus ? "− " : "") + rupees(n)}</span>
    </div>
  );
  return (
    <div className="grid gap-3 text-callout sm:grid-cols-2">
      <section aria-label="The price" className="rounded-xl border border-border p-3">
        <h4 className="mb-1 text-footnote font-semibold uppercase tracking-wide text-muted-foreground">The price</h4>
        {row("Offer price", f.offer)}
        {!!f.discount && row("Discount", f.discount, { minus: true })}
        {row("Order value", f.value, { strong: true, note: "before tax" })}
        {!!f.freight && row("of which freight", f.freight, { sub: true, note: "bank or cash" })}
      </section>
      <section aria-label="Money in" className="rounded-xl border border-border p-3">
        <h4 className="mb-1 text-footnote font-semibold uppercase tracking-wide text-muted-foreground">Money in</h4>
        {row("Bank", f.bank, { strong: true })}
        {row("order value less management", f.bankBase, { sub: true })}
        {row(`GST ${f.gstPct}%`, f.gst, { sub: true })}
        {row("Cash / PDC", f.cash, { strong: true })}
        {row("management discount", f.management, { sub: true })}
        {!!f.accessories && row("free accessories", f.accessories, { sub: true })}
        <div className="mt-1 border-t border-border pt-1">{row("Total inflow", f.inflow, { strong: true })}</div>
      </section>
      <section aria-label="Money out" className="rounded-xl border border-border p-3">
        <h4 className="mb-1 text-footnote font-semibold uppercase tracking-wide text-muted-foreground">Money out</h4>
        {row("GST to the government", f.gst)}
        {row(f.commissionPct ? `Architect commission ${f.commissionPct}%` : "Architect commission", f.commission, { note: f.commissionPct ? "of the order value" : "none" })}
        <div className="mt-1 border-t border-border pt-1">{row("Total outflow", f.outflow, { strong: true })}</div>
      </section>
      <section aria-label="What stays" className="rounded-xl border border-brand/30 bg-brand/5 p-3">
        <h4 className="mb-1 text-footnote font-semibold uppercase tracking-wide text-muted-foreground">What stays</h4>
        {row("Net inflow", f.net, { strong: true })}
        <div className="my-1.5">
          <PayProgress label="Booking amount in" got={f.booking * 100} total={f.inflow * 100} />
        </div>
        {!!f.booking && row("Booking amount received", f.booking)}
        {row("Still to collect", f.toCollect)}
        {!!f.retention && row(`Held as retention ${f.retentionPct}%`, f.retention, { note: "of the bank part" })}
      </section>
    </div>
  );
}
