"use client";
import { useEffect, useState } from "react";
import { CalendarDays, Columns3, Table2 } from "lucide-react";
import { matches, textOf, type Query } from "@/lib/query-match";
import { cn } from "@/lib/utils";
import { FilterPill } from "./lead-table";
import { thisMonth, type Row, type SalesSheet } from "./sales-data";

/*
 * The leads' filter line and view switch (8 Dec 2026, owner: "filter by lead source, custom dates, Kanban and the sheet,
 * an option to change the view"), shared by a sales manager's page and Master data. Every list comes from the leads
 * themselves (Zoho's sources and regions as they are), nothing typed here.
 */

export type Filters = { date: "any" | "month" | "last" | "custom"; from: string; to: string; psm: string; source: string; region: string; disp: string; sm: string };
export const NO_FILTERS: Filters = { date: "any", from: "", to: "", psm: "", source: "", region: "", disp: "", sm: "" };

const prevMonth = () => {
  const d = new Date(thisMonth() + "-15T12:00:00");
  d.setMonth(d.getMonth() - 1);
  return d.toLocaleDateString("en-CA").slice(0, 7);
};

/** The leads that pass the filters and the search (the stage is applied by the view, which shows the stage counts). */
export function applyFilters(rows: Row[], f: Filters, query: Query): Row[] {
  const month = f.date === "month" ? thisMonth() : f.date === "last" ? prevMonth() : null;
  return rows.filter((r) => {
    const given = r.Date_Given ?? "";
    if (month && given.slice(0, 7) !== month) return false;
    if (f.date === "custom" && ((f.from && given < f.from) || (f.to && given > f.to))) return false;
    return (
      (!f.psm || r.Lead_Source === f.psm) && (!f.source || (r.Source ?? "") === f.source) && (!f.region || (r.Region ?? "") === f.region) &&
      (!f.disp || (r.Pipeline_Disposition ?? "—") === f.disp) && (!f.sm || r.sm === f.sm) && matches(textOf(r), query)
    );
  });
}

/** Values with how many leads have each, most used first. */
function counted(rows: Row[], key: (r: Row) => string | null | undefined): [string, number][] {
  const m = new Map<string, number>();
  for (const r of rows) {
    const k = key(r);
    if (k) m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m].sort((a, b) => b[1] - a[1]);
}

export function FilterBar({ sheet, rows, f, set, head, showSm, children }: { sheet: SalesSheet; rows: Row[]; f: Filters; set: (f: Filters) => void; head: boolean; showSm?: boolean; children?: React.ReactNode }) {
  const put = (patch: Partial<Filters>) => set({ ...f, ...patch });
  const pill = (label: string, key: keyof Filters, list: [string, number][], all = rows.length) => (
    <FilterPill label={label} value={f[key]} onChange={(v) => put({ [key]: v })} options={[["", `All · ${all}`], ...list.map(([v, n]): [string, string] => [v, `${v} · ${n}`])]} />
  );
  const active = JSON.stringify(f) !== JSON.stringify(NO_FILTERS);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <FilterPill label="Date" value={f.date} onChange={(v) => put({ date: v as Filters["date"] })} options={[["any", "Any"], ["month", "This month"], ["last", "Last month"], ["custom", "Custom…"]]} />
      {f.date === "custom" && (
        <span className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-footnote shadow-1">
          <input type="date" aria-label="From" value={f.from} max={f.to || undefined} onChange={(e) => put({ from: e.target.value })} className="h-7 border-0 bg-transparent p-0 text-footnote focus:ring-0" />
          <span className="text-muted-foreground">to</span>
          <input type="date" aria-label="To" value={f.to} min={f.from || undefined} onChange={(e) => put({ to: e.target.value })} className="h-7 border-0 bg-transparent p-0 text-footnote focus:ring-0" />
        </span>
      )}
      {showSm && pill("Sales manager", "sm", Object.keys(sheet.rows).map((n): [string, number] => [n, sheet.rows[n].length]))}
      {pill("PSM / SM", "psm", sheet.config.sources.map((s): [string, number] => [s, rows.filter((r) => r.Lead_Source === s).length]))}
      {pill("Lead source", "source", counted(rows, (r) => r.Source))}
      {pill("Region", "region", counted(rows, (r) => r.Region))}
      {head && pill("Disposition", "disp", [...sheet.config.dispositions, "—"].map((x): [string, number] => [x, rows.filter((r) => (r.Pipeline_Disposition ?? "—") === x).length]))}
      {children}
      {active && (
        <button type="button" className="h-9 rounded-full px-3 text-footnote font-medium text-brand-ink hover:underline" onClick={() => set(NO_FILTERS)}>
          Clear all ×
        </button>
      )}
    </div>
  );
}

export type View = "sheet" | "board" | "calendar";
const VIEWS: { id: View; label: string; Icon: typeof Table2 }[] = [
  { id: "sheet", label: "Sheet", Icon: Table2 },
  { id: "board", label: "Board", Icon: Columns3 },
  { id: "calendar", label: "Calendar", Icon: CalendarDays },
];

/** The chosen view, remembered per page on this computer. */
export function useView(key: string, allowed: View[] = ["sheet", "board", "calendar"]): [View, (v: View) => void] {
  const [view, setView] = useState<View>("sheet");
  useEffect(() => {
    try {
      const v = localStorage.getItem("sales-view:" + key) as View | null;
      if (v && allowed.includes(v)) setView(v);
    } catch {
      /* private mode: the sheet view */
    }
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const choose = (v: View) => {
    setView(v);
    try {
      localStorage.setItem("sales-view:" + key, v);
    } catch {
      /* not remembered */
    }
  };
  return [allowed.includes(view) ? view : "sheet", choose];
}

/** An Apple-style segmented control: equal segments and one thumb that slides to the chosen view. */
export function ViewSwitch({ view, onChange, allowed = ["sheet", "board", "calendar"] }: { view: View; onChange: (v: View) => void; allowed?: View[] }) {
  const views = VIEWS.filter((v) => allowed.includes(v.id));
  const at = Math.max(0, views.findIndex((v) => v.id === view));
  return (
    <div role="tablist" aria-label="View" className="relative grid rounded-full border border-border bg-surface-2/70 p-1 shadow-1" style={{ gridTemplateColumns: `repeat(${views.length}, minmax(0, 1fr))` }}>
      <span
        aria-hidden
        className="absolute inset-y-1 left-1 rounded-full bg-brand shadow-1 transition-transform duration-300 ease-[var(--ease-sheet)] motion-reduce:transition-none"
        style={{ width: `calc((100% - 0.5rem) / ${views.length})`, transform: `translateX(${at * 100}%)` }}
      />
      {views.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={view === id}
          onClick={() => onChange(id)}
          className={cn("relative z-10 inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-3.5 text-footnote font-medium", view === id ? "text-brand-foreground" : "text-muted-foreground hover:text-foreground")}
        >
          <Icon aria-hidden className="size-4" />
          {label}
        </button>
      ))}
    </div>
  );
}
