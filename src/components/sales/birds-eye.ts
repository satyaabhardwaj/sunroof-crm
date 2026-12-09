import { stageOf, weekMonth, type Row, type SalesSheet } from "./sales-data";

/**
 * The bird's-eye view of one sales manager for one month (9 Dec 2026, owner: "more information, conversion ratio on the
 * cards; open one and everything in the bird's-eye view, decluttered"), worked out as the Pipeline Grip sheet does:
 *
 *  - qualified leads (QL) = leads given in the month, PSM QL (lead source PSM) and SM QL (the sales manager's own);
 *  - closures = those leads now closed: marked Closed in Pipeline disposition (by the Sales Head, the sales manager, or
 *    following Zoho's Closed: owner, 9 Dec 2026), for everyone;
 *  - achieved = value of the leads marked Closed whose week of closure falls in the month (the server's own figure);
 *    `closedThisMonth` are those very leads, so the Target card's count, average and total agree;
 *  - Pipeline disposition and Zoho disposition of the month = leads whose week of closure is in the month.
 */
export type Split = { ql: number; closed: number; value: number };
export type Period = { id: string; label: string; months: string[] };

export function birdsEye(d: SalesSheet, sm: string, month: string, periods: Period[]) {
  const head = !d.me;
  const [psm, own] = d.config.sources;
  const leads: Row[] = (d.rows[sm] ?? []).map((l) => ({ ...l, sm }));
  const closed = (r: Row) => r.Pipeline_Disposition === "Closed";
  const value = (rs: Row[]) => rs.reduce((n, r) => n + (Number(r.Value) || 0), 0);
  const given = (ms: string[], src?: string) => leads.filter((r) => ms.includes((r.Date_Given ?? "").slice(0, 7)) && (!src || r.Lead_Source === src));
  const split = (ms: string[], src?: string): Split => {
    const ql = given(ms, src), c = ql.filter(closed);
    return { ql: ql.length, closed: c.length, value: value(c) };
  };
  const target = (ms: string[]) => ms.reduce((n, m) => n + (d.targets[sm]?.[m] ?? 0), 0);
  const achieved = (ms: string[]) => ms.reduce((n, m) => n + (d.achieved?.[sm]?.[m] ?? 0), 0);
  const inMonth = (r: Row) => weekMonth(r.Closure_Week, d.config.fyStartMonth) === month;

  const total = split([month]), fromPsm = split([month], psm), fromSm = split([month], own);
  const open = leads.filter((r) => d.config.openStages.includes(stageOf(r)));
  const byStage = d.stageChoices.map((s) => {
    const rs = leads.filter((r) => stageOf(r) === s);
    return { stage: s, count: rs.length, value: value(rs), month: leads.filter((r) => stageOf(r) === s && inMonth(r)).length };
  });
  // Pipeline disposition (the Sales Head only), as the sheet lists it: till date, then the month's.
  const disp = (name: string, monthOnly: boolean) => {
    const rs = leads.filter((r) => r.Pipeline_Disposition === name && (!monthOnly || inMonth(r)));
    return { count: rs.length, value: value(rs) };
  };
  const pipeline = head
    ? [
        { label: "Maybe — till date", ...disp("Maybe", false) },
        { label: "Closed — till date", ...disp("Closed", false) },
        ...d.config.dispositions.map((x) => ({ label: `${x} — this month`, ...disp(x, true) })),
      ]
    : null;
  const zohoMonth = d.zohoChoices.map((s) => {
    const rs = leads.filter((r) => r.Zoho_Disposition === s && inMonth(r));
    return { stage: s, count: rs.length, value: value(rs) };
  });
  return {
    head, closedBy: "Pipeline disposition", sources: [psm, own] as const,
    opening: d.openings?.[sm]?.[month] ?? null,
    target: target([month]), achieved: achieved([month]), closedThisMonth: leads.filter((r) => closed(r) && inMonth(r)), closingThisMonth: leads.filter((r) => inMonth(r) && d.config.openStages.includes(stageOf(r))),
    total, fromPsm, fromSm, open: { count: open.length, value: value(open) }, byStage, pipeline, zohoMonth,
    periods: periods.map((p) => ({ ...p, target: target(p.months), achieved: achieved(p.months), total: split(p.months), psm: split(p.months, psm), sm: split(p.months, own) })),
  };
}

export type BirdsEye = ReturnType<typeof birdsEye>;
/** A share as Google's sheet shows it: whole per cent, or a dash when there is nothing to divide by. */
export const pct = (a: number, b: number) => (b ? Math.round((100 * a) / b) + "%" : "–");
