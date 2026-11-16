"use client";
import type { z } from "zod";
import type { clientDecisionSchema, drawingVersionSchema, handoverSchema, headReviewSchema, sendDrawingSchema } from "@/lib/schemas/sunroof";
import { useSunroofMutation } from "./use-workspace";

const order = (id: string, rest: string) => `orders/${encodeURIComponent(id)}/${rest}`;

export const useStartDesign = () => useSunroofMutation((orderId: string) => ({ path: order(orderId, "design-start") }), { success: "Design started" });
export const useSubmitDrawing = () =>
  useSunroofMutation(({ orderId, ...v }: { orderId: string } & z.infer<typeof drawingVersionSchema>) => ({ path: order(orderId, "drawings"), body: v }), {
    success: "Drawing version submitted",
  });
/** Design Head: approve V4+ or return it with a reason. */
export const useHeadReview = () =>
  useSunroofMutation(({ orderId, version, ...v }: { orderId: string; version: number } & z.infer<typeof headReviewSchema>) => ({
    path: order(orderId, `drawings/${version}/head`), body: v,
  }), { success: (v) => (v.approve ? "Version approved for the client" : "Version returned to the designer") });
/** Email the client a link to this version; the response holds the link and WhatsApp links. */
export const useSendDrawing = () =>
  useSunroofMutation(({ orderId, version, ...v }: { orderId: string; version: number } & z.infer<typeof sendDrawingSchema>) => ({
    path: order(orderId, `drawings/${version}/send`), body: v,
  }), { success: "Link ready to share with the client" });
/** Designer records a decision the client gave by phone or WhatsApp. */
export const useClientDecision = () =>
  useSunroofMutation(({ orderId, version, ...v }: { orderId: string; version: number } & z.infer<typeof clientDecisionSchema>) => ({
    path: order(orderId, `drawings/${version}/client`), body: v,
  }), { success: (v) => (v.approve ? "Client approval recorded" : "Client's changes recorded") });
export const useHandover = () =>
  useSunroofMutation(({ orderId, ...v }: { orderId: string } & z.infer<typeof handoverSchema>) => ({ path: order(orderId, "handover"), body: v }), {
    success: "Sent to the factory",
  });
