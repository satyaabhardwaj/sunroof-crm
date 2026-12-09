"use client";
import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { fyMonths, monthLabel, rupees, thisMonth, type SalesSheet } from "./sales-data";
import { monthView, periodTable, yearView, type Part, type SheetLead } from "./sm-sheet";
import { dispositionColour } from "./tones";

/*
 * A sales manager's page shows their tab of the Pipeline Grip sheet, all of it and only it, in the CRM's own look (owner,
 * 9 Dec 2026): the period table (year to date, Q1–Q4, this month: target, achieved, QL, closed, conversion, average order
 * value, for all, PSM and SM), then the chosen month's bird's-eye view, Pipeline disposition (GRIP) and Zoho disposition
 * (ZOHO). The figures come from sm-sheet.ts, which follows the sheet's own formulas.
 */
const pct = (x: number | null) => (x == null ? "–" : `${Math.round(x * 1000) / 10}%`);
const money = (x: number | null) => (x == null ? "–" : rupees(x));

export function SmSheetView({ d, sm, month, onMonth }: { d: SalesSheet; sm: string; month: string; onMonth: (m: string) => void }) {
  const labels = useMemo(() => d.config.zohoSheetLabels ?? {}, [d.config.zohoSheetLabels]);
  const leads = useMemo<SheetLead[]>(
    () => (d.rows[sm] ?? []).map((l) => ({
      date: l.Date_Given ?? null, disp: l.Pipeline_Disposition ?? null, zoho: labels[l.Zoho_Disposition ?? ""] ?? l.Zoho_Disposition ?? null,
      value: l.Value == null ? null : Number(l.Value), week: l.Closure_Week ?? null, source: l.Lead_Source ?? null,
    })),
    [d.rows, sm, labels],
  );
  const targets = useMemo(() => d.targets[sm] ?? {}, [d.targets, sm]);
  const periods = useMemo(() => periodTable(leads, targets, new Date(), d.config.fyStartMonth), [leads, targets, d.config.fyStartMonth]);
  // The bird's-eye view's own period: the page's month, or the whole financial year (owner, 10 Dec 2026).
  const [wholeYear, setWholeYear] = useState(false);
  const m = useMemo(
    () => (wholeYear ? yearView(leads, targets, d.fyStart.slice(0, 7), Object.values(labels)) : monthView(leads, targets, month, Object.values(labels))),
    [wholeYear, leads, targets, d.fyStart, month, labels],
  );
  const fyLabel = `Whole year · FY ${d.fyStart.slice(0, 4)}–${String(+d.fyStart.slice(0, 4) + 1).slice(2)}`;
  const b = m.birdsEye;

  return (
    <div className="grid gap-4">
      <section aria-labelledby="sm-periods" className="overflow-hidden rounded-3xl border border-border bg-surface shadow-1">
        <h2 id="sm-periods" className="px-5 pt-4 text-headline font-semibold">Target and achieved</h2>
        <p className="px-5 pb-3 text-footnote text-muted-foreground">Achieved = leads marked Closed, by the month of their week of closure. QL and closed = leads by month of qualification.</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1180px] text-callout">
            <thead className="text-footnote">
              <tr className="text-center text-caption font-semibold uppercase tracking-wide">
                <th className="sticky left-0 bg-surface" />
                <th colSpan={7} className="bg-[#0f1733] py-1.5 text-white">All leads</th>
                <th colSpan={5} className="bg-violet-100 py-1.5 text-violet-900">PSM QL</th>
                <th colSpan={5} className="bg-sky-100 py-1.5 text-sky-900">SM QL</th>
              </tr>
              <tr className="border-b border-border text-muted-foreground">
                <th scope="col" className="sticky left-0 bg-surface px-4 py-2 text-left font-medium">Period</th>
                {["Target", "Achieved", "Achieved %", "QL", "Closed", "Conversion", "Avg order"].map((h) => <th key={"a" + h} scope="col" className="px-3 py-2 text-right font-medium">{h}</th>)}
                {["Achieved", "QL", "Closed", "Conversion", "Avg order"].map((h) => <th key={"p" + h} scope="col" className="bg-violet-50/60 px-3 py-2 text-right font-medium">{h}</th>)}
                {["Achieved", "QL", "Closed", "Conversion", "Avg order"].map((h) => <th key={"s" + h} scope="col" className="bg-sky-50/60 px-3 py-2 text-right font-medium">{h}</th>)}
              </tr>
            </thead>
            <tbody className="tabular">
              {periods.map((r) => (
                <tr key={r.id} className={cn("border-b border-border/50 last:border-0", (r.id === "ytd" || r.id === "month") && "font-semibold")}>
                  <th scope="row" className={cn("sticky left-0 whitespace-nowrap bg-surface px-4 py-2.5 text-left", r.id === "ytd" && "bg-amber-50", r.id === "month" && "bg-sky-50")}>{r.label}</th>
                  <td className="px-3 text-right">{money(r.target)}</td>
                  <td className="px-3 text-right">{money(r.achieved)}</td>
                  <td className="px-3 text-right">
                    <span className={cn("rounded-full px-2 py-0.5 text-footnote font-semibold", r.achievedPct == null ? "text-muted-foreground" : r.achievedPct >= 1 ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800")}>{pct(r.achievedPct)}</span>
                  </td>
                  <td className="px-3 text-right">{r.ql}</td>
                  <td className="px-3 text-right">{r.closed}</td>
                  <td className="px-3 text-right">{pct(r.conversion)}</td>
                  <td className="px-3 text-right">{money(r.aov)}</td>
                  <Cells p={r.psm} tint="bg-violet-50/40" />
                  <Cells p={r.sm} tint="bg-sky-50/40" />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <Block
          title={
            // The sheet's own "Select month" (C11), on the block it drives (owner, 9 Dec 2026).
            <label className="inline-flex items-center gap-2">
              Bird&apos;s-eye view
              <span className="relative inline-flex">
                <select
                  value={wholeYear ? "year" : month}
                  onChange={(e) => (e.target.value === "year" ? setWholeYear(true) : (setWholeYear(false), onMonth(e.target.value)))}
                  aria-label="Period of the bird's-eye view"
                  className="h-8 cursor-pointer appearance-none rounded-full border border-border bg-surface pl-3.5 pr-8 text-callout font-semibold text-foreground shadow-1 transition-colors hover:border-brand/40 hover:bg-surface-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
                >
                  <option value="year">{fyLabel}</option>
                  {fyMonths(d.fyStart, thisMonth()).map((x) => (
                    <option key={x} value={x}>
                      {monthLabel(x)}
                    </option>
                  ))}
                </select>
                <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              </span>
            </label>
          }
        >
          <dl className="divide-y divide-border/50">
            {[
              [wholeYear ? "Year target" : "Month target", money(b.target)],
              [wholeYear ? "Year achieved (closed value)" : "Month achieved (closed value)", money(b.achieved)],
              ["PSM QL", b.psm.ql], ["PSM closures", b.psm.closures], ["PSM closure value", money(b.psm.value)],
              ["SM QL", b.sm.ql], ["SM closures", b.sm.closures], ["SM closure value", money(b.sm.value)],
              ["Total QL", b.total.ql], ["Total closures", b.total.closures], ["Total QL closed value", money(b.total.value)],
              ["Total conversion %", pct(b.conversion.total)], ["PSM QL conversion %", pct(b.conversion.psm)], ["SM QL conversion %", pct(b.conversion.sm)],
            ].map(([k, v], i) => (
              <div key={String(k)} className={cn("flex items-baseline justify-between gap-3 py-1.5 text-callout", [1, 8, 9, 10].includes(i) && "font-semibold")}>
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="tabular text-right">{v}</dd>
              </div>
            ))}
          </dl>
        </Block>
        <Block title="Pipeline disposition (GRIP)">
          <StatusTable rows={m.grip} colour={(label) => dispositionColour(d.config, label.split(" — ")[0].replace(" (till date)", ""))} />
        </Block>
        <Block title={`Zoho disposition (ZOHO) — ${m.name}`}>
          <StatusTable rows={m.zoho} colour={(label) => zohoColour(d, label.replace(" (till date)", ""))} />
        </Block>
      </div>
    </div>
  );
}

function Cells({ p, tint }: { p: Part; tint: string }) {
  return (
    <>
      <td className={cn("px-3 text-right", tint)}>{money(p.achieved)}</td>
      <td className={cn("px-3 text-right", tint)}>{p.ql}</td>
      <td className={cn("px-3 text-right", tint)}>{p.closed}</td>
      <td className={cn("px-3 text-right", tint)}>{pct(p.conversion)}</td>
      <td className={cn("px-3 text-right", tint)}>{money(p.aov)}</td>
    </>
  );
}

function Block({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-3xl border border-border bg-surface p-5 shadow-1">
      <h3 className="mb-2 text-headline font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function StatusTable({ rows, colour }: { rows: { label: string; count: number; value: number }[]; colour: (label: string) => React.CSSProperties | undefined }) {
  return (
    <table className="w-full text-callout">
      <thead className="text-footnote text-muted-foreground">
        <tr>
          <th scope="col" className="py-1.5 text-left font-medium">Status</th>
          <th scope="col" className="py-1.5 text-right font-medium">Count</th>
          <th scope="col" className="py-1.5 text-right font-medium">Value</th>
        </tr>
      </thead>
      <tbody className="tabular">
        {rows.map((r) => {
          const c = colour(r.label);
          return (
            <tr key={r.label} className="border-t border-border/50">
              <th scope="row" className="py-1.5 pr-2 text-left font-normal">
                <span className="inline-flex items-center gap-2">
                  <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-surface-2" style={c && { backgroundColor: c.backgroundColor }} />
                  {r.label}
                </span>
              </th>
              <td className="py-1.5 text-right">{r.count}</td>
              <td className="py-1.5 text-right">{rupees(r.value)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** A Zoho column label's own colour from the sheet ("Design Discussion - Maybe"). */
function zohoColour(d: SalesSheet, label: string): React.CSSProperties | undefined {
  const c = (d.config.sheetColours as { zoho?: Record<string, { bg?: string }> } | undefined)?.zoho?.[label];
  return c?.bg ? { backgroundColor: c.bg } : undefined;
}
