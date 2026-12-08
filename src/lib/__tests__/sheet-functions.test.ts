import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Sheet } from "../sheet-engine";

/**
 * Google Sheets' functions in the CRM's sheet engine (owner, 8 Dec 2026: "each and every function defined and tested"):
 * every case is a formula and the value Google Sheets gives for it, on this small sheet:
 *
 *   A: 1 2 3 4 5          B: apple Banana cherry date elder     C: 10 20 "x" TRUE (blank)
 *   D/E/F (lookup table, rows 1–4): Key Name Price / 1 Pen 10 / 2 Book 50 / 3 Bag 300
 *   G: 2 4 4 4 5 5 7 9    H: 46357 (1 Dec 2026, a Tuesday) 46387 (31 Dec 2026) 46023 (1 Jan 2026)
 *   I: -1 0 1.5 "7" (text)  J: Delhi Mumbai Delhi Pune delhi
 *   K/L/M (database, rows 1–5): Name Region Sales / A North 10 / B South 20 / C North 30 / D East 40
 *   O1:O3 Region / North / East   P1:P2 Sales / >35   Q1:Q2 Region / North
 */
type Workbook = { eval: (n: unknown, ctx: unknown) => unknown; ast: (s: string) => unknown; scalar: (v: unknown) => unknown; values: (v: unknown) => unknown[] };
const cells: Record<string, { v: unknown; input: true }> = {};
const put = (col: string, list: unknown[]) => list.forEach((v, i) => v !== undefined && (cells[col + (i + 1)] = { v, input: true }));
put("A", [1, 2, 3, 4, 5]);
put("B", ["apple", "Banana", "cherry", "date", "elder"]);
put("C", [10, 20, "x", true, undefined]);
put("D", ["Key", 1, 2, 3]);
put("E", ["Name", "Pen", "Book", "Bag"]);
put("F", ["Price", 10, 50, 300]);
put("G", [2, 4, 4, 4, 5, 5, 7, 9]);
put("H", [46357, 46387, 46023]);
put("I", [-1, 0, 1.5, "7"]);
put("J", ["Delhi", "Mumbai", "Delhi", "Pune", "delhi"]);
// A small database for DSUM… and QUERY: K/L/M = Name, Region, Sales; O = criteria Region (North, East); P = criteria Sales (>35).
put("K", ["Name", "A", "B", "C", "D"]);
put("L", ["Region", "North", "South", "North", "East"]);
put("M", ["Sales", 10, 20, 30, 40]);
put("O", ["Region", "North", "East"]);
put("P", ["Sales", ">35"]);
put("Q", ["Region", "North"]);
const wb = new (Sheet.Workbook as unknown as new (tabs: unknown) => Workbook)([{ name: "T", cells, lastRow: 8 }]);
const run = (f: string) => {
  const v = wb.eval(wb.ast(f), { tab: "T", r: 10, c: 11, vars: {} });
  const a = v && typeof v === "object" && "a" in v ? (v as { a: unknown[] }).a : null;
  return a ? a : wb.scalar(v);
};
const E = (e: string) => ({ e });

