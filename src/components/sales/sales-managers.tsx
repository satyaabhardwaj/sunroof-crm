"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { SmDashboard } from "./sm-dashboard";
import { useSalesSheet } from "./sales-data";

/** The Sales Head's view of each sales manager's own page: one tap on a name (kept in the address, ?sm=, so it can be shared). */
export function SalesManagers() {
  const q = useSalesSheet();
  const router = useRouter();
  const params = useSearchParams();
  const names = Object.keys(q.data?.rows ?? {});
  const sm = params.get("sm") && names.includes(params.get("sm")!) ? params.get("sm")! : names[0] ?? null;
  const picker = names.length > 1 && (
    <nav aria-label="Sales managers" className="flex gap-1.5 overflow-x-auto pb-1">
      {names.map((n) => (
        <button
          key={n}
          type="button"
          aria-current={n === sm ? "page" : undefined}
          onClick={() => router.replace("?sm=" + encodeURIComponent(n), { scroll: false })}
          className={cn(
            "inline-flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-footnote transition-colors",
            n === sm ? "border-brand bg-brand font-semibold text-brand-foreground" : "border-border bg-surface hover:bg-surface-2",
          )}
        >
          {n}
          <span className={cn("tabular", n === sm ? "text-brand-foreground/70" : "text-muted-foreground")}>{q.data?.rows[n].length}</span>
        </button>
      ))}
    </nav>
  );
  return <SmDashboard sm={sm} picker={picker || undefined} />;
}
