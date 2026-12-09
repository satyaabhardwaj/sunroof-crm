import { describe, expect, it } from "vitest";
import { birdsEye, pct } from "../birds-eye";
import type { SalesSheet } from "../sales-data";

// One sales manager, December: two PSM leads (one marked Closed), one own lead (Zoho Closed, not marked), one open lead
// from November closing in December, one Lost.
const lead = (x: Record<string, unknown>) => ({ dealId: String(Math.random()), Client_Name: "C", ...x });
const sheet = (me: string | null): SalesSheet =>
  ({
    me,
    rows: {
      Faize: [
        lead({ Date_Given: "2026-12-02", Lead_Source: "PSM QL", Pipeline_Disposition: "Closed", Stage: "Closed", Zoho_Disposition: "Closed", Value: 500000, Closure_Week: "FY26/27 Q3 Week 9 (December)" }),
        lead({ Date_Given: "2026-12-05", Lead_Source: "PSM QL", Stage: "Price Discussion", Zoho_Disposition: "Price Discussion", Value: 300000, Closure_Week: "FY26/27 Q3 Week 10 (December)" }),
        lead({ Date_Given: "2026-12-06", Lead_Source: "SM QL", Stage: "Closed", Zoho_Disposition: "Closed", Value: 200000 }),
        lead({ Date_Given: "2026-11-20", Lead_Source: "SM QL", Stage: "Payment Awaited", Zoho_Disposition: "Payment Awaited", Value: 700000, Pipeline_Disposition: "Maybe", Closure_Week: "FY26/27 Q3 Week 11 (December)" }),
        lead({ Date_Given: "2026-12-07", Lead_Source: "PSM QL", Stage: "Lost", Zoho_Disposition: "Lost", Value: 100000 }),
      ],
    },
    targets: { Faize: { "2026-12": 2000000, "2026-11": 1000000 } },
    achieved: { Faize: { "2026-12": 500000 } },
    config: { sources: ["PSM QL", "SM QL"], openStages: ["Lead Qualification Form", "Design Discussion", "Price Discussion", "Payment Awaited"], fyStartMonth: 4, dispositions: ["Confirmed", "Closed", "Maybe", "Uncertain", "Lost"] },
    stageChoices: ["New", "Lead Qualification Form", "Design Discussion", "Price Discussion", "Payment Awaited", "Stalled", "Lost", "Closed"],
    zohoChoices: ["Design Discussion", "Price Discussion", "Payment Awaited", "Closed", "Stalled", "Lost"],
  }) as unknown as SalesSheet;
const periods = [{ id: "YTD", label: "YTD", months: ["2026-11", "2026-12"] }, { id: "month", label: "December", months: ["2026-12"] }];

describe("the bird's-eye view of a month", () => {
  it("counts the Sales Head's closures by Pipeline disposition, as the sheet does", () => {
    const b = birdsEye(sheet(null), "Faize", "2026-12", periods);
    expect(b.head).toBe(true);
    expect([b.target, b.achieved]).toEqual([2000000, 500000]);
    expect(b.total).toEqual({ ql: 4, closed: 1, value: 500000 });
    expect(b.fromPsm).toEqual({ ql: 3, closed: 1, value: 500000 });
    expect(b.fromSm).toEqual({ ql: 1, closed: 0, value: 0 }); // Zoho says Closed, but the Sales Head has not marked it
    expect(b.open).toEqual({ count: 2, value: 1000000 });
    expect(b.closingThisMonth.length).toBe(2); // open, week of closure in December
    expect(b.pipeline?.find((x) => x.label === "Maybe — this month")).toMatchObject({ count: 1, value: 700000 });
    expect(b.zohoMonth.find((x) => x.stage === "Payment Awaited")).toMatchObject({ count: 1, value: 700000 });
    expect(b.periods[0]).toMatchObject({ target: 3000000, achieved: 500000, total: { ql: 5, closed: 1, value: 500000 } });
  });

  it("counts a sales manager's closures by Pipeline disposition too, as their own page now shows it", () => {
    const b = birdsEye(sheet("Faize"), "Faize", "2026-12", periods);
    expect(b.closedBy).toBe("Pipeline disposition");
    expect(b.total).toEqual({ ql: 4, closed: 1, value: 500000 });
    expect(b.pipeline).toBeNull();
  });

  it("the Target card's deals closed are the very deals in the closed figure", () => {
    const b = birdsEye(sheet(null), "Faize", "2026-12", periods);
    expect(b.closedThisMonth.map((r) => r.Value)).toEqual([500000]);
    expect(b.closedThisMonth.reduce((n, r) => n + Number(r.Value), 0)).toBe(b.achieved);
  });

  it("writes shares as the sheet does", () => {
    expect([pct(1, 4), pct(2, 3), pct(1, 0)]).toEqual(["25%", "67%", "–"]);
  });
});