// [formula, Google's result]. Numbers compare to 9 places; arrays element by element; errors by name.
const CASES: [string, unknown][] = [
  // ---------- arithmetic and operators ----------
  ["1+2*3", 7], ["(1+2)*3", 9], ["2^10", 1024], ["-2^2", 4], ["10/4", 2.5], ["1/0", E("#DIV/0!")], ["50%", 0.5], ['"a"&"b"&1', "ab1"],
  ["3>2", true], ["3<2", false], ['"a"="A"', true], ['"b">"a"', true], ["1<>1", false], ["2>=2", true], ['"1"+1', 2], ["TRUE+1", 2], ['"x"+1', E("#VALUE!")],
  // ---------- SUM family ----------
  ["SUM(A1:A5)", 15], ["SUM(A1:A5,10)", 25], ["SUM(C1:C5)", 30], ['SUM("3",TRUE)', 4], ["SUM(1,2,3)", 6], ["SUM(A1:A5/0)", E("#DIV/0!")],
  ['SUMIF(A1:A5,">2")', 12], ['SUMIF(J1:J5,"Delhi",A1:A5)', 9], ['SUMIF(B1:B5,"*e*",A1:A5)', 13], ['SUMIF(A1:A5,3)', 3], ['SUMIF(A1:A5,"<>3")', 12],
  ['SUMIFS(A1:A5,J1:J5,"Delhi",A1:A5,">1")', 8], ['SUMIFS(A1:A5,B1:B5,"?a*")', 6], ["SUMPRODUCT(A1:A3,A1:A3)", 14], ["SUMPRODUCT((A1:A5>2)*A1:A5)", 12],
  ["SUMSQ(1,2,3)", 14], ["SUMSQ(A1:A3)", 14], ["SUMX2MY2(A1:A3,A1:A3)", 0], ["SUMX2PY2(A1:A2,A1:A2)", 10], ["SUMXMY2(A1:A3,G1:G3)", 6],
  ["PRODUCT(A1:A5)", 120], ["PRODUCT(2,3,4)", 24], ["PRODUCT(C1:C5)", 200],
  // ---------- rounding ----------
  ["ROUND(2.5)", 3], ["ROUND(-2.5)", -3], ["ROUND(1.005,2)", 1.01], ["ROUND(1234.567,-2)", 1200], ["ROUND(2.345,2)", 2.35], ["ROUND(0.5)", 1],
  ["ROUNDUP(1.21,1)", 1.3], ["ROUNDUP(-1.21,1)", -1.3], ["ROUNDUP(3.0001)", 4], ["ROUNDUP(1234,-2)", 1300],
  ["ROUNDDOWN(1.29,1)", 1.2], ["ROUNDDOWN(-1.29,1)", -1.2], ["ROUNDDOWN(9.99)", 9], ["TRUNC(8.9)", 8], ["TRUNC(-8.9)", -8], ["TRUNC(3.14159,2)", 3.14],
  ["INT(8.9)", 8], ["INT(-8.9)", -9], ["CEILING(2.1)", 3], ["CEILING(2.1,0.5)", 2.5], ["CEILING(7,5)", 10], ["CEILING(-2.5,-1)", -3], ["CEILING(2.5,-1)", E("#NUM!")],
  ["CEILING.MATH(-2.5)", -2], ["CEILING.MATH(-2.5,1,1)", -3], ["CEILING.MATH(6.3,5)", 10],
  ["FLOOR(2.9)", 2], ["FLOOR(7,5)", 5], ["FLOOR(2.55,0.1)", 2.5], ["FLOOR(-2.5,-1)", -2], ["FLOOR(5,0)", E("#DIV/0!")],
  ["FLOOR.MATH(-2.5)", -3], ["FLOOR.MATH(-2.5,1,1)", -2], ["FLOOR.MATH(6.7,5)", 5],
  ["MROUND(10,3)", 9], ["MROUND(11,3)", 12], ["MROUND(-10,-3)", -9], ["MROUND(5,-2)", E("#NUM!")], ["MROUND(1.3,0.2)", 1.4],
  ["EVEN(1.5)", 2], ["EVEN(3)", 4], ["EVEN(-1)", -2], ["EVEN(0)", 0], ["ODD(1.5)", 3], ["ODD(2)", 3], ["ODD(-1)", -1], ["ODD(0)", 1],
  // ---------- other maths ----------
  ["ABS(-4)", 4], ["ABS(4)", 4], ["SIGN(-3)", -1], ["SIGN(0)", 0], ["SIGN(2)", 1], ["SQRT(16)", 4], ["SQRT(-1)", E("#NUM!")], ["SQRTPI(1)", Math.sqrt(Math.PI)],
  ["POWER(2,3)", 8], ["POWER(4,0.5)", 2], ["POWER(0,-1)", E("#DIV/0!")], ["EXP(0)", 1], ["EXP(1)", Math.E], ["LN(EXP(2))", 2], ["LN(0)", E("#NUM!")],
  ["LOG(100)", 2], ["LOG(8,2)", 3], ["LOG(-1)", E("#NUM!")], ["LOG10(1000)", 3], ["PI()", Math.PI],
  ["SIN(0)", 0], ["COS(0)", 1], ["TAN(0)", 0], ["SIN(PI()/2)", 1], ["ASIN(1)", Math.PI / 2], ["ACOS(1)", 0], ["ACOS(2)", E("#NUM!")], ["ATAN(1)", Math.PI / 4],
  ["ATAN2(1,1)", Math.PI / 4], ["ATAN2(-1,0)", Math.PI], ["ATAN2(0,0)", E("#DIV/0!")], ["SINH(0)", 0], ["COSH(0)", 1], ["TANH(0)", 0],
  ["ASINH(0)", 0], ["ACOSH(1)", 0], ["ACOSH(0.5)", E("#NUM!")], ["ATANH(0)", 0], ["ATANH(1)", E("#NUM!")],
  ["DEGREES(PI())", 180], ["RADIANS(180)", Math.PI], ["MOD(10,3)", 1], ["MOD(-10,3)", 2], ["MOD(10,-3)", -2], ["MOD(5,0)", E("#DIV/0!")], ["MOD(5.5,2)", 1.5],
  ["QUOTIENT(10,3)", 3], ["QUOTIENT(-10,3)", -3], ["QUOTIENT(1,0)", E("#DIV/0!")],
  ["FACT(5)", 120], ["FACT(0)", 1], ["FACT(3.9)", 6], ["FACT(-1)", E("#NUM!")], ["FACTDOUBLE(6)", 48], ["FACTDOUBLE(7)", 105],
  ["COMBIN(5,2)", 10], ["COMBIN(10,0)", 1], ["COMBIN(2,3)", E("#NUM!")], ["PERMUT(5,2)", 20], ["PERMUT(4,4)", 24], ["MULTINOMIAL(2,3,4)", 1260],
  ["GCD(12,18)", 6], ["GCD(7,13)", 1], ["GCD(0,5)", 5], ["GCD(24,36,60)", 12], ["LCM(4,6)", 12], ["LCM(3,5,7)", 105], ["LCM(0,5)", 0],
  ['BASE(255,16)', "FF"], ['BASE(5,2,8)', "00000101"], ['BASE(-1,2)', E("#NUM!")], ['DECIMAL("FF",16)', 255], ['DECIMAL("101",2)', 5], ['DECIMAL("Z",36)', 35],
  ["ROMAN(1999)", "MCMXCIX"], ["ROMAN(4)", "IV"], ["ROMAN(0)", E("#VALUE!")],
  // ---------- statistics ----------
  ["AVERAGE(A1:A5)", 3], ["AVERAGE(C1:C5)", 15], ["AVERAGE(2,4)", 3], ["AVERAGE(D1)", E("#DIV/0!")], ["AVERAGEA(C1:C5)", 7.75],
  ['AVERAGEIF(A1:A5,">2")', 4], ['AVERAGEIF(J1:J5,"Delhi",A1:A5)', 3], ['AVERAGEIF(A1:A5,">9")', E("#DIV/0!")], ['AVERAGEIFS(A1:A5,J1:J5,"Delhi",A1:A5,"<5")', 2],
  ["COUNT(A1:A5)", 5], ["COUNT(C1:C5)", 2], ['COUNT(1,"2","x")', 2], ["COUNT(B1:B5)", 0], ["COUNTA(C1:C5)", 4], ["COUNTA(A1:B5)", 10],
  ["COUNTBLANK(C1:C5)", 1], ["COUNTBLANK(A1:A5)", 0], ["COUNTUNIQUE(J1:J5)", 3], ["COUNTUNIQUE(G1:G8)", 5],
  ['COUNTIF(J1:J5,"Delhi")', 3], ['COUNTIF(A1:A5,">=3")', 3], ['COUNTIF(B1:B5,"*a*")', 3], ['COUNTIF(C1:C5,"")', 1], ['COUNTIFS(J1:J5,"Delhi",A1:A5,">2")', 2],
  ["MAX(A1:A5)", 5], ["MAX(C1:C5)", 20], ["MAX(I1:I4)", 1.5], ["MAX(D1)", 0], ["MIN(A1:A5)", 1], ["MIN(I1:I4)", -1], ["MAXA(C1:C5)", 20], ["MINA(C1:C5)", 0],
  ['MAXIFS(A1:A5,J1:J5,"Delhi")', 5], ['MINIFS(A1:A5,J1:J5,"Delhi")', 1], ['MAXIFS(A1:A5,J1:J5,"Goa")', 0],
  ["MEDIAN(A1:A5)", 3], ["MEDIAN(G1:G8)", 4.5], ["MEDIAN(1,2,3,4)", 2.5], ["MODE(G1:G8)", 4], ["MODE(1,2,3)", E("#N/A")],
  ["LARGE(G1:G8,1)", 9], ["LARGE(G1:G8,3)", 5], ["LARGE(G1:G8,9)", E("#NUM!")], ["SMALL(G1:G8,1)", 2], ["SMALL(G1:G8,4)", 4],
  ["RANK(4,G1:G8)", 5], ["RANK(9,G1:G8)", 1], ["RANK(2,G1:G8,1)", 1], ["RANK(6,G1:G8)", E("#N/A")], ["RANK.AVG(4,G1:G8)", 6], ["RANK.EQ(5,G1:G8)", 3],
  ["STDEV(G1:G8)", 2.138089935299395], ["STDEVP(G1:G8)", 2], ["STDEV.S(A1:A5)", Math.sqrt(2.5)], ["STDEV.P(A1:A5)", Math.sqrt(2)], ["STDEV(1)", E("#DIV/0!")],
  ["VAR(A1:A5)", 2.5], ["VARP(A1:A5)", 2], ["VAR.S(G1:G8)", 32 / 7], ["VAR.P(G1:G8)", 4],
  ["PERCENTILE(A1:A5,0.5)", 3], ["PERCENTILE(A1:A5,0.25)", 2], ["PERCENTILE(G1:G8,0.9)", 7.6], ["PERCENTILE(A1:A5,2)", E("#NUM!")],
  ["QUARTILE(A1:A5,1)", 2], ["QUARTILE(A1:A5,3)", 4], ["QUARTILE(A1:A5,0)", 1], ["QUARTILE(A1:A5,4)", 5], ["PERCENTRANK(A1:A5,3)", 0.5], ["PERCENTRANK(A1:A5,9)", E("#N/A")],
  ["GEOMEAN(1,4)", 2], ["GEOMEAN(2,8)", 4], ["GEOMEAN(0,4)", E("#NUM!")], ["HARMEAN(1,4)", 1.6], ["HARMEAN(2,2)", 2],
  ["AVEDEV(A1:A5)", 1.2], ["AVEDEV(G1:G8)", 1.5], ["DEVSQ(A1:A5)", 10], ["DEVSQ(G1:G8)", 32],
  ["CORREL(A1:A5,A1:A5)", 1], ["CORREL(A1:A3,G1:G3)", Math.sqrt(3) / 2], ["COVAR(A1:A5,A1:A5)", 2], ["PEARSON(A1:A5,A1:A5)", 1],
  ["SLOPE(A1:A5,A1:A5)", 1], ["SLOPE(G1:G5,A1:A5)", 0.6], ["INTERCEPT(G1:G5,A1:A5)", 2], ["FORECAST(6,G1:G5,A1:A5)", 5.6], ["RSQ(A1:A5,A1:A5)", 1],
  ["STANDARDIZE(5,3,2)", 1], ["STANDARDIZE(1,3,0)", E("#NUM!")],
  // ---------- logic ----------
  ["IF(1>0,\"yes\",\"no\")", "yes"], ["IF(0,\"yes\",\"no\")", "no"], ["IF(FALSE,1)", false], ["IF(\"\",1,2)", 2], ["IF(1/0,1,2)", E("#DIV/0!")],
  ["IFERROR(1/0,\"oops\")", "oops"], ["IFERROR(5,\"oops\")", 5], ["IFERROR(NA(),0)", 0], ["IFNA(NA(),\"none\")", "none"], ["IFNA(1/0,\"none\")", E("#DIV/0!")], ["IFNA(3,0)", 3],
  ["IFS(A1>2,\"big\",A1>0,\"small\")", "small"], ["IFS(FALSE,1,TRUE,2)", 2], ["IFS(FALSE,1)", E("#N/A")],
  ["SWITCH(2,1,\"one\",2,\"two\")", "two"], ["SWITCH(3,1,\"one\",\"other\")", "other"], ["SWITCH(9,1,\"one\")", E("#N/A")], ['SWITCH("b","a",1,"b",2)', 2],
  ["AND(TRUE,TRUE)", true], ["AND(TRUE,FALSE)", false], ["AND(A1:A5)", true], ["OR(FALSE,FALSE)", false], ["OR(FALSE,1)", true], ["NOT(TRUE)", false], ["NOT(0)", true],
  ["XOR(TRUE,FALSE)", true], ["XOR(TRUE,TRUE)", false], ["XOR(TRUE,TRUE,TRUE)", true], ["TRUE()", true], ["FALSE()", false],
  // ---------- information ----------
  ["ISBLANK(C5)", true], ["ISBLANK(C1)", false], ["ISNUMBER(A1)", true], ["ISNUMBER(I4)", false], ["ISTEXT(B1)", true], ["ISTEXT(A1)", false], ["ISNONTEXT(A1)", true],
  ["ISLOGICAL(C4)", true], ["ISLOGICAL(1)", false], ["ISERROR(1/0)", true], ["ISERROR(1)", false], ["ISNA(NA())", true], ["ISNA(1/0)", false], ["ISERR(1/0)", true], ["ISERR(NA())", false],
  ["ISEVEN(4)", true], ["ISEVEN(3)", false], ["ISODD(3)", true], ["ISODD(-3)", true], ["ISREF(A1)", true], ["ISREF(1)", false],
  ["ERROR.TYPE(1/0)", 2], ["ERROR.TYPE(NA())", 7], ["ERROR.TYPE(1)", E("#N/A")], ["TYPE(1)", 1], ['TYPE("a")', 2], ["TYPE(TRUE)", 4], ["TYPE(1/0)", 16], ["TYPE(A1:A5)", 64],
  ["N(5)", 5], ['N("x")', 0], ["N(TRUE)", 1], ["NA()", E("#N/A")],
  // ---------- text ----------
  ['LEN("hello")', 5], ['LEN("")', 0], ["LEN(A1)", 1], ['LOWER("ABC")', "abc"], ['UPPER("abc")', "ABC"], ['PROPER("hello world")', "Hello World"], ['PROPER("mARY-ann o\'neil")', "Mary-Ann O'neil"],
  ['TRIM("  a   b  ")', "a b"], ['CLEAN("a"&CHAR(10)&"b")', "ab"], ['LEFT("Sunrooof",3)', "Sun"], ['LEFT("abc")', "a"], ['RIGHT("Sunrooof",4)', "ooof"],
  ['RIGHT("abc")', "c"], ['RIGHT("abc",0)', ""], ['RIGHT("abc",-1)', E("#VALUE!")], ['MID("Sunrooof",4,2)', "ro"], ['MID("abc",5,2)', ""], ['MID("abc",0,1)', E("#VALUE!")],
  ['REPT("ab",3)', "ababab"], ['REPT("x",0)', ""], ['SUBSTITUTE("a-b-c","-","+")', "a+b+c"], ['SUBSTITUTE("a-b-c","-","+",2)', "a-b+c"], ['SUBSTITUTE("abc","","x")', "abc"],
  ['REPLACE("abcdef",2,3,"X")', "aXef"], ['REPLACE("abc",1,0,"Z")', "Zabc"], ['FIND("b","abcb")', 2], ['FIND("b","abcb",3)', 4], ['FIND("B","abc")', E("#VALUE!")],
  ['SEARCH("B","abc")', 2], ['SEARCH("z","abc")', E("#VALUE!")], ['EXACT("a","a")', true], ['EXACT("a","A")', false],
  ['CONCATENATE("a","b",1)', "ab1"], ["CONCATENATE(A1:A3)", "123"], ['CONCAT("a","b")', "ab"], ['TEXTJOIN(", ",TRUE,"a","","b")', "a, b"], ['TEXTJOIN("-",FALSE,"a","","b")', "a--b"],
  ['TEXTJOIN("/",TRUE,A1:A3)', "1/2/3"], ['JOIN("-",A1:A3)', "1-2-3"], ['JOIN(",","a","b")', "a,b"],
  ['VALUE("123")', 123], ['VALUE("1,000")', 1000], ['VALUE("50%")', 0.5], ['VALUE("abc")', E("#VALUE!")], ['VALUE("2026-12-01")', 46357], ['T("a")', "a"], ["T(1)", ""],
  ["CHAR(65)", "A"], ['CODE("A")', 65], ['CODE("")', E("#VALUE!")], ["UNICHAR(8377)", "₹"], ['UNICODE("₹")', 8377],
  ["FIXED(1234.567,1)", "1,234.6"], ["FIXED(1234.567,1,TRUE)", "1234.6"], ["FIXED(-5.5,0)", "-6"], ["DOLLAR(1234.5)", "$1,234.50"], ["DOLLAR(-2,0)", "($2)"],
  ['REGEXMATCH("Q3 Week 7","Week \\d+")', true], ['REGEXMATCH("abc","^b")', false], ['REGEXEXTRACT("FY26/27 Q3 Week 7","Q(\\d)")', "3"], ['REGEXEXTRACT("abc","z")', E("#N/A")],
  ['REGEXREPLACE("a1b2","\\d","")', "ab"], ['REGEXREPLACE("2026-12-01","(\\d+)-(\\d+)-(\\d+)","$3/$2/$1")', "01/12/2026"],
  ['SPLIT("a,b,c",",")', ["a", "b", "c"]], ['SPLIT("1-2","-")', [1, 2]], ['SPLIT("a,,b",",")', ["a", "b"]], ['SPLIT("a,,b",",",TRUE,FALSE)', ["a", "", "b"]],
  ['TEXT(1234.5,"#,##0.00")', "1,234.50"], ['TEXT(0.256,"0%")', "26%"], ['TEXT(46357,"mmmm")', "December"], ['TEXT(46357,"d mmm yyyy")', "1 Dec 2026"], ['TEXT(46357,"dd/mm/yy")', "01/12/26"],
  // ---------- lookup ----------
  ["VLOOKUP(2,D1:F4,2,FALSE)", "Book"], ["VLOOKUP(3,D1:F4,3,FALSE)", 300], ["VLOOKUP(9,D1:F4,2,FALSE)", E("#N/A")], ["VLOOKUP(2.5,D2:F4,2)", "Book"], ["VLOOKUP(2,D1:F4,4,FALSE)", E("#REF!")],
  ['VLOOKUP("B*",E2:F4,2,FALSE)', 50], ['HLOOKUP("Price",D1:F4,2,FALSE)', 10], ['HLOOKUP("Name",D1:F4,4,FALSE)', "Bag"], ['HLOOKUP("Zzz",D1:F4,2,FALSE)', E("#N/A")],
  ['XLOOKUP("Bag",E2:E4,F2:F4)', 300], ['XLOOKUP("Cup",E2:E4,F2:F4,"none")', "none"], ['XLOOKUP("Cup",E2:E4,F2:F4)', E("#N/A")], ['XLOOKUP(2,D2:D4,E2:E4)', "Book"],
  ["LOOKUP(2.5,D2:D4,E2:E4)", "Book"], ["LOOKUP(3,D2:D4,F2:F4)", 300], ["LOOKUP(0,D2:D4,E2:E4)", E("#N/A")],
  ["MATCH(3,A1:A5,0)", 3], ['MATCH("cherry",B1:B5,0)', 3], ['MATCH("CHERRY",B1:B5,0)', 3], ["MATCH(9,A1:A5,0)", E("#N/A")], ["MATCH(3.5,A1:A5,1)", 3], ["MATCH(3.5,A1:A5)", 3], ["MATCH(0,A1:A5,1)", E("#N/A")],
  ["MATCH(3,{5,4,3,2,1},-1)", 3], ["XMATCH(4,A1:A5)", 4], ["XMATCH(9,A1:A5)", E("#N/A")],
  ["INDEX(A1:A5,2)", 2], ["INDEX(D1:F4,3,2)", "Book"], ["INDEX(D1:F4,9,1)", E("#REF!")], ["INDEX({7,8,9},2)", 8],
  ["CHOOSE(2,\"a\",\"b\",\"c\")", "b"], ["CHOOSE(4,\"a\",\"b\")", E("#VALUE!")], ["CHOOSE(1,A1:A5)", 1],
  ["ROW(B7)", 7], ["COLUMN(C2)", 3], ["ROW()", 10], ["COLUMN()", 11], ["ROWS(A1:B5)", 5], ["COLUMNS(A1:C5)", 3], ["ROWS({1,2,3})", 3],
  ["ADDRESS(2,3)", "$C$2"], ["ADDRESS(2,3,4)", "C2"], ["ADDRESS(2,3,2)", "C$2"], ["ADDRESS(2,3,3)", "$C2"], ['ADDRESS(1,28,1,TRUE,"Agha Faize")', "'Agha Faize'!$AB$1"],
  ["SUM(OFFSET(A1,1,0,3,1))", 9], ["OFFSET(A1,2,1)", "cherry"], ['SUM(INDIRECT("A1:A3"))', 6], ['INDIRECT("B2")', "Banana"],
  ['FILTER(A1:A5,A1:A5>3)', [4, 5]], ['FILTER(A1:A5,J1:J5="Delhi")', [1, 3, 5]], ['FILTER(A1:A5,A1:A5>9)', E("#N/A")],
  ["UNIQUE(J1:J5)", ["Delhi", "Mumbai", "Pune"]], ["UNIQUE(G1:G8)", [2, 4, 5, 7, 9]], ["SORT(B1:B5)", ["apple", "Banana", "cherry", "date", "elder"]], ["SORT(A1:A5,1,FALSE)", [5, 4, 3, 2, 1]],
  ["SEQUENCE(4)", [1, 2, 3, 4]], ["SEQUENCE(3,1,10,5)", [10, 15, 20]], ["FLATTEN(A1:A2,B1:B2)", [1, 2, "apple", "Banana"]], ["TRANSPOSE(A1:A3)", [1, 2, 3]],
  ["COUNTA(UNIQUE(J1:J5))", 3], ["SUM(FILTER(A1:A5,A1:A5>2))", 12], ["ARRAYFORMULA(SUM(A1:A5*2))", 30], ["SUM(ARRAYFORMULA(A1:A5+1))", 20],
  ['LET(x,2,y,3,x*y)', 6], ['LET(r,A1:A5,SUM(r)/COUNT(r))', 3],
  // ---------- dates and times ----------
  ["DATE(2026,12,1)", 46357], ["DATE(2026,13,1)", 46388], ["DATE(2026,12,0)", 46356], ["DATE(1900,1,1)", 2], ["YEAR(H1)", 2026], ["MONTH(H1)", 12], ["DAY(H1)", 1], ["DAY(H2)", 31],
  ["WEEKDAY(H1)", 3], ["WEEKDAY(H1,2)", 2], ["WEEKDAY(H1,3)", 1], ["WEEKDAY(DATE(2026,12,6))", 1], ["WEEKDAY(DATE(2026,12,5),2)", 6],
  ["WEEKNUM(H3)", 1], ["WEEKNUM(DATE(2026,1,4))", 2], ["WEEKNUM(H1)", 49], ["ISOWEEKNUM(H1)", 49], ["ISOWEEKNUM(DATE(2026,1,1))", 1], ["ISOWEEKNUM(DATE(2027,1,1))", 53],
  ["EOMONTH(H1,0)", 46387], ["EOMONTH(H1,1)", 46418], ["EOMONTH(H1,-1)", 46356], ["EDATE(H1,1)", 46388], ["EDATE(DATE(2026,1,31),1)", 46081], ["EDATE(H1,-12)", 45992],
  ["DAYS(H2,H1)", 30], ["DAYS(H1,H2)", -30], ["DAYS360(DATE(2026,1,1),DATE(2026,12,31))", 360], ['DATEDIF(H3,H1,"M")', 11], ['DATEDIF(H3,H1,"D")', 334], ['DATEDIF(H3,H2,"Y")', 0],
  ['DATEDIF(DATE(2020,5,15),H1,"Y")', 6], ['DATEDIF(DATE(2020,5,15),H1,"YM")', 6], ['DATEDIF(DATE(2026,11,20),H1,"MD")', 11], ['DATEDIF(H1,H3,"D")', E("#NUM!")],
  ["NETWORKDAYS(H1,H2)", 23], ["NETWORKDAYS(DATE(2026,12,7),DATE(2026,12,11))", 5], ["NETWORKDAYS(H1,H2,DATE(2026,12,25))", 22], ["WORKDAY(DATE(2026,12,4),1)", 46363], ["WORKDAY(H1,10)", 46371],
  ['DATEVALUE("2026-12-01")', 46357], ['DATEVALUE("1 Dec 2026")', 46357], ['DATEVALUE("December 1, 2026")', 46357], ['DATEVALUE("12/1/2026")', 46357], ['DATEVALUE("nope")', E("#VALUE!")],
  ["TIME(12,0,0)", 0.5], ["TIME(6,30,0)", 0.2708333333333333], ["TIME(25,0,0)", 1 / 24], ['TIMEVALUE("12:00")', 0.5], ['TIMEVALUE("6:00 PM")', 0.75],
  ["HOUR(0.75)", 18], ["MINUTE(TIME(6,30,0))", 30], ["SECOND(TIME(1,2,3))", 3], ["HOUR(TIME(23,59,0))", 23],
  ["YEARFRAC(DATE(2026,1,1),DATE(2026,7,1))", 0.5], ["YEARFRAC(DATE(2026,1,1),DATE(2026,7,1),3)", 181 / 365], ["YEARFRAC(DATE(2026,1,1),DATE(2026,12,31),2)", 364 / 360],
  ['TEXT(DATE(2026,4,1),"mmmm")', "April"], ['TEXT(EOMONTH(H1,0),"d mmmm yyyy")', "31 December 2026"],
  // ---------- finance ----------
  ["PMT(0.01,12,1000)", -88.84878867834167], ["PMT(0,10,1000)", -100], ["PMT(0.05/12,60,500000)", -9435.616822005493], ["FV(0.01,12,-100)", 1268.250301319698],
  ["FV(0,10,-100)", 1000], ["PV(0.01,12,-100)", 1125.5077473484703], ["PV(0,10,-100)", 1000], ["NPER(0.01,-100,1000)", 10.588644459423299],
  ["NPV(0.1,100,100)", 173.55371900826447], ["NPV(0,1,2,3)", 6], ["IRR({-100,60,60})", 0.13066238629180732], ["RATE(12,-100,1000)", 0.029228540769133532],
  ["EFFECT(0.12,12)", 0.12682503013196977], ["NOMINAL(0.12682503013196977,12)", 0.12], ["SLN(1000,100,9)", 100], ["SLN(1000,100,0)", E("#DIV/0!")],
  // ---------- engineering ----------
  ['BIN2DEC("1010")', 10], ['BIN2DEC("1111111111")', -1], ['BIN2DEC("2")', E("#NUM!")], ["DEC2BIN(10)", "1010"], ["DEC2BIN(-1)", "1111111111"], ["DEC2BIN(5,8)", "00000101"], ["DEC2BIN(512)", E("#NUM!")],
  ['HEX2DEC("FF")', 255], ['HEX2DEC("FFFFFFFFFF")', -1], ['HEX2DEC("ff")', 255], ["DEC2HEX(255)", "FF"], ["DEC2HEX(-1)", "FFFFFFFFFF"], ["DEC2HEX(10,4)", "000A"],
  ['OCT2DEC("17")', 15], ["DEC2OCT(8)", "10"], ['BIN2HEX("1111")', "F"], ['HEX2BIN("F")', "1111"], ['BIN2OCT("111")', "7"], ['OCT2BIN("7")', "111"], ['HEX2OCT("F")', "17"], ['OCT2HEX("17")', "F"],
  ["BITAND(12,10)", 8], ["BITOR(12,10)", 14], ["BITXOR(12,10)", 6], ["BITLSHIFT(1,4)", 16], ["BITRSHIFT(16,4)", 1], ["DELTA(2,2)", 1], ["DELTA(2,3)", 0], ["DELTA(0)", 1], ["GESTEP(5,4)", 1], ["GESTEP(3,4)", 0],
  ["ERF(1)", 0.8427007929497148], ["ERF(0,0.5)", 0.5204998778130465], ["ERFC(1)", 0.15729920705028516], ["ERFC(3.5)", 7.43098372341413e-7], ["ERF.PRECISE(1)", 0.8427007929497148],
  ['CONVERT(1,"m","cm")', 100], ['CONVERT(1,"kg","g")', 1000], ['CONVERT(32,"F","C")', 0], ['CONVERT(100,"C","F")', 212], ['CONVERT(0,"C","K")', 273.15], ['CONVERT(1,"hr","mn")', 60],
  ['CONVERT(1,"in","cm")', 2.54], ['CONVERT(1,"mi","km")', 1.609344], ['CONVERT(1,"gal","l")', 3.785411784], ['CONVERT(1,"m","kg")', E("#N/A")], ['CONVERT(1,"kWh","J")', 3600000], ['CONVERT(1,"atm","Pa")', 101325], ["DEC2BIN(0)", "0"],
  // ---------- database ----------
  ['DSUM(K1:M5,"Sales",Q1:Q2)', 40], ['DSUM(K1:M5,3,Q1:Q2)', 40], ['DSUM(K1:M5,"Sales",O1:O3)', 80], ['DAVERAGE(K1:M5,"Sales",Q1:Q2)', 20], ['DCOUNT(K1:M5,"Sales",Q1:Q2)', 2],
  ['DCOUNTA(K1:M5,"Name",O1:O3)', 3], ['DMAX(K1:M5,"Sales",Q1:Q2)', 30], ['DMIN(K1:M5,"Sales",Q1:Q2)', 10], ['DPRODUCT(K1:M5,"Sales",Q1:Q2)', 300],
  ['DSTDEV(K1:M5,"Sales",Q1:Q2)', 14.142135623730951], ['DSTDEVP(K1:M5,"Sales",Q1:Q2)', 10], ['DVAR(K1:M5,"Sales",Q1:Q2)', 200], ['DVARP(K1:M5,"Sales",Q1:Q2)', 100],
  ['DGET(K1:M5,"Name",P1:P2)', "D"], ['DGET(K1:M5,"Name",Q1:Q2)', E("#NUM!")], ['DSUM(K1:M5,"Nope",Q1:Q2)', E("#VALUE!")],
  // ---------- distributions ----------
  ["NORM.S.DIST(1,TRUE)", 0.8413447460685429], ["NORM.S.DIST(1,FALSE)", 0.24197072451914337], ["NORMSDIST(1)", 0.8413447460685429], ["NORM.S.DIST(-4,TRUE)", 3.167124183311996e-5],
  ["NORM.DIST(12,10,2,TRUE)", 0.8413447460685429], ["NORM.DIST(10,10,2,FALSE)", 0.19947114020071635], ["NORMDIST(10,10,2,TRUE)", 0.5], ["NORM.DIST(1,0,0,TRUE)", E("#NUM!")],
  ["NORM.S.INV(0.975)", 1.959963984540054], ["NORM.S.INV(0.5)", 0], ["NORMSINV(0.025)", -1.959963984540054], ["NORM.INV(0.5,10,2)", 10], ["NORM.INV(0.8413447460685429,10,2)", 12], ["NORM.S.INV(1)", E("#NUM!")],
  ["LOGNORM.DIST(1,0,1,TRUE)", 0.5], ["LOGNORM.DIST(2,0,1,FALSE)", 0.1568740192789811], ["LOGNORM.INV(0.5,0,1)", 1],
  ["EXPON.DIST(1,1,TRUE)", 0.6321205588285577], ["EXPON.DIST(1,1,FALSE)", 0.36787944117144233], ["EXPONDIST(2,0.5,TRUE)", 0.6321205588285577],
  ["POISSON.DIST(2,3,FALSE)", 0.22404180765538775], ["POISSON.DIST(2,3,TRUE)", 0.42319008112684353], ["POISSON(0,1,FALSE)", 0.36787944117144233],
  ["BINOM.DIST(3,10,0.5,FALSE)", 0.1171875], ["BINOM.DIST(3,10,0.5,TRUE)", 0.171875], ["BINOMDIST(10,10,0.5,TRUE)", 1], ["BINOM.DIST(11,10,0.5,FALSE)", E("#NUM!")],
  ["WEIBULL.DIST(1,1,1,TRUE)", 0.6321205588285577], ["WEIBULL.DIST(1,2,1,FALSE)", 0.7357588823428847],
  ["GAMMA(5)", 24], ["GAMMA(0.5)", 1.7724538509055159], ["GAMMA(-1.5)", 2.3632718012073544], ["GAMMA(0)", E("#NUM!")], ["GAMMALN(10)", 12.801827480081467], ["GAMMALN(0)", E("#NUM!")],
  ["CONFIDENCE.NORM(0.05,1,100)", 0.1959963984540054], ["CONFIDENCE(0.05,2,4)", 1.959963984540054], ["PHI(0)", 0.3989422804014327], ["Z.TEST(A1:A5,2)", 0.07864960352514261],
  ["SKEW(G1:G8)", 0.8184875533567997], ["KURT(A1:A5)", -1.2], ["SKEW(1,2)", E("#DIV/0!")],
  ["SUBTOTAL(9,A1:A5)", 15], ["SUBTOTAL(1,A1:A5)", 3], ["SUBTOTAL(2,C1:C5)", 2], ["SUBTOTAL(3,C1:C5)", 4], ["SUBTOTAL(4,A1:A5)", 5], ["SUBTOTAL(104,A1:A5)", 5], ["SUBTOTAL(5,A1:A5)", 1], ["SUBTOTAL(6,A1:A3)", 6], ["SUBTOTAL(10,A1:A5)", 2.5], ["SUBTOTAL(99,A1:A5)", E("#VALUE!")],
  // ---------- QUERY ----------
  ['QUERY(K1:M5,"select K where M > 15")', ["Name", "B", "C", "D"]], ["QUERY(K1:M5,\"select K, M where L = 'North' order by M desc\")", ["Name", "Sales", "C", 30, "A", 10]],
  ["QUERY(K1:M5,\"select sum(M) where L = 'North'\")", ["sum Sales", 40]], ['QUERY(K1:M5,"select count(K)")', ["count Name", 4]], ['QUERY(K1:M5,"select avg(M)")', ["avg Sales", 25]],
  ["QUERY(K1:M5,\"select K where L contains 'th' limit 2\")", ["Name", "A", "B"]], ["QUERY(K1:M5,\"select K where L starts with 'E'\")", ["Name", "D"]], ['QUERY(K1:M5,"select max(M), min(M)")', ["max Sales", "min Sales", 40, 10]],
  ["QUERY(K1:M5,\"select K where L = 'North' or M >= 40\")", ["Name", "A", "C", "D"]], ['QUERY(K1:M5,"select K order by K desc limit 1")', ["Name", "D"]], ['QUERY(K1:M5,"select *  where M = 20")', ["Name", "Region", "Sales", "B", "South", 20]],
  ['QUERY(K1:M5,"select Z")', E("#VALUE!")], ['QUERY(K1:M5,"select K where M > 99")', ["Name"]],
  // ---------- operators as functions ----------
  ["ADD(1,2)", 3], ["MINUS(5,3)", 2], ["MULTIPLY(2,3)", 6], ["DIVIDE(6,3)", 2], ["DIVIDE(1,0)", E("#DIV/0!")], ["POW(2,5)", 32], ["UMINUS(4)", -4], ["UPLUS(4)", 4], ["UNARY_PERCENT(50)", 0.5],
  ["EQ(1,1)", true], ["EQ(\"a\",\"A\")", true], ["NE(1,2)", true], ["GT(2,1)", true], ["GTE(2,2)", true], ["LT(1,2)", true], ["LTE(3,2)", false],
  ["ISBETWEEN(5,1,10)", true], ["ISBETWEEN(1,1,10,FALSE)", false], ["ISBETWEEN(10,1,10,TRUE,FALSE)", false], ['ISURL("https://sunrooof.com")', true], ['ISURL("not a url")', false],
  ['ISEMAIL("sameer@sunrooof.com")', true], ['ISEMAIL("sameer@")', false], ['ENCODEURL("a b&c")', "a%20b%26c"], ["TO_TEXT(5)", "5"], ['TO_PURE_NUMBER("50%")', 0.5], ['TO_PURE_NUMBER("₹1,000")', 1000],
  ["TO_DATE(46357)", 46357], ["TO_DOLLARS(5)", 5], ["TO_PERCENT(0.5)", 0.5], ["EPOCHTODATE(0)", 25569], ["EPOCHTODATE(86400)", 25570], ["EPOCHTODATE(86400000,2)", 25570],
  ["ARRAY_CONSTRAIN(A1:A5,2,1)", [1, 2]], ["ARRAY_CONSTRAIN(A1:A5,9,1)", [1, 2, 3, 4, 5]], ['HYPERLINK("https://sunrooof.com","Sunrooof")', "Sunrooof"], ['HYPERLINK("https://sunrooof.com")', "https://sunrooof.com"], ['IMAGE("https://x/y.png")', ""],
  ['GOOGLEFINANCE("NSE:TCS")', E("#N/A")], ['IMPORTRANGE("x","A1")', E("#N/A")],

  // ---------- complex numbers ----------
  ['COMPLEX(3,4)', "3+4i"], ['COMPLEX(3,-1)', "3-i"], ['COMPLEX(0,1)', "i"], ['COMPLEX(3,0)', "3"], ['COMPLEX(1,2,"j")', "1+2j"], ['COMPLEX(1,2,"k")', E("#VALUE!")],
  ['IMREAL("3+4i")', 3], ['IMAGINARY("3+4i")', 4], ['IMAGINARY("-i")', -1], ['IMABS("3+4i")', 5], ['IMARGUMENT("3+4i")', 0.9272952180016122], ['IMCONJUGATE("3+4i")', "3-4i"],
  ['IMSUM("3+4i","5-3i")', "8+i"], ['IMSUB("13+4i","5+3i")', "8+i"], ['IMPRODUCT("3+4i","5-3i")', "27+11i"], ['IMDIV("-238+240i","10+24i")', "5+12i"], ['IMDIV("1","0")', E("#NUM!")],
  ['IMPOWER("2+3i",3)', "-46+9i"], ['IMSQRT("3+4i")', "2+i"], ['IMEXP("1+i")', "1.46869393991589+2.28735528717884i"], ['IMLN("3+4i")', "1.6094379124341+0.927295218001612i"],
  ['IMSIN("1+i")', "1.29845758141598+0.634963914784736i"], ['IMCOS("1+i")', "0.833730025131149-0.988897705762865i"], ['IMLOG10("3+4i")', "0.698970004336019+0.402719196273373i"],
  ['IMLOG2("3+4i")', "2.32192809488736+1.33780421245098i"], ['IMABS("x+y")', E("#NUM!")],
  // ---------- t, chi-square, F, beta, gamma ----------
  ["T.DIST(1,10,TRUE)", 0.8295534338489714], ["T.DIST(1,10,FALSE)", 0.2303619892291385], ["T.DIST(-1,10,TRUE)", 1 - 0.8295534338489714], ["T.DIST.2T(2,10)", 0.07338803477074629], ["T.DIST.RT(2,10)", 0.036694017385373146],
  ["TDIST(2,10,2)", 0.07338803477074629], ["TDIST(2,10,1)", 0.036694017385373146], ["T.INV(0.975,10)", 2.2281388519861753], ["T.INV(0.025,10)", -2.2281388519861753], ["T.INV.2T(0.05,10)", 2.2281388519861753], ["TINV(0.05,10)", 2.2281388519861753], ["T.DIST(1,0,TRUE)", E("#NUM!")],
  ["CHISQ.DIST(3,4,TRUE)", 0.4421745996289183], ["CHISQ.DIST(3,4,FALSE)", 0.16734762011132237], ["CHISQ.DIST.RT(3,4)", 0.5578254003710816], ["CHIDIST(3,4)", 0.5578254003710816], ["CHISQ.INV(0.95,4)", 9.48772903678167], ["CHISQ.INV.RT(0.05,4)", 9.48772903678167], ["CHIINV(0.05,4)", 9.48772903678167],
  ["F.DIST(2,5,10,TRUE)", 0.8358050491003045], ["F.DIST(2,5,10,FALSE)", 0.1620057421801149], ["F.DIST.RT(2,5,10)", 0.1641949508996955], ["FDIST(2,5,10)", 0.1641949508996955], ["F.INV(0.95,5,10)", 3.3258345304089802], ["F.INV.RT(0.05,5,10)", 3.3258345304089802], ["FINV(0.05,5,10)", 3.3258345304089802],
  ["BETA.DIST(0.3,2,3,TRUE)", 0.3483], ["BETA.DIST(0.3,2,3,FALSE)", 1.764], ["BETADIST(0.3,2,3)", 0.3483], ["BETA.INV(0.5,2,3)", 0.38572756813238274], ["BETA.DIST(3,2,3,TRUE,0,10)", 0.3483], ["BETA.DIST(2,2,3,TRUE)", E("#NUM!")],
  ["GAMMA.DIST(2,3,2,TRUE)", 0.08030139707139329], ["GAMMA.DIST(2,3,2,FALSE)", 0.09196986029286058], ["GAMMADIST(2,3,2,TRUE)", 0.08030139707139329], ["GAMMA.INV(0.5,3,2)", 5.348120627447081], ["GAMMAINV(0.08030139707139329,3,2)", 2],
  // ---------- loans ----------
  ["IPMT(0.1/12,1,36,8000)", -66.66666666666667], ["PPMT(0.1/12,1,24,2000)", -75.62318600836664], ["IPMT(0.1/12,1,36,8000)+PPMT(0.1/12,1,36,8000)", -258.13749755070063], ["IPMT(0.1/12,40,36,8000)", E("#NUM!")],
  ["SYD(30000,7500,10,1)", 4090.909090909091], ["SYD(30000,7500,10,10)", 409.0909090909091], ["DDB(2400,300,10*365,1)", 1.3150684931506849], ["DDB(2400,300,10,1)", 480], ["DDB(2400,300,10,2)", 384], ["DB(1000000,100000,6,1,7)", 186083.33333333334],
  ["FVSCHEDULE(1,{0.09,0.11,0.1})", 1.33089], ["TBILLPRICE(DATE(2008,3,31),DATE(2008,6,1),0.09)", 98.45],
  ["COUPDAYS(DATE(2011,1,25),DATE(2011,11,15),2,1)", 181], ["COUPDAYBS(DATE(2011,1,25),DATE(2011,11,15),2,1)", 71], ["COUPDAYSNC(DATE(2011,1,25),DATE(2011,11,15),2,1)", 110],
  ["COUPNCD(DATE(2011,1,25),DATE(2011,11,15),2,1)", 40678], ["COUPPCD(DATE(2011,1,25),DATE(2011,11,15),2,1)", 40497], ["COUPNUM(DATE(2011,1,25),DATE(2011,11,15),2,1)", 2], ["COUPNUM(DATE(2011,11,25),DATE(2011,11,15),2,1)", E("#NUM!")],
  // ---------- LAMBDA family ----------
  ["MAP(A1:A3,LAMBDA(x,x*2))", [2, 4, 6]], ["MAP(A1:A3,G1:G3,LAMBDA(x,y,x+y))", [3, 6, 7]], ["REDUCE(0,A1:A5,LAMBDA(acc,x,acc+x))", 15], ["REDUCE(1,A1:A5,LAMBDA(p,x,p*x))", 120],
  ["SCAN(0,A1:A3,LAMBDA(a,x,a+x))", [1, 3, 6]], ["BYROW(D2:F4,LAMBDA(r,COUNTA(r)))", [3, 3, 3]], ["BYROW(D2:F4,LAMBDA(r,SUM(r)))", [11, 52, 303]], ["BYCOL(D2:F4,LAMBDA(c,COUNT(c)))", [3, 0, 3]],
  ["MAKEARRAY(2,2,LAMBDA(i,j,i*10+j))", [11, 12, 21, 22]], ["LET(f,LAMBDA(x,x+1),f(2))", 3], ["LET(sq,LAMBDA(x,x*x),sq(4)+sq(3))", 25], ["LAMBDA(x,x*x)(4)", 16], ["LAMBDA(a,b,a-b)(10,3)", 7],
  ["LET(k,10,f,LAMBDA(x,x+k),f(5))", 15], ["MAP(A1:A2,1)", E("#VALUE!")], ["SUM(MAP(A1:A5,LAMBDA(x,IF(x>2,x,0))))", 12],
];


