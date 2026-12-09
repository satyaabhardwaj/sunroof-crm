/*
 * A sales manager's tab of the Pipeline Grip sheet, worked out exactly as its own formulas do (owner, 9 Dec 2026: "exactly
 * like the sheet Sameer gave, with your design, all its information and only that"). Rows 2–8: the period table (year to
 * date, Q1–Q4, the current month); rows 12–28: the month's bird's-eye view, Pipeline disposition (GRIP) and Zoho
 * disposition (ZOHO). Checked figure by figure against Google's own values (__tests__/sm-sheet.test.ts).
 *
 * The sheet's rules, as its formulas say:
 *  - achieved = value of the leads marked Closed (Pipeline disposition) whose week of closure is in the period;
 *  - QL = leads given (date of qualification) in the period, PSM QL or SM QL by lead source; closed = those QL now Closed;
 *  - average order value = achieved ÷ the number of Closed leads whose week of closure is in the period;
 *  - a percentage with nothing under it is "–" (null here).
 */
export type SheetLead = {
  /** Date of qualification, YYYY-MM-DD. */ date: string | null;
  /** Pipeline disposition. */ disp: string | null;
  /** The sheet's Zoho disposition label ("Design Discussion - Maybe"). */ zoho: string | null;
  value: number | null;
  /** "FY26/27 Q3 Week 9 (December)". */ week: string | null;
  /** "PSM QL" or "SM QL". */ source: string | null;
};
export type Part = { achieved: number; ql: number; closed: number; conversion: number | null; aov: number | null };
export type PeriodRow = Part & { id: string; label: string; target: number; achievedPct: number | null; psm: Part; sm: Part };

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const CLOSED = "Closed";
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const lastDay = (y: number, m: number) => new Date(y, m + 1, 0); // m: 0-based
const share = (a: number, b: number) => (b > 0 ? a / b : null);
const sum = (ls: SheetLead[]) => ls.reduce((n, l) => n + (Number(l.value) || 0), 0);
const weekMonthName = (w: string | null) => /\(([A-Za-z]+)\)/.exec(w ?? "")?.[1] ?? null;

/** The financial year's months in order (April first), as the sheet's Master Dashboard lists them. */
export function fyOrder(fyStartMonth = 4) {
  return Array.from({ length: 12 }, (_, i) => MONTHS[(fyStartMonth - 1 + i) % 12]);
}

