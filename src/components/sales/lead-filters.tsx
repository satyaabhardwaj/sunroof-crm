"use client";
import { useEffect, useState } from "react";
import { CalendarDays, Columns3, Table2 } from "lucide-react";
import { matches, textOf, type Query } from "@/lib/query-match";
import { cn } from "@/lib/utils";
import type { Row } from "./sales-data";

/*
 * The view switch of the leads (sheet, board, calendar), remembered per page (8 Dec 2026). The filters live in the
 * table's own header since 9 Dec 2026 (column-filter.tsx); the search filters every view (applySearch).
 */

/** The leads the search lets through (words AND together, quotes keep a phrase, -word excludes). */
export const applySearch = (rows: Row[], query: Query): Row[] => rows.filter((r) => matches(textOf(r), query));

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
