"use client";
import { useState } from "react";
import { toast } from "sonner";
import { ChevronDown, ChevronRight } from "lucide-react";
import { EmptyState } from "@/components/ui/states";
import { apiError, createApiClient } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { ClosureDialog } from "./closure-dialog";
import { useStageMove } from "./stage-dialog";
import { monthLabel, rupees, shortWeek, stageOf, weekMonth, type Row, type SalesSheet } from "./sales-data";
import { tone, zohoChip } from "./tones";

/*
 * The sales sheet's pieces in the prototype's look (8 Dec 2026), shared by a sales manager's page and Master data:
 * stage pills, filter pills and the leads table, one row per lead tinted by its stage, the stage (and for the Sales
 * Head the Pipeline disposition) changed right in the row. Stage names, their order and colours come from the server's
 * config (backend/sales_sheet.json), never from here.
 */

export type Column = "Zoho_Disposition" | "Pipeline_Disposition";

const api = createApiClient();

/**
 * Changing a lead from its row: saved at once through the sheet's own rule (/api/sales/sheet/lead); Closed goes through
 * the order closure form instead. Returns the handler for LeadsTable and the closure dialog to render once.
 */
export function useLeadChange(reload: () => Promise<unknown> | void) {
  const [closing, setClosing] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const stage = useStageMove(reload);
  async function change(r: Row, column: Column, value: string) {
    if (column === "Zoho_Disposition" && value === "Closed") return setClosing(r.dealId); // the order closure form
    if (saving) return; // one change at a time: a second pick waits for the first to land
    setSaving(r.dealId);
    try {
      if (column === "Zoho_Disposition") {
        await stage.move({ dealId: r.dealId, name: r.Client_Name ?? "Lead", value }); // asks what Zoho asks on that move
        return;
      }
      await api.post("/api/sales/sheet/lead", { dealId: r.dealId, column, value: value || null });
      await reload();
      toast.success(`${r.Client_Name ?? "Lead"}: ${value || "cleared"}`);
    } catch (e) {
      toast.error(apiError(e));
    } finally {
      setSaving(null);
    }
  }
  const dialog = (
    <>
      <ClosureDialog dealId={closing} onClose={() => setClosing(null)} onSaved={() => void reload()} />
      {stage.dialog}
    </>
  );
  return { change, dialog, saving };
}

