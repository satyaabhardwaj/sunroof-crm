"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { SkeletonList } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";
import { createApiClient, apiError } from "@/lib/api-client";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { monthLabel } from "./sales-data";

/*
 * One sales manager's incentive for a month, with a calculator (8 Dec 2026, the owner: "so they know how much more they
 * need to do to have this incentive, how much their target is, and everything"). Same numbers as the Incentives page
 * (/api/sales/incentive, rules in backend/sales_sheet.json → incentive): nothing about slabs or payout is typed here.
 */

type Rules = { slabs: [number, number][]; base: string; payout: [number, number][] };
type SmRow = {
  sm: string; target: number | null; achieved: number; achievedPct: number | null; slab: { from: number; rate: number } | null;
  incentive: number; collectedPct: number; payoutShare: number; payable: number; held: number;
};
type Data = { month: string; count: "sheet" | "zoho"; rules: Rules; rows: SmRow[] };

const api = createApiClient();
const rs = (n: number | null | undefined) => formatMoney(n == null ? null : Math.round(n) * 100); // whole rupees (the API gives rupees)

/** The slab an achievement % reaches (the highest floor at or under it), as the server's rate_for does. */
const slabAt = (rules: Rules, pct: number) => rules.slabs.filter(([floor]) => pct >= floor).at(-1) ?? null;
/** Incentive for closing `value` against `target`: on the value closed, or the slab floor × target (rules.base). */
function incentiveAt(rules: Rules, target: number, value: number) {
  const s = slabAt(rules, (100 * value) / target);
  if (!s) return { slab: null, amount: 0 };
  return { slab: s, amount: ((rules.base === "slab" ? (target * s[0]) / 100 : value) * s[1]) / 100 };
}

