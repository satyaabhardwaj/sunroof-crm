"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { createApiClient, type ApiError } from "@/lib/api-client";
import type { DesignerRanking, Workspace } from "@/types/sunroof";
import type { z } from "zod";
import type {
  allocationSchema, assignmentSchema, membershipSchema, newDesignerSchema, newWorkerSchema, presenceSchema, staffUpdateSchema,
} from "@/lib/schemas/sunroof";
import { useDepartment, useSunroofMutation, useSunroofQuery, workspaceKey } from "./use-workspace";

/** Design Head: team, skills, targets, allocation, assignment. Admin: link logins. */
export const useAddDesigner = () =>
  useSunroofMutation((v: z.infer<typeof newDesignerSchema>) => ({ path: "designers", body: v }), { success: "Designer added" });
export const useAddWorker = () =>
  useSunroofMutation((v: z.infer<typeof newWorkerSchema>) => ({ path: "workers", body: v }), { success: "Visit person added" });
export const useUpdateStaff = () =>
  useSunroofMutation(({ id, ...v }: { id: string } & z.infer<typeof staffUpdateSchema>) => ({ path: `staff/${encodeURIComponent(id)}`, body: v }), {
    success: "Saved",
  });
export const usePresence = () =>
  useSunroofMutation((v: z.infer<typeof presenceSchema>) => ({ path: "presence", body: v }), {
    success: (v) => (v.available ? "Punched in for today" : "Punched out"),
  });
export const useAllocation = () =>
  useSunroofMutation((v: z.infer<typeof allocationSchema>) => ({ path: "allocation", body: v }), { success: "Allocation rules saved" });
export const useMembership = () =>
  useSunroofMutation((v: z.infer<typeof membershipSchema>) => ({ path: "members", body: v }), { success: "Login linked" });
export const useStaffSync = () => useSunroofMutation(() => ({ path: "staff-sync" }), { success: "Staff read from Zoho" });

export const useAssign = () =>
  useSunroofMutation(({ orderId, ...v }: { orderId: string } & z.infer<typeof assignmentSchema>) => ({
    path: `orders/${encodeURIComponent(orderId)}/assignment`, body: v,
  }), { success: "Designer assigned" });
export const useAutoAssign = () =>
  useSunroofMutation((orderId: string) => ({ path: `orders/${encodeURIComponent(orderId)}/auto-assign` }), { success: "Designer assigned automatically" });
export const useAutoAssignAll = () => useSunroofMutation(() => ({ path: "auto-assign" }), { success: "Every waiting order has a designer" });

export const useDesignerRanking = (orderId: string | null) =>
  useSunroofQuery<DesignerRanking>(orderId ? `orders/${encodeURIComponent(orderId)}/designer-ranking` : null);

/** Upload the skill matrix sheet exported as CSV (the body is the CSV text; revision goes in the query). */
export function useSkillMatrixImport() {
  const department = useDepartment();
  const client = useQueryClient();
  return useMutation<Workspace, ApiError, string>({
    mutationFn: async (csv) => {
      await client.cancelQueries({ queryKey: workspaceKey(department) });
      const revision = client.getQueryData<Workspace>(workspaceKey(department))?.revision ?? 0;
      const { data } = await createApiClient().post<Workspace>("/api/sunroof/skill-matrix", csv, {
        params: { revision, department },
        headers: { "Content-Type": "text/csv" },
      });
      return data;
    },
    onSuccess: (ws) => (client.setQueryData(workspaceKey(department), ws), toast.success("Skill matrix imported")),
    onError: (error) => (error.conflict && void client.invalidateQueries({ queryKey: workspaceKey(department) }), toast.error(error.message)),
  });
}
