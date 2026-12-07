import { describe, expect, it } from "vitest";
import { matches, parseQuery, textOf } from "../query-match";

const rows = [
  { Client_Name: "Mohan Lal", Area: "Chandigarh", Zoho_Disposition: "Design Discussion" },
  { Client_Name: "Mohan Rao", Area: "Pune", Zoho_Disposition: "Lost" },
  { Client_Name: "Seema", Area: "Chandigarh", Zoho_Disposition: "Price Discussion" },
];
const find = (q: string) => rows.filter((r) => matches(textOf(r), q)).map((r) => r.Client_Name);

describe("bottom search", () => {
  it("one word finds every match", () => expect(find("mohan")).toEqual(["Mohan Lal", "Mohan Rao"]));
  it("two words narrow it down", () => expect(find("Mohan Chandigarh")).toEqual(["Mohan Lal"]));
  it("a stage name works", () => expect(find("design discussion")).toEqual(["Mohan Lal"]));
  it("quotes keep words together", () => expect(find('"price discussion" chandigarh')).toEqual(["Seema"]));
  it("minus leaves rows out", () => expect(find("mohan -lost")).toEqual(["Mohan Lal"]));
  it("empty shows all", () => expect(find("  ")).toHaveLength(3));
  it("parses", () => expect(parseQuery('a "b c" -d')).toEqual({ all: ["a", "b c"], none: ["d"] }));
});