export function IncentiveCard({ sm, month }: { sm: string; month: string }) {
  const q = useQuery({
    queryKey: ["incentive", month, "sm", sm],
    queryFn: async () => (await api.get<Data>(`/api/sales/incentive?month=${month}&sm=${encodeURIComponent(sm)}`)).data,
  });
  const [extra, setExtra] = useState("");

  return (
    <section aria-labelledby="sm-inc" className="grid content-start gap-4 rounded-3xl border border-border bg-surface p-5 shadow-1">
      <div className="flex items-baseline justify-between gap-3">
        <h3 id="sm-inc" className="text-headline">Incentive</h3>
        <span className="text-footnote text-muted-foreground">{monthLabel(month)}</span>
      </div>
      {q.isError ? (
        <ErrorState message={apiError(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data ? (
        <SkeletonList rows={4} label="Working out the incentive" />
      ) : (
        <Body d={q.data} sm={sm} extra={extra} setExtra={setExtra} />
      )}
    </section>
  );
}

function Body({ d, sm, extra, setExtra }: { d: Data; sm: string; extra: string; setExtra: (v: string) => void }) {
  const r = d.rows.find((x) => x.sm === sm);
  if (!r?.target)
    return <p className="text-callout text-muted-foreground">No target is set for {monthLabel(d.month)} yet, so there is no incentive to work out. The Sales Head sets targets on the Master Sheet.</p>;
  const { rules } = d;
  const target = r.target;
  const pct = r.achievedPct ?? 0;
  const top = Math.max(100, ...rules.slabs.map(([f]) => f));
  const add = Math.max(0, Number(extra.replace(/[^\d.]/g, "")) || 0);
  const whatIf = add ? incentiveAt(rules, target, r.achieved + add) : null;
  const next = rules.slabs.find(([floor]) => floor > pct);

  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3">
        <Figure label="Earned so far" value={rs(r.incentive)} hint={r.slab ? `${r.slab.rate}% slab` : `Starts at ${rules.slabs[0][0]}% of target`} strong />
        <Figure label="Payable now" value={rs(r.payable)} hint={`${r.collectedPct}% of the money collected`} />
      </div>

      <div className="grid gap-1.5">
        <div className="flex justify-between text-footnote">
          <span>
            <b className="tabular">{rs(r.achieved)}</b> <span className="text-muted-foreground">of {rs(target)} target</span>
          </span>
          <b className="tabular">{pct}%</b>
        </div>
        <div className="relative h-3 rounded-full bg-surface-2" role="meter" aria-valuemin={0} aria-valuemax={top} aria-valuenow={pct} aria-label="Target achieved">
          <div className="h-3 rounded-full bg-[#0f1733]" style={{ width: `${Math.min(100, (100 * pct) / top)}%` }} />
          {rules.slabs.map(([floor]) => (
            <span key={floor} aria-hidden className="absolute top-0 h-3 w-px bg-white/80" style={{ left: `${(100 * floor) / top}%` }} />
          ))}
        </div>
        {next ? (
          <p className="text-callout">
            Close <b className="tabular">{rs(Math.max(0, (target * next[0]) / 100 - r.achieved))}</b> more to reach {next[0]}% and earn{" "}
            <b className="tabular">{rs(incentiveAt(rules, target, Math.max(r.achieved, (target * next[0]) / 100)).amount)}</b> ({next[1]}%).
          </p>
        ) : (
          <p className="text-callout">Top slab reached: every rupee closed now earns {r.slab?.rate}%.</p>
        )}
      </div>

      <table className="w-full text-footnote">
        <caption className="sr-only">Incentive slabs for this month</caption>
        <thead className="text-muted-foreground">
          <tr>
            <th className="py-1 text-left font-medium">Reach</th>
            <th className="py-1 text-right font-medium">Close</th>
            <th className="py-1 text-right font-medium">More needed</th>
            <th className="py-1 text-right font-medium">Incentive</th>
          </tr>
        </thead>
        <tbody>
          {rules.slabs.map(([floor, rate]) => {
            const at = (target * floor) / 100;
            const here = r.slab?.from === floor;
            return (
              <tr key={floor} className={cn("border-t border-border/60", here && "bg-[#f2dca7]/40 font-semibold", pct >= floor && !here && "text-muted-foreground")}>
                <td className="py-1.5">
                  {floor}% · {rate}%
                </td>
                <td className="tabular py-1.5 text-right">{rs(at)}</td>
                <td className="tabular py-1.5 text-right">{pct >= floor ? "✓" : rs(at - r.achieved)}</td>
                <td className="tabular py-1.5 text-right">{rs(incentiveAt(rules, target, Math.max(r.achieved, at)).amount)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <div className="grid gap-2 rounded-2xl bg-surface-2/60 p-3">
        <label htmlFor="inc-whatif" className="text-footnote font-medium text-muted-foreground">
          Calculator: if I close this much more this month
        </label>
        <Input id="inc-whatif" inputMode="decimal" placeholder="₹ amount" className="h-11 rounded-xl bg-surface" value={extra} onChange={(e) => setExtra(e.target.value)} />
        {whatIf && (
          <p className="text-callout">
            {rs(r.achieved + add)} closed = {Math.round((1000 * (r.achieved + add)) / target) / 10}% of target →{" "}
            {whatIf.slab ? (
              <>
                <b className="tabular">{rs(whatIf.amount)}</b> at {whatIf.slab[1]}% ({rs(whatIf.amount - r.incentive)} more than now)
              </>
            ) : (
              <>still under {rules.slabs[0][0]}%: no incentive yet</>
            )}
          </p>
        )}
      </div>

      <p className="text-footnote text-muted-foreground">
        Paid as the money comes in: {[...rules.payout].sort((a, b) => a[0] - b[0]).map(([c, s]) => `${s}% once ${c}% is collected`).join(", ")}.
        {r.held > 0 && ` ${rs(r.held)} is waiting on collection.`}
        {d.count === "zoho" && " Counting the deals Zoho shows as Closed: nothing is marked Closed in Pipeline disposition yet."}
      </p>
    </div>
  );
}

function Figure({ label, value, hint, strong }: { label: string; value: string; hint: string; strong?: boolean }) {
  return (
    <div className="grid gap-0.5 rounded-2xl border border-border/70 p-3">
      <span className="text-footnote text-muted-foreground">{label}</span>
      <span className={cn("tabular text-title font-semibold", strong && "text-[#6b4e0e]")}>{value}</span>
      <span className="text-caption text-muted-foreground">{hint}</span>
    </div>
  );
}
