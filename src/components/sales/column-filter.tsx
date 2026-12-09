"use client";
import { useCallback, useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { filterOptions, passes, type ColumnFilters, type FilterLead } from "./sheet-filter";

/*
 * The leads table's filters live in its own header, as in Google Sheets (owner, 9 Dec 2026: "all the filters here only,
 * in the header: push and drop down, so I don't have to go anywhere; remove the filters from everywhere else"). Each
 * column's ▾ lists its values with how many leads have each; tick what shows. One page keeps its filters in this browser.
 */
export type Section = { key: string; label: string };

export function useColumnFilters(page: string) {
  const storage = "sales-col-filters:" + page;
  const [filters, setAll] = useState<ColumnFilters>({});
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storage) || "null");
      if (saved && typeof saved === "object") setAll(saved);
    } catch {
      /* nothing kept */
    }
  }, [storage]);
  const save = useCallback(
    (next: ColumnFilters) => {
      setAll(next);
      try {
        localStorage.setItem(storage, JSON.stringify(next));
      } catch {
        /* kept for this visit only */
      }
    },
    [storage],
  );
  const set = (key: string, allowed: string[] | null) => {
    const next = { ...filters };
    if (allowed) next[key] = allowed;
    else delete next[key];
    save(next);
  };
  return { filters, set, replace: save, clear: () => save({}), active: Object.keys(filters).length > 0 };
}

export const applyColumnFilters = <T extends FilterLead>(rows: T[], filters: ColumnFilters) => (Object.keys(filters).length ? rows.filter((r) => passes(r, filters)) : rows);

/** The ▾ in a column header: its values (one list per section, e.g. Lead source: PSM / SM, then Zoho's source). */
export function HeaderFilter({ title, sections, rows, filters, onChange }: {
  title: string; sections: Section[]; rows: FilterLead[]; filters: ColumnFilters; onChange: (key: string, allowed: string[] | null) => void;
}) {
  const [open, setOpen] = useState<{ x: number; y: number } | null>(null); // where it drops down (the table scrolls sideways)
  const on = sections.some((s) => filters[s.key]);
  return (
    <span className="relative inline-flex">
      <button
        type="button"
        aria-label={`Filter ${title}`}
        aria-expanded={!!open}
        onClick={(e) => {
          e.stopPropagation();
          const b = e.currentTarget.getBoundingClientRect();
          setOpen(open ? null : { x: Math.max(8, Math.min(b.left, window.innerWidth - 296)), y: b.bottom + 6 });
        }}
        className={cn("ml-1 grid size-6 place-items-center rounded-md transition-colors", on ? "bg-[#f2c66d] text-[#0f1733]" : "text-muted-foreground hover:bg-surface-2 hover:text-foreground")}
      >
        <ChevronDown aria-hidden className="size-3.5" />
      </button>
      {open && (
        <>
          <span aria-hidden className="fixed inset-0 z-40" onClick={() => setOpen(null)} />
          <div role="dialog" aria-label={`Filter ${title}`} style={{ left: open.x, top: open.y }} className="fixed z-50 grid max-h-[70vh] w-72 gap-3 overflow-auto rounded-2xl border border-border bg-surface p-3 text-left font-normal normal-case text-foreground shadow-2" onKeyDown={(e) => e.key === "Escape" && setOpen(null)}>
            {sections.map((s) => (
              <Values key={s.key} section={s} rows={rows} allowed={filters[s.key]} onChange={(a) => onChange(s.key, a)} />
            ))}
          </div>
        </>
      )}
    </span>
  );
}

function Values({ section, rows, allowed, onChange }: { section: Section; rows: FilterLead[]; allowed?: string[]; onChange: (allowed: string[] | null) => void }) {
  const options = filterOptions(rows, section.key);
  const [find, setFind] = useState("");
  const shown = options.filter((o) => o.label.toLowerCase().includes(find.trim().toLowerCase()));
  const isOn = (v: string) => !allowed || allowed.includes(v);
  const toggle = (v: string) => {
    const now = new Set(allowed ?? options.map((o) => o.value));
    if (now.has(v)) now.delete(v);
    else now.add(v);
    onChange(now.size === options.length ? null : [...now]);
  };
  return (
    <section className="grid gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-footnote font-semibold">{section.label}</p>
        <span className="flex gap-1 text-caption">
          <button type="button" className="rounded-full px-2 py-0.5 hover:bg-surface-2" onClick={() => onChange(null)}>All</button>
          <button type="button" className="rounded-full px-2 py-0.5 hover:bg-surface-2" onClick={() => onChange([])}>None</button>
        </span>
      </div>
      {options.length > 8 && (
        <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search the values" aria-label={`Search ${section.label}`} className="h-8 rounded-lg border border-input bg-surface px-2.5 text-footnote" />
      )}
      <ul className="grid max-h-60 gap-0.5 overflow-auto">
        {shown.map((o) => (
          <li key={o.value}>
            <label className="flex cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 text-footnote hover:bg-surface-2">
              <input type="checkbox" checked={isOn(o.value)} onChange={() => toggle(o.value)} />
              <span className="min-w-0 flex-1 truncate">{o.label}</span>
              <span className="tabular text-muted-foreground">{o.n}</span>
            </label>
          </li>
        ))}
        {!shown.length && <li className="px-1.5 py-1 text-footnote text-muted-foreground">Nothing matches.</li>}
      </ul>
    </section>
  );
}