// Published worked examples for the bond and investment functions (to the decimals given there): [formula, value, decimals].
const APPROX: [string, number, number][] = [
  ["PRICE(DATE(2008,2,15),DATE(2017,11,15),0.0575,0.065,100,2,0)", 94.63436162, 6], ["YIELD(DATE(2008,2,15),DATE(2016,11,15),0.0575,95.04287,100,2,0)", 0.065, 6],
  ["DURATION(DATE(2018,7,1),DATE(2048,1,1),0.08,0.09,2,1)", 10.9191453, 5], ["MDURATION(DATE(2008,1,1),DATE(2016,1,1),0.08,0.09,2,1)", 5.73567, 4],
  ["ACCRINTM(DATE(2008,4,1),DATE(2008,6,15),0.1,1000,3)", 20.54794521, 6], ["DISC(DATE(2018,1,25),DATE(2018,6,15),97.975,100,1)", 0.052420213, 7],
  ["INTRATE(DATE(2008,2,15),DATE(2008,5,15),1000000,1014420,2)", 0.05768, 5], ["RECEIVED(DATE(2008,2,15),DATE(2008,5,15),1000000,0.0575,2)", 1014584.654, 2],
  ["PRICEDISC(DATE(2008,2,16),DATE(2008,3,1),0.0525,100,2)", 99.79583333, 6], ["YIELDDISC(DATE(2008,2,16),DATE(2008,3,1),99.795,100,2)", 0.052823, 6],
  ["TBILLYIELD(DATE(2008,3,31),DATE(2008,6,1),98.45)", 0.091417, 5], ["TBILLEQ(DATE(2008,3,31),DATE(2008,6,1),0.0914)", 0.094151, 5],
  ["CUMIPMT(0.09/12,360,125000,13,24,0)", -11135.23213, 4], ["CUMPRINC(0.09/12,360,125000,13,24,0)", -934.1071234, 5],
  ["MIRR({-120000,39000,30000,21000,37000,46000},0.1,0.12)", 0.126094, 5], ["XNPV(0.09,{-10000,2750,4250,3250,2750},{39448,39508,39751,39859,39904})", 2086.647602, 4],
  ["XIRR({-10000,2750,4250,3250,2750},{39448,39508,39751,39859,39904})", 0.373362535, 7],
];

