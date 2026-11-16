import { cn } from "@/lib/utils";

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("animate-shimmer rounded-sm bg-surface-2", className)} />;
}

/** A list-shaped placeholder; announces loading once for screen readers. */
export function SkeletonList({ rows = 6, label = "Loading" }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="grid gap-3">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-lg border border-border bg-surface p-4">
          <Skeleton className="size-9 rounded-full" />
          <div className="grid flex-1 gap-2">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
          <Skeleton className="h-6 w-20 rounded-full" />
        </div>
      ))}
      <span className="sr-only">{label}…</span>
    </div>
  );
}

/** A board-shaped placeholder: a few columns of cards. */
export function SkeletonBoard({ columns = 4, label = "Loading" }: { columns?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="flex gap-3 overflow-hidden">
      {Array.from({ length: columns }, (_, c) => (
        <div key={c} className="grid w-72 shrink-0 content-start gap-2 rounded-lg bg-surface-2 p-2">
          <Skeleton className="m-1 h-5 w-32 rounded-full bg-surface" />
          {Array.from({ length: 3 - (c % 2) }, (_, i) => (
            <div key={i} className="grid gap-2 rounded border border-border bg-surface p-3">
              <Skeleton className="h-3.5 w-3/5" />
              <Skeleton className="h-3 w-4/5" />
            </div>
          ))}
        </div>
      ))}
      <span className="sr-only">{label}…</span>
    </div>
  );
}
