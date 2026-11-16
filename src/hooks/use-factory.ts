"use client";
import type { DispatchActionInput, FactoryActionInput } from "@/lib/schemas/sunroof";
import { useSunroofMutation } from "./use-workspace";

const said: Record<FactoryActionInput["action"], string> = {
  accept: "Handover accepted",
  issue: "Issue reported to the designer and Design Head",
  resolve: "Issue resolved",
  start: "Production started",
  complete: "Production complete; QC next",
  qc_pass: "QC passed",
  qc_fail: "QC failed; back to production",
  packed: "Ready & packed",
};
/** Factory steps; the Design Head may only resolve issues. */
export const useFactoryAction = () =>
  useSunroofMutation(({ orderId, ...v }: { orderId: string } & FactoryActionInput) => ({
    path: `orders/${encodeURIComponent(orderId)}/factory`, body: v,
  }), { success: (v) => said[v.action] });

/** Rafters first, then consoles. Design requests; Factory marks ready and dispatched. */
export const useDispatchAction = () =>
  useSunroofMutation(({ orderId, ...v }: { orderId: string } & DispatchActionInput) => ({
    path: `orders/${encodeURIComponent(orderId)}/dispatch`, body: v,
  }), {
    success: (v) => `${v.part === "rafter" ? "Rafters" : "Consoles"} ${{ request: "requested for dispatch", ready: "ready to dispatch", dispatched: "dispatched" }[v.action]}`,
  });
