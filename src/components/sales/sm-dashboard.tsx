"use client";
import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { SkeletonList } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { apiError } from "@/lib/api-client";
import { parseQuery } from "@/lib/query-match";
import { useSalesSearch } from "@/hooks/use-sales-search";
import { cn } from "@/lib/utils";
import { BottomSearch } from "./bottom-search";
import { LeadsBoard } from "./lead-board";
import { applyFilters, FilterBar, NO_FILTERS, useView, ViewSwitch, type Filters } from "./lead-filters";
import { FLAT, LeadsTable, StagePills, useLeadChange } from "./lead-table";
import { CalendarCard, Reminders, SalesCalendar } from "./sales-calendar";
import { IncentiveCard } from "./incentive-card";
import { LeadSheet } from "./lead-sheet";
import { fyMonths, fyQuarters, lakh, monthLabel, rupees, stageOf, thisMonth, useSalesSheet, type Row, type SalesSheet } from "./sales-data";
import { PERIOD_ROW } from "./tones";

/*
 * One sales manager's page (8 Dec 2026): the prototype's SM page (Game.smView) on the real Zoho leads. The header
 * (avatar, name, Month); for the Sales Head the Conversion ratio, for a sales manager the Overview cards; then Leads:
 * stage pills, the filter line and the sheet table (lead-table.tsx), the stage changed right in the row. A row opens the
 * lead: its whole Zoho journey and its payments.
 */

type Period = { id: string; label: string; months: string[] };

