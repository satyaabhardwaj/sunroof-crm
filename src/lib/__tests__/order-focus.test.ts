import { describe, expect, it } from "vitest";
import { focusOf } from "@/components/orders/order-sheet";
import type { Order } from "@/types/sunroof";

const order = (key: string) => ({ stageInfo: { key, label: "", owner: "", detail: "", step: 1, of: 20 } }) as unknown as Order;

describe("the order sheet opens where the current step is", () => {
  it.each([
    ["measurement_to_assign", "work", "measurement"],
    ["measurement_in_progress", "work", "measurement"],
    ["design_in_progress", "work", "design"],
    ["approval_pending", "work", "design"],
    ["production_payment_pending", "money", "payments"],
    ["rafter_payment_verification", "money", "payments"],
    ["approved", "work", "factory"],
    ["request_dispatch", "work", "factory"],
    ["qc", "work", "factory"],
  ])("%s → %s / %s", (key, tab, section) => expect(focusOf(order(key))).toEqual({ tab, section }));
});
