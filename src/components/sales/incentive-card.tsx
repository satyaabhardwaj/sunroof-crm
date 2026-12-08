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

type Rules = {
  slabs: [number, number][];
  base: string;
  payout: [number, number][];
};
type SmRow = {
  sm: string;
  target: number | null;
  achieved: number;
  achievedPct: number | null;
  slab: { from: number; rate: number } | null;
  incentive: number;
  collectedPct: number;
  payoutShare: number;
  payable: number;
  held: number;
};
type Data = {
  month: string;
  count: "sheet" | "zoho";
  rules: Rules;
  rows: SmRow[];
};

const api = createApiClient();
const rs = (n: number | null | undefined) => formatMoney(n == null ? null : Math.round(n) * 100); // whole rupees (the API gives rupees)

/** The slab an achievement % reaches (the highest floor at or under it), as the server's rate_for does. */
const slabAt = (rules: Rules, pct: number) => rules.slabs.filter(([floor]) => pct >= floor).at(-1) ?? null;
/** Incentive for closing `value` against `target`: on the value closed, or the slab floor × target (rules.base). */
function incentiveAt(rules: Rules, target: number, value: number) {
  const s = slabAt(rules, (100 * value) / target);
  if (!s) return { slab: null, amount: 0 };
  return {
    slab: s,
    amount: ((rules.base === "slab" ? (target * s[0]) / 100 : value) * s[1]) / 100,
  };
}

/**
 * The incentive card with a side card beside it (the calendar). With `lead` (the Sales Head's Target and achieved), that
 * card and the side card stack on the left and the incentive sits on the right, so neither column leaves a gap.
 */
export function IncentiveCard({ sm, month, side, lead }: { sm: string; month: string; side: React.ReactNode; lead?: React.ReactNode }) {
  const q = useQuery({
    queryKey: ["incentive", month, "sm", sm],
    queryFn: async () => (await api.get<Data>(`/api/sales/incentive?month=${month}&sm=${encodeURIComponent(sm)}`)).data,
  });
  const [extra, setExtra] = useState("");
  const incentive = q.isError ? (
    <Panel title="Incentive" aside={monthLabel(month)}>
      <ErrorState message={apiError(q.error)} onRetry={() => q.refetch()} />
    </Panel>
  ) : !q.data ? (
    <Panel title="Incentive" aside={monthLabel(month)}>
      <SkeletonList rows={4} label="Working out the incentive" />
    </Panel>
  ) : (
    incentiveFor(q.data, sm, month, extra, setExtra)
  );
  return (
    <section aria-label="Incentive and calendar" className="grid items-start gap-3 lg:grid-cols-2">
      {lead ? (
        <>
          <div className="grid content-start gap-3">
            {lead}
            {side}
          </div>
          {incentive}
        </>
      ) : (
        <>
          {incentive}
          {side}
        </>
      )}
    </section>
  );
}

/** One card in the test page's look: a title with its month on the right. */
function Panel({ title, aside, children, className }: { title: string; aside?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("grid content-start gap-4 rounded-3xl border border-border bg-surface p-5 shadow-1", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-headline">{title}</h3>
        {aside && <span className="text-footnote text-muted-foreground">{aside}</span>}
      </div>
      {children}
    </div>
  );
}

/** The incentive card for one sales manager's month. */
function incentiveFor(d: Data, sm: string, month: string, extra: string, setExtra: (v: string) => void): React.ReactNode {
  const r = d.rows.find((x) => x.sm === sm);
  if (!r?.target)
    return (
      <Panel title="Incentive" aside={monthLabel(month)}>
        <p className="text-callout text-muted-foreground">No target is set for {monthLabel(d.month)} yet, so there is no incentive to work out. The Sales Head sets targets on the Master Sheet.</p>
      </Panel>
    );
  const { rules } = d;
  const target = r.target;
  const pct = r.achievedPct ?? 0;
  const top = Math.max(100, ...rules.slabs.map(([f]) => f));
  const add = Math.max(0, Number(extra.replace(/[^\d.]/g, "")) || 0);
  const whatIf = add ? incentiveAt(rules, target, r.achieved + add) : null;
  const next = rules.slabs.find(([floor]) => floor > pct);

  return (
      <Panel title="Incentive" aside={monthLabel(month)}>
        <div className="grid grid-cols-2 gap-3">
          <Figure label="Earned so far" value={rs(r.incentive)} hint={r.slab ? `${r.slab.rate}% slab` : `Starts at ${rules.slabs[0][0]}% of target`} strong />
          <Figure label="Payable now" value={rs(r.payable)} hint={`${r.collectedPct}% of the money collected`} />
        </div>
        <div className="grid gap-1.5">
          <div className="flex justify-between text-callout">
            <span>
              <b className="tabular">{rs(r.achieved)}</b> <span className="text-muted-foreground">of {rs(target)} target</span>
            </span>
            <b className="tabular">{pct}%</b>
          </div>
          <div className="relative h-3 rounded-full bg-surface-2" role="meter" aria-valuemin={0} aria-valuemax={top} aria-valuenow={pct} aria-label="Target achieved">
            <div className="h-3 rounded-full bg-brand" style={{ width: `${Math.min(100, (100 * pct) / top)}%` }} />
            {rules.slabs.map(([floor]) => (
              <span key={floor} aria-hidden className="absolute top-0 h-3 w-px bg-surface/80" style={{ left: `${(100 * floor) / top}%` }} />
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
        <div className="grid gap-2 rounded-2xl bg-surface-2/60 p-3">
          <label htmlFor={"inc-whatif-" + sm} className="text-footnote font-medium text-muted-foreground">
            Calculator: if I close this much more this month
          </label>
          <Input id={"inc-whatif-" + sm} inputMode="decimal" placeholder="₹ amount, e.g. 500000" className="h-11 rounded-xl bg-surface" value={extra} onChange={(e) => setExtra(e.target.value)} />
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
          Paid as the money comes in:{" "}
          {[...rules.payout]
            .sort((a, b) => a[0] - b[0])
            .map(([c, share]) => `${share}% once ${c}% is collected`)
            .join(", ")}
          .{r.held > 0 && ` ${rs(r.held)} is waiting on collection.`}
          {d.count === "zoho" && " Counting the deals Zoho shows as Closed: nothing is marked Closed in Pipeline disposition yet."}
        </p>
      </Panel>
  );
}

function Figure({ label, value, hint, strong }: { label: string; value: string; hint: string; strong?: boolean }) {
  return (
    <div className="grid gap-0.5 rounded-2xl border border-border/70 p-3">
      <span className="text-footnote text-muted-foreground">{label}</span>
      <span className={cn("tabular text-title font-semibold", strong && "text-brand-ink")}>{value}</span>
      <span className="text-caption text-muted-foreground">{hint}</span>
    </div>
  );
}
