"use client";
// Sameer's dashboard: the Pipeline Grip Tracker exactly as in Google Sheets — same tabs, cells, colours, widths,
// merges, frozen rows, dropdowns and colour rules — with the sheet's own formulas (src/lib/sheet-engine.js), fed by
// the Zoho mirror: each sales manager's tab gets their Qualified Leads from row 31 down, the Master's target grid gets
// the CRM's monthly targets. Ported from the Sunrooof CRM prototype's sales/gsheet page (7 Dec 2026).
// Editing as in Google Sheets: click to select, type / Enter / F2 / double-click to edit, "=" for a formula, arrows /
// Tab / Enter to move, Esc cancels, Delete clears, ⌘/Ctrl C copy, ⌘/Ctrl V paste (a block fills several cells),
// ⌘/Ctrl Z undo, ⇧⌘Z or ⌘/Ctrl Y redo. Where an edit goes: a lead's Pipeline disposition, week of closure or value →
// the CRM; its Zoho disposition → the CRM and the Zoho queue; a Master target cell → the target; any other cell → the
// sheet's own edits. Name, date given and lead source come from Zoho and are not typed over.
import "./sheet.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { SkeletonList } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";
import { createApiClient, apiError } from "@/lib/api-client";
import { Sheet } from "@/lib/sheet-engine";
import { useStageMove } from "./stage-dialog";
import { BottomSearch } from "./bottom-search";
import { LeadSheet } from "./lead-sheet";
import { useSalesSearch } from "@/hooks/use-sales-search";
import { matches, parseQuery, textOf } from "@/lib/query-match";
import { filterOptions, passes, type ColumnFilters } from "./sheet-filter";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Cell = { v?: any; f?: string; s?: number; input?: boolean; edited?: string; target?: { smId: string; month: string } };
type Lead = Record<string, any> & { dealId: string };
type Data = {
  layout: { styles: any[]; dxfs: any[]; tabs: any[] };
  config: { masterTab: string; dataFirstRow: number; dataColumns: Record<string, string>; dateColumns: string[]; numberColumns: string[]; targets: { names: string; months: string }; fyStartMonth: number; dispositions: string[]; zohoSheetLabels?: Record<string, string>; colourOverrides?: Record<string, { bg?: string; fg?: string }>;
    openingRow?: { row: number; names: number; from: string; to: string; total: string; monthCell: string; styleRow: number; label: string } };
  smIds: Record<string, string>;
  rows: Record<string, Lead[]>;
  targets: Record<string, Record<string, number>>;
  edits: Record<string, string>;
  canEdit: boolean;
  fyStart: string;
  zohoChoices: string[];
  openings?: Record<string, Record<string, { value: number }>>;
  pushMode: string;
};

const api = createApiClient();
/** Inside a claude.ai artifact (tools/sales-artifact) the frame refuses downloads and printing: those buttons are left out. */
const IN_ARTIFACT = typeof window !== "undefined" && !!(window as unknown as { __CRM_ARTIFACT__?: boolean }).__CRM_ARTIFACT__;
const SHEET_ROWS = 1000; // a Google sheet's rows: the grid goes on to here even past the data
const PX_PER_W = 100 / 12.63, PX_PER_PT = 4 / 3;
const LEAD_EDITABLE = ["Pipeline_Disposition", "Closure_Week", "Value", "Zoho_Disposition"];
const FROM_ZOHO: Record<string, string> = { Client_Name: "the client's name", Date_Given: "the date given", Lead_Source: "the lead source" };

const cellRef = (ref: string) => {
  const m = /^([A-Z]+)(\d+)$/.exec(ref)!;
  return { c: Sheet.col2n(m[1]), r: +m[2] };
};
const rangeOf = (sq: string) =>
  sq.split(" ").map((p) => {
    const [a0, b0] = p.split(":"), a = cellRef(a0), b = cellRef(b0 || a0);
    return { r1: a.r, c1: a.c, r2: b.r, c2: b.c };
  });
type Rg = { r1: number; c1: number; r2: number; c2: number };
const inRange = (rgs: Rg[], r: number, c: number) => rgs.find((g) => r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2);
const isoToSerial = (s: unknown) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ""));
  return m ? Sheet.toSerial(+m[1], +m[2] - 1, +m[3]) : null;
};

/** Order of two cell values for a sort (A→Z): numbers before text, text without case, blanks last. */
function compareValues(a: unknown, b: unknown) {
  const blank = (v: unknown) => v == null || v === "";
  if (blank(a) || blank(b)) return blank(a) === blank(b) ? 0 : blank(a) ? 1 : -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "number") return -1;
  if (typeof b === "number") return 1;
  return String(a).localeCompare(String(b), undefined, { sensitivity: "base", numeric: true });
}

/** What a typed text means: a number ("1,00,000", "₹5,000", "20%"), TRUE/FALSE, or the text itself. */
function literal(raw: string) {
  const t = String(raw).trim();
  if (t === "") return null;
  if (/^(true|false)$/i.test(t)) return t.toUpperCase() === "TRUE";
  const pct = /^(-?[\d,]*\.?\d+)\s*%$/.exec(t);
  if (pct) return Number(pct[1].replace(/,/g, "")) / 100;
  const n = t.replace(/[₹,\s]/g, "");
  return n !== "" && !isNaN(Number(n)) ? Number(n) : raw;
}

function styleOf(st: any, dx: any, v: unknown): React.CSSProperties {
  const out: React.CSSProperties = {};
  if (st) {
    const f = st.font || {};
    if (st.fill) out.background = st.fill;
    if (f.c) out.color = f.c;
    if (f.b) out.fontWeight = 700;
    if (f.i) out.fontStyle = "italic";
    if (f.u) out.textDecoration = "underline";
    if (f.sz) out.fontSize = +(f.sz * PX_PER_PT).toFixed(1);
    if (st.h) out.textAlign = st.h === "centerContinuous" ? "center" : st.h === "general" ? "left" : st.h;
    if (st.v) out.verticalAlign = st.v === "center" ? "middle" : st.v;
    if (st.wrap) out.whiteSpace = "normal";
    const b = st.border || {}, W: Record<string, number> = { thin: 1, medium: 2, thick: 3, hair: 1, dotted: 1, dashed: 1, double: 3 };
    const side = (k: string) => (b[k] ? `${W[b[k][0]] || 1}px ${["double", "dashed", "dotted"].includes(b[k][0]) ? b[k][0] : "solid"} ${b[k][1]}` : undefined);
    if (b.l) out.borderLeft = side("l");
    if (b.r) out.borderRight = side("r");
    if (b.t) out.borderTop = side("t");
    if (b.b) out.borderBottom = side("b");
  }
  if (dx) {
    if (dx.fill) out.background = dx.fill;
    if (dx.font?.c) out.color = dx.font.c;
    if (dx.font?.b) out.fontWeight = 700;
  }
  if ((!st || !st.h) && typeof v === "number") out.textAlign = "right";
  return out;
}

/** The owner's own colours over the sheet's (config.colourOverrides: New - Not Contacted in blue), on any cell that reads
 * that name ("New - Not Contacted", "New - Not Contacted (till date)") and that the sheet colours itself. */
function recolour(style: React.CSSProperties, text: string, overrides?: Record<string, { bg?: string; fg?: string }>): React.CSSProperties {
  if (!overrides || !style.background) return style;
  const hit = Object.keys(overrides).find((k) => text === k || text.startsWith(k + " ("));
  return hit ? { ...style, background: overrides[hit].bg ?? style.background, color: overrides[hit].fg ?? style.color } : style;
}

function usePref<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(initial);
  useEffect(() => {
    try {
      const raw = localStorage.getItem("sales-sheet:" + key);
      if (raw) setV(JSON.parse(raw));
    } catch {}
  }, [key]);
  const set = useCallback(
    (x: T) => {
      setV(x);
      try {
        localStorage.setItem("sales-sheet:" + key, JSON.stringify(x));
      } catch {}
    },
    [key],
  );
  return [v, set];
}

