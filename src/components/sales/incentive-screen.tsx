"use client";
import { Fragment, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { SkeletonList } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";
import { createApiClient, apiError } from "@/lib/api-client";
import { formatLakh, formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { useSalesSearch } from "@/hooks/use-sales-search";
import { matches, textOf } from "@/lib/query-match";
import { BottomSearch } from "./bottom-search";

type Deal = { dealId: string; client: string; value: number; closedOn: string | null; owed: number; received: number; collectedPct: number; source: string | null };
type Row = {
  sm: string; target: number | null; achieved: number; achievedPct: number | null; slab: { from: number; rate: number } | null;
  incentive: number; owed: number; received: number; collectedPct: number; payoutShare: number; payable: number; held: number;
  next: { from: number; rate: number; short: number } | null; deals: Deal[];
};
type Data = {
  month: string; count: "sheet" | "zoho"; sheetMarks: number;
  rules: { asOf: string; slabs: [number, number][]; base: string; payout: [number, number][] };
  rows: Row[]; totals: { achieved: number; incentive: number; payable: number; held: number };
};

const api = createApiClient();
// Amounts from this API are whole rupees; the money helpers take paise.
const rs = (n: number | null | undefined) => formatMoney(n == null ? null : Math.round(n * 100));
const lakh = (n: number | null | undefined) => formatLakh(n == null ? null : Math.round(n * 100));
const thisMonth = () => new Date().toLocaleDateString("en-CA").slice(0, 7); // the person's own month, not UTC

/** SM incentives: the sheet's slab table applied to each sales manager's month, paid as the money of those closures comes in. */
export function IncentiveScreen() {
  const [month, setMonth] = useState(thisMonth);
  const [count, setCount] = useState<"" | "sheet" | "zoho">("");
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["incentive", month, count],
    queryFn: async () => (await api.get<Data>(`/api/sales/incentive?month=${month}${count ? "&count=" + count : ""}`)).data,
  });
  const d = q.data;
  const search = useSalesSearch((s) => s.q);
  const rows = (d?.rows ?? []).filter((r) => matches(textOf(r), search));

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-title-lg">SM incentives</h1>
          <p className="text-callout text-muted-foreground">
            Slab on the month&rsquo;s achievement × the value closed. Half is paid once half the money of those closures is in, the rest once all of it is.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-footnote text-muted-foreground">
            Month
            <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="h-10 rounded-md border border-input bg-surface px-3 text-callout text-foreground" />
          </label>
          <div className="grid gap-1 text-footnote text-muted-foreground">
            Count closures by
            <div role="radiogroup" aria-label="Count closures by" className="flex rounded-md border border-input bg-surface p-0.5">
              {(["sheet", "zoho"] as const).map((k) => (
                <button
                  key={k}
                  role="radio"
                  aria-checked={(d?.count ?? count) === k}
                  onClick={() => setCount(k)}
                  className={cn("h-9 rounded px-3 text-callout", (d?.count ?? count) === k ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-surface-2")}
                >
                  {k === "sheet" ? "Sameer’s Closed" : "Zoho stage Closed"}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {q.isError ? (
        <ErrorState message={apiError(q.error)} onRetry={() => q.refetch()} />
      ) : !d ? (
        <SkeletonList rows={8} label="Working out incentives" />
      ) : (
        <>
          {d.count === "zoho" && d.sheetMarks === 0 && (
            <p className="rounded-md bg-warning-soft px-3 py-2 text-footnote">
              Sameer hasn&rsquo;t marked any lead Closed on the sheet yet, so closures are counted from Zoho&rsquo;s stage for now.
            </p>
          )}
          <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Closed this month" value={lakh(d.totals.achieved)} />
            <Stat label="Incentive earned" value={rs(d.totals.incentive)} />
            <Stat label="Payable now" value={rs(d.totals.payable)} tone="success" />
            <Stat label="Held until collected" value={rs(d.totals.held)} tone={d.totals.held ? "warning" : undefined} />
          </dl>

          <div className="overflow-x-auto rounded-lg border border-border bg-surface">
            <table className="w-full min-w-[980px] text-callout">
              <caption className="sr-only">Incentive per sales manager for {d.month}</caption>
              <thead className="bg-surface-2 text-footnote text-muted-foreground">
                <tr>
                  {["Sales manager", "Target", "Achieved", "Achieved %", "Slab", "Incentive", "Collected", "Payable now", "Held", "To the next slab"].map((h, i) => (
                    <th key={h} scope="col" className={cn("px-3 py-2 font-medium", i === 0 ? "text-left" : "text-right")}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <Fragment key={r.sm}>
                    <tr className="border-t border-border hover:bg-surface-2">
                      <th scope="row" className="px-3 py-2 text-left font-medium">
                        <button
                          className="flex items-center gap-1 rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                          aria-expanded={open === r.sm}
                          onClick={() => setOpen(open === r.sm ? null : r.sm)}
                          disabled={!r.deals.length}
                        >
                          {r.deals.length ? (open === r.sm ? <ChevronDown aria-hidden className="size-4" /> : <ChevronRight aria-hidden className="size-4" />) : <span className="w-4" />}
                          {r.sm}
                          <span className="text-footnote font-normal text-muted-foreground">· {r.deals.length} closed</span>
                        </button>
                      </th>
                      <td className="tabular px-3 py-2 text-right">{r.target ? lakh(r.target) : <Badge tone="danger">No target</Badge>}</td>
                      <td className="tabular px-3 py-2 text-right">{lakh(r.achieved)}</td>
                      <td className={cn("tabular px-3 py-2 text-right font-semibold", r.achievedPct == null ? "" : r.achievedPct >= 100 ? "text-success" : r.achievedPct >= 50 ? "" : "text-danger")}>
                        {r.achievedPct == null ? "—" : r.achievedPct.toFixed(1) + "%"}
                      </td>
                      <td className="tabular px-3 py-2 text-right">{r.slab ? `${r.slab.rate}%` : <span className="text-muted-foreground">below 50%</span>}</td>
                      <td className="tabular px-3 py-2 text-right font-semibold">{r.incentive ? rs(r.incentive) : "—"}</td>
                      <td className="tabular px-3 py-2 text-right">
                        {r.deals.length ? `${r.collectedPct.toFixed(0)}%` : "—"}
                      </td>
                      <td className="tabular px-3 py-2 text-right font-semibold text-success">{r.payable ? rs(r.payable) : "—"}</td>
                      <td className="tabular px-3 py-2 text-right">{r.held ? rs(r.held) : "—"}</td>
                      <td className="tabular px-3 py-2 text-right text-muted-foreground">
                        {r.next && r.next.short > 0 ? `${lakh(r.next.short)} more → ${r.next.rate}%` : r.slab?.from === 100 ? "Top slab" : "—"}
                      </td>
                    </tr>
                    {open === r.sm &&
                      r.deals.map((x) => (
                        <tr key={x.dealId} className="bg-surface-2/60 text-footnote">
                          <td className="py-1.5 pl-10 pr-3">{x.client}<span className="text-muted-foreground"> · closed {x.closedOn ?? "—"}</span></td>
                          <td />
                          <td className="tabular px-3 py-1.5 text-right">{lakh(x.value)}</td>
                          <td colSpan={3} />
                          <td className="tabular px-3 py-1.5 text-right" title={x.source ?? "No payment milestones yet"}>
                            {rs(x.received)} of {rs(x.owed)} · {x.collectedPct.toFixed(0)}%
                          </td>
                          <td colSpan={3} className="px-3 py-1.5 text-muted-foreground">{x.source ?? "no milestones in Zoho"}</td>
                        </tr>
                      ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>

          <BottomSearch count={rows.length} total={d.rows.length} noun="sales managers" placeholder="Search a sales manager or a client…" />
          <section aria-labelledby="slabs" className="grid gap-2">
            <h2 id="slabs" className="text-headline">SM monthly incentive slabs · as of {d.rules.asOf}</h2>
            <table className="w-full max-w-xl text-callout">
              <thead className="text-footnote text-muted-foreground">
                <tr>
                  <th scope="col" className="py-1 text-left font-medium">Achievement of target</th>
                  <th scope="col" className="py-1 text-right font-medium">Rate</th>
                  <th scope="col" className="py-1 text-right font-medium">At an ₹80 lakh target</th>
                  <th scope="col" className="py-1 text-right font-medium">50% payout</th>
                </tr>
              </thead>
              <tbody>
                {d.rules.slabs.map(([from, rate], i) => {
                  const to = d.rules.slabs[i + 1]?.[0];
                  const amount = (8000000 * from * rate) / 10000;
                  return (
                    <tr key={from} className="border-t border-border">
                      <td className="py-1">{to ? `${from}–${to - 1}%` : `${from}% +`}</td>
                      <td className="tabular py-1 text-right">{rate}%</td>
                      <td className="tabular py-1 text-right">{rs(amount)}</td>
                      <td className="tabular py-1 text-right">{rs(amount / 2)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="text-footnote text-muted-foreground">
              Incentive = value closed in the month × the rate. Collected = money received on those closures (Zoho payment milestones, or the CRM&rsquo;s confirmed receipts) ÷ what they owe.
              Below 50% collected nothing is paid yet; from 50% half; at 100% all of it. Rules in backend/sales_sheet.json → incentive.
            </p>
          </section>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "success" | "warning" }) {
  return (
    <div className={cn("rounded-lg border bg-surface p-4 shadow-1", tone === "warning" ? "border-warning/40" : tone === "success" ? "border-success/40" : "border-border")}>
      <dt className="text-footnote text-muted-foreground">{label}</dt>
      <dd className="tabular text-title">{value}</dd>
    </div>
  );
}
