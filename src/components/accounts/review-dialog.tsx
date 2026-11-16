"use client";
import { useState } from "react";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Facts } from "@/components/orders/parts";
import { useReviewReceipt } from "@/hooks/use-payments";
import { formatDay, formatRelative } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { MILESTONE_LABEL } from "@/lib/schemas/sunroof";
import type { Order, Receipt } from "@/types/sunroof";

/** Same reasons as the earlier Accounts screen, plus Other with typed text. */
export const REJECT_REASONS = ["Not received", "Information incomplete", "Reference does not match"];

/** Confirm or reject one payment the designer sent. Rejecting needs a reason (backend rule). */
export function ReviewDialog({ order, receipt, onClose }: { order: Order | null; receipt: Receipt | null; onClose: () => void }) {
  const review = useReviewReceipt();
  const [choice, setChoice] = useState("");
  const [other, setOther] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const close = () => (setChoice(""), setOther(""), setNotes(""), setError(""), onClose());
  const reason = choice === "Other" ? other.trim() : choice;
  const decide = (approve: boolean) => {
    if (!order || !receipt) return;
    if (!approve && !reason) return setError("A rejection reason is mandatory.");
    review.mutate({ orderId: order.id, receiptId: receipt.id, approve, reason: approve ? "" : reason, notes: notes.trim() }, { onSuccess: close });
  };
  return (
    <Dialog open={!!(order && receipt)} onOpenChange={(v) => !v && close()}>
      {order && receipt && (
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{formatMoney(receipt.amount)} from {order.client}</DialogTitle>
            <DialogDescription>
              {order.reference} · sent by Design {formatRelative(receipt.submittedAt)}. Check it against the bank statement.
            </DialogDescription>
          </DialogHeader>
          <Facts
            items={[
              ["For", MILESTONE_LABEL[receipt.milestone]],
              ["Reference", <span key="r" className="tabular font-medium">{receipt.reference}</span>],
              ["Date received", formatDay(receipt.date)],
              ["How paid", receipt.mode || "Not given"],
              ["Received in", receipt.destination === "bank" ? "Bank" : receipt.destination === "management" ? "Management" : "Not given"],
              ["Still due at this gate", formatMoney(order.balances?.[receipt.milestone])],
            ]}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Reason if rejecting" error={error}>
              <Select value={choice} onChange={(e) => (setChoice(e.target.value), setError(""))}>
                <option value="">Choose a reason</option>
                {REJECT_REASONS.map((r) => <option key={r}>{r}</option>)}
                <option>Other</option>
              </Select>
            </Field>
            {choice === "Other" && (
              <Field label="Other reason" required>
                <Input value={other} maxLength={2000} onChange={(e) => (setOther(e.target.value), setError(""))} />
              </Field>
            )}
            <Field label="Accounts note (optional)" className="sm:col-span-2">
              <Textarea rows={2} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="For example: matched against statement of 15 Nov" />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="destructive" loading={review.isPending && review.variables?.approve === false} onClick={() => decide(false)}>
              <X aria-hidden /> Reject
            </Button>
            <Button loading={review.isPending && review.variables?.approve === true} onClick={() => decide(true)}>
              <Check aria-hidden /> Confirm received
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}
