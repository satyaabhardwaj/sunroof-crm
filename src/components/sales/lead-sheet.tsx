"use client";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { FileSignature, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { apiError, createApiClient } from "@/lib/api-client";
import { ZohoJourney } from "./journey";
import { useStageMove } from "./stage-dialog";
import { SalesPayments } from "./payments-panel";
import { lakh, stageOf, useSalesSheet, type Row } from "./sales-data";
import { StageToolButton } from "./stage-tool";
import { DealFiles } from "./deal-files";
import { useRestore } from "./bin-screen";

const api = createApiClient();

const TAB_LABEL = { journey: "Zoho journey", payments: "Payments and accounts", files: "Files" } as const;

/** One lead, everything about it in one place: its Zoho journey, its payments (once closed) and the order closure form. */
/** canClose: may fill the order closure form (the Sales Head); a sales manager only looks at it. */
export function LeadSheet({ lead, onClose, onSaved, canClose = true }: { lead: Row | null; onClose: () => void; onSaved: () => void; canClose?: boolean }) {
  const [tab, setTab] = useState<"journey" | "payments" | "files">("journey");
  const qc = useQueryClient();
  const sheet = useSalesSheet().data;
  const tools = sheet?.config.stageTools ?? {};
  const closed = sheet?.config.finalStages[0] ?? "Closed";
  const stage = useStageMove(
    async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ["journey"] }), qc.invalidateQueries({ queryKey: ["sales-money"] })]);
      onSaved();
    },
    { canClose },
  );
  const restore = useRestore();
  /** To the bin (hidden everywhere, nothing lost), with Undo right there, as Apple and Google do it. */
  const remove = async () => {
    if (!lead) return;
    const name = lead.Client_Name ?? "The lead";
    try {
      const r = await api.post<{ binId: string }>(`/api/sales/leads/${encodeURIComponent(lead.dealId)}/delete`);
      onClose();
      await qc.invalidateQueries({ queryKey: ["sales-sheet"] });
      toast.success(`${name} moved to the bin`, { action: { label: "Undo", onClick: () => restore.mutate(r.data.binId, { onSuccess: () => toast.success(`${name} is back`) }) } });
    } catch (e) {
      toast.error(apiError(e));
    }
  };
  /** A move from the panel: the same forms as the leads table (Closed is the closure form). */
  const move = (to: string) => {
    if (!lead) return;
    void stage.move({ dealId: lead.dealId, name: lead.Client_Name ?? "Lead", value: to }).catch((e) => toast.error(apiError(e)));
  };
  return (
    <>
      <Sheet open={!!lead} onOpenChange={(o) => !o && onClose()}>
        {lead && (
          <SheetContent
            width="sm:max-w-3xl"
            aria-describedby={undefined}
            header={
              <div className="flex min-w-0 items-center gap-3">
                <div className="min-w-0 flex-1">
                  <SheetTitle className="truncate text-headline">{lead.Client_Name ?? "Lead"}</SheetTitle>
                  <SheetDescription className="truncate text-footnote text-muted-foreground">
                    {[lead.sm, lead.Area, lead.Mobile, lead.Value ? lakh(lead.Value) : null].filter(Boolean).join(" · ")}
                  </SheetDescription>
                </div>
                <StageToolButton tool={tools[stageOf(lead)]} compact />
                {canClose && (
                  <Button size="sm" variant="outline" onClick={() => move(closed)}>
                    <FileSignature aria-hidden /> Order closure form
                  </Button>
                )}
                {canClose && (
                  <Button size="sm" variant="ghost" aria-label={`Delete ${lead.Client_Name ?? "this lead"}`} title="Move to the bin" onClick={() => void remove()}>
                    <Trash2 aria-hidden />
                  </Button>
                )}
              </div>
            }
          >
            <div role="tablist" aria-label="Lead" className="mb-4 flex gap-1 rounded-full bg-surface-2 p-1">
              {(["journey", "payments", "files"] as const).map((t) => (
                <button
                  key={t}
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setTab(t)}
                  className={cn("flex-1 rounded-full py-1.5 text-callout", tab === t ? "bg-surface font-semibold shadow-1" : "text-muted-foreground")}
                >
                  {TAB_LABEL[t]}
                </button>
              ))}
            </div>
            {tab === "files" ? (
              <div className="grid gap-5">
                <DealFiles dealId={lead.dealId} kind="site" label="Where the sunroof goes" />
                <DealFiles dealId={lead.dealId} kind="receipt" label="Payment receipts" />
                <DealFiles dealId={lead.dealId} kind="layout" label="Site layout" />
              </div>
            ) : tab === "journey" ? (
              lead.dealId.startsWith("crm-") ? (
                <p className="text-callout text-muted-foreground">Added in the CRM; it has no Zoho journey until Zoho has it.</p>
              ) : (
                sheet && <ZohoJourney lead={lead} sheet={sheet} onMove={move} />
              )
            ) : (
              <SalesPayments dealId={lead.dealId} onClosure={canClose ? () => move(closed) : undefined} />
            )}
          </SheetContent>
        )}
      </Sheet>
      {stage.dialog}
    </>
  );
}
