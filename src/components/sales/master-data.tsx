"use client";
import { useMemo, useState } from "react";
import { SkeletonList } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";
import { apiError } from "@/lib/api-client";
import { matches, parseQuery, textOf } from "@/lib/query-match";
import { useSalesSearch } from "@/hooks/use-sales-search";
import { BottomSearch } from "./bottom-search";
import { FilterPill, LeadsTable, StagePills, useLeadChange } from "./lead-table";
import { LeadSheet } from "./lead-sheet";
import { allRows, lakh, useSalesSheet, type Row } from "./sales-data";

/**
 * Master data (8 Dec 2026): every sales manager's leads in one table, in the same look as a sales manager's page
 * (lead-table.tsx): stage pills, a filter line (sales manager, Pipeline disposition, source), the stage changed in the
 * row, the bottom search over every column. A row opens the lead (Zoho journey, payments, closure form).
 */
export function MasterData() {
  const q = useSalesSheet();
  const search = useSalesSearch((s) => s.q);
  const query = useMemo(() => parseQuery(search), [search]);
  const [stage, setStage] = useState<string | null>(null);
  const [sm, setSm] = useState("");
  const [disp, setDisp] = useState("");
  const [source, setSource] = useState("");
  const [open, setOpen] = useState<Row | null>(null);
  const edit = useLeadChange(q.reload);

  const rows = useMemo(() => allRows(q.data).sort((a, b) => (b.Date_Given ?? "").localeCompare(a.Date_Given ?? "")), [q.data]);
  if (q.isError) return <ErrorState message={apiError(q.error)} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList rows={10} label="Opening master data" />;
  const d = q.data;
  const head = !d.me;
  const filtered = rows.filter(
    (r) => matches(textOf(r), query) && (!sm || r.sm === sm) && (!disp || (r.Pipeline_Disposition ?? "—") === disp) && (!source || r.Lead_Source === source),
  );
  const list = stage ? filtered.filter((r) => r.Zoho_Disposition === stage) : filtered;
  const total = list.reduce((n, r) => n + (Number(r.Value) || 0), 0);
  const count = (f: (r: Row) => boolean) => rows.filter(f).length;

  return (
    <div className="grid gap-4">
      <header>
        <h1 className="text-display font-semibold leading-tight tracking-tight">Master data</h1>
        <p className="text-callout text-muted-foreground">
          <span className="tabular font-medium text-foreground">{list.length}</span> leads · <span className="tabular">{lakh(total)}</span> · every sales manager&rsquo;s rows from the Master Sheet
        </p>
      </header>
      <StagePills sheet={d} rows={filtered} stage={stage} onStage={setStage} />
      <div className="flex flex-wrap gap-2">
        <FilterPill label="Sales manager" value={sm} onChange={setSm} options={[["", `All · ${Object.keys(d.rows).length}`], ...Object.keys(d.rows).map((n): [string, string] => [n, `${n} · ${d.rows[n].length}`])]} />
        {head && (
          <FilterPill
            label="Disposition"
            value={disp}
            onChange={setDisp}
            options={[["", `All · ${rows.length}`], ...[...d.config.dispositions, "—"].map((x): [string, string] => [x, `${x === "—" ? "Not set" : x} · ${count((r) => (r.Pipeline_Disposition ?? "—") === x)}`])]}
          />
        )}
        <FilterPill label="Source" value={source} onChange={setSource} options={[["", `All · ${rows.length}`], ...d.config.sources.map((x): [string, string] => [x, `${x} · ${count((r) => r.Lead_Source === x)}`])]} />
        {(sm || disp || source || stage) && (
          <button
            type="button"
            className="h-9 rounded-full px-3 text-footnote font-medium text-primary hover:underline"
            onClick={() => {
              setSm("");
              setDisp("");
              setSource("");
              setStage(null);
            }}
          >
            Clear all ×
          </button>
        )}
      </div>
      <LeadsTable sheet={d} rows={list} head={head} showSm saving={edit.saving} onOpen={setOpen} onChange={edit.change} />
      <BottomSearch count={filtered.length} total={rows.length} />
      <LeadSheet lead={open} onClose={() => setOpen(null)} onSaved={() => q.reload()} />
      {edit.dialog}
    </div>
  );
}
