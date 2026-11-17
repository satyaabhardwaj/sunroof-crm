import { describe, expect, it } from "vitest";
import { applyFilters, chipStats, designStepOf } from "@/lib/order-due";
import { NO_FILTERS } from "@/hooks/use-ui-store";
import type { Order } from "@/types/sunroof";

const at = (key: string, owner = "design") => ({ id: key, stageInfo: { key, label: key, owner, detail: "", step: 1, of: 20 }, history: [] }) as unknown as Order;

describe("Where it is: Design to be made / to be approved", () => {
  const orders = [at("measurement_done"), at("design_in_progress"), at("approval_pending"), at("approved"), at("qc", "factory"), at("production_payment_verification", "accounts")];
  it("sorts design stages into the two steps", () => {
    expect(orders.map(designStepOf)).toEqual(["design-make", "design-make", "design-approve", null, null, "payment"]);
  });
  it("filters and counts each step, inside the Design total", () => {
    const ids = (where: string) => applyFilters(orders, { ...NO_FILTERS, where }).map((o) => o.id);
    expect(ids("design-make")).toEqual(["measurement_done", "design_in_progress"]);
    expect(ids("design-approve")).toEqual(["approval_pending"]);
    expect(ids("design")).toEqual(["measurement_done", "design_in_progress", "approval_pending", "approved"]);
    expect(ids("payment")).toEqual(["production_payment_verification"]);
    const stats = chipStats(orders, "all");
    expect([stats.where.design.count, stats.where["design-make"].count, stats.where["design-approve"].count]).toEqual([4, 2, 1]);
  });
});
