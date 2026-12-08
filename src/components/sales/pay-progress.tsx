"use client";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/lib/money";

/**
 * How much of a payment is in (owner, 8 Dec 2026: "a progress bar for every payment, so it knows"): confirmed money in
 * green, money added but not yet confirmed (waiting for the Sales Head or Accounts) striped beside it, the rest empty.
 * `compact`: a thin bar for a row (a milestone, a share).
 */
export function PayProgress({ got, total, waiting = 0, label, compact }: { got: number; total: number; waiting?: number; label?: string; compact?: boolean }) {
  const safe = Math.max(total, 0);
  const pct = (n: number) => (safe ? Math.min(100, Math.max(0, (n / safe) * 100)) : 0);
  const done = pct(got);
  const pending = Math.min(100 - done, pct(waiting));
  const full = safe > 0 && got >= safe - 0.5;
  const text = `${formatMoney(got)} of ${formatMoney(safe)}`;
  const bar = (
    <div
      role="progressbar"
      aria-label={label ?? "Paid"}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(done)}
      aria-valuetext={`${text} confirmed${waiting ? `, ${formatMoney(waiting)} waiting` : ""}`}
      className={cn("flex w-full overflow-hidden rounded-full bg-border/70", compact ? "h-1.5" : "h-2.5")}
    >
      <span className={cn("h-full transition-[width] duration-500", full ? "bg-success" : "bg-brand")} style={{ width: `${done}%` }} />
      {pending > 0 && <span className="pay-waiting h-full bg-warning/40" style={{ width: `${pending}%` }} />}
    </div>
  );
  if (compact) return bar;
  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-footnote">
        <span className="font-medium">{label ?? "Paid"}</span>
        <span className="tabular text-muted-foreground">
          <b className={cn("font-semibold", full ? "text-success" : "text-foreground")}>{Math.round(done)}%</b> · {text}
          {waiting > 0 && <span className="text-warning"> · {formatMoney(waiting)} waiting</span>}
        </span>
      </div>
      {bar}
    </div>
  );
}