export function SheetScreen() {
  const qc = useQueryClient();
  // The leads refresh every 30 s; the sheet's fixed layout (536 KB) is fetched once and kept.
  const q = useQuery({ queryKey: ["sales-sheet"], queryFn: async () => (await api.get<Omit<Data, "layout">>("/api/sales/sheet")).data, refetchInterval: 30000 });
  const lay = useQuery({ queryKey: ["sales-sheet-layout"], queryFn: async () => (await api.get<Data["layout"]>("/api/sales/sheet/layout")).data, staleTime: Infinity, gcTime: Infinity });
  const data = useMemo(() => (q.data && lay.data ? { ...q.data, layout: lay.data } : null), [q.data, lay.data]);
  const [tabName, setTabName] = usePref<string | null>("tab", null);
  const [picks, setPicks] = usePref<Record<string, string>>("picks", {});
  // History (Google's version history): the sheet as it stood on a day, view only; null = the live sheet.
  const [day, setDay] = useState<string | null>(null);
  const days = useQuery({ queryKey: ["sales-history"], enabled: day != null, queryFn: async () => (await api.get<{ days: { day: string; savedAt: string }[] }>("/api/sales/history")).data.days });
  const past = useQuery({
    queryKey: ["sales-history", day],
    enabled: !!day,
    queryFn: async () => (await api.get<Omit<Data, "layout"> & { savedAt: string; canRecover: boolean }>(`/api/sales/history/${day}`)).data,
  });
  const pastData = useMemo(() => (past.data && lay.data ? { ...past.data, layout: lay.data } : null), [past.data, lay.data]);
  useEffect(() => {
    if (day === "" && days.data?.length) setDay(days.data[0].day); // History opens on the newest day kept
  }, [day, days.data]);
  const failed = q.error ?? lay.error;
  if (failed) return <ErrorState message={apiError(failed)} onRetry={() => { q.refetch(); lay.refetch(); }} />;
  if (!data) return <SkeletonList rows={10} label="Opening the sheet" />;
  const openHistory = () => setDay("");
  if (day != null) {
    const list = days.data ?? [];
    const pick = day || null;
    return (
      <div className="gs">
        <HistoryBar
          days={list}
          day={pick}
          loading={days.isLoading}
          savedAt={past.data?.savedAt}
          canRecover={!!past.data?.canRecover}
          onPick={setDay}
          onClose={() => setDay(null)}
          onRecovered={async () => {
            setDay(null);
            await qc.invalidateQueries({ queryKey: ["sales-sheet"] });
          }}
        />
        {!pick && !days.isLoading ? (
          <p className="p-6 text-callout text-muted-foreground">Nothing kept yet. A copy of the sheet is kept each day from the first time it is opened.</p>
        ) : past.isError ? (
          <ErrorState message={apiError(past.error)} onRetry={() => past.refetch()} />
        ) : !pastData ? (
          <SkeletonList rows={10} label="Opening that day" />
        ) : (
          <SheetView data={pastData} readOnly tabName={tabName} setTabName={setTabName} picks={picks} setPicks={setPicks} reload={async () => undefined} />
        )}
      </div>
    );
  }
  return (
    <SheetView
      onHistory={openHistory}
      data={data}
      tabName={tabName}
      setTabName={setTabName}
      picks={picks}
      setPicks={setPicks}
      reload={() => qc.invalidateQueries({ queryKey: ["sales-sheet"] })}
    />
  );
}

