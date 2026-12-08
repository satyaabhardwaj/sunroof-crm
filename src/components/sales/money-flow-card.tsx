"use client";
import type { MoneyFlow } from "@/lib/closure-money";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { PayProgress } from "./pay-progress";

/** Rupees to the exact amount: whole rupees, or with paise when there are any (₹94,207.80). */
const rupees = (n: number) => formatMoney(Math.round(n * 100));

/*
 * The order's money from start to finish, said plainly and colour-coded (9 Dec 2026, owner: "easy to understand,
 * everything clear and stated, a little colour coded"): one sentence first, a bar of what the client's total is made
 * of, then four parts, each with its own colour that the bar and the sentence also use:
 *   the price (sky) · money coming in (green) · money going out (rose) · what Sunrooof keeps (navy)
 *   bank part = sky, GST = amber (it passes on to the government), cash / PDC = violet.
 */
const TONE = {
  price: { box: "border-sky-200 bg-sky-50/70", head: "text-sky-800" },
  in: { box: "border-emerald-200 bg-emerald-50/70", head: "text-emerald-800" },
  out: { box: "border-rose-200 bg-rose-50/70", head: "text-rose-800" },
  keep: { box: "border-[#0f1733]/25 bg-[#0f1733]/[.04]", head: "text-[#0f1733]" },
};
const PART = { bank: "bg-sky-500", gst: "bg-amber-400", cash: "bg-violet-500" };

export function FlowCard({ f }: { f: MoneyFlow }) {
  if (!f.value) return <p className="text-footnote text-muted-foreground">Enter the order value to see where the money goes.</p>;
  const line = (label: string, n: number, opts: { hint?: string; minus?: boolean; strong?: boolean; dot?: string } = {}) => (
    <div className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 py-1.5", opts.strong && "font-semibold")}>
      <span className="flex min-w-0 items-baseline gap-2">
        {opts.dot && <span aria-hidden className={cn("size-2.5 shrink-0 translate-y-[-1px] rounded-full", opts.dot)} />}
        <span>{label}</span>
      </span>
      <span className="tabular text-right">{(opts.minus ? "− " : "") + rupees(n)}</span>
      {opts.hint && <span className={cn("col-span-2 text-caption font-normal text-muted-foreground", opts.dot && "pl-[18px]")}>{opts.hint}</span>}
    </div>
  );
  const part = (key: keyof typeof TONE, title: string, children: React.ReactNode) => (
    <section aria-label={title} className={cn("rounded-2xl border p-4", TONE[key].box)}>
      <h4 className={cn("mb-1 text-footnote font-semibold", TONE[key].head)}>{title}</h4>
      <div className="divide-y divide-black/[.06] text-callout">{children}</div>
    </section>
  );
  const total = f.inflow || 1;
  const bar = [
    { key: "bank", n: f.bankBase, label: "Order value paid in the bank", tone: PART.bank },
    { key: "gst", n: f.gst, label: `GST ${f.gstPct}%`, tone: PART.gst },
    { key: "cash", n: f.cash, label: "Cash / PDC", tone: PART.cash },
  ].filter((x) => x.n > 0);

  return (
    <div className="grid gap-4">
      {/* The whole story in one sentence. */}
      <p className="rounded-2xl border border-border bg-surface p-4 text-callout leading-relaxed">
        The client pays <b className="tabular">{rupees(f.inflow)}</b> in all: <b className="tabular text-sky-700">{rupees(f.bankBase)}</b> for the order in the bank
        {f.gst > 0 && (
          <>
            , <b className="tabular text-amber-700">{rupees(f.gst)}</b> GST that goes on to the government
          </>
        )}
        {f.cash > 0 && (
          <>
            {" "}and <b className="tabular text-violet-700">{rupees(f.cash)}</b> in cash / PDC
          </>
        )}
        . Sunrooof keeps <b className="tabular text-[#0f1733]">{rupees(f.net)}</b>
        {f.commission > 0 ? ` after GST and the architect's ${rupees(f.commission)}` : f.gst > 0 ? " after GST" : ""}.
      </p>

      {/* What the client's total is made of. */}
      <div className="grid gap-2">
        <div aria-hidden className="flex h-3 overflow-hidden rounded-full bg-border/60">
          {bar.map((x) => (
            <span key={x.key} className={cn("h-full", x.tone)} style={{ width: `${(100 * x.n) / total}%` }} />
          ))}
        </div>
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-footnote text-muted-foreground">
          {bar.map((x) => (
            <li key={x.key} className="flex items-center gap-1.5">
              <span aria-hidden className={cn("size-2.5 rounded-full", x.tone)} />
              {x.label} <b className="tabular font-semibold text-foreground">{rupees(x.n)}</b>
              <span className="tabular">· {Math.round((100 * x.n) / total)}%</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {part(
          "price",
          "1 · The price",
          <>
            {line("Offer price", f.offer, { hint: "what the client was quoted" })}
            {!!f.discount && line("Discount given", f.discount, { minus: true, hint: "offer price less the agreed price" })}
            {line("Order value", f.value, { strong: true, hint: "the agreed price, before GST" })}
            {!!f.freight && line("of which freight", f.freight, { hint: "transport, paid in the bank or in cash" })}
          </>,
        )}
        {part(
          "in",
          "2 · Money coming in",
          <>
            {line("In the bank", f.bank, { strong: true, dot: PART.bank, hint: f.gst ? `${rupees(f.bankBase)} order value + ${rupees(f.gst)} GST` : "order value, no GST" })}
            {f.gst > 0 && line(`GST ${f.gstPct}%`, f.gst, { dot: PART.gst, hint: "charged on the bank part only" })}
            {line("In cash / PDC", f.cash, { strong: true, dot: PART.cash, hint: f.cash ? `management discount${f.accessories ? ` + ${rupees(f.accessories)} free accessories` : ""}` : "none on this order" })}
            {line("Total the client pays", f.inflow, { strong: true })}
          </>,
        )}
        {part(
          "out",
          "3 · Money going out",
          <>
            {line("GST to the government", f.gst, { dot: PART.gst, hint: "collected from the client, paid on" })}
            {line(f.commissionPct ? `Architect's commission ${f.commissionPct}%` : "Architect's commission", f.commission, { hint: f.commissionPct ? "of the order value" : "no architect on this order" })}
            {line("Total going out", f.outflow, { strong: true })}
          </>,
        )}
        {part(
          "keep",
          "4 · What Sunrooof keeps",
          <>
            {line("Sunrooof keeps", f.net, { strong: true, hint: "total paid, less GST and commission" })}
            <div className="py-2">
              <PayProgress label="Paid so far (booking)" got={f.booking * 100} total={f.inflow * 100} />
            </div>
            {line("Still to collect", f.toCollect, { strong: true, hint: f.booking ? `${rupees(f.booking)} already received` : "nothing received yet" })}
            {!!f.retention && line(`Held back as retention ${f.retentionPct}%`, f.retention, { hint: "of the bank part, paid at the end" })}
          </>,
        )}
      </div>
    </div>
  );
}
