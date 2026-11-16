"use client";
import { useState } from "react";
import { useDispatchAction, useFactoryAction } from "@/hooks/use-factory";
import type { Order } from "@/types/sunroof";
import type { ColumnKey, Move } from "./flow";

/**
 * Runs a pipeline move (from a drop or a button). The card shows in its new column while it saves (`pending`);
 * on failure it springs back and the toast says why (for example an open factory issue blocks Start).
 */
export function useFactoryMoves() {
  const factory = useFactoryAction();
  const dispatch = useDispatchAction();
  const [pending, setPending] = useState<Record<string, ColumnKey>>({});
  const [failing, setFailing] = useState<Order | null>(null);
  const clear = (id: string) => setPending(({ [id]: _, ...rest }) => rest);

  function run(order: Order, move: Move, to?: ColumnKey) {
    if (move.kind === "qc_fail") return setFailing(order);
    if (to) setPending((p) => ({ ...p, [order.id]: to }));
    const done = { onSettled: () => clear(order.id) };
    if (move.kind === "factory") factory.mutate({ orderId: order.id, action: move.action, reason: "", issueId: "" }, done);
    else dispatch.mutate({ orderId: order.id, part: move.part, action: move.action, note: "" }, done);
  }
  const busy = (id: string) => !!pending[id] || (factory.isPending && factory.variables?.orderId === id) || (dispatch.isPending && dispatch.variables?.orderId === id);
  return { run, pending, busy, failing, setFailing, factory };
}
