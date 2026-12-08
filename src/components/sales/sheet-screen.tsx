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
import { ClosureDialog } from "./closure-dialog";
import { useStageMove } from "./stage-dialog";
import { BottomSearch } from "./bottom-search";
import { LeadSheet } from "./lead-sheet";
import { useSalesSearch } from "@/hooks/use-sales-search";
import { matches, parseQuery, textOf } from "@/lib/query-match";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Cell = { v?: any; f?: string; s?: number; input?: boolean; edited?: string; target?: { smId: string; month: string } };
type Lead = Record<string, any> & { dealId: string };
type Data = {
  layout: { styles: any[]; dxfs: any[]; tabs: any[] };
  config: { masterTab: string; dataFirstRow: number; dataColumns: Record<string, string>; dateColumns: string[]; numberColumns: string[]; targets: { names: string; months: string }; fyStartMonth: number; dispositions: string[] };
  smIds: Record<string, string>;
  rows: Record<string, Lead[]>;
  targets: Record<string, Record<string, number>>;
  edits: Record<string, string>;
  canEdit: boolean;
  fyStart: string;
  zohoChoices: string[];
  pushMode: string;
};

const api = createApiClient();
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
  const failed = q.error ?? lay.error;
  if (failed) return <ErrorState message={apiError(failed)} onRetry={() => { q.refetch(); lay.refetch(); }} />;
  if (!data) return <SkeletonList rows={10} label="Opening the sheet" />;
  return (
    <SheetView
      data={data}
      tabName={tabName}
      setTabName={setTabName}
      picks={picks}
      setPicks={setPicks}
      reload={() => qc.invalidateQueries({ queryKey: ["sales-sheet"] })}
    />
  );
}

