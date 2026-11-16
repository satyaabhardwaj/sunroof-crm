"use client";
import type { z } from "zod";
import type { receiptReviewSchema, receiptSchema } from "@/lib/schemas/sunroof";
import { useSunroofMutation } from "./use-workspace";

/** Designer records a payment the client made (any amount); it counts only after Accounts confirms. */
export const useSubmitReceipt = () =>
  useSunroofMutation(({ orderId, ...v }: { orderId: string } & z.infer<typeof receiptSchema>) => ({
    path: `orders/${encodeURIComponent(orderId)}/receipts`, body: v,
  }), { success: "Payment sent to Accounts to verify" });

/** Accounts confirms or rejects (reason required). */
export const useReviewReceipt = () =>
  useSunroofMutation(({ orderId, receiptId, ...v }: { orderId: string; receiptId: string } & z.infer<typeof receiptReviewSchema>) => ({
    path: `orders/${encodeURIComponent(orderId)}/receipts/${encodeURIComponent(receiptId)}/review`, body: v,
  }), { success: (v) => (v.approve ? "Payment confirmed" : "Payment rejected") });
