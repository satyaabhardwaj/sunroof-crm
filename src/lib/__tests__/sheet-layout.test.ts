import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Sheet } from "../sheet-engine";

// The Google Sheet's layout (backend/sheet/pipeline-grip.json, rebuilt 8 Dec 2026 from the owner's sheet): the CRM's
// engine must work out every one of its formulas, with no function it does not know and no broken reference.
type Cell = { v?: unknown; f?: string; s?: number };
type Tab = { name: string; cells: Record<string, Cell>; validations: { sqref: string }[] };
type Workbook = { cell: (tab: string, r: number, c: number) => unknown };
const layout: { tabs: Tab[] } = JSON.parse(readFileSync(join(__dirname, "../../../backend/sheet/pipeline-grip.json"), "utf8"));
const ref = (k: string) => {
  const m = /^([A-Z]+)(\d+)$/.exec(k)!;
  return { r: +m[2], c: Sheet.col2n(m[1]) };
};

describe("the Pipeline Grip sheet in the CRM", () => {
  const tabs = layout.tabs.map((t) => {
    let lastRow = 0;
    Object.keys(t.cells).forEach((k) => (lastRow = Math.max(lastRow, ref(k).r)));
    return { name: t.name, cells: { ...t.cells }, lastRow };
  });
  const wb = new (Sheet.Workbook as unknown as new (tabs: unknown) => Workbook)(tabs);

  it("has the Master Dashboard and every sales manager's tab, leads from row 31", () => {
    expect(layout.tabs[0].name).toBe("Master Dashboard");
    expect(layout.tabs.length).toBe(14);
    for (const t of layout.tabs.slice(1)) {
      expect(t.cells.A30?.v).toBe("S.No");
      expect(t.cells.B30?.v).toBe("Client Name");
      expect(t.validations.some((v) => v.sqref.startsWith("C11"))).toBe(true); // Select month
    }
  });

  it("works out every formula without an unknown function or a broken reference", () => {
    const bad: string[] = [];
    for (const t of layout.tabs)
      for (const [k, cell] of Object.entries(t.cells)) {
        if (!cell.f) continue;
        const { r, c } = ref(k);
        const v = wb.cell(t.name, r, c);
        if (Sheet.isErr(v) && /NAME|REF|ERROR|PARSE/i.test(String((v as { e: unknown }).e))) bad.push(`${t.name}!${k} ${(v as { e: unknown }).e}`);
      }
    expect(bad).toEqual([]);
  });
});
