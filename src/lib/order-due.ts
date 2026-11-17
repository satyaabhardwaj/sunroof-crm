/**
 * What is due on an order and where the order is, worked out in the browser from fields the workspace
 * already sends (stage, open task, visits, key dates, cash flow). Display and filtering only: no gate maths.
 */
import { todayIST } from "./dates";
import { stageOwner } from "./stages";
import type { Order, Visit } from "@/types/sunroof";

export const DUE_KINDS = [
  ["payment", "Payment due"],
  ["measurement", "Measurement due"],
  ["factory", "Factory due"],
  ["pdi", "PDI due"],
] as const;
export type DueKind = (typeof DUE_KINDS)[number][0];

export const WHERE_KEYS = [
  ["design", "With design"],
  ["measurement", "At measurement"],
  ["factory", "With factory"],
  ["pdi", "At PDI"],
  ["dispatched", "Dispatched"],
] as const;
export type WhereKey = (typeof WHERE_KEYS)[number][0];

/** Narrower Stage chips (owner, 17 Nov): drawings still to make, versions waiting for a yes, and payment to collect or verify. */
export const DESIGN_STEPS = [
  ["design-make", "Design to be made"],
  ["design-approve", "Design to be approved"],
  ["payment", "Payment"],
] as const;
const PAYMENT_STEP = new Set(["production_payment_pending", "production_payment_verification", "rafter_payment_pending", "rafter_payment_verification"]);
export type DesignStep = (typeof DESIGN_STEPS)[number][0];

export type Filters = { scope: "all" | "needs"; due: string[]; where: string | null; when?: "overdue" | "soon" | null };
export type DueItem = { kind: "task" | "measurement" | "pdi" | "dispatch" | "install" | "handover"; label: string; date: string };
export type Urgency = "overdue" | "soon" | null;

const PAYMENT_STAGES = new Set(["production_payment_pending", "rafter_payment_pending"]);
const MEASUREMENT_STAGES = new Set(["measurement_to_assign", "measurement_in_progress"]);
const FACTORY_STAGES = new Set(["handover_to_factory", "production_pending", "production_started", "qc", "ready_packed"]);

/** A date-only string or an ISO time -> "YYYY-MM-DD" in India time. */
export function toDay(value?: string | null): string | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : todayIST(d);
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(day + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10);
}

const openVisit = (v: Visit) => v.status !== "approved" && v.status !== "rejected";
const openVisits = (o: Order, kind: Visit["kind"]) => (o.visits ?? []).filter((v) => v.kind === kind && openVisit(v));
const earliest = (days: (string | null)[]) => (days.filter(Boolean) as string[]).sort()[0] ?? null;

/** The designer must act now: the open task is theirs, or (with no task) the stage belongs to Design. */
export const needsMe = (o: Order) => (o.task ? o.task.to.startsWith("designer:") : o.stageInfo?.owner === "design");

/** Which "What's due" groups the order is in. */
export function dueKinds(o: Order): DueKind[] {
  const key = o.stageInfo?.key ?? "";
  const kinds: DueKind[] = [];
  if (PAYMENT_STAGES.has(key)) kinds.push("payment");
  if (MEASUREMENT_STAGES.has(key) || openVisits(o, "measurement").length) kinds.push("measurement");
  if (FACTORY_STAGES.has(key)) kinds.push("factory");
  if (key !== "dispatched" && (openVisits(o, "pdi").length || (o.pdiRequired && !o.pdiApproved))) kinds.push("pdi");
  return kinds;
}

/** The date that goes with one "What's due" group (may be unknown). */
export function dueDateFor(o: Order, kind: DueKind): string | null {
  const task = toDay(o.task?.due);
  if (kind === "payment") return task;
  if (kind === "measurement") return earliest(openVisits(o, "measurement").map((v) => toDay(v.start))) ?? task;
  if (kind === "factory") return task ?? toDay(o.dates?.requiredDispatch);
  return earliest(openVisits(o, "pdi").map((v) => toDay(v.start)));
}

/** The "Where it is" group: the order's current stage, by whose stage it is. Accounts and dispatch-team stages have no chip. */
export function whereOf(o: Order): WhereKey | null {
  const key = o.stageInfo?.key ?? "";
  if (key === "dispatched") return "dispatched";
  if (openVisits(o, "pdi").length) return "pdi";
  const owner = stageOwner(key);
  if (owner === "design" || owner === "design-head") return "design";
  if (owner === "measurement") return "measurement";
  if (owner === "factory") return "factory";
  return null;
}

