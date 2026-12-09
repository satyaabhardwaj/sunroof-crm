"use client";
import { useMemo, useState } from "react";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { SkeletonList } from "@/components/ui/skeleton";
import { apiError } from "@/lib/api-client";
import { parseQuery } from "@/lib/query-match";
import { useSalesSearch } from "@/hooks/use-sales-search";
import { BottomSearch } from "./bottom-search";
import { LeadsBoard } from "./lead-board";
import { applySearch, useView, ViewSwitch } from "./lead-filters";
import { LeadsTable, useLeadChange } from "./lead-table";
import { applyColumnFilters, useColumnFilters } from "./column-filter";
import { LeadSheet } from "./lead-sheet";
import { aheadFilters, SheetAhead } from "./sheet-ahead";
import { SalesCalendar } from "./sales-calendar";
import { allRows, lakh, useSalesSheet, type Row } from "./sales-data";

/**
 * Master data (8 Dec 2026): every sales manager's leads in one place, in the same look as a sales manager's page: the
 * sheet, the board or (for one sales manager) the calendar; the filters in the table's own header (▾ on each column: region,
 * sales manager, month, Pipeline disposition, stage, week, lead source), the stage changed in the row or by dragging a
 * card, the search over every column. A lead opens its Zoho journey, payments and closure form.
 */
export function MasterData() {
  const q = useSalesSheet();
  const search = useSalesSearch((s) => s.q);
  const query = useMemo(() => parseQuery(search), [search]);
  const colf = useColumnFilters("master-data"); // the filters in the table's header (column-filter.tsx)
  const [view, setView] = useView("master-data");
  const [open, setOpen] = useState<Row | null>(null);
  const edit = useLeadChange(q.reload, q.data);

  const rows = useMemo(() => allRows(q.data).sort((a, b) => (b.Date_Given ?? "").localeCompare(a.Date_Given ?? "")), [q.data]);
  if (q.isError) return <ErrorState message={apiError(q.error)} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList rows={10} label="Opening master data" />;
  const d = q.data;
  const head = !d.me;
  const searched = applySearch(rows, query);
  const list = applyColumnFilters(searched, colf.filters);
  const oneSm = colf.filters.sm?.length === 1 ? colf.filters.sm[0] : null; // the calendar is one sales manager's
  const total = list.reduce((n, r) => n + (Number(r.Value) || 0), 0);

  return (
    <div className="grid gap-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-display font-semibold leading-tight tracking-tight">Master data</h1>
          <p className="text-callout text-muted-foreground">
            <span className="tabular font-medium text-foreground">{list.length}</span> leads · <span className="tabular">{lakh(total)}</span> · every sales manager&rsquo;s rows from the Master Sheet
          </p>
        </div>
        <div className="flex items-center gap-2">
          {colf.active && (
            <button type="button" onClick={colf.clear} className="rounded-full bg-[#f2c66d] px-3 py-1 text-footnote font-semibold text-[#0f1733]" title="Show every lead again">
              Filtered · Clear
            </button>
          )}
          <ViewSwitch view={view} onChange={setView} />
        </div>
      </header>
      {head && <SheetAhead rows={rows} onShow={(sm) => { colf.replace(aheadFilters(rows, sm)); setView("sheet"); }} />}
      {view === "sheet" && <LeadsTable viewKey="master-data" sheet={d} rows={list} head={head} showSm saving={edit.saving} onOpen={setOpen} onChange={edit.change} filterRows={searched} filters={colf.filters} onFilter={colf.set} />}
      {view === "board" && <LeadsBoard sheet={d} rows={list} saving={edit.saving} onOpen={setOpen} onChange={edit.change} />}
      {view === "calendar" &&
        (oneSm ? (
          <SalesCalendar sm={oneSm} leads={rows.filter((r) => r.sm === oneSm)} onOpenLead={setOpen} />
        ) : (
          <EmptyState title="Choose a sales manager" description="Each calendar is one sales manager's: in the Sheet view, tick one under the Sales manager column's ▾." />
        ))}
      <BottomSearch count={list.length} total={rows.length} />
      <LeadSheet lead={open} onClose={() => setOpen(null)} onSaved={() => q.reload()} />
      {edit.dialog}
    </div>
  );
}
