import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Sheet } from "../sheet-engine";

/**
 * Formula for formula against Google (owner, 8 Dec 2026: "word to word, formula to formula"): the owner's Pipeline Grip
 * sheet as Google exported it holds, beside each of its 2,996 formulas, the value Google worked out. The CRM's engine
 * works out the same formula on the same cells on the same day, and must give the same value, cell by cell.
 */
type Cell = { v?: unknown; f?: string };
type Fixture = { exported: string; tabs: { name: string; cells: Record<string, Cell> }[] };
type Workbook = { cell: (tab: string, r: number, c: number) => unknown };

const fx: Fixture = JSON.parse(readFileSync(join(__dirname, "fixtures/pipeline-grip-google.json"), "utf8"));
const at = (k: string) => {
  const m = /^([A-Z]+)(\d+)$/.exec(k)!;
  return { r: +m[2], c: Sheet.col2n(m[1]) };
};

/** Google's value and the engine's, as the sheet shows them: numbers to 6 significant places, errors by name, blank = "". */
export function same(google: unknown, ours: unknown): boolean {
  const shown = (v: unknown) => (Sheet.isErr(v) ? (v as { e: string }).e : v == null ? "" : v);
  const g = shown(google), o = shown(ours);
  if (typeof g === "number" && typeof o === "number") return Math.abs(g - o) <= 1e-6 * Math.max(1, Math.abs(g));
  if (typeof g === "number" && typeof o === "boolean") return g === (o ? 1 : 0);
  if (typeof g === "boolean" || typeof o === "boolean") return String(g).toUpperCase() === String(o).toUpperCase();
  return String(g) === String(o);
}

const formulas = fx.tabs.flatMap((t) => Object.entries(t.cells).filter(([, c]) => c.f).map(([k, c]) => [`${t.name}!${k}`, t.name, k, c] as const));

describe("every formula of the owner's Google Sheet, against Google's own value", () => {
  let wb: Workbook;
  beforeAll(() => {
    // Google worked the sheet out on the day it was exported (TODAY() = that day, in India).
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(fx.exported + "T12:00:00+05:30"));
    const tabs = fx.tabs.map((t) => {
      const cells: Record<string, Cell & { input?: boolean }> = {};
      let lastRow = 0;
      for (const [k, c] of Object.entries(t.cells)) {
        cells[k] = c.f ? { f: c.f } : { v: c.v, input: true };
        lastRow = Math.max(lastRow, at(k).r);
      }
      return { name: t.name, cells, lastRow };
    });
    wb = new (Sheet.Workbook as unknown as new (tabs: unknown) => Workbook)(tabs);
  });
  afterAll(() => vi.useRealTimers());

  it("has every formula of the sheet", () => expect(formulas.length).toBe(2996)); // the 9 Dec 2026 export

  it.each(formulas)("%s", (_name, tab, k, cell) => {
    const { r, c } = at(k);
    const ours = wb.cell(tab, r, c);
    expect(same(cell.v, ours), `=${cell.f}\nGoogle: ${JSON.stringify(cell.v)}\nCRM:    ${JSON.stringify(ours)}`).toBe(true);
  });
});
