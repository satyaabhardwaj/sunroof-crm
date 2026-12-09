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
import { applySearch, useView, ViewSwitch } from "./lead-filters";
import { FLAT, LeadsTable, useLeadChange } from "./lead-table";
import { applyColumnFilters, useColumnFilters } from "./column-filter";
import { aheadFilters, SheetAhead } from "./sheet-ahead";
import { CalendarCard, Reminders, SalesCalendar } from "./sales-calendar";
import { IncentiveCard } from "./incentive-card";
import { SmSheetView } from "./sm-sheet-view";
import { LeadSheet } from "./lead-sheet";
import { fyMonths, monthLabel, thisMonth, useSalesSheet, type Row } from "./sales-data";
import { TopSlot } from "./top-slot";

/*
 * One sales manager's page (8 Dec 2026): the prototype's SM page (Game.smView) on the real Zoho leads. The header
 * (avatar, name, Month); for the Sales Head the Conversion ratio, for a sales manager the Overview cards; then Leads:
 * the sheet table (lead-table.tsx) with its filters in its header, the stage changed right in the row. A row opens the
 * lead: its whole Zoho journey and its payments.
 */


export function SmDashboard({ sm, picker }: { sm?: string | null; picker?: React.ReactNode }) {
  const q = useSalesSheet();
  const search = useSalesSearch((s) => s.q);
  const query = useMemo(() => parseQuery(search), [search]);
  const [chosen, setMonth] = useState<string | null>(null); // the month picked; until then the latest with a target
  const colf = useColumnFilters("sm-page"); // the filters in the table's header (column-filter.tsx)
  const [view, setView] = useView("sm-page");
  const [open, setOpen] = useState<Row | null>(null);
  const edit = useLeadChange(q.reload, q.data);

  if (q.isError) return <ErrorState message={apiError(q.error)} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList rows={8} label="Opening the sales manager's page" />;
  const d = q.data;
  const name = sm ?? d.me ?? Object.keys(d.rows)[0];
  if (!name || !d.rows[name]) return <EmptyState title="No sales manager here" description="This login is not linked to a sales manager's tab yet. Ask the admin." />;
  const head = !d.me; // the Sales Head and admins see the Conversion ratio
  // Opens on the latest month that has a target (this month's is often not set yet), as the test page did.
  const month = chosen ?? (fyMonths(d.fyStart, thisMonth()).filter((m) => d.targets[name]?.[m]).at(-1) || thisMonth());

  const all: Row[] = d.rows[name].map((l) => ({ ...l, sm: name })).sort((a, b) => (b.Date_Given ?? "").localeCompare(a.Date_Given ?? ""));
  const searched = applySearch(all, query);
  const list = applyColumnFilters(searched, colf.filters);
  const calendar = <CalendarCard sm={name} leads={all} onOpenLead={setOpen} />;

  return (
    <div className="grid gap-6">
      {d.me ? (
        // A sales manager's own page: their name and the month sit in the top bar, the page below is all theirs (owner, 9 Dec 2026).
        <TopSlot name="page">
          <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-xl bg-[#f2c66d] text-footnote font-semibold text-[#0f1733]">
            {initials(name)}
          </span>
          <span className="hidden min-w-0 leading-tight sm:grid">
            <b className="truncate text-callout text-white">{name}</b>
            <small className="truncate text-caption text-white/65">Sales manager · {all.length} leads</small>
          </span>
          <label className="relative flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-white/[.10] pl-3 pr-8 text-footnote text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.18)]">
            <span className="text-white/65">Month</span>
            <select value={month} onChange={(e) => setMonth(e.target.value)} className={cn(FLAT, "bg-transparent font-semibold text-white [&>option]:text-foreground")} aria-label="Month">
              {fyMonths(d.fyStart, thisMonth()).map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </select>
            <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 size-4 text-white/70" />
          </label>
        </TopSlot>
      ) : (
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
      )}
      {picker}

      <SmSheetView d={d} sm={name} month={month} onMonth={setMonth} />
      <IncentiveCard sm={name} month={month} side={calendar} />

      <section aria-labelledby="sm-leads" className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="sm-leads" className="flex items-baseline gap-2 text-title-lg font-semibold">
            Leads <span className="text-callout font-normal text-muted-foreground">{list.length}</span>
          </h2>
          {colf.active && (
            <button type="button" onClick={colf.clear} className="rounded-full bg-[#f2c66d] px-3 py-1 text-footnote font-semibold text-[#0f1733]" title="Show every lead again">
              Filtered · Clear
            </button>
          )}
          <ViewSwitch view={view} onChange={setView} />
        </div>
        <SheetAhead rows={all} oneSm onShow={() => { colf.replace(aheadFilters(all, null)); setView("sheet"); }} />
        {view === "sheet" && <LeadsTable viewKey="sm-page" sheet={d} rows={list} head={head} saving={edit.saving} onOpen={setOpen} onChange={edit.change} filterRows={searched} filters={colf.filters} onFilter={colf.set} />}
        {view === "board" && <LeadsBoard sheet={d} rows={list} saving={edit.saving} onOpen={setOpen} onChange={edit.change} />}
        {view === "calendar" && <SalesCalendar sm={name} leads={all} onOpenLead={setOpen} />}
      </section>
      <Reminders sm={name} leads={all} final={d.config.finalStages} onOpenLead={setOpen} />

      <BottomSearch count={list.length} total={all.length} />
      <LeadSheet lead={open} onClose={() => setOpen(null)} onSaved={() => q.reload()} />
      {edit.dialog}
    </div>
  );
}

const initials = (s: string) =>
  s
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
