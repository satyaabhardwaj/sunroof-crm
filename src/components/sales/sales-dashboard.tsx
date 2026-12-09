"use client";
import { useMemo, useState } from "react";
import { SkeletonList } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";
import { apiError } from "@/lib/api-client";
import { matches, parseQuery, textOf } from "@/lib/query-match";
import { useSalesSearch } from "@/hooks/use-sales-search";
import { cn } from "@/lib/utils";
import { BottomSearch } from "./bottom-search";
import { tone } from "./tones";
import { allRows, lakh, monthLabel, rupees, stageOf, thisMonth, useSalesSheet, weekMonth, type Row } from "./sales-data";

type Line = { label: string; values: (number | null)[]; total: number | null; kind?: "money" | "pct" | "count"; dot?: string; strong?: boolean };

/**
 * The CRM's own dashboard (8 Dec 2026), kept apart from the Master Sheet: the sheet's Master tab made calm.
 * One card per block, sales managers as columns, Totals pinned right. Counted the sheet's way: achieved = rows Sameer marked
 * Closed, confirmed / maybe = his Pipeline disposition, each in the month of the Week of Closure. The bottom search narrows the leads counted.
 */
export function SalesDashboard() {
  const q = useSalesSheet();
  const search = useSalesSearch((s) => s.q);
  const query = useMemo(() => parseQuery(search), [search]);
  const [month, setMonth] = useState(thisMonth);

  const rows = useMemo(() => allRows(q.data).filter((r) => matches(textOf(r), query)), [q.data, query]);
  if (q.isError) return <ErrorState message={apiError(q.error)} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList rows={8} label="Working out the dashboard" />;
  const d = q.data;
  const sms = Object.keys(d.rows);
  const fyStart = d.fyStart.slice(0, 7);
  const ofSm = (sm: string) => rows.filter((r) => r.sm === sm);
  const inMonth = (r: Row) => weekMonth(r.Closure_Week, d.config.fyStartMonth) === month;
  const sum = (list: Row[]) => list.reduce((n, r) => n + (Number(r.Value) || 0), 0);
  const target = (sm: string, m: string) => d.targets[sm]?.[m] ?? null;
  const months = (() => {
    const out: string[] = [];
    for (let k = fyStart; k <= month; ) {
      out.push(k);
      const [y, m] = k.split("-").map(Number);
      k = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
      if (out.length > 12) break;
    }
    return out;
  })();

  const line = (label: string, f: (sm: string) => number | null, kind: Line["kind"] = "money", extra: Partial<Line> = {}): Line => {
    const values = sms.map(f);
    const nums = values.filter((v): v is number => v != null);
    return { label, values, total: nums.length ? nums.reduce((a, b) => a + b, 0) : null, kind, ...extra };
  };
  const pct = (label: string, top: Line, bottom: Line): Line => ({
    label, kind: "pct",
    values: sms.map((_, i) => (bottom.values[i] ? (100 * (top.values[i] ?? 0)) / bottom.values[i]! : null)),
    total: bottom.total ? (100 * (top.total ?? 0)) / bottom.total : null,
  });

  const marked = allRows(d).some((r) => r.Pipeline_Disposition);
  const hasTargets = sms.some((sm) => target(sm, month) != null);
  const tgt = line("Target", (sm) => target(sm, month));
  // The opening bucket: Confirmed for this month, registered on the last day of the month before; never changes.
  const opening = line("Opening (confirmed, registered)", (sm) => d.openings?.[sm]?.[month]?.value ?? null);
  const ach = line("Achieved (Closed)", (sm) => sum(ofSm(sm).filter((r) => r.Pipeline_Disposition === "Closed" && inMonth(r))), "money", { strong: true });
  const conf = line("Confirmed", (sm) => sum(ofSm(sm).filter((r) => r.Pipeline_Disposition === "Confirmed" && inMonth(r))));
  const maybe = line("Maybe", (sm) => sum(ofSm(sm).filter((r) => r.Pipeline_Disposition === "Maybe" && inMonth(r))));
  const confident = { ...line("Confident (achieved + confirmed)", (sm) => sum(ofSm(sm).filter((r) => ["Closed", "Confirmed"].includes(r.Pipeline_Disposition ?? "") && inMonth(r)))), strong: true };
  const short = line("Short of target", (sm) => (target(sm, month) == null ? null : Math.max(0, target(sm, month)! - sum(ofSm(sm).filter((r) => r.Pipeline_Disposition === "Closed" && inMonth(r))))));
  const dot = (s: string) => tone(d.config.stageTones[s]).dot;
  const stages = d.config.openStages.map((s) => line(s, (sm) => sum(ofSm(sm).filter((r) => stageOf(r) === s && inMonth(r))), "money", { dot: dot(s) }));
  const first = d.stageChoices[0]; // the stage a lead starts in (New)
  const fresh = line(`${first} (waiting)`, (sm) => ofSm(sm).filter((r) => stageOf(r) === first).length, "count", { dot: dot(first) });
  const ytdT = line("Target", (sm) => months.reduce((n, m) => n + (target(sm, m) ?? 0), 0));
  const ytdA = line("Achieved", (sm) => sum(ofSm(sm).filter((r) => r.Pipeline_Disposition === "Closed" && months.includes(weekMonth(r.Closure_Week, d.config.fyStartMonth) ?? ""))), "money", { strong: true });

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-title-lg">Dashboard</h1>
          <p className="text-callout text-muted-foreground">The Master tab, made calm · {monthLabel(month)} · counted from your dispositions and each lead&rsquo;s week of closure</p>
        </div>
        <label className="flex items-center gap-2 text-footnote text-muted-foreground">
          Month
          <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="h-9 rounded-full border border-input bg-surface px-3 text-callout text-foreground" />
        </label>
      </div>
      {(!marked || !hasTargets) && (
        <p role="status" className="rounded-xl border border-amber-300/60 bg-amber-50 px-4 py-2.5 text-callout text-amber-900 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-200">
          {!marked && "Achieved, confirmed and maybe count only the leads you mark in Pipeline disposition on the Master Sheet; none is marked yet. "}
          {!hasTargets && `No targets set for ${monthLabel(month)} yet: tap a target cell on the Master Sheet to set them.`}
        </p>
      )}
      <Block title={`Target and achieved — ${monthLabel(month)}`} sms={sms} lines={[tgt, opening, ach, pct("% achieved", ach, tgt), short]} />
      <Block title="Confirmed, confident and maybe" sms={sms} lines={[conf, confident, pct("Confident %", confident, tgt), maybe]} />
      <Block title="Pipeline by stage" note="Value of leads whose week of closure is in the month; New = every lead still waiting" sms={sms} lines={[fresh, ...stages]} />
      <Block title={`Year to date — ${monthLabel(fyStart)} to ${monthLabel(month)}`} sms={sms} lines={[ytdT, ytdA, pct("% achieved", ytdA, ytdT)]} />
      <BottomSearch count={rows.length} noun="leads counted" />
    </div>
  );
}

