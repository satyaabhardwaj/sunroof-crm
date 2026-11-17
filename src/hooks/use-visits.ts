"use client";
import type { z } from "zod";
import type { Calendar } from "@/types/sunroof";
import type { arriveSchema, bookingSchema, declineVisitSchema, rescheduleSchema, submitVisitSchema, visitReviewSchema } from "@/lib/schemas/sunroof";
import { useSunroofMutation, useSunroofQuery } from "./use-workspace";

const order = (id: string, rest: string) => `orders/${encodeURIComponent(id)}/${rest}`;

/** Every visit person's three daily slots for up to 31 days, the right people first, plus a suggestion. */
export const useCalendar = (orderId: string | null, start?: string, days = 14) =>
  useSunroofQuery<Calendar>(orderId ? "calendar" : null, { orderId: orderId ?? "", days, ...(start ? { start } : {}) });

export const useBookVisit = () =>
  useSunroofMutation(({ orderId, ...v }: { orderId: string } & z.infer<typeof bookingSchema>) => ({ path: order(orderId, "visits"), body: v }), {
    success: (v) => (v.kind === "pdi" ? "PDI booked" : "Measurement booked"),
  });
export const useAutoBookVisit = () =>
  useSunroofMutation(({ orderId, kind }: { orderId: string; kind: "measurement" | "pdi" }) => ({ path: order(orderId, "visits/auto"), body: { kind } }), {
    success: "Booked the earliest free slot",
  });

type Action =
  | { action: "accept" | "depart" }
  | z.infer<typeof declineVisitSchema>
  | z.infer<typeof rescheduleSchema>
  | z.infer<typeof arriveSchema>
  | z.infer<typeof submitVisitSchema>;
const done: Record<Action["action"], string> = {
  accept: "Visit confirmed",
  reject: "Visit declined; the designer will rebook",
  reschedule: "Visit moved",
  depart: "Marked on the way",
  arrive: "Marked reached site",
  submit: "Sent to the designer for review",
};
/** Measurement: accept/decline (Installation Managers), reschedule, on the way, reached, submit. */
export const useVisitAction = () =>
  useSunroofMutation(({ orderId, visitId, ...v }: { orderId: string; visitId: string } & Action) => ({
    path: order(orderId, `visits/${encodeURIComponent(visitId)}`), body: v,
  }), { success: (v) => done[v.action] });

/** Designer: approve the visit or ask for corrections. */
export const useReviewVisit = () =>
  useSunroofMutation(({ orderId, visitId, ...v }: { orderId: string; visitId: string } & z.infer<typeof visitReviewSchema>) => ({
    path: order(orderId, `visits/${encodeURIComponent(visitId)}/review`), body: v,
  }), { success: (v) => (v.approve ? "Measurement approved" : "Corrections requested") });

/** Same list as SITE_ASK_ITEMS in backend/sunroof.py. */
export const SITE_ASK_ITEMS = [
  "Contact person", "Contact person phone", "Site in-charge phone", "Exact address", "Google Maps location",
  "Floor", "Architect", "Site size", "Site access or timing",
] as const;

/** Measurement sends the order back to its designer for missing site or client details. */
export const useSiteAsk = () =>
  useSunroofMutation(({ orderId, ...v }: { orderId: string; items: string[]; note: string }) => ({
    path: `orders/${encodeURIComponent(orderId)}/site-ask`, body: v,
  }), { success: "Sent to the designer" });
