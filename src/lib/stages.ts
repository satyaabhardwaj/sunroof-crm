/**
 * The 20 Sunrooof stages and their owners, as computed by backend/sunroof_rules.py (STAGES).
 * The workspace response also sends `stages`; this copy is for colours, grouping and offline labels.
 */
export const OWNERS = ["design-head", "design", "measurement", "accounts", "factory", "dispatch"] as const;
export type Owner = (typeof OWNERS)[number];

export const STAGES = [
  ["designer_to_assign", "Designer to be assigned", "design-head"],
  ["measurement_to_assign", "Measurement to be assigned", "design"],
  ["measurement_in_progress", "Measurement in progress", "measurement"],
  ["measurement_done", "Measurement done", "design"],
  ["design_in_progress", "Design in progress", "design"],
  ["approval_pending", "Approval pending", "design"],
  ["approved", "Approved", "design"],
  ["production_payment_pending", "Production payment pending", "design"],
  ["production_payment_verification", "Production payment verification", "accounts"],
  ["handover_to_factory", "Handover to factory", "design"],
  ["production_pending", "Production pending", "factory"],
  ["production_started", "Production started", "factory"],
  ["qc", "QC", "factory"],
  ["ready_packed", "Ready & packed", "factory"],
  ["rafter_payment_pending", "Rafter dispatch payment", "design"],
  ["rafter_payment_verification", "Rafter payment verification", "accounts"],
  ["request_dispatch", "Request for dispatch", "design"],
  ["dispatch_pending", "Dispatch pending", "dispatch"],
  ["ready_to_dispatch", "Ready to dispatch", "dispatch"],
  ["dispatched", "Dispatched", "dispatch"],
] as const satisfies readonly (readonly [string, string, Owner])[];

export type StageKey = (typeof STAGES)[number][0];

export const OWNER_LABEL: Record<Owner, string> = {
  "design-head": "Design Head",
  design: "Designer",
  measurement: "Measurement",
  accounts: "Accounts",
  factory: "Factory",
  dispatch: "Dispatch team",
};

/** Badge tone per owner: one colour family per team, all AA in light and dark. */
export const OWNER_TONE: Record<Owner, "peach" | "primary" | "sky" | "warning" | "info" | "success"> = {
  "design-head": "peach",
  design: "primary",
  measurement: "sky",
  accounts: "warning",
  factory: "info",
  dispatch: "success",
};

export function stageOwner(key: string): Owner {
  return (STAGES.find(([k]) => k === key)?.[2] ?? "design") as Owner;
}