/** Rows 3–8: year to date, Q1–Q4 and the current month, for one sales manager on `today`. */
export function periodTable(leads: SheetLead[], targets: Record<string, number>, today: Date, fyStartMonth = 4): PeriodRow[] {
  const order = fyOrder(fyStartMonth);
  const fyYear = today.getFullYear() - (today.getMonth() + 1 < fyStartMonth ? 1 : 0);
  const fyStart = new Date(fyYear, fyStartMonth - 1, 1);
  const ym = (i: number) => {
    const d = new Date(fyYear, fyStartMonth - 1 + i, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  };
  const nowIndex = order.indexOf(MONTHS[today.getMonth()]);
  const target = (from: number, n: number) => Array.from({ length: n }, (_, i) => targets[ym(from + i)] ?? 0).reduce((a, b) => a + b, 0);
  const given = (from: string, to: string) => (l: SheetLead) => !!l.date && l.date >= from && l.date <= to;

  const row = (id: string, label: string, tgt: number, inWeek: (l: SheetLead) => boolean, inDate: (l: SheetLead) => boolean): PeriodRow => {
    const part = (src?: string): Part => {
      const own = src ? leads.filter((l) => l.source === src) : leads;
      const won = own.filter((l) => l.disp === CLOSED && inWeek(l));
      const ql = own.filter(inDate), closed = ql.filter((l) => l.disp === CLOSED);
      const achieved = sum(won);
      return { achieved, ql: ql.length, closed: closed.length, conversion: share(closed.length, ql.length), aov: won.length ? achieved / won.length : null };
    };
    const psm = part("PSM QL"), sm = part("SM QL"), total = part();
    // The sheet adds PSM and SM for the QL and closed counts (F = K + P, G = L + Q).
    const ql = psm.ql + sm.ql, closed = psm.closed + sm.closed;
    return { id, label, target: tgt, ...total, ql, closed, conversion: share(closed, ql), achievedPct: share(total.achieved, tgt), psm, sm };
  };

  const inFyUpTo = (idx: number) => (l: SheetLead) => {
    const m = weekMonthName(l.week);
    return m !== null && order.indexOf(m) !== -1 && order.indexOf(m) <= idx;
  };
  const rows = [
    row("ytd", `Year to date (${order[0]} – ${MONTHS[today.getMonth()]})`, target(0, nowIndex + 1), inFyUpTo(nowIndex), given(iso(fyStart), iso(lastDay(today.getFullYear(), today.getMonth())))),
  ];
  for (let q = 0; q < 4; q++) {
    const from = new Date(fyYear, fyStartMonth - 1 + q * 3, 1);
    const to = lastDay(from.getFullYear(), from.getMonth() + 2);
    rows.push(row(`q${q + 1}`, `Q${q + 1} (${order[q * 3].slice(0, 3)} – ${order[q * 3 + 2].slice(0, 3)})`, target(q * 3, 3), (l) => (l.week ?? "").includes(` Q${q + 1} `), given(iso(from), iso(to))));
  }
  const month = MONTHS[today.getMonth()];
  rows.push(
    row("month", `${month} (current month)`, targets[ym(nowIndex)] ?? 0, (l) => (l.week ?? "").includes(`(${month})`),
      given(iso(new Date(today.getFullYear(), today.getMonth(), 1)), iso(lastDay(today.getFullYear(), today.getMonth())))),
  );
  return rows;
}

/** Rows 12–28 for the chosen month ("YYYY-MM"): the bird's-eye view, then Pipeline disposition and Zoho disposition. */
export function monthView(leads: SheetLead[], targets: Record<string, number>, month: string, zohoLabels: string[], newLabel = "New - Not Contacted") {
  const name = MONTHS[+month.slice(5) - 1];
  const from = `${month}-01`, to = iso(lastDay(+month.slice(0, 4), +month.slice(5) - 1));
  return periodView(leads, targets[month] ?? 0, name, from, to, (l) => (l.week ?? "").includes(`(${name})`), zohoLabels, newLabel);
}

/** The bird's-eye view for a whole financial year (owner, 10 Dec 2026: "give me year option here too"): targets added,
 *  closures by a week of closure in that year ("FY26/27 …"), qualified leads given from April to March. */
export function yearView(leads: SheetLead[], targets: Record<string, number>, fyStartKey: string, zohoLabels: string[], newLabel = "New - Not Contacted") {
  const y = +fyStartKey.slice(0, 4), m = +fyStartKey.slice(5, 7);
  const months = Array.from({ length: 12 }, (_, i) => `${y + Math.floor((m - 1 + i) / 12)}-${String(((m - 1 + i) % 12) + 1).padStart(2, "0")}`);
  const tag = `FY${String(y).slice(2)}/${String(y + 1).slice(2)}`;
  const last = months[11];
  const to = iso(lastDay(+last.slice(0, 4), +last.slice(5) - 1));
  const target = months.reduce((n, k) => n + (targets[k] ?? 0), 0);
  return periodView(leads, target, `FY ${y}–${String(y + 1).slice(2)}`, `${months[0]}-01`, to, (l) => (l.week ?? "").startsWith(tag), zohoLabels, newLabel);
}

function periodView(leads: SheetLead[], target: number, name: string, from: string, to: string, inMonth: (l: SheetLead) => boolean, zohoLabels: string[], newLabel: string) {
  const given = (src: string) => leads.filter((l) => l.source === src && !!l.date && l.date >= from && l.date <= to);
  const split = (src: string) => {
    const ql = given(src), closed = ql.filter((l) => l.disp === CLOSED);
    return { ql: ql.length, closures: closed.length, value: sum(closed) };
  };
  const psm = split("PSM QL"), sm = split("SM QL");
  const total = { ql: psm.ql + sm.ql, closures: psm.closures + sm.closures, value: psm.value + sm.value };
  const pick = (f: (l: SheetLead) => boolean) => {
    const ls = leads.filter(f);
    return { count: ls.length, value: sum(ls) };
  };
  return {
    name,
    birdsEye: {
      target,
      achieved: sum(leads.filter((l) => l.disp === CLOSED && inMonth(l))),
      psm, sm, total,
      conversion: { total: share(total.closures, total.ql), psm: share(psm.closures, psm.ql), sm: share(sm.closures, sm.ql) },
    },
    grip: [
      { label: "Maybe — till date", ...pick((l) => l.disp === "Maybe") },
      { label: "Closed — till date", ...pick((l) => l.disp === CLOSED) },
      ...["Maybe", "Closed", "Confirmed", "Uncertain", "Lost"].map((d) => ({ label: `${d} — ${name}`, ...pick((l) => l.disp === d && inMonth(l)) })),
      { label: `${newLabel} (till date)`, ...pick((l) => l.disp === newLabel) },
    ],
    zoho: [
      ...zohoLabels.filter((z) => z !== newLabel).map((z) => ({ label: z, ...pick((l) => l.zoho === z && inMonth(l)) })),
      { label: `${newLabel} (till date)`, ...pick((l) => l.zoho === newLabel) },
    ],
  };
}
