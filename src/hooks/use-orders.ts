"use client";
import { useMemo } from "react";
import type { Order, Workspace } from "@/types/sunroof";
import { useUi } from "./use-ui-store";
import { useWorkspace } from "./use-workspace";

/** Orders after the shared search box and person filter. Search uses the server's search text (all names, IDs, aliases). */
export function filterOrders(orders: Order[], search: string, person: string, department: string) {
  const q = search.trim().toLowerCase();
  return orders.filter(
    (o) =>
      (!person ||
        (department === "measurement" ? (o.visits ?? []).some((v) => v.workerId === person) : o.designerId === person)) &&
      (!q || `${o.search ?? ""} ${o.reference} ${o.client} ${o.location} ${o.models.map((m) => m.code).join(" ")}`.toLowerCase().includes(q)),
  );
}

export function useOrders(department?: string) {
  const query = useWorkspace(department);
  const search = useUi((s) => s.search);
  const person = useUi((s) => s.person);
  const orders = useMemo(
    () => (query.data ? filterOrders(query.data.orders, search, person, query.data.department) : []),
    [query.data, search, person],
  );
  return { ...query, orders };
}

export function useOrder(id: string | null | undefined, department?: string) {
  const query = useWorkspace(department);
  return useMemo(() => query.data?.orders.find((o) => o.id === id) ?? null, [query.data, id]);
}

export const designerName = (ws: Workspace | undefined, id?: string) => ws?.designers.find((d) => d.id === id)?.name ?? "Unassigned";
export const workerName = (ws: Workspace | undefined, id?: string) => ws?.workers.find((w) => w.id === id)?.name ?? "Unassigned";
