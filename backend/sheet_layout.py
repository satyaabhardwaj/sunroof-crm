"""Turn the Pipeline Grip Tracker Google Sheet (exported .xlsx) into the layout the CRM's Sheet page draws.

    python -m backend.sheet_layout <the sheet exported as .xlsx>
    (export: https://docs.google.com/spreadsheets/d/<sheet id>/export?format=xlsx; reads the file only)

Writes backend/sheet/pipeline-grip.json (moved here from the prototype's tools/build_sheet_template.py, 8 Dec 2026): every tab with its cells (cached value + the sheet's own formula), styles
(font, fill, borders, alignment, number format), merges, column widths, row heights, frozen rows, dropdowns (data
validations) and colour rules (conditional formatting). The sales managers' lead rows (row 31 down) are not kept:
the CRM fills them from its own leads, with row 31's look (config sheet.dataRows). Re-run after the sheet changes.
"""
import json
import os
import re
import sys
import zipfile
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.abspath(__file__))  # backend/
N = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main", "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships"}
M = "{%s}" % N["m"]
BUILTIN = {0: "General", 1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 9: "0%", 10: "0.00%", 14: "d mmm yyyy", 22: "d mmm yyyy h:mm"}
THEME = {0: "FFFFFF", 1: "000000", 2: "E7E6E6", 3: "44546A", 4: "4472C4", 5: "ED7D31", 6: "A5A5A5", 7: "FFC000", 8: "5B9BD5", 9: "70AD47"}


def color(el):
    if el is None:
        return None
    if el.get("rgb"):
        return "#" + el.get("rgb")[-6:]
    if el.get("theme") is not None:
        return "#" + THEME.get(int(el.get("theme")), "000000")
    return None


def font(f):
    if f is None:
        return {}
    out = {}
    for tag in ("b", "i", "u"):
        if f.find("m:" + tag, N) is not None:
            out[tag] = 1
    sz = f.find("m:sz", N)
    if sz is not None:
        out["sz"] = float(sz.get("val"))
    c = color(f.find("m:color", N))
    if c:
        out["c"] = c
    return out


def fill(f):
    if f is None:
        return None
    p = f.find("m:patternFill", N)
    if p is None or p.get("patternType") in (None, "none"):
        return None
    return color(p.find("m:fgColor", N)) or color(p.find("m:bgColor", N))


def border(b):
    if b is None:
        return {}
    out = {}
    for side, k in (("left", "l"), ("right", "r"), ("top", "t"), ("bottom", "b")):
        e = b.find("m:" + side, N)
        if e is not None and e.get("style"):
            out[k] = [e.get("style"), color(e.find("m:color", N)) or "#000000"]
    return out


def col2n(s):
    n = 0
    for ch in s:
        n = n * 26 + ord(ch) - 64
    return n


def n2col(n):
    s = ""
    while n > 0:
        n, m = divmod(n - 1, 26)
        s = chr(65 + m) + s
    return s


REF = re.compile(r"(\$?)([A-Z]{1,3})(\$?)(\d+)(?![A-Za-z0-9_(])")


def shift_formula(f, dr, dc):
    """A shared formula moved by (dr, dc): relative references move, $-anchored ones stay; text in quotes is left alone."""
    out, parts = [], re.split(r'("(?:[^"]|"")*")', f)
    for i, part in enumerate(parts):
        if i % 2:
            out.append(part)
            continue
        def move(m):
            # Skip things that only look like references (e.g. inside a tab name, already handled by quoting).
            c = m.group(2) if m.group(1) else n2col(col2n(m.group(2)) + dc)
            r = m.group(4) if m.group(3) else str(int(m.group(4)) + dr)
            return m.group(1) + c + m.group(3) + r
        out.append(REF.sub(move, part))
    return "".join(out)


