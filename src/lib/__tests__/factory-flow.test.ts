import { describe, expect, it } from "vitest";
import { columnOf, moveFor, nextMove, partOf } from "@/components/factory/flow";
import type { Order } from "@/types/sunroof";

const at = (key: string, detail = "") => ({ id: "o", stageInfo: { key, label: "", owner: "", detail, step: 1, of: 20 } }) as unknown as Order;

describe("factory pipeline moves follow the workflow", () => {
  it("maps stages to columns", () => {
    expect(columnOf(at("handover_to_factory"))).toBe("handover");
    expect(columnOf(at("rafter_payment_verification", "Consoles"))).toBe("payment");
    expect(columnOf(at("design_in_progress"))).toBeNull();
  });
  it("only the next step is allowed, plus QC fail back to production", () => {
    expect(moveFor(at("handover_to_factory"), "handover", "accepted")).toMatchObject({ action: "accept" });
    expect(moveFor(at("handover_to_factory"), "handover", "qc")).toBeNull(); // no skipping
    expect(moveFor(at("production_started"), "production", "accepted")).toBeNull(); // no going back
    expect(moveFor(at("qc"), "qc", "production")).toMatchObject({ kind: "qc_fail" });
    expect(moveFor(at("qc"), "qc", "dispatched")).toBeNull();
  });
  it("dispatch moves act on rafters first, then consoles", () => {
    expect(partOf(at("dispatch_pending", "Rafters"))).toBe("rafter");
    expect(moveFor(at("ready_to_dispatch", "Consoles"), "ready", "dispatched")).toMatchObject({ kind: "dispatch", action: "dispatched", part: "console" });
    expect(nextMove(at("dispatch_pending", "Rafters"))).toMatchObject({ action: "ready", part: "rafter" });
  });
  it("no factory move while waiting for the dispatch payment, or when dispatched", () => {
    expect(nextMove(at("rafter_payment_pending", "Rafters"))).toBeNull();
    expect(nextMove(at("dispatched"))).toBeNull();
  });
});