function SheetView({ data, tabName, setTabName, picks, setPicks, reload, readOnly, onHistory }: { data: Data; tabName: string | null; setTabName: (t: string) => void; picks: Record<string, string>; setPicks: (p: Record<string, string>) => void; reload: () => Promise<void>; readOnly?: boolean; onHistory?: () => void }) {
  const { layout, config: sc } = data;
  const cur = layout.tabs.find((t) => t.name === tabName) || layout.tabs[0];
  // Each person's own view, as in Google Sheets: column widths and row heights they dragged, the zoom, and a sort of
  // the lead rows per tab (the sheet's formulas count every row whatever the order).
  const [sizes, setSizes] = usePref<Record<string, { c?: Record<string, number>; r?: Record<string, number> }>>("sizes", {});
  const [zoom, setZoom] = usePref<number>("zoom", 100);
  const [sorts, setSorts] = usePref<Record<string, { key: string; dir: 1 | -1 } | null>>("sorts", {});
  // Column filters on the lead header row, per tab (sheet-filter.ts): they hide rows; the formulas still count every lead.
  const [filters, setFilters] = usePref<Record<string, ColumnFilters>>("filters", {});
  const [filterOpen, setFilterOpen] = useState<{ key: string; x: number; y: number } | null>(null);
  const [live, setLive] = useState<{ kind: "c" | "r"; i: number; px: number } | null>(null);

  // The financial year's months, as the target grid names them (April … March).
  const fyMonths = useMemo(() => {
    const y = +data.fyStart.slice(0, 4);
    return Array.from({ length: 12 }, (_, i) => {
      const m = (sc.fyStartMonth - 1 + i) % 12, yy = y + Math.floor((sc.fyStartMonth - 1 + i) / 12);
      return { name: Sheet.MONTHS[m], key: `${yy}-${String(m + 1).padStart(2, "0")}` };
    });
  }, [data.fyStart, sc.fyStartMonth]);

  // The workbook for this render: the layout's cells, the Zoho leads, the targets, the edits and the picks.
  const { wb, leadRows } = useMemo(() => {
    const leadRows: Record<string, Record<number, Lead>> = {};
    const tabs = layout.tabs.map((t: any) => {
      const cells: Record<string, Cell> = { ...t.cells };
      const out = { name: t.name, cells, lastRow: 0 };
      Object.keys(cells).forEach((k) => (out.lastRow = Math.max(out.lastRow, cellRef(k).r)));
      const leads = data.rows[t.name];
      if (leads && t.name !== sc.masterTab) {
        leadRows[t.name] = {};
        const order = sorts[t.name];
        const list = leads.map((lead, n) => ({ lead, n }));
        if (order) list.sort((a, b) => order.dir * compareValues(a.lead[order.key], b.lead[order.key]));
        list.forEach(({ lead, n }, i) => {
          const row = sc.dataFirstRow + i;
          leadRows[t.name][row] = lead;
          Object.entries(sc.dataColumns).forEach(([col, key]) => {
            let v: any = key === "#" ? n + 1 : lead[key];
            if (key === "Zoho_Disposition") v = sc.zohoSheetLabels?.[v] ?? v; // the sheet's own name: "Design Discussion - Maybe"
            if (sc.dateColumns.includes(col)) v = isoToSerial(v);
            else if (sc.numberColumns.includes(col)) v = v == null || v === "" ? null : Number(v);
            cells[col + row] = { v: v ?? null, s: (t.dataStyle || {})[col], input: true };
          });
        });
        out.lastRow = Math.max(out.lastRow, sc.dataFirstRow + leads.length - 1);
      }
      if (t.name === sc.masterTab) {
        const nm = rangeOf(sc.targets.names)[0], mo = rangeOf(sc.targets.months)[0];
        for (let r = nm.r1; r <= nm.r2; r++) {
          const name = (cells[Sheet.n2col(nm.c1) + r] || {}).v, smId = data.smIds[name];
          if (!smId) continue;
          for (let c = mo.c1; c <= mo.c2; c++) {
            const mname = (cells[Sheet.n2col(c) + mo.r1] || {}).v, month = fyMonths.find((m) => m.name === mname);
            if (!month) continue;
            const ref = Sheet.n2col(c) + r, v = data.targets[name]?.[month.key];
            cells[ref] = { ...cells[ref], v: v ?? null, input: true, target: { smId, month: month.key } };
          }
        }
        // The opening confirmed bucket of the selected month (owner, 9 Dec 2026: "replicate it" from the pipeline sheet),
        // in the month view's free row: one figure per salesperson, the total, the sheet's own look.
        const o = sc.openingRow;
        if (o) {
          const mname = String(picks[t.name + "!" + o.monthCell] ?? (cells[o.monthCell] || {}).v ?? ""), month = fyMonths.find((m) => m.name === mname);
          const style = (col: string) => (cells[col + o.styleRow] || {}).s;
          const y = (month?.key ?? "").split("-")[0];
          cells["B" + o.row] = { s: style("B"), v: o.label.replace("{mon}", mname.slice(0, 3)).replace("{year}", y ?? "") };
          for (let c = Sheet.col2n(o.from); c <= Sheet.col2n(o.to); c++) {
            const col = Sheet.n2col(c), name = (cells[col + o.names] || {}).v as string;
            cells[col + o.row] = { s: style(col), v: name && month ? (data.openings?.[name]?.[month.key]?.value ?? 0) : null };
          }
          cells[o.total + o.row] = { s: style(o.total), f: `SUM(${o.from}${o.row}:${o.to}${o.row})` };
        }
      }
      Object.entries(data.edits).forEach(([k, raw]) => {
        const i = k.indexOf("!");
        if (k.slice(0, i) !== t.name) return;
        const ref = k.slice(i + 1), base = cells[ref] || {};
        if (base.target || (base.input && leadRows[t.name]?.[cellRef(ref).r])) return;
        cells[ref] = raw[0] === "=" ? { s: base.s, f: raw.slice(1), edited: raw } : { s: base.s, v: literal(raw), input: true, edited: raw };
        out.lastRow = Math.max(out.lastRow, cellRef(ref).r);
      });
      // Each person's own dropdown picks (the month…), only where this layout has a dropdown and no formula: a pick saved
      // on an older layout of the Google Sheet never lands on a header or a formula.
      const dropdowns = (t.validations || []).map((x: any) => rangeOf(x.sqref));
      Object.entries(picks).forEach(([k, v]) => {
        const i = k.indexOf("!");
        if (k.slice(0, i) !== t.name) return;
        const ref = k.slice(i + 1), at = cellRef(ref);
        if (cells[ref]?.f || !dropdowns.some((rg: Rg[]) => inRange(rg, at.r, at.c))) return;
        cells[ref] = { ...cells[ref], v, input: true };
      });
      return out;
    });
    return { wb: new Sheet.Workbook(tabs) as any, leadRows };
  }, [layout, data, sc, picks, fyMonths, sorts]);

  const T = wb.tabs[cur.name];
  const rows = leadRows[cur.name] || {};
  // The search filters the sheet itself (owner, 8 Dec 2026: "search Faize: only Faize opens, everything else is blank").
  // A word that names a sales manager ("faize") opens their tab and blanks everyone else's figures on the Master tab;
  // the other words filter the lead rows (the formulas still count every row).
  const search = useSalesSearch((s) => s.q);
  const smTabs = useMemo<string[]>(() => layout.tabs.map((t: { name: string }) => t.name).filter((n: string) => n !== sc.masterTab), [layout.tabs, sc.masterTab]);
  const { focusSm, query } = useMemo(() => {
    const q = parseQuery(search);
    const word = q.all.find((w) => w.length >= 3 && smTabs.some((n) => n.toLowerCase().split(/\s+/).some((part) => part.startsWith(w))));
    const sm = word ? smTabs.find((n) => n.toLowerCase().split(/\s+/).some((part) => part.startsWith(word))) ?? null : null;
    return { focusSm: sm, query: { all: q.all.filter((w) => w !== word), none: q.none } };
  }, [search, smTabs]);
  const searching = query.all.length + query.none.length > 0;
  const hits = useMemo(() => {
    if (!searching && !focusSm) return null;
    const out: { tab: string; lead: Lead }[] = [];
    Object.entries(data.rows).forEach(([tab, leads]) => (!focusSm || tab === focusSm) && leads.forEach((lead) => matches(textOf(lead), query) && out.push({ tab, lead })));
    return out;
  }, [data.rows, query, focusSm, searching]);
  const headerRow = sc.dataFirstRow - 1; // the lead columns' titles (row 30)
  const tabFilters = filters[cur.name] ?? {};
  const filtering = Object.keys(tabFilters).length > 0;
  const labels = sc.zohoSheetLabels ?? {};
  const hidden = (r: number) => !!rows[r] && ((searching && !matches(textOf(rows[r]), query)) || (filtering && !passes(rows[r], tabFilters, labels)));
  const setColumnFilter = (key: string, allowed: string[] | null) => {
    const next = { ...tabFilters };
    if (allowed) next[key] = allowed;
    else delete next[key];
    setFilters({ ...filters, [cur.name]: next });
  };
  // Open the sheet the search is about: the sales manager named, else (from the Master tab) the tab with the most matches.
  const goTo = focusSm ?? (searching && cur.name === sc.masterTab && hits?.length ? [...smTabs].sort((a, b) => hits.filter((h) => h.tab === b).length - hits.filter((h) => h.tab === a).length)[0] : null);
  useEffect(() => {
    if (goTo && goTo !== cur.name && (focusSm || cur.name === sc.masterTab)) setTabName(goTo);
  }, [goTo]); // eslint-disable-line react-hooks/exhaustive-deps

  // Size of the grid: used cells, merges, lead rows, plus a little room.
  const { maxR, maxC, merges, covered } = useMemo(() => {
    let maxR = T.lastRow, maxC = 1;
    Object.keys(T.cells).forEach((k) => (maxC = Math.max(maxC, cellRef(k).c)));
    const merges: Rg[] = (cur.merges || []).map((m: string) => rangeOf(m)[0]);
    merges.forEach((g) => {
      maxR = Math.max(maxR, g.r2);
      maxC = Math.max(maxC, g.c2);
    });
    const covered: Record<string, true> = {};
    merges.forEach((g) => {
      for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) if (r !== g.r1 || c !== g.c1) covered[r + "," + c] = true;
    });
    return { maxR: maxR + 6, maxC: Math.min(maxC + 1, 40), merges, covered };
  }, [T, cur]);
  // As in Google Sheets the grid goes on past the data (1,000 rows, like a new Google sheet), so a column or ⌘A selects
  // down to the bottom. Only the rows near what is on screen are drawn; more appear as the grid is scrolled down.
  const sheetRows = Math.max(SHEET_ROWS, maxR);
  const [extra, setExtra] = useState(60);
  useEffect(() => setExtra(60), [cur.name]);
  const shownR = Math.min(sheetRows, maxR + extra);
  const vals = useMemo(() => (cur.validations || []).map((v: any) => ({ rg: rangeOf(v.sqref), list: v.list })), [cur]);
  const cfs = useMemo(() => (cur.cf || []).map((x: any) => ({ rg: rangeOf(x.sqref), ...x })), [cur]);
  const frozen = cur.frozenRows || 0;
  const mine = sizes[cur.name] || {};
  const colW = (c: number) => (live?.kind === "c" && live.i === c ? live.px : mine.c?.[c] ?? Math.round(((cur.cols || {})[c] || cur.defaultColWidth || 12.63) * PX_PER_W));
  const rowH = (r: number) => (live?.kind === "r" && live.i === r ? live.px : mine.r?.[r] ?? Math.round(((cur.rows || {})[r] || cur.defaultRowHeight || 15.75) * PX_PER_PT));
  const putSize = (kind: "c" | "r", i: number, px: number | null) => {
    const t = { ...(sizes[cur.name] || {}) }, m = { ...(t[kind] || {}) };
    if (px == null) delete m[i];
    else m[i] = Math.round(px);
    setSizes({ ...sizes, [cur.name]: { ...t, [kind]: m } });
  };
  /** Drag a column's right edge or a row's bottom edge, as in Google Sheets (the size is this person's own). */
  const startResize = (e: React.PointerEvent, kind: "c" | "r", i: number) => {
    e.preventDefault();
    e.stopPropagation();
    const z = zoom / 100, start = kind === "c" ? e.clientX : e.clientY, base = kind === "c" ? colW(i) : rowH(i), min = kind === "c" ? 24 : 16;
    let px = base;
    const onMove = (ev: PointerEvent) => {
      px = Math.max(min, base + ((kind === "c" ? ev.clientX : ev.clientY) - start) / z);
      setLive({ kind, i, px });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setLive(null);
      if (px !== base) putSize(kind, i, px);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };
  /** Double-click a column edge: fit the column to its widest text (Google's "Fit to data"). */
  const fitColumn = (c: number) => {
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return;
    let w = 24;
    for (let r = 1; r <= maxR; r++) {
      if (covered[r + "," + c] || merges.some((g) => g.r1 === r && g.c1 === c && g.c2 > g.c1)) continue;
      const cell: Cell = T.cells[Sheet.n2col(c) + r] || {}, st = layout.styles[cell.s as number] || null;
      const text = Sheet.format(valueOf(r, c), st ? st.fmt : "General");
      if (!text) continue;
      const f = st?.font || {};
      ctx.font = `${f.b ? "bold " : ""}${f.sz ? +(f.sz * PX_PER_PT).toFixed(1) : 13.33}px Arial`;
      w = Math.max(w, ctx.measureText(text).width + 12);
    }
    putSize("c", c, Math.min(600, Math.ceil(w)));
  };

  const valueOf = (r: number, c: number) => {
    const cell: Cell = T.cells[Sheet.n2col(c) + r] || {};
    return cell.f != null && !cell.input ? wb.cell(cur.name, r, c) : cell.v === undefined ? null : cell.v;
  };
  // On the Master tab with one sales manager searched: which cells belong to which sales manager. A column under a
  // header holding an SM's name is theirs until the next text label; a row that starts with an SM's name is theirs.
  const owners = useMemo(() => {
    if (!focusSm || cur.name !== sc.masterTab) return null;
    const names = new Set(smTabs), own: Record<string, string> = {};
    const text = (r: number, c: number) => {
      const v = valueOf(r, c);
      return typeof v === "string" && /[a-z]/i.test(v) ? v.trim() : null;
    };
    for (let c = 1; c <= maxC; c++) {
      let o: string | null = null;
      for (let r = 1; r <= maxR; r++) {
        const t = text(r, c);
        if (t) o = names.has(t) ? t : null;
        if (o) own[r + "," + c] = o;
      }
    }
    for (let r = 1; r <= maxR; r++) {
      let first: string | null = null;
      for (let c = 1; c <= maxC && !first; c++) first = text(r, c);
      if (first && names.has(first)) for (let c = 1; c <= maxC; c++) own[r + "," + c] = first;
    }
    return own;
  }, [focusSm, cur.name, wb, maxR, maxC]); // eslint-disable-line react-hooks/exhaustive-deps
  const blank = (r: number, c: number) => !!owners && !!owners[r + "," + c] && owners[r + "," + c] !== focusSm;
  const cfStyle = (r: number, c: number, v: unknown) => {
    for (const x of cfs) {
      const g = inRange(x.rg, r, c);
      if (!g) continue;
      let hit = false;
      try {
        if (x.type === "containsText") hit = String(v ?? "").toLowerCase().includes(String(x.text || "").toLowerCase());
        else if (x.type === "cellIs") {
          const rhs = wb.at(x.f, cur.name, r - g.r1, c - g.c1), a = typeof v === "number" ? v : null, b = typeof rhs === "number" ? rhs : null;
          if (a != null && b != null) hit = ({ lessThan: a < b, lessThanOrEqual: a <= b, greaterThan: a > b, greaterThanOrEqual: a >= b, equal: a === b, notEqual: a !== b } as any)[x.op];
        } else if (x.type === "expression") {
          const t = wb.at(x.f, cur.name, r - g.r1, c - g.c1);
          hit = t === true || (typeof t === "number" && t !== 0);
        }
      } catch {
        hit = false;
      }
      if (hit) return layout.dxfs[x.dxf];
    }
    return null;
  };
  const choices = (list: string): string[] => {
    if (/^"/.test(list)) return list.replace(/^"|"$/g, "").split(",");
    const v = wb.eval(wb.ast(list), { tab: cur.name, r: 0, c: 0, vars: {} });
    return wb.values(v).filter((x: unknown) => x != null && x !== "").map(String);
  };
  const keyOf = (r: number, c: number) => (rows[r] ? sc.dataColumns[Sheet.n2col(c)] : null);
  const leadChoices = (r: number, c: number): string[] | null => {
    const key = keyOf(r, c);
    if (key === "Pipeline_Disposition") return sc.dispositions;
    if (key === "Zoho_Disposition") return data.zohoChoices.map((z) => sc.zohoSheetLabels?.[z] ?? z);
    return null;
  };
  /** The text in the formula bar and the editor: the formula, or the value as typed. */
  const rawOf = (r: number, c: number) => {
    const cell: Cell = T.cells[Sheet.n2col(c) + r] || {};
    if (cell.edited) return cell.edited;
    if (cell.f != null && !cell.input) return "=" + cell.f;
    const v = cell.v;
    if (v == null) return "";
    if (rows[r] && sc.dateColumns.includes(Sheet.n2col(c)) && typeof v === "number") return Sheet.format(v, "d mmm yyyy");
    return typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : String(v);
  };

  // ---------- selection, editing, undo ----------
  const [sel, setSel] = useState({ r: frozen + 1, c: 2 });
  // The other corner of a selected range (shift + click, shift + arrows, or dragging across cells), as in Google Sheets.
  const [anchor, setAnchor] = useState({ r: frozen + 1, c: 2 });
  const rg = { r1: Math.min(anchor.r, sel.r), r2: Math.max(anchor.r, sel.r), c1: Math.min(anchor.c, sel.c), c2: Math.max(anchor.c, sel.c) };
  const multi = rg.r1 !== rg.r2 || rg.c1 !== rg.c2;
  const inSel = (r: number, c: number) => r >= rg.r1 && r <= rg.r2 && c >= rg.c1 && c <= rg.c2;
  const dragging = useRef(false);
  const [editing, setEditingNow] = useState<{ r: number; c: number; initial: string | null } | null>(null);
  // A day from the history is view only: no cell opens for typing.
  const setEditing = (x: { r: number; c: number; initial: string | null } | null) => (x && readOnly ? toast("This is how the sheet stood that day: view only") : setEditingNow(x));
  const [fxText, setFxText] = useState("");
  const undo = useRef<{ tab: string; r: number; c: number; before: string; after: string }[]>([]);
  const redo = useRef<typeof undo.current>([]);
  const gridRef = useRef<HTMLDivElement>(null);
  const stage = useStageMove(() => undefined); // commit() reloads after it
  const [openLead, setOpenLead] = useState<(Lead & { sm: string }) | null>(null);
  useEffect(() => {
    setSel({ r: frozen + 1, c: 2 });
    setAnchor({ r: frozen + 1, c: 2 });
  }, [cur.name, frozen]);
  useEffect(() => {
    const up = () => (dragging.current = false);
    window.addEventListener("mouseup", up);
    return () => window.removeEventListener("mouseup", up);
  }, []);
  useEffect(() => setFxText(rawOf(sel.r, sel.c)), [sel, wb]); // eslint-disable-line react-hooks/exhaustive-deps
  // Moving the cursor below what is drawn (arrows, Page Down) draws the rows down to it.
  useEffect(() => {
    if (sel.r > shownR - 5 && shownR < sheetRows) setExtra(sel.r - maxR + 60);
  }, [sel.r]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    gridRef.current?.querySelector(`td[data-r="${sel.r}"][data-c="${sel.c}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [sel]);

  const select = (r: number, c: number, extend = false) => {
    const at = { r: Math.max(1, Math.min(sheetRows, r)), c: Math.max(1, Math.min(maxC, c)) };
    setSel(at);
    if (!extend) setAnchor(at);
  };
  const move = (dr: number, dc: number, extend = false) => {
    let r = sel.r + dr, c = sel.c + dc;
    while (covered[r + "," + c] && r >= 1 && c >= 1 && r <= sheetRows && c <= maxC) {
      r += dr;
      c += dc;
    }
    select(r, c, extend);
  };
  /** Select a block: a = the far corner, b = the active cell (shown in the name box and kept in view), as Google does. */
  const selectBlock = (a: { r: number; c: number }, b: { r: number; c: number }) => {
    setAnchor(a);
    setSel(b);
    gridRef.current?.focus({ preventScroll: true });
  };

  async function commit(r: number, c: number, raw: string, record = true) {
    if (readOnly) return;
    const col = Sheet.n2col(c), ref = col + r, cell: Cell = T.cells[ref] || {}, lead = rows[r], key = lead ? sc.dataColumns[col] : null, prev = rawOf(r, c);
    raw = raw ?? "";
    if (raw === prev) return;
    try {
      if (!data.canEdit) throw new Error("Only the Sales Head can change the sheet");
      if (lead && key) {
        if (key === "#") throw new Error("S.No fills itself");
        if (FROM_ZOHO[key]) throw new Error(`${FROM_ZOHO[key][0].toUpperCase() + FROM_ZOHO[key].slice(1)} comes from Zoho`);
        if (!LEAD_EDITABLE.includes(key)) throw new Error("This column comes from Zoho");
        if (key === "Zoho_Disposition" && raw.trim()) {
          // A stage move asks what Zoho's flow asks on it (follow-up, dead reason…; Closed is the order closure form); cancelled = nothing changes.
          const to = Object.entries(sc.zohoSheetLabels ?? {}).find(([, label]) => label === raw.trim())?.[0] ?? raw.trim(); // back to the stage's own name
          if (!(await stage.move({ dealId: lead.dealId, name: String(lead.Client_Name ?? "Lead"), value: to }))) return;
        } else {
          const r2 = await api.post<{ queued?: boolean }>("/api/sales/sheet/lead", { dealId: lead.dealId, column: key, value: raw.trim() || null });
          if (r2.data.queued) toast(`Queued for Zoho (${data.pushMode === "live" ? "next batch" : "dry run: nothing is sent yet"})`);
        }
      } else if (cell.target) {
        const v = raw.trim() === "" ? null : literal(raw);
        if (v != null && typeof v !== "number") throw new Error("Type an amount");
        await api.post("/api/sales/sheet/target", { smId: cell.target.smId, month: cell.target.month, amount: v });
      } else {
        await api.post("/api/sales/sheet/cell", { tab: cur.name, ref, value: raw });
      }
      if (record) {
        undo.current.push({ tab: cur.name, r, c, before: prev, after: raw });
        redo.current = [];
      }
      await reload();
    } catch (e) {
      toast.error(apiError(e));
    }
  }
  async function undoRedo(from: typeof undo.current, to: typeof undo.current, back: boolean) {
    const step = from.pop();
    if (!step) return;
    if (step.tab !== cur.name) {
      toast(`That change is on the ${step.tab} tab`);
      from.push(step);
      return;
    }
    select(step.r, step.c);
    await commit(step.r, step.c, back ? step.before : step.after, false);
    to.push(step);
  }
  const finishEdit = (save: boolean, value: string, dr = 0, dc = 0) => {
    if (!editing) return;
    const { r, c } = editing;
    setEditing(null);
    if (save) commit(r, c, value);
    if (dr || dc) move(dr, dc);
    gridRef.current?.focus();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (editing) return;
    // Keys pressed in a control inside the grid (Select month / Select SM, row buttons) belong to that control.
    const tag = (e.target as HTMLElement).tagName;
    if (tag === "SELECT" || tag === "INPUT" || tag === "BUTTON" || tag === "TEXTAREA") return;
    // Esc leaves the grid, so Tab then moves on to the tabs, the search and the rest of the page (no keyboard trap).
    if (e.key === "Escape") {
      (e.currentTarget as HTMLElement).blur();
      return;
    }
    const mod = e.metaKey || e.ctrlKey, k = e.key;
    if (mod && k.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) undoRedo(redo.current, undo.current, false);
      else undoRedo(undo.current, redo.current, true);
      return;
    }
    if (mod && k.toLowerCase() === "y") {
      e.preventDefault();
      undoRedo(redo.current, undo.current, false);
      return;
    }
    if (mod && k.toLowerCase() === "c") {
      e.preventDefault();
      // The whole selected range, tab between cells and a line per row, so it pastes into Google Sheets or Excel as cells.
      const lines: string[] = [];
      for (let r = rg.r1; r <= rg.r2; r++) {
        if (hidden(r)) continue;
        const row: string[] = [];
        for (let c = rg.c1; c <= rg.c2; c++) {
          const st = layout.styles[(T.cells[Sheet.n2col(c) + r] || {}).s];
          row.push(Sheet.format(valueOf(r, c), st ? st.fmt : "General"));
        }
        lines.push(row.join("\t"));
      }
      const name = Sheet.n2col(rg.c1) + rg.r1 + (multi ? ":" + Sheet.n2col(rg.c2) + rg.r2 : "");
      navigator.clipboard?.writeText(lines.join("\n")).then(() => toast(`Copied ${name}`));
      return;
    }
    if (mod && k.toLowerCase() === "a") {
      e.preventDefault();
      selectBlock({ r: sheetRows, c: maxC }, { r: 1, c: 1 });
      return;
    }
    if (mod && k.toLowerCase() === "f") {
      // Find, as Google's ⌘F: the sheet's own search (a name, a sales manager, a city…).
      e.preventDefault();
      document.querySelector<HTMLInputElement>(".gs-bar input")?.focus();
      return;
    }
    if (mod && k === "Home") {
      e.preventDefault();
      select(1, 1);
      return;
    }
    if (mod) return;
    const moves: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], Tab: [0, e.shiftKey ? -1 : 1] };
    if (k === "Enter" || k === "F2") {
      e.preventDefault();
      setEditing({ ...sel, initial: null });
    } else if (moves[k]) {
      e.preventDefault();
      move(moves[k][0], moves[k][1], e.shiftKey && k !== "Tab");
    } else if (k === "Home") {
      e.preventDefault();
      select(sel.r, 1);
    } else if (k === "PageDown") {
      e.preventDefault();
      move(20, 0);
    } else if (k === "PageUp") {
      e.preventDefault();
      move(-20, 0);
    } else if (k === "Delete" || k === "Backspace") {
      e.preventDefault();
      // Clears every cell of the selection that holds something (worked-out and Zoho cells say why they stay).
      (async () => {
        for (let r = rg.r1; r <= rg.r2; r++) for (let c = rg.c1; c <= rg.c2; c++) if (!hidden(r) && rawOf(r, c) !== "") await commit(r, c, "");
      })();
    } else if (k.length === 1 && !e.altKey) {
      e.preventDefault();
      setEditing({ ...sel, initial: k });
    }
  };
  const onPaste = (e: React.ClipboardEvent) => {
    if (editing) return;
    const text = e.clipboardData.getData("text");
    if (text == null) return;
    e.preventDefault();
    const block = text.replace(/\r/g, "").replace(/\n$/, "").split("\n").map((l) => l.split("\t"));
    (async () => {
      for (let i = 0; i < block.length; i++) for (let j = 0; j < block[i].length; j++) await commit(sel.r + i, sel.c + j, block[i][j]);
    })();
  };

  // ---------- the grid ----------
  const tops: Record<number, number> = {};
  let y = 22;
  for (let r = 1; r <= frozen; r++) {
    tops[r] = y;
    y += rowH(r);
  }
  const width = 46 + Array.from({ length: maxC }, (_, i) => colW(i + 1)).reduce((a, b) => a + b, 0);
  const body: React.ReactNode[] = [];
  for (let r = 1; r <= shownR; r++) {
    if (hidden(r)) continue;
    const lead = rows[r];
    const tds: React.ReactNode[] = [
      <th
        key="n"
        className={"gs-rownum" + (sel.r === r || (multi && r >= rg.r1 && r <= rg.r2) ? " gs-hl" : "") + (lead ? " gs-open" : "")}
        data-r={r}
        title={lead ? `Open ${lead.Client_Name ?? "the lead"}: Zoho journey, payments, closure form` : undefined}
        onMouseDown={(e) => !lead && !(e.target as HTMLElement).classList.contains("gs-rres") && (e.shiftKey ? selectBlock({ r: anchor.r, c: maxC }, { r, c: 1 }) : selectBlock({ r, c: maxC }, { r, c: 1 }))}
      >
        <span className="gs-rres" role="separator" aria-orientation="horizontal" aria-label={`Height of row ${r}: drag`} onPointerDown={(e) => startResize(e, "r", r)} />
        {lead ? (
          <button type="button" disabled={readOnly} onClick={() => setOpenLead({ ...lead, sm: cur.name })} aria-label={`Open ${lead.Client_Name ?? "lead"}`}>
            {r}
          </button>
        ) : (
          r
        )}
      </th>,
    ];
    // A row that names an overridden colour ("New - Not Contacted (till date)"): its count and value cells, coloured
    // like the name by the sheet, take the same new colour.
    let rowTint: { from: unknown; to: React.CSSProperties } | null = null;
    if (!lead && sc.colourOverrides) {
      for (let c = 1; c <= maxC && !rowTint; c++) {
        const t = String(valueOf(r, c) ?? "");
        if (!t) continue;
        const cell0: Cell = T.cells[Sheet.n2col(c) + r] || {};
        const base = styleOf(layout.styles[cell0.s as number] || null, cfStyle(r, c, valueOf(r, c)), valueOf(r, c));
        const to = recolour(base, t, sc.colourOverrides);
        if (to !== base) rowTint = { from: base.background, to };
      }
    }
    for (let c = 1; c <= maxC; c++) {
      if (covered[r + "," + c]) continue;
      const ref = Sheet.n2col(c) + r, cell: Cell = T.cells[ref] || {}, st = layout.styles[cell.s as number] || null;
      const v = valueOf(r, c);
      const g = merges.find((m) => m.r1 === r && m.c1 === c);
      const text = blank(r, c) ? "" : Sheet.format(v, st ? st.fmt : "General");
      const dv = vals.find((x: any) => inRange(x.rg, r, c));
      const isSel = sel.r === r && sel.c === c, isEdit = editing?.r === r && editing?.c === c;
      let content: React.ReactNode = text;
      let cls = "";
      if (dv && !lead && (cell.input || cell.v != null) && !cell.f && !cell.edited) {
        // A view dropdown (Select month, Select SM): each person's own pick; the whole sheet follows.
        cls = "gs-ddcell";
        content = (
          <select className="gs-dd" aria-label={String(valueOf(r, c - 1) ?? "").replace(/[▸▾►]/g, "").trim() || "Choose " + ref} value={String(v ?? "")} onChange={(e) => setPicks({ ...picks, [cur.name + "!" + ref]: e.target.value })}>
            {!choices(dv.list).includes(String(v ?? "")) && <option value={String(v ?? "")}>{String(v ?? "")}</option>}
            {choices(dv.list).map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        );
      } else if (lead && leadChoices(r, c)) cls = "gs-has-dd";
      else if (r === headerRow && cur.name !== sc.masterTab && sc.dataColumns[Sheet.n2col(c)] && sc.dataColumns[Sheet.n2col(c)] !== "#") {
        // Google's filter button on the lead header row.
        const key = sc.dataColumns[Sheet.n2col(c)];
        content = (
          <span className="gs-fhead">
            {text}
            <button
              type="button"
              className={"gs-fbtn" + (tabFilters[key] ? " gs-fon" : "")}
              aria-label={`Filter ${text || key}`}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                const b = (e.currentTarget as HTMLElement).getBoundingClientRect();
                setFilterOpen(filterOpen?.key === key ? null : { key, x: b.left, y: b.bottom + 4 });
              }}
            >
              ▾
            </button>
          </span>
        );
      }
      else if (!isEdit && !g && typeof v === "string" && text && !st?.wrap) {
        // Text runs on into empty neighbouring cells, as in Google Sheets ("YTD = April to November"): left-aligned text to
        // the right, centred text both ways; never over a cell that holds something.
        const free = (cc: number) => cc >= 1 && cc <= maxC && (valueOf(r, cc) ?? "") === "" && !covered[r + "," + cc];
        const h = st?.h ?? "general";
        if ((h === "general" || h === "left") && free(c + 1)) cls = "gs-spill";
        else if ((h === "center" || h === "centerContinuous") && free(c + 1) && free(c - 1)) cls = "gs-spill gs-spill-c";
        if (cls) content = <span className="gs-t">{text}</span>;
      }
      if (isEdit) {
        const opts = lead ? leadChoices(r, c) : null;
        content = opts ? (
          <select className="gs-editor" autoFocus defaultValue={rawOf(r, c)} onChange={(e) => finishEdit(true, e.target.value, 1)} onKeyDown={(e) => e.key === "Escape" && finishEdit(false, "")}>
            <option value="" />
            {opts.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        ) : (
          <input
            className="gs-editor"
            autoFocus
            spellCheck={false}
            defaultValue={editing!.initial ?? rawOf(r, c)}
            onChange={(e) => setFxText(e.target.value)}
            onBlur={(e) => finishEdit(true, e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              const t = e.currentTarget.value;
              if (e.key === "Enter") {
                e.preventDefault();
                finishEdit(true, t, e.shiftKey ? -1 : 1);
              } else if (e.key === "Tab") {
                e.preventDefault();
                finishEdit(true, t, 0, e.shiftKey ? -1 : 1);
              } else if (e.key === "Escape") {
                e.preventDefault();
                finishEdit(false, t);
              }
            }}
          />
        );
      }
      tds.push(
        <td
          key={c}
          data-r={r}
          data-c={c}
          rowSpan={g && g.r2 > g.r1 ? g.r2 - g.r1 + 1 : undefined}
          colSpan={g && g.c2 > g.c1 ? g.c2 - g.c1 + 1 : undefined}
          className={[cls, isSel ? "gs-sel" : "", multi && inSel(r, c) ? "gs-inrange" : "", isEdit ? "gs-editing" : ""].join(" ").trim() || undefined}
          style={(() => {
            const base = recolour(styleOf(st, cfStyle(r, c, v), v), text, sc.colourOverrides);
            return rowTint && base.background === rowTint.from ? { ...base, background: rowTint.to.background, color: rowTint.to.color } : base;
          })()}
          title={typeof v === "number" ? text : text.length > 24 ? text : undefined}
        >
          {content}
        </td>,
      );
    }
    body.push(
      <tr key={r} style={{ height: rowH(r), ...(r <= frozen ? ({ "--gs-top": tops[r] + "px" } as React.CSSProperties) : {}) }} className={(lead ? "gs-lead" : "") + (r <= frozen ? " gs-frozen" : "")}>
        {tds}
      </tr>,
    );
  }

  const tabs = layout.tabs;
  const hasPicks = Object.keys(picks).length > 0;

  // Google's status bar: Sum, Average, Min, Max and Count of the numbers in the selection.
  let stats: { sum: number; count: number; min: number; max: number; filled: number; fmt: string } | null = null;
  if (multi) {
    const nums: number[] = [];
    let filled = 0, fmt = "General";
    for (let r = rg.r1; r <= rg.r2; r++) {
      if (hidden(r)) continue;
      for (let c = rg.c1; c <= rg.c2; c++) {
        const v = valueOf(r, c);
        if (v != null && v !== "") filled++;
        if (typeof v === "number") {
          if (!nums.length) fmt = (layout.styles[(T.cells[Sheet.n2col(c) + r] || {}).s] || {}).fmt || "General";
          nums.push(v);
        }
      }
    }
    if (nums.length) stats = { sum: nums.reduce((a, b) => a + b, 0), count: nums.length, min: Math.min(...nums), max: Math.max(...nums), filled, fmt: /%/.test(fmt) ? "General" : fmt };
  }

  /** A tab as a table of what it shows (values, not formulas), for the download. */
  const tableOf = (name: string) => {
    const t = (wb as any).tabs[name];
    let lastC = 1;
    Object.keys(t.cells).forEach((k) => (lastC = Math.max(lastC, cellRef(k).c)));
    const out: (string | number | null)[][] = [];
    for (let r = 1; r <= t.lastRow; r++) {
      const row: (string | number | null)[] = [];
      for (let c = 1; c <= lastC; c++) {
        const v = wb.cell(name, r, c);
        row.push(v == null ? null : Sheet.isErr(v) ? v.e : typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : v);
      }
      out.push(row);
    }
    const lay = layout.tabs.find((x: any) => x.name === name) || {};
    return { name, rows: out, widths: Array.from({ length: lastC }, (_, i) => (lay.cols || {})[i + 1] || lay.defaultColWidth || 12.63) };
  };
  const save = (blob: Blob, file: string) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = file;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const stamp = new Date().toLocaleDateString("en-CA");
  const downloadXlsx = async () => {
    const { xlsx } = await import("@/lib/xlsx-write");
    const bytes = xlsx(layout.tabs.map((t: any) => tableOf(t.name)));
    save(new Blob([bytes as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `Pipeline Grip ${stamp}.xlsx`);
  };
  const downloadCsv = async () => {
    const { csv } = await import("@/lib/xlsx-write");
    save(new Blob([csv(tableOf(cur.name).rows)], { type: "text/csv;charset=utf-8" }), `${cur.name} ${stamp}.csv`);
  };
  const sortNow = sorts[cur.name] || null;
  return (
    <div className="gs">
      {filterOpen && (
        <FilterMenu
          key={cur.name + filterOpen.key}
          title={String(valueOf(headerRow, Sheet.col2n(Object.entries(sc.dataColumns).find(([, k]) => k === filterOpen.key)?.[0] ?? "A")) ?? filterOpen.key)}
          options={filterOptions(Object.values(rows), filterOpen.key, labels, filterOpen.key === "Pipeline_Disposition" ? sc.dispositions : filterOpen.key === "Zoho_Disposition" ? data.zohoChoices.map((z) => sc.zohoSheetLabels?.[z] ?? z) : [])}
          allowed={tabFilters[filterOpen.key]}
          x={filterOpen.x}
          y={filterOpen.y}
          onApply={(allowed) => {
            setColumnFilter(filterOpen.key, allowed);
            setFilterOpen(null);
          }}
          onClose={() => setFilterOpen(null)}
        />
      )}
      <div className="gs-bar">
        <b>Master Sheet</b>
        <small className="gs-about">The Google Sheet&rsquo;s own formulas, live on the CRM&rsquo;s leads.</small>
        <BottomSearch
          docked
          placeholder="Search a sales manager, a client, a city…"
          count={hits?.filter((h) => h.tab === cur.name || cur.name === sc.masterTab).length}
          total={cur.name === sc.masterTab ? undefined : Object.keys(rows).length}
        />
        {cur.name !== data.config.masterTab && (
          <a className="gs-smlink" href={"/sales-head/sm?sm=" + encodeURIComponent(cur.name)}>
            Open {cur.name}&rsquo;s page →
          </a>
        )}
        <div className="gs-tools" role="toolbar" aria-label="Sheet">
          <label>
            <span>Zoom</span>
            <select value={zoom} onChange={(e) => setZoom(+e.target.value)} aria-label="Zoom">
              {[50, 75, 90, 100, 110, 125, 150, 200].map((z) => (
                <option key={z} value={z}>
                  {z}%
                </option>
              ))}
            </select>
          </label>
          {cur.name !== sc.masterTab && (
            <label>
              <span>Sort</span>
              <select
                aria-label="Sort the lead rows"
                value={sortNow ? sortNow.key + ":" + sortNow.dir : ""}
                onChange={(e) => {
                  const [key, dir] = e.target.value.split(":");
                  setSorts({ ...sorts, [cur.name]: key ? { key, dir: dir === "-1" ? -1 : 1 } : null });
                }}
              >
                <option value="">As in the sheet</option>
                {Object.entries(sc.dataColumns).map(([col, key]) => {
                  const title = String(valueOf(headerRow, Sheet.col2n(col)) ?? key);
                  return [1, -1].map((dir) => (
                    <option key={key + dir} value={key + ":" + dir}>
                      {title} {dir === 1 ? "A → Z" : "Z → A"}
                    </option>
                  ));
                })}
              </select>
            </label>
          )}
          {!IN_ARTIFACT && (
          <details className="gs-menu">
            <summary>Download</summary>
            <div>
              <button type="button" onClick={() => void downloadXlsx()}>Excel (.xlsx), every tab</button>
              <button type="button" onClick={() => void downloadCsv()}>CSV, this tab</button>
            </div>
          </details>
          )}
          {!IN_ARTIFACT && <button type="button" onClick={() => window.print()}>Print</button>}
          {filtering && (
            <button type="button" className="gs-fclear" onClick={() => setFilters({ ...filters, [cur.name]: {} })} title="Show every lead again">
              Filtered · {Object.values(rows).filter((l) => passes(l, tabFilters, labels)).length} of {Object.keys(rows).length} · Clear
            </button>
          )}
          {onHistory && (
            <button type="button" onClick={onHistory} title="The sheet as it stood on each day (view only)">
              History
            </button>
          )}
          {(mine.c || mine.r) && Object.keys({ ...mine.c, ...mine.r }).length > 0 && (
            <button type="button" onClick={() => setSizes({ ...sizes, [cur.name]: {} })}>Reset sizes</button>
          )}
          {hasPicks && (
            <button type="button" onClick={() => setPicks({})}>
              Reset dropdowns
            </button>
          )}
        </div>
        <details className="gs-help">
          <summary>Keys</summary>
          <p>
            Type or Enter to edit · &quot;=&quot; starts a formula · arrows, Enter and Tab move · Esc cancels, Esc again leaves the sheet · Delete clears · ⌘/Ctrl C, V copy and paste · ⌘/Ctrl Z undo · ⌘/Ctrl Y redo
          </p>
        </details>
      </div>
      <div className="gs-fxbar">
        <span className="gs-name">{Sheet.n2col(sel.c) + sel.r}</span>
        <span className="gs-fxlabel">fx</span>
        <input
          className="gs-fx"
          aria-label="Formula bar"
          spellCheck={false}
          value={fxText}
          onChange={(e) => setFxText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit(sel.r, sel.c, fxText);
              move(1, 0);
              gridRef.current?.focus();
            }
            if (e.key === "Escape") {
              setFxText(rawOf(sel.r, sel.c));
              gridRef.current?.focus();
            }
          }}
        />
      </div>
      <div
        ref={gridRef}
        className="gs-scroll"
        tabIndex={0}
        aria-label={"Sheet " + cur.name}
        onScroll={(e) => {
          // Near the bottom of what is drawn: draw the next rows, up to the sheet's 1,000.
          const el = e.currentTarget;
          if (shownR < sheetRows && el.scrollTop + el.clientHeight > el.scrollHeight - 600) setExtra((x) => x + 100);
        }}
        onKeyDown={onKey}
        onPaste={onPaste}
        onMouseDown={(e) => {
          const td = (e.target as HTMLElement).closest("td[data-r]") as HTMLElement | null;
          // A click on another cell closes an open dropdown editor without changing anything.
          if (editing && !(e.target as HTMLElement).classList.contains("gs-editor") && td && (+td.dataset.r! !== editing.r || +td.dataset.c! !== editing.c)) setEditing(null);
          if (!td || (e.target as HTMLElement).tagName === "SELECT" || (e.target as HTMLElement).classList.contains("gs-editor")) return;
          select(+td.dataset.r!, +td.dataset.c!, e.shiftKey);
          dragging.current = !e.shiftKey && e.button === 0;
          // The second click of a double-click opens the editor: leave focus to it.
          if (e.detail < 2) setTimeout(() => gridRef.current?.focus({ preventScroll: true }), 0);
        }}
        onMouseOver={(e) => {
          if (!dragging.current || !(e.buttons & 1)) return;
          const td = (e.target as HTMLElement).closest("td[data-r]") as HTMLElement | null;
          if (td) select(+td.dataset.r!, +td.dataset.c!, true);
        }}
        onDoubleClick={(e) => {
          const td = (e.target as HTMLElement).closest("td[data-r]") as HTMLElement | null;
          if (!td || (e.target as HTMLElement).closest("select")) return;
          const at = { r: +td.dataset.r!, c: +td.dataset.c! };
          setSel(at);
          setEditing({ ...at, initial: null });
        }}
      >
        <table className="gs-grid" style={{ width, zoom: zoom / 100 }}>
          <colgroup>
            <col style={{ width: 46 }} />
            {Array.from({ length: maxC }, (_, i) => (
              <col key={i} style={{ width: colW(i + 1) }} />
            ))}
          </colgroup>
          <thead>
            <tr className="gs-colhead">
              <th className="gs-corner" title="Select all" onMouseDown={() => selectBlock({ r: sheetRows, c: maxC }, { r: 1, c: 1 })} />
              {Array.from({ length: maxC }, (_, i) => (
                <th key={i} className={(sel.c === i + 1 || (multi && i + 1 >= rg.c1 && i + 1 <= rg.c2) ? "gs-hl" : "") || undefined} onMouseDown={(e) => !(e.target as HTMLElement).classList.contains("gs-cres") && (e.shiftKey ? selectBlock({ r: sheetRows, c: anchor.c }, { r: 1, c: i + 1 }) : selectBlock({ r: sheetRows, c: i + 1 }, { r: 1, c: i + 1 }))}>
                  {Sheet.n2col(i + 1)}
                  <span
                    className="gs-cres"
                    role="separator"
                    aria-orientation="vertical"
                    aria-label={`Width of column ${Sheet.n2col(i + 1)}: drag, or double-click to fit`}
                    onPointerDown={(e) => startResize(e, "c", i + 1)}
                    onDoubleClick={() => fitColumn(i + 1)}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{body}</tbody>
        </table>
      </div>
      {stage.dialog}
      <LeadSheet lead={openLead} onClose={() => setOpenLead(null)} onSaved={() => reload()} />
      {stats && (
        <p className="gs-stats" aria-live="polite">
          <span>Sum <b>{Sheet.format(stats.sum, stats.fmt)}</b></span>
          <span>Average <b>{Sheet.format(stats.sum / stats.count, stats.fmt)}</b></span>
          <span>Min <b>{Sheet.format(stats.min, stats.fmt)}</b></span>
          <span>Max <b>{Sheet.format(stats.max, stats.fmt)}</b></span>
          <span>Count <b>{stats.filled}</b></span>
        </p>
      )}
      <nav className="gs-tabs" aria-label="Sheets">
        {tabs.map((t: any) => (
          <button key={t.name} aria-pressed={t.name === cur.name} onClick={() => setTabName(t.name)} className={focusSm && t.name !== focusSm && t.name !== sc.masterTab ? "gs-dim" : undefined}>
            {t.name}
            {data.rows[t.name] ? (
              <span className="ml-1.5 text-[11px] opacity-60">{hits ? hits.filter((h) => h.tab === t.name).length : data.rows[t.name].length}</span>
            ) : null}
          </button>
        ))}
      </nav>
    </div>
  );
}

/** The day strip of the history (newest first), with Admin's Recover; everything shown is view only. */
function HistoryBar({ days, day, loading, savedAt, canRecover, onPick, onClose, onRecovered }: {
  days: { day: string; savedAt: string }[]; day: string | null; loading: boolean; savedAt?: string; canRecover: boolean;
  onPick: (d: string) => void; onClose: () => void; onRecovered: () => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  const label = (d: string, o: Intl.DateTimeFormatOptions) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", o);
  const recover = async () => {
    if (!day) return;
    try {
      await api.post(`/api/sales/history/${day}/recover`);
      toast.success(`The sheet is back to ${label(day, { day: "numeric", month: "long" })}. Today's state was saved first.`);
      await onRecovered();
    } catch (e) {
      toast.error(apiError(e));
    }
  };
  return (
    <div className="gs-history" role="region" aria-label="History">
      <div className="gs-history-top">
        <b>History</b>
        <span className="gs-ro">View only{canRecover ? " · Admin can recover a day" : ""}</span>
        {savedAt && <small>last kept {new Date(savedAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</small>}
        {canRecover && day && (asking ? (
          <span className="gs-ask">
            Put the sheet back to {label(day, { day: "numeric", month: "long" })}? Pipeline disposition, values, weeks, targets and cell edits after it are replaced (today&apos;s are saved first; Zoho is not touched).
            <button type="button" className="gs-danger" onClick={() => void recover()}>Recover</button>
            <button type="button" onClick={() => setAsking(false)}>Cancel</button>
          </span>
        ) : (
          <button type="button" onClick={() => setAsking(true)}>Recover this day</button>
        ))}
        <button type="button" className="gs-close" onClick={onClose}>Back to the live sheet</button>
      </div>
      <div className="gs-days" role="listbox" aria-label="Day">
        {loading && <small>Loading…</small>}
        {days.map((d) => (
          <button key={d.day} role="option" aria-selected={d.day === day} onClick={() => onPick(d.day)}>
            <small>{label(d.day, { weekday: "short" })}</small>
            <b>{label(d.day, { day: "numeric" })}</b>
            <small>{label(d.day, { month: "short" })}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Google's filter list for one lead column: every value with how many leads have it; tick what shows. */
function FilterMenu({ title, options, allowed, x, y, onApply, onClose }: {
  title: string; options: { value: string; label: string; n: number }[]; allowed: string[] | undefined;
  x: number; y: number; onApply: (allowed: string[] | null) => void; onClose: () => void;
}) {
  const [on, setOn] = useState<Set<string>>(() => new Set(allowed ?? options.map((o) => o.value)));
  const [find, setFind] = useState("");
  const shown = options.filter((o) => o.label.toLowerCase().includes(find.trim().toLowerCase()));
  const total = options.reduce((n, o) => n + o.n, 0);
  const showing = options.reduce((n, o) => n + (on.has(o.value) ? o.n : 0), 0);
  const toggle = (v: string) => setOn((s) => { const n = new Set(s); if (n.has(v)) n.delete(v); else n.add(v); return n; });
  const left = Math.max(8, Math.min(x, (typeof window !== "undefined" ? window.innerWidth : 1200) - 300));
  // Kept on screen: near the bottom it moves up, as Google's does, so OK is always reachable.
  // The sales pages are drawn at 75% (CSS zoom on the root), so the screen's height is counted in the page's own units.
  const zoom = typeof window !== "undefined" ? parseFloat(getComputedStyle(document.documentElement).zoom) || 1 : 1;
  const tall = (typeof window !== "undefined" ? window.innerHeight : 800) / zoom;
  const top = Math.max(8, Math.min(y, tall - 440));
  return (
    <div className="gs-fmenu" role="dialog" aria-label={"Filter " + title} style={{ left, top, maxHeight: tall - top - 8 }} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <b>Filter by values · {title}</b>
      <div className="gs-frow">
        <button type="button" onClick={() => setOn(new Set(options.map((o) => o.value)))}>Select all · {total}</button>
        <button type="button" onClick={() => setOn(new Set())}>Clear</button>
      </div>
      <input autoFocus placeholder="Search the values" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Search the values" />
      <ul>
        {shown.map((o) => (
          <li key={o.value}>
            <label>
              <input type="checkbox" checked={on.has(o.value)} onChange={() => toggle(o.value)} />
              <span>{o.label}</span>
              <small>{o.n}</small>
            </label>
          </li>
        ))}
      </ul>
      <small className="gs-fcount">Showing {showing} of {total} leads</small>
      <div className="gs-frow">
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="button" className="gs-fok" onClick={() => onApply(on.size === options.length ? null : [...on])}>OK</button>
      </div>
    </div>
  );
}