/** Design to be made (measurement done, design in progress) or to be approved (a version with the Design Head or the client). */
export function designStepOf(o: Order): DesignStep | null {
  const key = o.stageInfo?.key ?? "";
  if (key === "measurement_done" || key === "design_in_progress") return "design-make";
  if (key === "approval_pending") return "design-approve";
  if (PAYMENT_STEP.has(key)) return "payment";
  return null;
}

/** A "Where it is" chip matches its stage group; the two design steps match only their own stages. */
export function inWhere(o: Order, where: string): boolean {
  return where.startsWith("design-") || where === "payment" ? designStepOf(o) === where : whereOf(o) === where;
}

/** Every dated thing on the order, for the calendar and timeline. */
export function dueItems(o: Order): DueItem[] {
  const items: DueItem[] = [];
  const add = (kind: DueItem["kind"], label: string, value?: string | null) => {
    const date = toDay(value);
    if (date) items.push({ kind, label, date });
  };
  if (o.task) add("task", o.task.title, o.task.due);
  for (const v of openVisits(o, "measurement")) add("measurement", "Measurement visit", v.start);
  for (const v of openVisits(o, "pdi")) add("pdi", "PDI visit", v.start);
  const done = (part: "rafter" | "console") => o.dispatch?.[part]?.status === "dispatched";
  if (o.stageInfo?.key !== "dispatched") add("dispatch", "Dispatch needed by", o.dates?.requiredDispatch);
  if (!done("rafter")) add("dispatch", "Rafter dispatch", o.dates?.rafterDispatch);
  if (!done("console")) add("dispatch", "Console dispatch", o.dates?.consoleDispatch);
  add("install", "Rafter installation", o.dates?.rafterInstallation);
  add("install", "Console installation", o.dates?.consoleInstallation);
  add("handover", "Handover", o.dates?.inauguration);
  return items.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * The next thing due: the earliest open item. Installation and handover dates have no "done" mark in the data,
 * so once they are in the past they are not counted as overdue.
 */
export function nextDue(o: Order, today = todayIST()): DueItem | null {
  return dueItems(o).find((i) => (i.kind === "install" || i.kind === "handover" ? i.date >= today : true)) ?? null;
}

/** Overdue (before today) or soon (today to three days ahead). */
export function urgencyOf(date: string | null | undefined, today = todayIST()): Urgency {
  if (!date) return null;
  if (date < today) return "overdue";
  return date <= addDays(today, 3) ? "soon" : null;
}

/** The first payment gate with a balance left (production, then rafter, then dispatch), as the server sent it. */
export function amountDue(o: Order): number | null {
  const cf = o.cashFlow;
  if (!cf) return null;
  for (const gate of [cf.production, cf.rafter, cf.dispatch]) if (gate?.balance && gate.balance > 0) return gate.balance;
  return null;
}

/** Rows combine with AND; "What's due" chips combine with OR. */
export function applyFilters(orders: Order[], f: Filters, today = todayIST()): Order[] {
  return orders.filter(
    (o) =>
      (f.scope === "all" || needsMe(o)) &&
      (!f.when || urgencyOf(nextDue(o, today)?.date, today) === f.when) &&
      (!f.due.length || dueKinds(o).some((k) => f.due.includes(k))) &&
      (!f.where || inWhere(o, f.where)),
  );
}

const worst = (a: Urgency, b: Urgency): Urgency => (a === "overdue" || b === "overdue" ? "overdue" : a ?? b);

/** Live counts and the worst urgency per chip, over the orders in the chosen scope. */
export function chipStats(orders: Order[], scope: Filters["scope"], today = todayIST()) {
  const due = Object.fromEntries(DUE_KINDS.map(([k]) => [k, { count: 0, urgency: null as Urgency }])) as Record<DueKind, { count: number; urgency: Urgency }>;
  const where = Object.fromEntries([...WHERE_KEYS, ...DESIGN_STEPS].map(([k]) => [k, { count: 0, urgency: null as Urgency }])) as Record<WhereKey | DesignStep, { count: number; urgency: Urgency }>;
  for (const o of orders) {
    if (scope === "needs" && !needsMe(o)) continue;
    for (const k of dueKinds(o)) {
      due[k].count++;
      due[k].urgency = worst(due[k].urgency, urgencyOf(dueDateFor(o, k), today));
    }
    for (const w of [whereOf(o), designStepOf(o)]) {
      if (!w) continue;
      where[w].count++;
      where[w].urgency = worst(where[w].urgency, urgencyOf(nextDue(o, today)?.date, today));
    }
  }
  return { due, where };
}