function Block({ title, note, sms, lines }: { title: string; note?: string; sms: string[]; lines: Line[] }) {
  const show = (v: number | null, kind: Line["kind"]) =>
    v == null ? "—" : kind === "pct" ? `${v.toFixed(0)}%` : kind === "count" ? String(v) : v === 0 ? "₹0" : lakh(v);
  const tone = (v: number | null, kind: Line["kind"]) => (kind !== "pct" || v == null ? "" : v >= 100 ? "text-green-700 dark:text-green-400" : v >= 50 ? "text-amber-700 dark:text-amber-400" : "text-red-700 dark:text-red-400");
  return (
    <section className="rounded-2xl border border-border bg-surface shadow-1" aria-label={title}>
      <header className="flex flex-wrap items-baseline gap-x-3 px-5 pt-4">
        <h2 className="text-headline">{title}</h2>
        {note && <p className="text-footnote text-muted-foreground">{note}</p>}
      </header>
      <div className="overflow-x-auto px-2 pb-3 pt-2">
        <table className="w-full text-callout">
          <thead className="text-footnote text-muted-foreground">
            <tr>
              <th scope="col" className="sticky left-0 z-10 min-w-[210px] bg-surface px-3 py-2 text-left font-medium" />
              {sms.map((s) => <th key={s} scope="col" className="min-w-[104px] whitespace-nowrap border-l border-border/60 px-3 py-2 text-right font-medium text-foreground">{s}</th>)}
              <th scope="col" className="sticky right-0 z-10 min-w-[110px] bg-[#eef0fb] px-3 py-2 text-right font-semibold text-foreground dark:bg-surface-2">Totals</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.label} className="border-t border-border/60">
                <th scope="row" className={cn("sticky left-0 z-10 bg-surface px-3 py-2 text-left", l.strong ? "font-semibold" : "font-normal")}>
                  <span className="inline-flex items-center gap-2">{l.dot && <span aria-hidden className={cn("size-2 rounded-full", l.dot)} />}{l.label}</span>
                </th>
                {l.values.map((v, i) => (
                  <td key={i} title={l.kind === "money" && v ? rupees(v) : undefined} className={cn("tabular border-l border-border/60 px-3 py-2 text-right", l.strong && "font-semibold", tone(v, l.kind))}>
                    {show(v, l.kind)}
                  </td>
                ))}
                <td title={l.kind === "money" && l.total ? rupees(l.total) : undefined} className={cn("tabular sticky right-0 bg-[#eef0fb] px-3 py-2 text-right font-semibold dark:bg-surface-2", tone(l.total, l.kind))}>
                  {show(l.total, l.kind)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
