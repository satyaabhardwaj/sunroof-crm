"use client";
import { ExternalLink } from "lucide-react";

/** A stage's own tool (backend/sales_sheet.json → stageTools): the quote maker at the lead qualification form, the design software at Design Discussion. */
export type StageTool = { label: string; url: string };

/** Opens the tool in a new tab; without a link yet, says where it is set instead of a dead button (`compact`: shows nothing). */
export function StageToolButton({ tool, compact }: { tool?: StageTool | null; compact?: boolean }) {
  if (!tool || (compact && !tool.url)) return null;
  if (!tool.url)
    return (
      <p className="rounded-xl border border-dashed border-border px-3 py-2 text-footnote text-muted-foreground">
        {tool.label}: no link yet (set it in sales_sheet.json → stageTools).
      </p>
    );
  return (
    <a
      href={tool.url}
      target="_blank"
      rel="noopener noreferrer"
      className={(compact ? "h-8 px-3 text-footnote " : "h-10 px-4 text-callout ") + "inline-flex w-fit shrink-0 items-center gap-2 rounded-full bg-brand font-semibold text-brand-foreground shadow-1 hover:bg-brand/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"}
    >
      <ExternalLink aria-hidden className="size-4" />
      {tool.label}
    </a>
  );
}