export function SmDashboard({ sm, picker }: { sm?: string | null; picker?: React.ReactNode }) {
  const q = useSalesSheet();
  const search = useSalesSearch((s) => s.q);
  const query = useMemo(() => parseQuery(search), [search]);
  const [chosen, setMonth] = useState<string | null>(null); // the month picked; until then the latest with a target
  const [stage, setStage] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [view, setView] = useView("sm-page");
  const [open, setOpen] = useState<Row | null>(null);
  const edit = useLeadChange(q.reload);

  if (q.isError) return <ErrorState message={apiError(q.error)} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList rows={8} label="Opening the sales manager's page" />;
  const d = q.data;
  const name = sm ?? d.me ?? Object.keys(d.rows)[0];
  if (!name || !d.rows[name]) return <EmptyState title="No sales manager here" description="This login is not linked to a sales manager's tab yet. Ask the admin." />;
  const head = !d.me; // the Sales Head and admins see Pipeline disposition and the Conversion ratio
  // Opens on the latest month that has a target (this month's is often not set yet), as the test page did.
  const month = chosen ?? (fyMonths(d.fyStart, thisMonth()).filter((m) => d.targets[name]?.[m]).at(-1) || thisMonth());

  const all: Row[] = d.rows[name].map((l) => ({ ...l, sm: name })).sort((a, b) => (b.Date_Given ?? "").localeCompare(a.Date_Given ?? ""));
  const filtered = applyFilters(all, filters, query);
  const list = stage ? filtered.filter((r) => stageOf(r) === stage) : filtered;
  const calendar = <CalendarCard sm={name} leads={all} onOpenLead={setOpen} />;
  const periods: Period[] = [
    { id: "YTD", label: "YTD", months: fyMonths(d.fyStart, month) },
    ...fyQuarters(d.fyStart).map((x) => ({
      id: x.id,
      label: x.id,
      months: x.months,
    })),
    { id: "month", label: monthLabel(month).split(" ")[0], months: [month] },
  ];

  return (
    <div className="grid gap-6">
      <header className="flex flex-wrap items-center gap-4">
        <span aria-hidden className="grid size-14 place-items-center rounded-2xl bg-gold text-title font-semibold text-gold-ink shadow-1">
          {initials(name)}
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-display font-semibold leading-tight tracking-tight">{name}</h1>
          <p className="text-callout text-muted-foreground">
            {name} – SM · {all.length} leads
          </p>
        </div>
        <label className="relative flex h-11 items-center gap-2 rounded-full border border-border bg-surface pl-4 pr-9 text-callout shadow-1">
          <span className="text-muted-foreground">Month</span>
          <select value={month} onChange={(e) => setMonth(e.target.value)} className={cn(FLAT, "font-semibold")} aria-label="Month">
            {fyMonths(d.fyStart, thisMonth()).map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
          </select>
          <ChevronDown aria-hidden className="pointer-events-none absolute right-3 size-4 text-muted-foreground" />
        </label>
      </header>
      {picker}

      <Overview d={d} sm={name} month={month} leads={all} periods={periods} side={calendar} />
      {head && <Conversion d={d} sm={name} leads={all} periods={periods} />}

      <section aria-labelledby="sm-leads" className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="sm-leads" className="flex items-baseline gap-2 text-title-lg font-semibold">
            Leads <span className="text-callout font-normal text-muted-foreground">{list.length}</span>
          </h2>
          <ViewSwitch view={view} onChange={setView} />
        </div>
        {view === "sheet" && <StagePills sheet={d} rows={filtered} stage={stage} onStage={setStage} />}
        {view !== "calendar" && <FilterBar sheet={d} rows={all} f={filters} set={setFilters} head={head} />}
        {view === "sheet" && <LeadsTable sheet={d} rows={list} head={head} saving={edit.saving} onOpen={setOpen} onChange={edit.change} />}
        {view === "board" && <LeadsBoard sheet={d} rows={filtered} saving={edit.saving} onOpen={setOpen} onChange={edit.change} />}
        {view === "calendar" && <SalesCalendar sm={name} leads={all} onOpenLead={setOpen} />}
      </section>
      <Reminders sm={name} leads={all} final={d.config.finalStages} onOpenLead={setOpen} />

      <BottomSearch count={filtered.length} total={all.length} />
      <LeadSheet lead={open} onClose={() => setOpen(null)} onSaved={() => q.reload()} />
      {edit.dialog}
    </div>
  );
}

/** The Sales Head's Conversion ratio: Target and achieved per period, then Total (PSM + SM), PSM QL and SM QL. */
function Conversion({ d, sm, leads, periods }: { d: SalesSheet; sm: string; leads: Row[]; periods: Period[] }) {
  const { target, got } = money(d, sm);
  const [psm, own] = d.config.sources;
  const conv = (ms: string[], src?: string) => {
    const ql = leads.filter((r) => ms.includes((r.Date_Given ?? "").slice(0, 7)) && (!src || r.Lead_Source === src));
    const closed = ql.filter((r) => r.Pipeline_Disposition === "Closed");
    return {
      ql: ql.length,
      closed: closed.length,
      value: closed.reduce((n, r) => n + (Number(r.Value) || 0), 0),
    };
  };
  const pc = (a: number, b: number, ok: number, mid: number) => (
    <td className={cn("tabular px-3 py-2 text-right font-semibold", !b ? "text-muted-foreground" : a / b >= ok ? "text-green-700" : a / b >= mid ? "text-amber-700" : "text-red-700")}>
      {b ? Math.round((100 * a) / b) + "%" : "–"}
    </td>
  );
  const groups = [
    {
      label: `Total (${psm.split(" ")[0]} + ${own.split(" ")[0]})`,
      src: undefined,
      edge: "border-t-sky-400",
    },
    { label: psm, src: psm, edge: "border-t-amber-500" },
    { label: own, src: own, edge: "border-t-violet-500" },
  ];
  return (
    <section aria-labelledby="sm-conv" className="grid gap-3">
      <h2 id="sm-conv" className="flex flex-wrap items-baseline gap-2 text-title-lg font-semibold">
        Conversion ratio <span className="text-footnote font-normal text-muted-foreground">leads by month of qualification · closed = now marked Closed</span>
      </h2>
      <div className="grid items-start gap-3 lg:grid-cols-2">
      <Card title="Target and achieved">
        <Table head={["Period", "Target", "Achieved", "%"]}>
          {periods.map((p) => {
            const t = target(p.months),
              a = got(p.months);
            return (
              <tr key={p.id} className={cn("border-t border-border/50", PERIOD_ROW[p.id])}>
                <th scope="row" className="px-3 py-2 text-left font-semibold">
                  {p.label}
                </th>
                <td className="tabular px-3 py-2 text-right" title={t ? rupees(t) : undefined}>
                  {t ? lakh(t) : "–"}
                </td>
                <td className="tabular px-3 py-2 text-right" title={rupees(a)}>
                  {lakh(a)}
                </td>
                {pc(a, t, 1, 0.5)}
              </tr>
            );
          })}
        </Table>
      </Card>
        {groups.map((g) => (
          <Card key={g.label} title={g.label} className={cn("border-t-4", g.edge)}>
            <Table head={["Period", "QL", "Closed", "Closed %", "Value", "Average"]}>
              {periods.map((p) => {
                const c = conv(p.months, g.src);
                return (
                  <tr key={p.id} className={cn("border-t border-border/50", PERIOD_ROW[p.id])}>
                    <th scope="row" className="px-3 py-2 text-left font-semibold">
                      {p.label}
                    </th>
                    <td className="tabular px-3 py-2 text-right">{c.ql}</td>
                    <td className="tabular px-3 py-2 text-right">{c.closed}</td>
                    {pc(c.closed, c.ql, 0.2, 0.1)}
                    <td className="tabular px-3 py-2 text-right">{c.value ? lakh(c.value) : "–"}</td>
                    <td className="tabular px-3 py-2 text-right">{c.closed ? lakh(c.value / c.closed) : "–"}</td>
                  </tr>
                );
              })}
            </Table>
          </Card>
        ))}
      </div>
    </section>
  );
}

/** A sales manager's own Overview (they don't see Pipeline disposition): the month's target, the year, qualified leads, open pipeline. */
function Overview({ d, sm, month, leads, periods, side }: { d: SalesSheet; sm: string; month: string; leads: Row[]; periods: Period[]; side: React.ReactNode }) {
  const { target, got } = money(d, sm);
  const pct = (a: number, t: number) => (t ? Math.round((100 * a) / t) + "%" : "—");
  const T = target([month]),
    A = got([month]);
  const ytd = periods[0];
  const given = leads.filter((r) => (r.Date_Given ?? "").slice(0, 7) === month);
  const fromPsm = given.filter((r) => r.Lead_Source === d.config.sources[0]).length;
  const open = leads.filter((r) => d.config.openStages.includes(stageOf(r)));
  const name = monthLabel(month).split(" ")[0];
  return (
    <section aria-labelledby="sm-over" className="grid gap-3">
      <h2 id="sm-over" className="flex items-baseline gap-2 text-title-lg font-semibold">
        Overview <span className="text-callout font-normal text-muted-foreground">{name}</span>
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card title="Target">
          <div className="flex items-center gap-4">
            <Ring value={T ? A / T : 0} />
            <div>
              <p className="tabular text-title font-semibold">{lakh(A)}</p>
              <p className="text-footnote text-muted-foreground">of {T ? lakh(T) : "no target"} closed</p>
            </div>
          </div>
        </Card>
        <Card title="Year to date">
          <p className="tabular text-title font-semibold">{pct(got(ytd.months), target(ytd.months))}</p>
          <p className="text-footnote text-muted-foreground">
            {lakh(got(ytd.months))} of {lakh(target(ytd.months))}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {periods.slice(1, 5).map((p) => (
              <span key={p.id} className={cn("rounded-md px-2 py-0.5 text-footnote", PERIOD_ROW[p.id])}>
                {p.id} <b className="tabular">{pct(got(p.months), target(p.months))}</b>
              </span>
            ))}
          </div>
        </Card>
        <Card title="Qualified leads">
          <p className="tabular text-title font-semibold">{given.length}</p>
          <p className="text-footnote text-muted-foreground">
            {d.config.sources[0]} {fromPsm} · {d.config.sources[1]} {given.length - fromPsm} · given in {name}
          </p>
        </Card>
        <Card title="Open pipeline">
          <p className="tabular text-title font-semibold">{lakh(open.reduce((n, r) => n + (Number(r.Value) || 0), 0))}</p>
          <p className="text-footnote text-muted-foreground">{open.length} leads still in play</p>
        </Card>
      </div>
      <IncentiveCard sm={sm} month={month} side={side} />
    </section>
  );
}

/** Target and achieved summed over months, for one sales manager. */
const money = (d: SalesSheet, sm: string) => ({
  target: (ms: string[]) => ms.reduce((n, m) => n + (d.targets[sm]?.[m] ?? 0), 0),
  got: (ms: string[]) => ms.reduce((n, m) => n + (d.achieved?.[sm]?.[m] ?? 0), 0),
});

function Card({ title, className, children }: { title: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn("overflow-hidden rounded-3xl border border-border bg-surface/95 p-5 shadow-1 backdrop-blur", className)}>
      <h3 className="mb-2 text-headline font-semibold">{title}</h3>
      {children}
    </div>
  );
}

function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <table className="w-full text-callout">
      <thead className="text-footnote text-muted-foreground">
        <tr>
          {head.map((h, i) => (
            <th key={h} scope="col" className={cn("px-3 py-1.5 font-medium", i ? "text-right" : "text-left")}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

function Ring({ value }: { value: number }) {
  const r = 26,
    c = 2 * Math.PI * r,
    v = Math.max(0, Math.min(1, value));
  return (
    <svg viewBox="0 0 64 64" className="size-16 shrink-0" role="img" aria-label={`${Math.round(value * 100)}% of the target`}>
      <circle cx="32" cy="32" r={r} fill="none" strokeWidth="8" className="stroke-surface-2" />
      {v > 0 && (
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={`${v * c} ${c}`}
          transform="rotate(-90 32 32)"
          className={value >= 1 ? "stroke-green-600" : "stroke-[#1a56db]"}
        />
      )}
      <text x="32" y="36" textAnchor="middle" className="fill-foreground text-[13px] font-semibold">
        {Math.round(value * 100)}%
      </text>
    </svg>
  );
}

const initials = (s: string) =>
  s
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
