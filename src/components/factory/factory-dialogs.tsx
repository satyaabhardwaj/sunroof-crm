"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { useFactoryAction } from "@/hooks/use-factory";
import { cn } from "@/lib/utils";
import type { Order } from "@/types/sunroof";

/** QC failed: repair or replace, with a reason; the order goes back to production, then QC again (owner, 14 Nov). */
export function QcFailDialog({ order, onClose }: { order: Order | null; onClose: () => void }) {
  const act = useFactoryAction();
  const [remedy, setRemedy] = useState<"repair" | "replace" | "">("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (!order) {
      setRemedy("");
      setReason("");
      setError("");
    }
  }, [order]);
  return (
    <Dialog open={!!order} onOpenChange={(v) => !v && onClose()}>
      {order && (
        <DialogContent>
          <DialogHeader>
            <DialogTitle>QC failed: {order.client}</DialogTitle>
            <DialogDescription>{order.reference} goes back to production, then QC again. The designer is told.</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!remedy) return setError("Choose repair or replace.");
              if (!reason.trim()) return setError("Say what failed.");
              act.mutate({ orderId: order.id, action: "qc_fail", remedy, reason: reason.trim(), issueId: "" }, { onSuccess: onClose });
            }}
          >
            <fieldset className="grid grid-cols-2 gap-2">
              <legend className="mb-1 text-callout font-medium">What happens next</legend>
              {(["repair", "replace"] as const).map((r) => (
                <label key={r} className={cn("flex min-h-tap cursor-pointer items-center justify-center rounded-sm border text-callout font-medium has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring", remedy === r ? "border-primary bg-accent text-accent-foreground" : "border-input")}>
                  <input type="radio" name="remedy" value={r} className="sr-only" checked={remedy === r} onChange={() => (setRemedy(r), setError(""))} />
                  {r === "repair" ? "Repair" : "Replace"}
                </label>
              ))}
            </fieldset>
            <Field label="What failed?" required error={error}>
              <Textarea rows={3} maxLength={2000} value={reason} onChange={(e) => (setReason(e.target.value), setError(""))} />
            </Field>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
              <Button type="submit" variant="destructive" loading={act.isPending}>Fail QC</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      )}
    </Dialog>
  );
}
