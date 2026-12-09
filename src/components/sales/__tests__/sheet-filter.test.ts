import { describe, expect, it } from "vitest";
import { BLANK, filterOptions, passes } from "../sheet-filter";

const leads = [
  { Client_Name: "A", Date_Given: "2026-12-04", Pipeline_Disposition: "Maybe", Zoho_Disposition: "Price Discussion", Value: 400000 },
  { Client_Name: "B", Date_Given: "2026-12-20", Pipeline_Disposition: null, Zoho_Disposition: "New", Value: null },
  { Client_Name: "C", Date_Given: "2026-11-02", Pipeline_Disposition: "Closed", Zoho_Disposition: "Closed", Value: 1200000 },
];
const labels = { New: "New - Not Contacted", "Price Discussion": "Price Discussion - Maybe", Closed: "Closed - Closed" };

describe("the Master Sheet's column filters", () => {
  it("groups the date of qualification by month, newest first", () => {
    expect(filterOptions(leads, "Date_Given")).toEqual([
      { value: "2026-12", label: "December 2026", n: 2 },
      { value: "2026-11", label: "November 2026", n: 1 },
    ]);
  });
  it("lists the sheet's own Zoho labels and puts blanks last", () => {
    expect(filterOptions(leads, "Zoho_Disposition", labels).map((o) => o.label)).toEqual(["Closed - Closed", "New - Not Contacted", "Price Discussion - Maybe"]);
    expect(filterOptions(leads, "Pipeline_Disposition").at(-1)).toEqual({ value: BLANK, label: BLANK, n: 1 });
    expect(filterOptions(leads, "Value").map((o) => o.label)).toEqual(["₹12,00,000", "₹4,00,000", BLANK]);
  });
  it("lets through only the values ticked, in every filtered column at once", () => {
    const dec = { Date_Given: ["2026-12"] };
    expect(leads.filter((l) => passes(l, dec)).map((l) => l.Client_Name)).toEqual(["A", "B"]);
    expect(leads.filter((l) => passes(l, { ...dec, Pipeline_Disposition: [BLANK] })).map((l) => l.Client_Name)).toEqual(["B"]);
    expect(leads.filter((l) => passes(l, {})).length).toBe(3);
  });
});

describe("a column with a dropdown", () => {
  it("lists every choice in the dropdown's order, a choice no lead has at 0, blanks last", () => {
    const leads = [{ Pipeline_Disposition: "Lost" }, { Pipeline_Disposition: null }, { Pipeline_Disposition: "Lost" }];
    const o = filterOptions(leads, "Pipeline_Disposition", {}, ["New - Not Contacted", "Confirmed", "Closed", "Lost"]);
    expect(o.map((x) => [x.value, x.n])).toEqual([["New - Not Contacted", 0], ["Confirmed", 0], ["Closed", 0], ["Lost", 2], [BLANK, 1]]);
  });
});