describe("Google Sheets functions in the CRM's sheet", () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T12:00:00+05:30"));
  });
  afterAll(() => vi.useRealTimers());

  it("covers at least 800 cases", () => expect(CASES.length + APPROX.length).toBeGreaterThanOrEqual(800));

  it.each(CASES)("=%s", (formula, want) => {
    const got = run(formula);
    const check = (g: unknown, w: unknown) => {
      if (w && typeof w === "object" && "e" in (w as object)) return expect(g).toEqual(w);
      if (typeof w === "number") return expect(typeof g === "number" ? g : NaN).toBeCloseTo(w, 9);
      return expect(g).toEqual(w);
    };
    if (Array.isArray(want)) {
      expect(Array.isArray(got), `=${formula} gave ${JSON.stringify(got)}`).toBe(true);
      expect((got as unknown[]).length).toBe(want.length);
      want.forEach((w, i) => check((got as unknown[])[i], w));
    } else check(got, want);
  });

  it.each(APPROX)("=%s (published example)", (formula, want, digits) => {
    const got = run(formula);
    expect(typeof got === "number" ? got : NaN).toBeCloseTo(want, digits);
  });

  it("knows TODAY and NOW as the day it is", () => {
    expect(run("TODAY()")).toBe(Sheet.toSerial(2026, 11, 8));
    expect(Math.floor(run("NOW()") as number)).toBe(Sheet.toSerial(2026, 11, 8));
  });
  it("RAND and RANDBETWEEN stay in range", () => {
    for (let i = 0; i < 50; i++) {
      const r = run("RAND()") as number, k = run("RANDBETWEEN(3,6)") as number;
      expect(r >= 0 && r < 1).toBe(true);
      expect(k >= 3 && k <= 6 && Number.isInteger(k)).toBe(true);
    }
  });
});
