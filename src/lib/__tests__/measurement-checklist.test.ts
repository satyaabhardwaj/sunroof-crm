import { describe, expect, it } from "vitest";
import { ALL_ITEMS, CHECKLIST_PROVISIONAL, SIGN_OFF, fromLines, missing, toLines } from "@/lib/measurement-checklist";

describe("site measurement checklist (owner's PDF, 17 Nov)", () => {
  it("is the real list now, with every PDF section's items", () => {
    expect(CHECKLIST_PROVISIONAL).toBe(false);
    expect(ALL_ITEMS.length).toBe(36);
    expect(ALL_ITEMS.some((i) => /site measurements/i.test(i.label))).toBe(false); // removed in the meeting
  });
  it("only the Google Maps location is a required field (uploads are checked separately)", () => {
    expect(missing({})).toEqual(["Google Maps location"]);
    expect(missing({ "1.map": { value: "https://maps.app.goo.gl/x", remark: "" } })).toEqual([]);
  });
  it("saves as plain lines and reads them back, sign-off included", () => {
    const values = { "1.map": { value: "https://maps.app.goo.gl/x", remark: "" }, "4.1": { value: "Y", remark: "2.1 m" }, "9.5": { value: "", remark: "Basement only" } };
    const lines = toLines(values, "Parapet 3 ft", true);
    expect(lines).toEqual([
      "Google Maps location: https://maps.app.goo.gl/x",
      "4.1 Door lintel level recorded: Y · 2.1 m",
      "9.5 Parking for the vehicle near the site: — · Basement only",
      "Parapet 3 ft",
      SIGN_OFF,
    ]);
    expect(fromLines(lines, {})).toEqual({ values, notes: "Parapet 3 ft", signed: true });
  });
  it("prefills floor, map and site contact from what the order already has", () => {
    const got = fromLines([], { site: { floor: "Terrace", map: "https://maps.app.goo.gl/y" }, pocPhone: "98100 00000" });
    expect(got.values["1.floor"].value).toBe("Terrace");
    expect(got.values["1.map"].value).toBe("https://maps.app.goo.gl/y");
    expect(got.values["1.contact"].value).toBe("98100 00000");
  });
});
