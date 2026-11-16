"use client";
import type { z } from "zod";
import type { areaSchema, contactSchema, keyDatesSchema, moneySchema, profileSchema } from "@/lib/schemas/sunroof";
import { useSunroofMutation } from "./use-workspace";

const order = (id: string, rest: string) => `orders/${encodeURIComponent(id)}/${rest}`;
type With<T> = { orderId: string } & T;

/** Designer fills in what Sales left out. Only changed fields are sent. */
export const useContact = () =>
  useSunroofMutation(({ orderId, ...v }: With<z.infer<typeof contactSchema>>) => ({ path: order(orderId, "contact"), body: v }), { success: "Client details saved" });
export const useProfile = () =>
  useSunroofMutation(({ orderId, ...v }: With<z.infer<typeof profileSchema>>) => ({ path: order(orderId, "profile"), body: v }), { success: "Project profile saved" });
/** Accounts: order value, plan, money received before Design. */
export const useMoney = () =>
  useSunroofMutation(({ orderId, ...v }: With<z.infer<typeof moneySchema>>) => ({ path: order(orderId, "money"), body: v }), { success: "Order value and plan saved" });
export const useAddArea = () =>
  useSunroofMutation(({ orderId, ...v }: With<z.infer<typeof areaSchema>>) => ({ path: order(orderId, "areas"), body: v }), { success: (v) => `Area "${v.name}" added` });
/** Send only the dates that changed; null clears one. Factory may send requiredDispatch only. */
export const useKeyDates = () =>
  useSunroofMutation(({ orderId, ...v }: With<z.infer<typeof keyDatesSchema>>) => ({ path: order(orderId, "dates"), body: v }), { success: "Dates saved" });
