"use client";
import type { z } from "zod";
import type { taskReportSchema } from "@/lib/schemas/sunroof";
import { useSunroofMutation, useWorkspace } from "./use-workspace";

/** For me, Given by me, Done. Tasks come from the workflow; nobody creates them by hand. */
export function useTasks() {
  const query = useWorkspace();
  const tasks = query.data?.tasks ?? { toMe: [], byMe: [], done: [] };
  return { ...query, tasks, overdue: tasks.toMe.filter((t) => t.overdue).length };
}

export const useReportTask = () =>
  useSunroofMutation(({ orderId, ...v }: { orderId: string } & z.infer<typeof taskReportSchema>) => ({
    path: `tasks/${encodeURIComponent(orderId)}/report`, body: v,
  }), { success: (v) => (v.status === "done" ? "Reported done" : "Reported not done") });
