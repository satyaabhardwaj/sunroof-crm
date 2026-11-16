"use client";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { uploadFile, type ApiError } from "@/lib/api-client";
import { uploadType } from "@/lib/schemas/sunroof";
import type { Workspace } from "@/types/sunroof";
import { useDepartment, workspaceKey } from "./use-workspace";

type Kind = "drawing" | "photo" | "cad" | "client_pdf";

/**
 * Upload one file for an order (visit evidence, CAD, client PDF) with progress.
 * The content type comes from the file name, so .dwg works even when the browser leaves it empty.
 * Returns the new document's id (the newest document of that kind).
 */
export function useUpload() {
  const department = useDepartment();
  const client = useQueryClient();
  const [progress, setProgress] = useState(0);
  const mutation = useMutation<{ workspace: Workspace; documentId: string | null }, ApiError | Error, { orderId: string; kind: Kind; file: File; visitId?: string }>({
    mutationFn: async ({ orderId, kind, file, visitId = "" }) => {
      const check = uploadType(kind, file);
      if ("error" in check) throw new Error(check.error);
      setProgress(0);
      await client.cancelQueries({ queryKey: workspaceKey(department) });
      const revision = client.getQueryData<Workspace>(workspaceKey(department))?.revision ?? 0;
      const workspace = await uploadFile<Workspace>(
        `/api/sunroof/orders/${encodeURIComponent(orderId)}/documents`,
        file,
        check.type,
        { revision, kind, department, visitId },
        setProgress,
      );
      const docs = workspace.orders.find((o) => o.id === orderId)?.documents ?? [];
      const documentId = [...docs].reverse().find((d) => d.kind === kind && (d.visitId ?? "") === visitId)?.id ?? null;
      return { workspace, documentId };
    },
    onSuccess: ({ workspace }) => (client.setQueryData(workspaceKey(department), workspace), toast.success("Uploaded")),
    onError: (error) => {
      if ("conflict" in error && error.conflict) void client.invalidateQueries({ queryKey: workspaceKey(department) });
      toast.error(error.message);
    },
    onSettled: () => setProgress(0),
  });
  return { ...mutation, progress };
}

/** Same-origin link to download or open a document. */
export const documentUrl = (orderId: string, fileId: string) =>
  `/api/sunroof/orders/${encodeURIComponent(orderId)}/documents/${encodeURIComponent(fileId)}`;
