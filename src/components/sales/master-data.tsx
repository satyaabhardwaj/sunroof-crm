"use client";
import { useMemo, useState } from "react";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { SkeletonList } from "@/components/ui/skeleton";
import { apiError } from "@/lib/api-client";
import { parseQuery } from "@/lib/query-match";
import { useSalesSearch } from "@/hooks/use-sales-search";
import { BottomSearch } from "./bottom-search";
import { LeadsBoard } from "./lead-board";
import { applyFilters, FilterBar, NO_FILTERS, useView, ViewSwitch, type Filters } from "./lead-filters";
import { DispositionPills, LeadsTable, StagePills, useLeadChange } from "./lead-table";
import { LeadSheet } from "./lead-sheet";
import { SalesCalendar } from "./sales-calendar";
import { allRows, lakh, stageOf, useSalesSheet, type Row } from "./sales-data";

/**
 * Master data (8 Dec 2026): every sales manager's leads in one place, in the same look as a sales manager's page: the
 * sheet, the board or (for one sales manager) the calendar; stage pills, the filter line (dates, sales manager, PSM/SM,
 * Zoho's lead source, region, Pipeline disposition), the stage changed in the row or by dragging a card, the bottom
 * search over every column. A lead opens its Zoho journey, payments and closure form.
 */
export function MasterData() {
  const q = useSalesSheet();
  const search = useSalesSearch((s) => s.q);
  const query = useMemo(() => parseQuery(search), [search]);
  const [stage, setStage] = useState<string | null>(null);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [columnsSlot, setColumnsSlot] = useState<HTMLElement | null>(null);
  const [view, setView] = useView("master-data");
  const [open, setOpen] = useState<Row | null>(null);
  const edit = useLeadChange(q.reload, q.data);

  const rows = useMemo(() => allRows(q.data).sort((a, b) => (b.Date_Given ?? "").localeCompare(a.Date_Given ?? "")), [q.data]);
  if (q.isError) return <ErrorState message={apiError(q.error)} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList rows={10} label="Opening master data" />;
  const d = q.data;
  const head = !d.me;
  const filtered = applyFilters(rows, filters, query);
  const list = stage ? filtered.filter((r) => stageOf(r) === stage) : filtered;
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
        <ViewSwitch view={view} onChange={setView} />
      </header>
      {view === "sheet" && <StagePills sheet={d} rows={filtered} stage={stage} onStage={setStage} />}
      {view !== "calendar" && <DispositionPills sheet={d} rows={applyFilters(rows, { ...filters, disp: "" }, query).filter((r) => !stage || stageOf(r) === stage)} value={filters.disp} onChange={(disp) => setFilters({ ...filters, disp })} />}
      <FilterBar sheet={d} rows={rows} f={filters} set={setFilters} showSm>{view === "sheet" && <span ref={setColumnsSlot} className="contents" />}</FilterBar>
      {view === "sheet" && <LeadsTable viewKey="master-data" columnsSlot={columnsSlot} sheet={d} rows={list} head={head} showSm saving={edit.saving} onOpen={setOpen} onChange={edit.change} />}
      {view === "board" && <LeadsBoard sheet={d} rows={filtered} saving={edit.saving} onOpen={setOpen} onChange={edit.change} />}
      {view === "calendar" &&
        (filters.sm ? (
          <SalesCalendar sm={filters.sm} leads={rows.filter((r) => r.sm === filters.sm)} onOpenLead={setOpen} />
        ) : (
          <EmptyState title="Choose a sales manager" description="Each calendar is one sales manager's: pick one under Sales manager above." />
        ))}
      <BottomSearch count={filtered.length} total={rows.length} />
      <LeadSheet lead={open} onClose={() => setOpen(null)} onSaved={() => q.reload()} />
      {edit.dialog}
    </div>
  );
}
