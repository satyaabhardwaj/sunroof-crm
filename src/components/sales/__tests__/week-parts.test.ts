import { describe, expect, it } from "vitest";
import { weekParts } from "../disposition-dialog";

describe("the sheet's weeks as year, quarter, month and week", () => {
  it("reads each part and skips anything else", () => {
    expect(weekParts(["FY26/27 Q3 Week 9 (December)", "next week"])).toEqual([
      { value: "FY26/27 Q3 Week 9 (December)", year: "FY26/27", quarter: "Q3", week: 9, month: "December" },
    ]);
  });
});
