"use client";
import { useMemo, type ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { allRows, stageOf, useSalesSheet, type SalesSheet } from "./sales-data";
import { tone } from "./tones";

/**
 * A lead's way through the stages as a line (owner, 8 Dec 2026: "at all stages the flow, the line graph, should be
 * here"): shown beside New order and every stage form, filled up to where the lead is, the step being filled marked,
 * every step a click away. The steps come from config: New, the open stages, Closed; Stalled and Lost beside the path.
 */
export function flowSteps(d: SalesSheet | undefined) {
  if (!d) return { path: [] as string[], side: [] as string[] };
  const { openStages, finalStages } = d.config;
  const path = d.stageChoices.filter((s) => s === d.stageChoices[0] || openStages.includes(s) || s === finalStages[0]);
  return { path, side: d.stageChoices.filter((s) => !path.includes(s)) };
}

type Props = {
  /** The lead (none yet: every stage waits). */
  dealId: string | null;
  /** The step this form fills (marked "now"). */
  target?: string;
  /** A step before the stages (New order's "Client"), done once there is a lead. */
  first?: string;
  /** Click a step; leave out for a line to look at only. */
  onJump?: (step: string) => void;
  /** Steps that cannot be picked here (Closed for someone who may not close). */
  locked?: string[];
};

export function StageFlow({ dealId, target, first, onJump, locked = [] }: Props) {
  const sheet = useSalesSheet().data;
  const { path, side } = flowSteps(sheet);
  const tones = sheet?.config.stageTones ?? {};
  // One pass over the sheet's leads, only when the sheet or the lead changes (not on every render of the form beside it).
  const lead = useMemo(() => (dealId ? allRows(sheet).find((r) => r.dealId === dealId) : undefined), [sheet, dealId]);
  const now = lead ? stageOf(lead) : "";
  const main = first ? [first, ...path] : path;
  const at = main.indexOf(now);
  // Filled up to the lead's stage (a side stage, Stalled or Lost: up to the first stage after the client step).
  const reached = !dealId ? 0 : at >= 0 ? at : first ? 1 : 0;
  // A step can be picked when there is a lead (or it is the client step), it is not the lead's own stage and not locked.
  const pick = (s: string) => (onJump && !locked.includes(s) && (s === first || (dealId && s !== now)) ? () => onJump(s) : undefined);
  if (!sheet) return null;

  const label = (s: string, i: number) => {
    const isNow = s === target || (!target && (s === now || (!dealId && i === 0)));
    const done = i < reached || (s === now && s !== target);
    return { isNow, done };
  };
  return (
    <nav aria-label="Stages" className="rounded-xl border border-border bg-surface-2/60 p-3">
      <ol className="grid">
        {main.map((s, i) => {
          const { isNow, done } = label(s, i);
          const onClick = pick(s);
          return (
            <li key={s} className="relative grid grid-cols-[1.25rem_1fr] gap-x-2.5">
              {i < main.length - 1 && (
                <span aria-hidden className={cn("absolute left-[0.5625rem] top-5 h-[calc(100%-0.75rem)] w-0.5 rounded-full", i < reached ? "bg-brand" : "bg-border")} />
              )}
              <Dot done={done} isNow={isNow} dot={first && i === 0 ? "bg-brand" : tone(tones[s]).dot} />
              <button
                type="button"
                disabled={!onClick}
                onClick={onClick}
                aria-current={isNow ? "step" : undefined}
                className={cn(
                  "mb-3 rounded-md px-1.5 py-0.5 text-left text-callout transition-colors disabled:cursor-default",
                  isNow ? "font-semibold text-foreground" : done ? "text-foreground" : "text-muted-foreground",
                  onClick && "hover:bg-surface hover:text-foreground",
                )}
              >
                {s}
                {s === now && s !== target && dealId && <span className="ml-1.5 text-caption font-normal text-muted-foreground">now</span>}
              </button>
            </li>
          );
        })}
      </ol>
      {side.length > 0 && (
        <div className="mt-1 border-t border-border pt-2.5">
          <p className="mb-1.5 px-1 text-caption font-medium uppercase tracking-wide text-muted-foreground">Off the path</p>
          <ul className="grid gap-1">
            {side.map((s) => {
              const onClick = pick(s);
              const isNow = s === target || (!target && s === now);
              return (
                <li key={s}>
                  <button
                    type="button"
                    disabled={!onClick}
                    onClick={onClick}
                    aria-current={isNow ? "step" : undefined}
                    className={cn("flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-footnote disabled:cursor-default", isNow || s === now ? "font-semibold text-foreground" : "text-muted-foreground", onClick && "hover:bg-surface")}
                  >
                    <span aria-hidden className={cn("size-2 rounded-full", tone(tones[s]).dot)} /> {s}
                    {s === now && s !== target && <span className="text-caption font-normal text-muted-foreground">now</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </nav>
  );
}

function Dot({ done, isNow, dot }: { done: boolean; isNow: boolean; dot: string }) {
  if (done && !isNow)
    return (
      <span aria-hidden className="relative z-10 mt-0.5 grid size-5 place-items-center rounded-full bg-brand text-brand-foreground">
        <Check className="size-3" strokeWidth={3} />
      </span>
    );
  return (
    <span aria-hidden className={cn("relative z-10 mt-0.5 grid size-5 place-items-center rounded-full border-2 bg-surface", isNow ? "border-brand" : "border-border")}>
      {isNow && <span className={cn("size-2 rounded-full", dot)} />}
    </span>
  );
}

/** A form with the flow on its left (wide screens; it stays put while the form scrolls) and the form beside it. No flow: the form alone. */
export function WithFlow({ flow, children }: { flow?: ReactNode; children: ReactNode }) {
  if (!flow) return <div className="grid min-w-0 content-start gap-4">{children}</div>;
  return (
    <div className="grid min-w-0 gap-5 md:grid-cols-[12.5rem_minmax(0,1fr)]">
      <div className="hidden md:block">
        <div className="sticky top-0">{flow}</div>
      </div>
      <div className="grid min-w-0 content-start gap-4">{children}</div>
    </div>
  );
}