function SheetView({ data, tabName, setTabName, picks, setPicks, reload }: { data: Data; tabName: string | null; setTabName: (t: string) => void; picks: Record<string, string>; setPicks: (p: Record<string, string>) => void; reload: () => Promise<void> }) {
  const { layout, config: sc } = data;
  const cur = layout.tabs.find((t) => t.name === tabName) || layout.tabs[0];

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
        leads.forEach((lead, i) => {
          const row = sc.dataFirstRow + i;
          leadRows[t.name][row] = lead;
          Object.entries(sc.dataColumns).forEach(([col, key]) => {
            let v: any = key === "#" ? i + 1 : lead[key];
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
      }
      Object.entries(data.edits).forEach(([k, raw]) => {
        const i = k.indexOf("!");
        if (k.slice(0, i) !== t.name) return;
        const ref = k.slice(i + 1), base = cells[ref] || {};
        if (base.target || (base.input && leadRows[t.name]?.[cellRef(ref).r])) return;
        cells[ref] = raw[0] === "=" ? { s: base.s, f: raw.slice(1), edited: raw } : { s: base.s, v: literal(raw), input: true, edited: raw };
        out.lastRow = Math.max(out.lastRow, cellRef(ref).r);
      });
      Object.entries(picks).forEach(([k, v]) => {
        const i = k.indexOf("!");
        if (k.slice(0, i) === t.name) {
          const ref = k.slice(i + 1);
          cells[ref] = { ...cells[ref], v, input: true };
        }
      });
      return out;
    });
    return { wb: new Sheet.Workbook(tabs) as any, leadRows };
  }, [layout, data, sc, picks, fyMonths]);

  const T = wb.tabs[cur.name];
  const rows = leadRows[cur.name] || {};
  // The bottom search: lead rows that don't match are hidden (the formulas still count every row).
  const search = useSalesSearch((s) => s.q);
  const query = useMemo(() => parseQuery(search), [search]);
  const searching = query.all.length + query.none.length > 0;
  const hits = useMemo(() => {
    if (!searching) return null;
    const out: { tab: string; lead: Lead }[] = [];
    Object.entries(data.rows).forEach(([tab, leads]) => leads.forEach((lead) => matches(textOf(lead) + " " + tab, query) && out.push({ tab, lead })));
    return out;
  }, [data.rows, query, searching]);
  const hidden = (r: number) => searching && !!rows[r] && !matches(textOf(rows[r]) + " " + cur.name, query);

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
  const vals = useMemo(() => (cur.validations || []).map((v: any) => ({ rg: rangeOf(v.sqref), list: v.list })), [cur]);
  const cfs = useMemo(() => (cur.cf || []).map((x: any) => ({ rg: rangeOf(x.sqref), ...x })), [cur]);
  const frozen = cur.frozenRows || 0;
  const colW = (c: number) => Math.round(((cur.cols || {})[c] || cur.defaultColWidth || 12.63) * PX_PER_W);
  const rowH = (r: number) => Math.round(((cur.rows || {})[r] || cur.defaultRowHeight || 15.75) * PX_PER_PT);

  const valueOf = (r: number, c: number) => {
    const cell: Cell = T.cells[Sheet.n2col(c) + r] || {};
    return cell.f != null && !cell.input ? wb.cell(cur.name, r, c) : cell.v === undefined ? null : cell.v;
  };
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
    if (key === "Zoho_Disposition") return data.zohoChoices;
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
  const [editing, setEditing] = useState<{ r: number; c: number; initial: string | null } | null>(null);
  const [fxText, setFxText] = useState("");
  const undo = useRef<{ tab: string; r: number; c: number; before: string; after: string }[]>([]);
  const redo = useRef<typeof undo.current>([]);
  const gridRef = useRef<HTMLDivElement>(null);
  const [closing, setClosing] = useState<string | null>(null);
  const stage = useStageMove(() => undefined); // commit() reloads after it
  const [openLead, setOpenLead] = useState<(Lead & { sm: string }) | null>(null);
  useEffect(() => setSel({ r: frozen + 1, c: 2 }), [cur.name, frozen]);
  useEffect(() => setFxText(rawOf(sel.r, sel.c)), [sel, wb]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    gridRef.current?.querySelector(`td[data-r="${sel.r}"][data-c="${sel.c}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [sel]);

  const select = (r: number, c: number) => setSel({ r: Math.max(1, Math.min(maxR, r)), c: Math.max(1, Math.min(maxC, c)) });
  const move = (dr: number, dc: number) => {
    let r = sel.r + dr, c = sel.c + dc;
    while (covered[r + "," + c] && r >= 1 && c >= 1 && r <= maxR && c <= maxC) {
      r += dr;
      c += dc;
    }
    select(r, c);
  };

  async function commit(r: number, c: number, raw: string, record = true) {
    const col = Sheet.n2col(c), ref = col + r, cell: Cell = T.cells[ref] || {}, lead = rows[r], key = lead ? sc.dataColumns[col] : null, prev = rawOf(r, c);
    raw = raw ?? "";
    if (raw === prev) return;
    try {
      if (!data.canEdit) throw new Error("Only the Sales Head can change the sheet");
      if (lead && key) {
        if (key === "#") throw new Error("S.No fills itself");
        if (FROM_ZOHO[key]) throw new Error(`${FROM_ZOHO[key][0].toUpperCase() + FROM_ZOHO[key].slice(1)} comes from Zoho`);
        if (!LEAD_EDITABLE.includes(key)) throw new Error("This column comes from Zoho");
        if (key === "Zoho_Disposition" && raw.trim() === "Closed") {
          // Closing an order is the closure form, as in Zoho: the form opens, the deal closes when it is saved.
          setClosing(lead.dealId);
          return;
        }
        if (key === "Zoho_Disposition" && raw.trim()) {
          // A stage move asks what Zoho's flow asks on it (follow-up, dead reason…); cancelled = nothing changes.
          if (!(await stage.move({ dealId: lead.dealId, name: String(lead.Client_Name ?? "Lead"), value: raw.trim() }))) return;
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
      const st = layout.styles[(T.cells[Sheet.n2col(sel.c) + sel.r] || {}).s];
      navigator.clipboard?.writeText(Sheet.format(valueOf(sel.r, sel.c), st ? st.fmt : "General")).then(() => toast(`Copied ${Sheet.n2col(sel.c)}${sel.r}`));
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
      move(...moves[k]);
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
      commit(sel.r, sel.c, "");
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
  for (let r = 1; r <= maxR; r++) {
    if (hidden(r)) continue;
    const lead = rows[r];
    const tds: React.ReactNode[] = [
      <th key="n" className={"gs-rownum" + (sel.r === r ? " gs-hl" : "") + (lead ? " gs-open" : "")} data-r={r} title={lead ? `Open ${lead.Client_Name ?? "the lead"}: Zoho journey, payments, closure form` : undefined}>
        {lead ? (
          <button type="button" onClick={() => setOpenLead({ ...lead, sm: cur.name })} aria-label={`Open ${lead.Client_Name ?? "lead"}`}>
            {r}
          </button>
        ) : (
          r
        )}
      </th>,
    ];
    for (let c = 1; c <= maxC; c++) {
      if (covered[r + "," + c]) continue;
      const ref = Sheet.n2col(c) + r, cell: Cell = T.cells[ref] || {}, st = layout.styles[cell.s as number] || null;
      const v = valueOf(r, c);
      const g = merges.find((m) => m.r1 === r && m.c1 === c);
      const text = Sheet.format(v, st ? st.fmt : "General");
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
          className={[cls, isSel ? "gs-sel" : "", isEdit ? "gs-editing" : ""].join(" ").trim() || undefined}
          style={styleOf(st, cfStyle(r, c, v), v)}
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
  return (
    <div className="gs">
      <div className="gs-bar">
        <b>Master Sheet</b>
        <small>The Google Sheet&rsquo;s own formulas, live on the CRM&rsquo;s leads. A change here shows on every sales manager&rsquo;s page.</small>
        {cur.name !== data.config.masterTab && (
          <a className="gs-smlink" href={"/sales-head/sm?sm=" + encodeURIComponent(cur.name)}>
            Open {cur.name}&rsquo;s page →
          </a>
        )}
        {hasPicks && (
          <button className="text-footnote text-primary underline" onClick={() => setPicks({})}>
            Reset dropdowns
          </button>
        )}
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
        onKeyDown={onKey}
        onPaste={onPaste}
        onMouseDown={(e) => {
          const td = (e.target as HTMLElement).closest("td[data-r]") as HTMLElement | null;
          // A click on another cell closes an open dropdown editor without changing anything.
          if (editing && !(e.target as HTMLElement).classList.contains("gs-editor") && td && (+td.dataset.r! !== editing.r || +td.dataset.c! !== editing.c)) setEditing(null);
          if (!td || (e.target as HTMLElement).tagName === "SELECT" || (e.target as HTMLElement).classList.contains("gs-editor")) return;
          select(+td.dataset.r!, +td.dataset.c!);
          // The second click of a double-click opens the editor: leave focus to it.
          if (e.detail < 2) setTimeout(() => gridRef.current?.focus({ preventScroll: true }), 0);
        }}
        onDoubleClick={(e) => {
          const td = (e.target as HTMLElement).closest("td[data-r]") as HTMLElement | null;
          if (!td || (e.target as HTMLElement).closest("select")) return;
          const at = { r: +td.dataset.r!, c: +td.dataset.c! };
          setSel(at);
          setEditing({ ...at, initial: null });
        }}
      >
        <table className="gs-grid" style={{ width }}>
          <colgroup>
            <col style={{ width: 46 }} />
            {Array.from({ length: maxC }, (_, i) => (
              <col key={i} style={{ width: colW(i + 1) }} />
            ))}
          </colgroup>
          <thead>
            <tr className="gs-colhead">
              <th className="gs-corner" />
              {Array.from({ length: maxC }, (_, i) => (
                <th key={i} className={sel.c === i + 1 ? "gs-hl" : undefined}>
                  {Sheet.n2col(i + 1)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>{body}</tbody>
        </table>
      </div>
      <ClosureDialog dealId={closing} onClose={() => setClosing(null)} onSaved={() => reload()} />
      {stage.dialog}
      <LeadSheet lead={openLead} onClose={() => setOpenLead(null)} onSaved={() => reload()} />
      {hits && cur.name === sc.masterTab && (
        <div className="gs-hits" role="region" aria-label="Leads that match the search">
          <p className="text-footnote text-muted-foreground">{hits.length} leads match. The Master tab has no lead rows; open one to see it on its SM tab.</p>
          <ul>
            {hits.slice(0, 60).map(({ tab, lead }) => (
              <li key={tab + lead.dealId}>
                <button onClick={() => setTabName(tab)}>
                  <b>{lead.Client_Name ?? "—"}</b>
                  <span>{[lead.Area, lead.Zoho_Disposition, tab].filter(Boolean).join(" · ")}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <BottomSearch count={hits?.filter((h) => h.tab === cur.name || cur.name === sc.masterTab).length} total={cur.name === sc.masterTab ? undefined : Object.keys(rows).length} />
      <nav className="gs-tabs" aria-label="Sheets">
        {tabs.map((t: any) => (
          <button key={t.name} aria-pressed={t.name === cur.name} onClick={() => setTabName(t.name)}>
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
