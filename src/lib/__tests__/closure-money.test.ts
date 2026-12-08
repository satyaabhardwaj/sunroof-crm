import { describe, expect, it } from "vitest";
import { autoFields, moneyFlow } from "../closure-money";

const TAX = { "TAX@18": 18, "VAT@5": 5, "No Tax": 0 };

describe("the closure form's money flow", () => {
  // Same example as backend/tests/test_closure_earlier.py: the two sides must agree.
  const values = {
    Details_Offer_Price: 500000, Order_Amount: 450000, Management_Discount: 50000, Accessories: 6, Tax_Type: "TAX@18",
    Architect_Involved: "Yes", Architect_Commission: 5, Selected_Milestone: "25 · 25 · 25 · 25", Details_Advance_Paid: 100000, Freight: 50000,
  };
  const f = moneyFlow(values, TAX);

  it("splits the order into bank (with GST) and cash / PDC (with accessories)", () => {
    expect(f.discount).toBe(50000);
    expect(f.bankBase).toBe(400000);
    expect(f.gst).toBe(72000);
    expect(f.bank).toBe(472000);
    expect(f.accessories).toBe(3000);
    expect(f.cash).toBe(53000);
    expect(f.inflow).toBe(525000);
  });

  it("takes GST and the architect's commission out as outflow", () => {
    expect(f.commission).toBe(22500);
    expect(f.outflow).toBe(94500);
    expect(f.net).toBe(430500);
    expect(f.toCollect).toBe(425000);
  });

  it("shares the bank part over the plan and fills the price breakdown", () => {
    expect(f.milestones.map((m) => m.bank)).toEqual([118000, 118000, 118000, 118000]);
    expect(autoFields(f)).toEqual({ Details_Final_Price: 450000, Details_Discount: 50000, Details_GST: 72000, Details_Prod_Payment: 118000, Details_Reqd_Dispatch: 236000 });
  });

  it("charges no GST without a tax and no commission without an architect", () => {
    const g = moneyFlow({ ...values, Tax_Type: "No Tax", Architect_Involved: "No" }, TAX);
    expect(g.gst).toBe(0);
    expect(g.commission).toBe(0);
    expect(g.net).toBe(g.inflow);
  });
});
