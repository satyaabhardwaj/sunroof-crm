import * as React from "react";
import { Check, Circle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatStamp } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { Order, Visit } from "@/types/sunroof";

/** One block of the order sheet: a title, an optional status badge and its content. */
export function Section({
  title,
  status,
  description,
  highlight,
  children,
  id,
}: {
  title: string;
  status?: React.ReactNode;
  description?: React.ReactNode;
  highlight?: boolean;
  children: React.ReactNode;
  id?: string;
}) {
  return (
    <section
      id={id}
      aria-labelledby={id ? id + "-title" : undefined}
      className={cn("rounded-lg border bg-surface p-4 shadow-1 sm:p-5", highlight ? "border-primary/50 ring-1 ring-primary/30" : "border-border")}
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={id ? id + "-title" : undefined} className="text-headline">
            {title}
          </h3>
          {description && <p className="mt-0.5 text-callout text-muted-foreground">{description}</p>}
        </div>
        {status}
      </div>
      <div className="grid gap-3">{children}</div>
    </section>
  );
}

/** Label/value rows. */
export function Facts({ items }: { items: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(7rem,auto)_1fr] gap-x-4 gap-y-1.5 text-callout">
      {items.map(([k, v]) => (
        <React.Fragment key={k}>
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="min-w-0 break-words">{v ?? "—"}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}

/** A short horizontal progress line, e.g. assigned → on the way → reached → done. */
export function Steps({ steps, current, label, times }: { steps: string[]; current: number; label: string; times?: (string | null | undefined)[] }) {
  return (
    <ol aria-label={label} className="flex flex-wrap items-center gap-x-1 gap-y-2 text-footnote">
      {steps.map((s, i) => {
        const done = i < current;
        const now = i === current;
        return (
          <li key={s} className="flex items-center gap-1" aria-current={now ? "step" : undefined}>
            <span
              className={cn(
                "flex size-5 items-center justify-center rounded-full",
                done ? "bg-success text-white dark:text-background" : now ? "bg-primary text-primary-foreground" : "bg-surface-2 text-muted-foreground",
              )}
            >
              {done ? <Check className="size-3" strokeWidth={3} aria-hidden /> : <Circle className="size-2 fill-current" aria-hidden />}
            </span>
            <span className="grid leading-tight">
              <span className={cn(now ? "font-semibold text-foreground" : "text-muted-foreground")}>{s}</span>
              {times?.[i] && <time dateTime={times[i]!} className="tabular text-caption text-muted-foreground">{formatStamp(times[i])}</time>}
            </span>
            {i < steps.length - 1 && <span aria-hidden className="mx-1 h-px w-4 bg-border" />}
          </li>
        );
      })}
    </ol>
  );
}

export const VISIT_STEPS = ["Booked", "Confirmed", "On the way", "Reached site", "Submitted", "Approved"];
/** When each visit step happened (owner, 17 Nov: a date and time at every step). */
export const visitTimes = (v: Visit) => [v.bookedAt, v.confirmedAt, v.departedAt, v.arrivedAt, v.submittedAt, v.status === "approved" ? v.reviewedAt : undefined];
export function visitStep(v: Visit): number {
  return ({ pending: 0, confirmed: 1, departed: 2, arrived: 3, corrections: 3, submitted: 4, approved: 6 } as Record<string, number>)[v.status] ?? 0;
}
export const VISIT_STATUS: Record<string, { text: string; tone: "neutral" | "primary" | "success" | "warning" | "danger" | "info" }> = {
  pending: { text: "Waiting for the installation manager", tone: "warning" },
  confirmed: { text: "Confirmed", tone: "primary" },
  departed: { text: "On the way", tone: "info" },
  arrived: { text: "Reached site", tone: "info" },
  submitted: { text: "Done · waiting for your review", tone: "warning" },
  corrections: { text: "Corrections requested", tone: "danger" },
  approved: { text: "Approved", tone: "success" },
  rejected: { text: "Declined", tone: "danger" },
};
export function VisitBadge({ status }: { status: string }) {
  const s = VISIT_STATUS[status] ?? { text: status, tone: "neutral" as const };
  return <Badge tone={s.tone}>{s.text}</Badge>;
}

export const DRAWING_STATUS: Record<string, { text: string; tone: "neutral" | "primary" | "success" | "warning" | "danger" | "info" }> = {
  awaiting_head: { text: "With the Design Head", tone: "warning" },
  ready: { text: "With the client", tone: "info" },
  approved: { text: "Approved by client", tone: "success" },
  rejected: { text: "Client asked for changes", tone: "danger" },
  returned: { text: "Returned by the Design Head", tone: "danger" },
};

export const openVisit = (o: Order, kind: "measurement" | "pdi") =>
  (o.visits ?? []).find((v) => v.kind === kind && !["rejected", "approved"].includes(v.status));
