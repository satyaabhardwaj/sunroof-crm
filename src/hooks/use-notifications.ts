"use client";
import type { Notice } from "@/types/sunroof";
import { useSunroofMutation, useWorkspace } from "./use-workspace";

/** The bell: Work and Payments columns, red count of unseen lines. */
export function useNotifications() {
  const query = useWorkspace();
  const all = query.data?.notifications ?? [];
  return {
    ...query,
    work: all.filter((n) => n.column === "work"),
    payments: all.filter((n) => n.column === "payments"),
    unread: all.filter((n) => n.unread).length,
  };
}

const without = (list: Notice[] | undefined, drop: (n: Notice) => boolean) => (list ?? []).filter((n) => !drop(n));

/** Opening the bell clears the red count (per person; never conflicts with other saves). */
export const useMarkSeen = () =>
  useSunroofMutation(() => ({ path: "notifications/seen" }), {
    silentError: true,
    optimistic: (ws) => ({ ...ws, notifications: (ws.notifications ?? []).map((n) => ({ ...n, unread: false })) }),
  });

/** A cross removes one line; Clear all empties a column. Only for you. */
export const useHideNotices = () =>
  useSunroofMutation((v: { ids?: string[]; column?: "work" | "payments" }) => ({ path: "notifications/hide", body: { ids: v.ids ?? [], column: v.column ?? "" } }), {
    optimistic: (ws, v) => ({ ...ws, notifications: without(ws.notifications, (n) => !!v.ids?.includes(n.id) || n.column === v.column) }),
  });
