"use client";
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, Columns3 } from "lucide-react";
import { EmptyState } from "@/components/ui/states";
import { apiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { useStageMove } from "./stage-dialog";
import { monthLabel, rupees, shortWeek, stageOf, weekMonth, type Row, type SalesSheet } from "./sales-data";
import { dispositionColour, stageColour, tone, zohoChip } from "./tones";
import { clearDisposition, DispositionDialog, dispositionLabel, type DispositionAsk } from "./disposition-dialog";
import { ColumnsPanel, isZoho, useColumns, useZohoCatalog, useZohoValues, zohoApi, ZohoCell, type BuiltIn } from "./lead-columns";

/*
 * The sales sheet's pieces in the prototype's look (8 Dec 2026), shared by a sales manager's page and Master data:
 * stage pills, filter pills and the leads table, one row per lead tinted by its stage, the stage (and for the Sales
 * Head the Pipeline disposition) changed right in the row. Stage names, their order and colours come from the server's
 * config (backend/sales_sheet.json), never from here.
 */

export type Column = "Zoho_Disposition" | "Pipeline_Disposition";


/**
 * Changing a lead from its row: saved at once through the sheet's own rule (/api/sales/sheet/lead); Closed goes through
 * the order closure form instead. Returns the handler for LeadsTable and the closure dialog to render once.
 */
export function useLeadChange(reload: () => Promise<unknown> | void, sheet: SalesSheet | undefined) {
  const [saving, setSaving] = useState<string | null>(null);
  const [asking, setAsking] = useState<DispositionAsk | null>(null);
  const stage = useStageMove(reload);
  async function change(r: Row, column: Column, value: string) {
    if (saving) return; // one change at a time: a second pick waits for the first to land
    if (column === "Pipeline_Disposition" && value) return setAsking({ row: r, disposition: value }); // asks the value and week first
    setSaving(r.dealId);
    try {
      if (column === "Zoho_Disposition") {
        await stage.move({ dealId: r.dealId, name: r.Client_Name ?? "Lead", value }); // asks what Zoho asks on that move (Closed: the closure form)
        return;
      }
      await clearDisposition(r.dealId);
      await reload();
      toast.success(`${r.Client_Name ?? "Lead"}: Pipeline disposition cleared`);
    } catch (e) {
      toast.error(apiError(e));
    } finally {
      setSaving(null);
    }
  }
  const dialog = (
    <>
      {stage.dialog}
      {sheet && (
        <DispositionDialog
          sheet={sheet}
          ask={asking}
          onClose={() => setAsking(null)}
          onSaved={async () => {
            const a = asking;
            setAsking(null);
            await reload();
            if (a) toast.success(`${a.row.Client_Name ?? "Lead"}: ${a.disposition}`);
          }}
        />
      )}
    </>
  );
  return { change, dialog, saving };
}

/** All, then each Pipeline disposition (with the Zoho stages it stands for) and the leads not marked yet. */
export function DispositionPills({ sheet, rows, value, onChange }: { sheet: SalesSheet; rows: Row[]; value: string; onChange: (d: string) => void }) {
  const tones = sheet.config.dispositionTones;
  return (
    <div role="tablist" aria-label="Pipeline disposition" className="flex flex-wrap gap-1.5 rounded-2xl bg-surface/70 p-1.5 shadow-1">
      <Pill on={!value} onClick={() => onChange("")} label="All dispositions" n={rows.length} />
      {sheet.config.dispositions.map((d) => (
        <Pill key={d} on={value === d} onClick={() => onChange(value === d ? "" : d)} label={dispositionLabel(sheet, d)} n={rows.filter((r) => r.Pipeline_Disposition === d).length} dot={tone(tones[d]).dot} dotStyle={dispositionColour(sheet.config, d)} />
      ))}
      <Pill on={value === "—"} onClick={() => onChange(value === "—" ? "" : "—")} label="Not marked" n={rows.filter((r) => !r.Pipeline_Disposition).length} />
    </div>
  );
}

/** All, then each stage with how many leads are in it now. */
export function StagePills({ sheet, rows, stage, onStage }: { sheet: SalesSheet; rows: Row[]; stage: string | null; onStage: (s: string | null) => void }) {
  return (
    <div role="tablist" aria-label="Stage" className="flex flex-wrap gap-1.5 rounded-2xl bg-surface/70 p-1.5 shadow-1">
      <Pill on={!stage} onClick={() => onStage(null)} label="All" n={rows.length} />
      {sheet.stageChoices.map((s) => (
        <Pill key={s} on={stage === s} onClick={() => onStage(stage === s ? null : s)} label={s} n={rows.filter((r) => stageOf(r) === s).length} dot={tone(sheet.config.stageTones[s]).dot} dotStyle={stageColour(sheet.config, s)} />
      ))}
    </div>
  );
}

/** "Label: value ▾" as one pill (the prototype's filter line). */
export function FilterPill({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <label className="relative inline-flex h-9 items-center gap-1 rounded-full border border-border bg-surface pl-3.5 pr-8 text-footnote shadow-1">
      <span className="text-muted-foreground">{label}:</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={cn(FLAT, "max-w-[11rem] truncate font-semibold")} aria-label={label}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 size-3.5 text-muted-foreground" />
    </label>
  );
}

/** The leads table. `showSm` adds the sales manager (Master data). Pipeline disposition is shown and changed by the Sales
 *  Head and by the lead's own sales manager (owner, 9 Dec 2026); `head` keeps their column arrangements apart.
 *  Its columns are the person's own (lead-columns.tsx): the table's own and any of Zoho's sales fields, in their order. */
export function LeadsTable({
  sheet, rows, head, showSm = false, saving = null, onOpen, onChange, viewKey = "leads", columnsSlot,
}: {
  sheet: SalesSheet; rows: Row[]; head: boolean; showSm?: boolean;
  /** The lead whose change is being saved: its dropdowns wait. */
  saving?: string | null;
  onOpen: (r: Row) => void; onChange: (r: Row, column: Column, value: string) => void;
  /** Which page's arrangement of columns to keep ("sm-page", "master-data"). */
  viewKey?: string;
  /** Where the Columns button goes (the filter line, beside Region); above the table when not given. */
  columnsSlot?: HTMLElement | null;
}) {
  const [shown, setShown] = useState(150);
  const [arranging, setArranging] = useState(false);
  const builtIns = useMemo<BuiltIn[]>(
    () => [
      { id: "sno", label: "S.No" }, { id: "client", label: "Client Name" }, ...(showSm ? [{ id: "sm", label: "Sales manager" }] : []),
      { id: "qualified", label: "Month of Qualification" }, { id: "pipeline", label: "Pipeline Disposition" },
      { id: "stage", label: "Stage" }, { id: "value", label: "Value (₹)" }, { id: "week", label: "Week of Closure" }, { id: "source", label: "Lead Source" },
    ],
    [showSm],
  );
  const cols = useColumns(viewKey + (head ? "" : ":sm"), builtIns);
  const catalog = useZohoCatalog();
  const zohoValues = useZohoValues(cols.shown);
  const field = (id: string) => catalog.data?.find((f) => f.api === zohoApi(id));
  const columnsButton = (
    <button type="button" onClick={() => setArranging(true)} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-footnote shadow-1 hover:border-brand">
      <Columns3 aria-hidden className="size-3.5 text-muted-foreground" />
      <span className="text-muted-foreground">Columns:</span>
      <span className="font-semibold">{cols.custom ? "Yours" : "Standard"}</span>
    </button>
  );
  const placed = columnsSlot ? createPortal(columnsButton, columnsSlot) : <div className="flex items-center justify-end">{columnsButton}</div>;
  const panel = <ColumnsPanel open={arranging} onClose={() => setArranging(false)} builtIns={builtIns} cols={cols} />;
  if (!rows.length)
    return (
      <>
        {columnsSlot && placed}
        <EmptyState title="No lead here" description="Nothing matches. Clear a filter or the search." />
        {panel}
      </>
    );
  const { stageTones, dispositionTones, dispositions, fyStartMonth, sources, zohoColours } = sheet.config;
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const title = (id: string) => (isZoho(id) ? field(id)?.label ?? zohoApi(id) : builtIns.find((b) => b.id === id)?.label ?? id);
  const right = (id: string) => id === "value" || (isZoho(id) && ["currency", "formula", "double", "integer", "rollup_summary"].includes(field(id)?.type ?? ""));

  const cell = (id: string, r: Row, i: number) => {
    const now = stageOf(r), st = tone(stageTones[now]), who = r.Client_Name ?? "the lead";
    switch (id) {
      case "sno":
        return <td key={id} className="tabular px-3 py-2.5 text-muted-foreground">{i + 1}</td>;
      case "client":
        return (
          <td key={id} className="max-w-[240px] px-3 py-2.5">
            <button type="button" onClick={(e) => { stop(e); onOpen(r); }} className="block max-w-full truncate text-left font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
              {r.Client_Name ?? "—"}
            </button>
            <span className="flex items-center gap-1.5 truncate text-footnote text-muted-foreground">
              {r.Region && (
                <span className={cn("shrink-0 rounded-full px-1.5 text-[11px] font-medium", tone("slate").pill)} style={zohoChip(zohoColours?.Region?.[r.Region])}>
                  {r.Region}
                </span>
              )}
              <span className="truncate">{[r.Area, r.Mobile].filter(Boolean).join(" · ") || " "}</span>
            </span>
          </td>
        );
      case "sm":
        return <td key={id} className="whitespace-nowrap px-3 py-2.5">{r.sm}</td>;
      case "qualified":
        return (
          <td key={id} className="px-3 py-2.5">
            {r.Date_Given ? <span className={cn("rounded-full px-2.5 py-0.5 text-footnote font-medium", tone("sky").pill)}>{new Date(r.Date_Given).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span> : "—"}
          </td>
        );
      case "pipeline":
        return (
          <td key={id} className="px-3 py-2.5" onClick={stop}>
            <InlineSelect disabled={saving === r.dealId || !(sheet.canEdit || sheet.me)} label={`Pipeline disposition of ${who}`} value={r.Pipeline_Disposition ?? ""} options={["", ...dispositions]} labels={(d) => dispositionLabel(sheet, d)} tone={tone(dispositionTones[r.Pipeline_Disposition ?? ""]).pill} style={dispositionColour(sheet.config, r.Pipeline_Disposition)} onChange={(v) => onChange(r, "Pipeline_Disposition", v)} />
          </td>
        );
      case "stage":
        return (
          <td key={id} className="px-3 py-2.5" onClick={stop}>
            {now === "Closed" ? (
              <span className={cn("inline-flex rounded-full px-2.5 py-1 text-footnote font-semibold", st.pill)} style={stageColour(sheet.config, now)}>Closed</span>
            ) : (
              <InlineSelect disabled={saving === r.dealId} label={`Stage of ${who}`} value={now} options={sheet.stageChoices.includes(now) ? sheet.stageChoices : [now, ...sheet.stageChoices]} tone={st.pill} style={stageColour(sheet.config, now)} onChange={(v) => v && onChange(r, "Zoho_Disposition", v)} />
            )}
          </td>
        );
      case "value":
        return <td key={id} className="tabular px-3 py-2.5 text-right font-semibold">{r.Value ? rupees(Number(r.Value)) : "—"}</td>;
      case "week": {
        const counts = weekMonth(r.Closure_Week, fyStartMonth);
        return (
          <td key={id} className="px-3 py-2.5">
            {r.Closure_Week ? (
              <span className={cn("whitespace-nowrap rounded-full px-2.5 py-0.5 text-footnote font-medium", tone("slate").pill)} title={r.Closure_Week + (counts ? " · counts in " + monthLabel(counts) : "")}>
                {shortWeek(r.Closure_Week)}
              </span>
            ) : (
              "—"
            )}
          </td>
        );
      }
      case "source":
        return (
          <td key={id} className="px-3 py-2.5">
            <span className={cn("rounded-full px-2.5 py-0.5 text-footnote font-medium", tone(r.Lead_Source === sources[0] ? "violet" : "blue").pill)}>{r.Lead_Source ?? "—"}</span>
            {r.Source && (
              <span className={cn("mt-1 block w-fit max-w-[170px] truncate rounded-full px-2 py-0.5 text-[11px] font-medium", tone("slate").pill)} style={zohoChip(zohoColours?.Lead_Source?.[r.Source])}>
                {r.Source}
              </span>
            )}
          </td>
        );
      default: {
        const f = field(id), v = zohoValues.data?.[r.dealId]?.[zohoApi(id)];
        return (
          <td key={id} className={cn("px-3 py-2.5", right(id) && "text-right")}>
            {zohoValues.isLoading ? <span className="text-muted-foreground">…</span> : <ZohoCell field={f} value={v} colours={zohoColours?.[zohoApi(id)]} />}
          </td>
        );
      }
    }
  };

  return (
    <div className="grid gap-2">
      {placed}
      <div className="overflow-x-auto rounded-2xl border border-border bg-surface shadow-1">
        <table className="w-full min-w-[1000px] text-callout">
          <thead className="text-footnote text-muted-foreground">
            <tr className="border-b border-border">
              {cols.shown.map((id) => (
                <th key={id} scope="col" className={cn("whitespace-nowrap px-3 py-2.5 font-medium", right(id) ? "text-right" : "text-left")}>
                  {title(id)}
                  {isZoho(id) && <span className="ml-1 align-super text-[9px] font-semibold text-sky-700">Z</span>}
                </th>
              ))}
              <th aria-hidden className="w-6" />
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, shown).map((r, i) => (
              <tr key={r.dealId} onClick={() => onOpen(r)} className={cn("cursor-pointer border-b border-border/50 last:border-0 hover:brightness-[.98]", tone(stageTones[stageOf(r)]).row)}>
                {cols.shown.map((id) => cell(id, r, i))}
                <td className="px-2 py-2.5 text-muted-foreground">
                  <ChevronRight aria-hidden className="size-4" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length > shown && (
          <div className="border-t border-border p-3 text-center">
            <button type="button" className="text-callout font-medium text-primary" onClick={() => setShown(shown + 150)}>
              Show {Math.min(150, rows.length - shown)} more of {rows.length - shown}
            </button>
          </div>
        )}
      </div>
      {panel}
    </div>
  );
}

/** A dropdown without the form styling every other select gets, so it sits inside a pill. */
export const FLAT = "appearance-none border-0 bg-transparent bg-none p-0 shadow-none outline-none ring-0 focus:ring-0";

/** A pill that is a dropdown: the row's value in its colour; picking another saves it at once. */
function InlineSelect({ label, value, options, labels, tone: cls, style, disabled, onChange }: { label: string; value: string; options: string[]; labels?: (o: string) => string; tone: string; style?: React.CSSProperties; disabled?: boolean; onChange: (v: string) => void }) {
  return (
    <label className={cn("relative inline-flex h-8 items-center rounded-full pl-3 pr-7 text-footnote font-medium", cls, style && "font-semibold", disabled && "opacity-60")} style={style}>
      <span className="sr-only">{label}</span>
      <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} className={cn(FLAT, "max-w-[150px] cursor-pointer truncate disabled:cursor-wait")}>
        {options.map((o) => (
          <option key={o || "none"} value={o}>
            {o ? (labels && o !== value ? labels(o) : o) : "—"}
          </option>
        ))}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-2 size-3.5 opacity-70" />
    </label>
  );
}

function Pill({ on, onClick, label, n, dot, dotStyle }: { on: boolean; onClick: () => void; label: string; n: number; dot?: string; dotStyle?: React.CSSProperties }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={on}
      onClick={onClick}
      className={cn("inline-flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-footnote transition-colors", on ? "border-brand bg-surface font-semibold text-brand-ink shadow-1" : "border-transparent text-muted-foreground hover:text-foreground")}
    >
      {dot && <span aria-hidden className={cn("size-2 rounded-full", dot)} style={dotStyle && { backgroundColor: dotStyle.backgroundColor }} />}
      {label}
      <span className="tabular text-muted-foreground">{n}</span>
    </button>
  );
}
