import { describe, expect, it } from "vitest";
import { CHECKLIST_PROVISIONAL, fromLines, missing, toLines } from "@/lib/measurement-checklist";

describe("measurement checklist (provisional, from Zoho fields)", () => {
  it("is still flagged until Manish confirms the list", () => {
    expect(CHECKLIST_PROVISIONAL).toBe(true);
  });
  it("needs measurements, floor and number of areas", () => {
    expect(missing({})).toEqual(["Site measurements", "Floor", "Number of unique areas"]);
    expect(missing({ measurements: "12 x 18 ft", floor: "Terrace", areas: "2" })).toEqual([]);
  });
  it("saves as Label: value lines plus free notes, and reads them back", () => {
    const lines = toLines({ measurements: "12 x 18 ft", floor: "Terrace", areas: "2", video: "Yes" }, "Parapet 3 ft\n\n");
    expect(lines).toEqual(["Site measurements: 12 x 18 ft", "Floor: Terrace", "Number of unique areas: 2", "Site video taken: Yes", "Parapet 3 ft"]);
    expect(fromLines(lines, {})).toEqual({ values: { measurements: "12 x 18 ft", floor: "Terrace", areas: "2", video: "Yes" }, notes: "Parapet 3 ft" });
  });
  it("prefills from what Zoho already had, without overriding what was typed", () => {
    const got = fromLines(["Floor: 2nd"], { site: { floor: "Terrace", areas: 3, map: "https://maps.app.goo.gl/x" } });
    expect(got.values).toEqual({ floor: "2nd", areas: "3", map: "https://maps.app.goo.gl/x" });
  });
});
