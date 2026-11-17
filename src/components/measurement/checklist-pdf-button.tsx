"use client";
import { useState } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { downloadChecklistPdf } from "@/lib/checklist-pdf";
import { fromLines, type ChecklistValues } from "@/lib/measurement-checklist";
import type { Order, Visit } from "@/types/sunroof";

/**
 * Download the site measurement checklist as a PDF in the owner's layout (17 Nov 2026).
 * While filling, it uses what is typed now; afterwards it reads the saved answers.
 */
export function ChecklistPdfButton({ order, visit, worker, designer, draft, variant = "outline", className }: {
  order: Order;
  visit: Visit;
  worker?: string;
  designer?: string;
  draft?: { values: ChecklistValues; notes: string; signed: boolean };
  variant?: "outline" | "secondary" | "ghost";
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const download = async () => {
    setBusy(true);
    try {
      const saved = draft ?? fromLines(visit.checklist, order);
      const files = (order.documents ?? []).filter((d) => d.visitId === visit.id).map((d) => ({ kind: d.kind, filename: d.filename }));
      await downloadChecklistPdf({ order, visit, ...saved, worker, designer, files });
    } catch {
      toast.error("The PDF could not be made. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button type="button" variant={variant} className={className} loading={busy} onClick={() => void download()}>
      <Download aria-hidden /> Download PDF
    </Button>
  );
}
