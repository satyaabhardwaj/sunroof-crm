import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fyOrder, monthView, periodTable, type SheetLead } from "../sm-sheet";

/**
 * The owner's Google Sheet as exported (src/lib/__tests__/fixtures/pipeline-grip-google.json, Google's own values beside
 * each formula): every sales manager's period table, bird's-eye view, Pipeline disposition and Zoho disposition worked
 * out by sm-sheet.ts from the same lead rows and targets must give Google's figures, cell by cell, on the export day.
 */
type Cell = { v?: unknown; f?: string };
const fx: { exported: string; tabs: { name: string; cells: Record<string, Cell> }[] } = JSON.parse(
  readFileSync(join(__dirname, "../../../lib/__tests__/fixtures/pipeline-grip-google.json"), "utf8"),
);
const today = new Date(fx.exported + "T12:00:00");
const v = (cells: Record<string, Cell>, ref: string) => cells[ref]?.v;
const serial = (n: unknown) => (typeof n === "number" ? new Date(Date.UTC(1899, 11, 30) + n * 86400000).toISOString().slice(0, 10) : null);

const master = fx.tabs.find((t) => t.name === "Master Dashboard")!.cells;
const cols = ["U", "V", "W", "X", "Y", "Z", "AA", "AB", "AC", "AD", "AE", "AF"];
const fyYear = 2026;
const monthKey = (name: string) => {
  const i = fyOrder().indexOf(name);
  const d = new Date(fyYear, 3 + i, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
function targetsOf(sm: string) {
  for (let r = 6; r <= 18; r++) {
    if (v(master, "T" + r) !== sm) continue;
    return Object.fromEntries(cols.map((c) => [monthKey(String(v(master, c + "5"))), Number(v(master, c + r)) || 0]));
  }
  return {};
}
function leadsOf(cells: Record<string, Cell>): SheetLead[] {
  const out: SheetLead[] = [];
  for (let r = 31; r < 1100; r++) {
    if (v(cells, "B" + r) == null && v(cells, "C" + r) == null) continue;
    const s = (c: string) => (v(cells, c + r) == null || v(cells, c + r) === "" ? null : String(v(cells, c + r)));
    out.push({ date: serial(v(cells, "C" + r)), disp: s("D"), zoho: s("E"), value: typeof v(cells, "F" + r) === "number" ? (v(cells, "F" + r) as number) : null, week: s("G"), source: s("H") });
  }
  return out;
}
const same = (google: unknown, ours: number | null) => (google === "–" || google == null ? ours === null || ours === 0 : Math.abs(Number(google) - (ours ?? NaN)) < 1e-6 * Math.max(1, Math.abs(Number(google))));
const smTabs = fx.tabs.filter((t) => t.name !== "Master Dashboard");
const zohoLabels = ["Design Discussion - Maybe", "Price Discussion - Maybe", "Payment Awaited - Confirmed", "Closed - Closed", "Stalled - Uncertain", "Lost - Lost", "New - Not Contacted"];

describe("a sales manager's tab, worked out as the sheet does", () => {
  it.each(smTabs.map((t) => [t.name, t] as const))("%s: the period table (rows 3–8)", (_n, tab) => {
    const rows = periodTable(leadsOf(tab.cells), targetsOf(tab.name), today);
    const at: [string, (r: (typeof rows)[number]) => number | null][] = [
      ["C", (r) => r.target], ["D", (r) => r.achieved], ["E", (r) => r.achievedPct], ["F", (r) => r.ql], ["G", (r) => r.closed], ["H", (r) => r.conversion], ["I", (r) => r.aov],
      ["J", (r) => r.psm.achieved], ["K", (r) => r.psm.ql], ["L", (r) => r.psm.closed], ["M", (r) => r.psm.conversion], ["N", (r) => r.psm.aov],
      ["O", (r) => r.sm.achieved], ["P", (r) => r.sm.ql], ["Q", (r) => r.sm.closed], ["R", (r) => r.sm.conversion], ["S", (r) => r.sm.aov],
    ];
    rows.forEach((row, i) => at.forEach(([col, get]) => expect(same(v(tab.cells, col + (3 + i)), get(row)), `${tab.name}!${col}${3 + i}: Google ${String(v(tab.cells, col + (3 + i)))}, ours ${get(row)}`).toBe(true)));
  });

  it.each(smTabs.map((t) => [t.name, t] as const))("%s: bird's-eye view, Pipeline and Zoho disposition (rows 12–28)", (_n, tab) => {
    const month = monthKey(String(v(tab.cells, "C11")));
    const m = monthView(leadsOf(tab.cells), targetsOf(tab.name), month, zohoLabels);
    const b = m.birdsEye;
    const eye: [string, number | null][] = [
      ["C15", b.target], ["C16", b.achieved], ["C17", b.psm.ql], ["C18", b.psm.closures], ["C19", b.psm.value], ["C20", b.sm.ql], ["C21", b.sm.closures], ["C22", b.sm.value],
      ["C23", b.total.ql], ["C24", b.total.closures], ["C25", b.total.value], ["C26", b.conversion.total], ["C27", b.conversion.psm], ["C28", b.conversion.sm],
    ];
    eye.forEach(([ref, ours]) => expect(same(v(tab.cells, ref), ours), `${tab.name}!${ref}`).toBe(true));
    m.grip.forEach((g, i) => {
      expect(String(v(tab.cells, "E" + (14 + i)))).toBe(g.label);
      expect(same(v(tab.cells, "F" + (14 + i)), g.count) && same(v(tab.cells, "G" + (14 + i)), g.value), `${tab.name} ${g.label}`).toBe(true);
    });
    m.zoho.forEach((z, i) => {
      expect(String(v(tab.cells, "I" + (14 + i)))).toBe(z.label);
      expect(same(v(tab.cells, "J" + (14 + i)), z.count) && same(v(tab.cells, "K" + (14 + i)), z.value), `${tab.name} ${z.label}`).toBe(true);
    });
  });
});
