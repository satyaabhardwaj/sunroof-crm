import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { colName, csv, xlsx } from "../xlsx-write";

describe("the sheet's download", () => {
  it("writes a real .xlsx: one worksheet per tab, numbers and text in place", () => {
    const out = unzipSync(xlsx([{ name: "Master Dashboard", rows: [["Target", 8000000], [null, "Agha <Faize> & co"]], widths: [20, 12] }, { name: "Agha Faize", rows: [["S.No"]] }]));
    expect(Object.keys(out)).toContain("xl/worksheets/sheet2.xml");
    expect(strFromU8(out["xl/workbook.xml"])).toContain('name="Master Dashboard"');
    const ws = strFromU8(out["xl/worksheets/sheet1.xml"]);
    expect(ws).toContain('<c r="B1"><v>8000000</v></c>');
    expect(ws).toContain("Agha &lt;Faize&gt; &amp; co");
    expect(ws).toContain('<col min="1" max="1" width="20.00"');
  });

  it("names columns as a sheet does and keeps sheet names Excel can open", () => {
    expect([colName(1), colName(26), colName(27), colName(33)]).toEqual(["A", "Z", "AA", "AG"]);
    const wb = strFromU8(unzipSync(xlsx([{ name: "A/B: tab", rows: [] }, { name: "a/b: tab", rows: [] }]))["xl/workbook.xml"]);
    expect(wb).toContain('name="A B  tab"');
    expect(wb).toContain('name="a B  tab 2"'.replace("a B", "a b"));
  });

  it("writes CSV that Excel reads (BOM, quotes)", () => {
    expect(csv([["Name", "Value"], ['Mohan, "Chandigarh"', 100000]])).toBe('﻿Name,Value\r\n"Mohan, ""Chandigarh""",100000');
  });
});
