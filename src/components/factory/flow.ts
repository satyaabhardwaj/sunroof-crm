import type { Order, Part } from "@/types/sunroof";

/**
 * The factory pipeline, from the backend's 20 stages (sunroof_rules.stage_of): one column per step the factory
 * or dispatch team acts on, plus "waiting for payment" where the move belongs to Design and Accounts.
 */
export const COLUMNS = [
  { key: "handover", label: "New handovers", hint: "Accept the handover" },
  { key: "accepted", label: "Accepted", hint: "Start production" },
  { key: "production", label: "In production", hint: "Mark production complete" },
  { key: "qc", label: "QC", hint: "Pass QC, or fail it back to production" },
  { key: "packing", label: "QC passed", hint: "Pack it" },
  { key: "payment", label: "Waiting for dispatch payment", hint: "Design collects, Accounts verifies, then dispatch is requested" },
  { key: "requested", label: "Dispatch requested", hint: "Get it ready" },
  { key: "ready", label: "Ready to dispatch", hint: "Dispatch it" },
  { key: "dispatched", label: "Dispatched", hint: "Rafters and consoles out" },
] as const;
export type ColumnKey = (typeof COLUMNS)[number]["key"];

const BY_STAGE: Record<string, ColumnKey> = {
  handover_to_factory: "handover",
  production_pending: "accepted",
  production_started: "production",
  qc: "qc",
  ready_packed: "packing",
  rafter_payment_pending: "payment",
  rafter_payment_verification: "payment",
  request_dispatch: "payment",
  dispatch_pending: "requested",
  ready_to_dispatch: "ready",
  dispatched: "dispatched",
};
export const columnOf = (o: Order): ColumnKey | null => BY_STAGE[o.stageInfo?.key ?? ""] ?? null;

/** Rafters first, then consoles: the part currently moving (from the stage detail "Rafters" / "Consoles"). */
export const partOf = (o: Order): Part => (o.stageInfo?.detail?.startsWith("Consoles") ? "console" : "rafter");

export type Move =
  | { kind: "factory"; action: "accept" | "start" | "complete" | "qc_pass" | "packed"; label: string }
  | { kind: "qc_fail"; label: string }
  | { kind: "dispatch"; action: "ready" | "dispatched"; part: Part; label: string };

/** The one action a drop from `from` to `to` performs, or null when the move is not allowed. */
export function moveFor(o: Order, from: ColumnKey, to: ColumnKey): Move | null {
  const part = partOf(o);
  const name = part === "rafter" ? "rafters" : "consoles";
  const pairs: Record<string, Move> = {
    "handover>accepted": { kind: "factory", action: "accept", label: "Accept the handover" },
    "accepted>production": { kind: "factory", action: "start", label: "Start production" },
    "production>qc": { kind: "factory", action: "complete", label: "Production complete" },
    "qc>packing": { kind: "factory", action: "qc_pass", label: "QC passed" },
    "qc>production": { kind: "qc_fail", label: "QC failed: repair or replace" },
    "packing>payment": { kind: "factory", action: "packed", label: "Ready & packed" },
    "packing>requested": { kind: "factory", action: "packed", label: "Ready & packed" },
    "requested>ready": { kind: "dispatch", action: "ready", part, label: `Ready to dispatch (${name})` },
    "ready>dispatched": { kind: "dispatch", action: "dispatched", part, label: `Dispatched (${name})` },
  };
  return pairs[`${from}>${to}`] ?? null;
}

/** The forward move from a column (the card's button), if the factory has one there. */
export function nextMove(o: Order): Move | null {
  const from = columnOf(o);
  if (!from) return null;
  const next: Partial<Record<ColumnKey, ColumnKey>> = { handover: "accepted", accepted: "production", production: "qc", qc: "packing", packing: "payment", requested: "ready", ready: "dispatched" };
  return next[from] ? moveFor(o, from, next[from]!) : null;
}