/** All, then each stage with how many leads are in it now. */
export function StagePills({ sheet, rows, stage, onStage }: { sheet: SalesSheet; rows: Row[]; stage: string | null; onStage: (s: string | null) => void }) {
  return (
    <div role="tablist" aria-label="Stage" className="flex flex-wrap gap-1.5 rounded-2xl bg-surface/70 p-1.5 shadow-1">
      <Pill on={!stage} onClick={() => onStage(null)} label="All" n={rows.length} />
      {sheet.stageChoices.map((s) => (
        <Pill key={s} on={stage === s} onClick={() => onStage(stage === s ? null : s)} label={s} n={rows.filter((r) => stageOf(r) === s).length} dot={tone(sheet.config.stageTones[s]).dot} />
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

/** The leads table. `showSm` adds the sales manager (Master data); `head` shows and edits Pipeline disposition. */
export function LeadsTable({
  sheet, rows, head, showSm = false, saving = null, onOpen, onChange,
}: {
  sheet: SalesSheet; rows: Row[]; head: boolean; showSm?: boolean;
  /** The lead whose change is being saved: its dropdowns wait. */
  saving?: string | null;
  onOpen: (r: Row) => void; onChange: (r: Row, column: Column, value: string) => void;
}) {
  const [shown, setShown] = useState(150);
  if (!rows.length) return <EmptyState title="No lead here" description="Nothing matches. Clear a filter or the search." />;
  const { stageTones, dispositionTones, dispositions, fyStartMonth, sources, zohoColours } = sheet.config;
  const cols = ["S.No", "Client Name", ...(showSm ? ["Sales manager"] : []), "Month of Qualification", ...(head ? ["Pipeline Disposition"] : []), "Stage", "Value (₹)", "Week of Closure", "Lead Source", ""];
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <div className="overflow-x-auto rounded-2xl border border-border bg-surface shadow-1">
      <table className="w-full min-w-[1000px] text-callout">
        <thead className="text-footnote text-muted-foreground">
          <tr className="border-b border-border">
            {cols.map((c, i) => (
              <th key={i} scope="col" className={cn("whitespace-nowrap px-3 py-2.5 font-medium", c === "Value (₹)" ? "text-right" : "text-left")}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, shown).map((r, i) => {
            const now = stageOf(r);
            const st = tone(stageTones[now]);
            const counts = weekMonth(r.Closure_Week, fyStartMonth);
            const who = r.Client_Name ?? "the lead";
            return (
              <tr key={r.dealId} onClick={() => onOpen(r)} className={cn("cursor-pointer border-b border-border/50 last:border-0 hover:brightness-[.98]", st.row)}>
                <td className="tabular px-3 py-2.5 text-muted-foreground">{i + 1}</td>
                <td className="max-w-[240px] px-3 py-2.5">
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
                {showSm && <td className="whitespace-nowrap px-3 py-2.5">{r.sm}</td>}
                <td className="px-3 py-2.5">
                  {r.Date_Given ? <span className={cn("rounded-full px-2.5 py-0.5 text-footnote font-medium", tone("sky").pill)}>{new Date(r.Date_Given).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span> : "—"}
                </td>
                {head && (
                  <td className="px-3 py-2.5" onClick={stop}>
                    <InlineSelect disabled={saving === r.dealId} label={`Pipeline disposition of ${who}`} value={r.Pipeline_Disposition ?? ""} options={["", ...dispositions]} tone={tone(dispositionTones[r.Pipeline_Disposition ?? ""]).pill} onChange={(v) => onChange(r, "Pipeline_Disposition", v)} />
                  </td>
                )}
                <td className="px-3 py-2.5" onClick={stop}>
                  {now === "Closed" ? (
                    <span className={cn("inline-flex rounded-full px-2.5 py-1 text-footnote font-medium", st.pill)}>Closed</span>
                  ) : (
                    <InlineSelect
                      disabled={saving === r.dealId}
                      label={`Stage of ${who}`}
                      value={now}
                      options={sheet.stageChoices.includes(now) ? sheet.stageChoices : [now, ...sheet.stageChoices]}
                      tone={st.pill}
                      onChange={(v) => v && onChange(r, "Zoho_Disposition", v)}
                    />
                  )}
                </td>
                <td className="tabular px-3 py-2.5 text-right font-semibold">{r.Value ? rupees(Number(r.Value)) : "—"}</td>
                <td className="px-3 py-2.5">
                  {r.Closure_Week ? (
                    <span className={cn("whitespace-nowrap rounded-full px-2.5 py-0.5 text-footnote font-medium", tone("slate").pill)} title={r.Closure_Week + (counts ? " · counts in " + monthLabel(counts) : "")}>
                      {shortWeek(r.Closure_Week)}
                    </span>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="px-3 py-2.5">
                  <span className={cn("rounded-full px-2.5 py-0.5 text-footnote font-medium", tone(r.Lead_Source === sources[0] ? "violet" : "blue").pill)}>{r.Lead_Source ?? "—"}</span>
                  {r.Source && (
                    <span className={cn("mt-1 block w-fit max-w-[170px] truncate rounded-full px-2 py-0.5 text-[11px] font-medium", tone("slate").pill)} style={zohoChip(zohoColours?.Lead_Source?.[r.Source])}>
                      {r.Source}
                    </span>
                  )}
                </td>
                <td className="px-2 py-2.5 text-muted-foreground">
                  <ChevronRight aria-hidden className="size-4" />
                </td>
              </tr>
            );
          })}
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
  );
}

/** A dropdown without the form styling every other select gets, so it sits inside a pill. */
export const FLAT = "appearance-none border-0 bg-transparent bg-none p-0 shadow-none outline-none ring-0 focus:ring-0";

/** A pill that is a dropdown: the row's value in its colour; picking another saves it at once. */
function InlineSelect({ label, value, options, tone: cls, disabled, onChange }: { label: string; value: string; options: string[]; tone: string; disabled?: boolean; onChange: (v: string) => void }) {
  return (
    <label className={cn("relative inline-flex h-8 items-center rounded-full pl-3 pr-7 text-footnote font-medium", cls, disabled && "opacity-60")}>
      <span className="sr-only">{label}</span>
      <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} className={cn(FLAT, "max-w-[150px] cursor-pointer truncate disabled:cursor-wait")}>
        {options.map((o) => (
          <option key={o || "none"} value={o}>
            {o || "—"}
          </option>
        ))}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-2 size-3.5 opacity-70" />
    </label>
  );
}

function Pill({ on, onClick, label, n, dot }: { on: boolean; onClick: () => void; label: string; n: number; dot?: string }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={on}
      onClick={onClick}
      className={cn("inline-flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-footnote transition-colors", on ? "border-brand bg-surface font-semibold text-brand-ink shadow-1" : "border-transparent text-muted-foreground hover:text-foreground")}
    >
      {dot && <span aria-hidden className={cn("size-2 rounded-full", dot)} />}
      {label}
      <span className="tabular text-muted-foreground">{n}</span>
    </button>
  );
}