def main(path):
    z = zipfile.ZipFile(path)
    ss = []
    if "xl/sharedStrings.xml" in z.namelist():
        for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", N):
            ss.append("".join(t.text or "" for t in si.iter(M + "t")))
    st = ET.fromstring(z.read("xl/styles.xml"))
    fmts = dict(BUILTIN)
    for nf in st.findall("m:numFmts/m:numFmt", N):
        fmts[int(nf.get("numFmtId"))] = nf.get("formatCode")
    fonts = [font(f) for f in st.findall("m:fonts/m:font", N)]
    fills = [fill(f) for f in st.findall("m:fills/m:fill", N)]
    borders = [border(b) for b in st.findall("m:borders/m:border", N)]
    styles = []
    for xf in st.findall("m:cellXfs/m:xf", N):
        s = {"font": fonts[int(xf.get("fontId", 0))], "fill": fills[int(xf.get("fillId", 0))], "border": borders[int(xf.get("borderId", 0))],
             "fmt": fmts.get(int(xf.get("numFmtId", 0)), "General")}
        al = xf.find("m:alignment", N)
        if al is not None:
            for k in ("horizontal", "vertical"):
                if al.get(k):
                    s[k[0]] = al.get(k)
            if al.get("wrapText") == "1":
                s["wrap"] = 1
        styles.append(s)
    dxfs = [{"font": font(d.find("m:font", N)), "fill": fill(d.find("m:fill", N))} for d in st.findall("m:dxfs/m:dxf", N)]

    wb = ET.fromstring(z.read("xl/workbook.xml"))
    rels = {r.get("Id"): r.get("Target") for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))}
    tabs = []
    for sh in wb.find("m:sheets", N):
        name = sh.get("name")
        target = rels[sh.get("{%s}id" % N["r"])].lstrip("/")
        target = target if target.startswith("xl/") else "xl/" + target
        root = ET.fromstring(z.read(target))
        fmt = root.find("m:sheetFormatPr", N)
        tab = {"name": name, "defaultColWidth": float((fmt.get("defaultColWidth") if fmt is not None else None) or 12.63),
               "defaultRowHeight": float((fmt.get("defaultRowHeight") if fmt is not None else None) or 15.75), "cols": {}, "rows": {}, "cells": {}}
        for c in root.findall("m:cols/m:col", N):
            for i in range(int(c.get("min")), int(c.get("max")) + 1):
                tab["cols"][i] = float(c.get("width"))
        pane = root.find(".//m:pane", N)
        if pane is not None and pane.get("state") == "frozen":
            tab["frozenRows"] = int(float(pane.get("ySplit") or 0))
            tab["frozenCols"] = int(float(pane.get("xSplit") or 0))
        sm = name != wb.find("m:sheets", N)[0].get("name")
        # SHEET_LAYOUT_ALL_ROWS=1 keeps the sheet's own lead rows too, client names replaced by "Client <row>": the test
        # fixture that checks every formula against Google's own values (src/lib/__tests__/sheet-google.test.ts).
        all_rows = os.environ.get("SHEET_LAYOUT_ALL_ROWS") == "1"
        keep_to = 10 ** 9 if all_rows or not sm else 31
        shared = {}
        for c in root.iter(M + "c"):
            f = c.find("m:f", N)
            if f is not None and f.get("t") == "shared" and f.text:
                shared[f.get("si")] = (f.text, c.get("r"))
        for row in root.iter(M + "row"):
            r = int(row.get("r"))
            if r > keep_to:
                continue
            if row.get("customHeight") == "1" and row.get("ht"):
                tab["rows"][r] = float(row.get("ht"))
            for c in row.findall("m:c", N):
                ref = c.get("r")
                t, v, f = c.get("t"), c.find("m:v", N), c.find("m:f", N)
                if t == "s" and v is not None:
                    val = ss[int(v.text)]
                elif t == "inlineStr":
                    val = "".join(x.text or "" for x in c.iter(M + "t"))
                elif t == "b" and v is not None:
                    val = v.text == "1"
                elif v is not None and v.text is not None:
                    try:
                        val = float(v.text)
                    except ValueError:
                        val = v.text
                else:
                    val = None
                cell = {}
                if c.get("s"):
                    cell["s"] = int(c.get("s"))
                if sm and r >= 31 and all_rows and re.fullmatch(r"B\d+", ref) and isinstance(val, str) and val:
                    val = "Client %d" % r  # no real client names in the fixture
                if sm and r == 31 and not all_rows:
                    # Row 31 is the first lead row: only its look is kept, for the rows the CRM fills.
                    tab.setdefault("dataStyle", {})[re.match(r"[A-Z]+", ref).group()] = cell.get("s", 0)
                    continue
                if val is not None:
                    cell["v"] = val
                if f is not None and f.text:
                    cell["f"] = f.text
                elif f is not None and f.get("t") == "shared" and f.get("si") in shared:
                    # A shared formula: the first cell holds the text, the others reuse it, moved to their place.
                    src, at = shared[f.get("si")]
                    a, b = re.match(r"([A-Z]+)(\d+)", at).groups(), re.match(r"([A-Z]+)(\d+)", ref).groups()
                    cell["f"] = shift_formula(src, int(b[1]) - int(a[1]), col2n(b[0]) - col2n(a[0]))
                if cell:
                    tab["cells"][ref] = cell
        tab["merges"] = [m.get("ref") for m in root.findall("m:mergeCells/m:mergeCell", N)]
        tab["validations"] = []
        for dv in root.findall("m:dataValidations/m:dataValidation", N):
            f1 = dv.find("m:formula1", N)
            if dv.get("type") == "list" and f1 is not None:
                tab["validations"].append({"sqref": dv.get("sqref"), "list": f1.text})
        tab["cf"] = []
        for cf in root.findall("m:conditionalFormatting", N):
            for rule in cf.findall("m:cfRule", N):
                fx = rule.find("m:formula", N)
                tab["cf"].append({"sqref": cf.get("sqref"), "type": rule.get("type"), "op": rule.get("operator"), "text": rule.get("text"),
                                  "f": fx.text if fx is not None else None, "dxf": int(rule.get("dxfId", 0)), "prio": int(rule.get("priority", 0)), "stop": rule.get("stopIfTrue") == "1"})
        tab["cf"].sort(key=lambda x: x["prio"])
        tabs.append(tab)
    out = {"_about": "Layout of the Pipeline Grip Tracker Google Sheet, built by python -m backend.sheet_layout from " + os.path.basename(path) + ". Do not edit by hand; re-run the builder.",
           "styles": styles, "dxfs": dxfs, "tabs": tabs}
    if os.environ.get("SHEET_LAYOUT_ALL_ROWS") == "1":
        # The test fixture (sheet-google.test.ts): Google worked each formula out on the export day, so the test runs on it.
        # SHEET_LAYOUT_EXPORTED=YYYY-MM-DD when the export is from an earlier day; India's date otherwise.
        from datetime import datetime, timedelta, timezone
        out["exported"] = os.environ.get("SHEET_LAYOUT_EXPORTED") or datetime.now(timezone(timedelta(hours=5, minutes=30))).date().isoformat()
        out["_about"] = ("The owner's Pipeline Grip Google Sheet as exported on " + out["exported"] + " (python -m backend.sheet_layout with "
                         "SHEET_LAYOUT_ALL_ROWS=1): every cell holding a value or a formula, with Google's own computed value (v) beside each "
                         "formula (f). Client names are replaced by \"Client <row>\". Used by sheet-google.test.ts.")
    dst = os.environ.get("SHEET_LAYOUT_OUT") or os.path.join(ROOT, "sheet", "pipeline-grip.json")
    json.dump(out, open(dst, "w"), ensure_ascii=False, separators=(",", ":"))
    print("wrote", os.path.relpath(dst, ROOT), os.path.getsize(dst) // 1024, "KB,", len(tabs), "tabs,", sum(len(t["cells"]) for t in tabs), "cells")


if __name__ == "__main__":
    main(sys.argv[1])
