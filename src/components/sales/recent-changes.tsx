"use client";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { SkeletonList } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { apiError, createApiClient } from "@/lib/api-client";

/*
 * Recent changes (9 Dec 2026, owner: "see the recent changes, not change them, like Google Sheets"): who changed what on
 * the sales pages, from what to what, newest first, by day (backend/sales_changes.py). View only. A sales manager sees
 * the changes on their own leads.
 */
type Change = { id: number; at: string; by: string; dealId: string | null; client: string | null; sm: string | null; what: string; before: string | null; after: string | null };

const api = createApiClient();
const day = (iso: string) => new Date(iso).toLocaleDateString("en-CA");
const dayLabel = (d: string) => {
  const today = new Date().toLocaleDateString("en-CA");
  const y = new Date(Date.now() - 86_400_000).toLocaleDateString("en-CA");
  return d === today ? "Today" : d === y ? "Yesterday" : new Date(d + "T12:00:00").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
};
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
const money = (what: string, v: string | null) => (v && (what === "Value" || what.startsWith("Target")) && /^\d+(\.\d+)?$/.test(v) ? "₹" + Number(v).toLocaleString("en-IN") : v);

export function RecentChanges({ open, onClose }: { open: boolean; onClose: () => void }) {
  const q = useQuery({
    queryKey: ["sales-changes"],
    enabled: open,
    refetchInterval: open ? 30_000 : false,
    queryFn: async () => (await api.get<{ changes: Change[] }>("/api/sales/changes?limit=200")).data.changes,
  });
  const days = useMemo(() => {
    const out: [string, Change[]][] = [];
    for (const c of q.data ?? []) {
      const d = day(c.at);
      if (out.at(-1)?.[0] !== d) out.push([d, []]);
      out.at(-1)![1].push(c);
    }
    return out;
  }, [q.data]);

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      {open && (
        <SheetContent
          width="sm:max-w-xl"
          aria-describedby={undefined}
          header={
            <div>
              <SheetTitle className="text-headline">Recent changes</SheetTitle>
              <SheetDescription className="text-footnote text-muted-foreground">Who changed what, newest first. View only.</SheetDescription>
            </div>
          }
        >
          {q.isError ? (
            <ErrorState message={apiError(q.error)} onRetry={() => q.refetch()} />
          ) : !q.data ? (
            <SkeletonList rows={6} label="Loading the recent changes" />
          ) : !q.data.length ? (
            <EmptyState title="No changes yet" description="Changes made on the sales pages, and in Zoho, show here as they happen." />
          ) : (
            <div className="grid gap-5 pb-10">
              {days.map(([d, list]) => (
                <section key={d} aria-label={dayLabel(d)} className="grid gap-1.5">
                  <h3 className="sticky top-0 bg-background/90 py-1 text-footnote font-semibold uppercase tracking-wide text-muted-foreground backdrop-blur">{dayLabel(d)}</h3>
                  <ol className="grid gap-1.5">
                    {list.map((c) => (
                      <li key={c.id} className="grid gap-0.5 rounded-xl border border-border bg-surface px-3 py-2 shadow-1">
                        <p className="flex flex-wrap items-baseline gap-x-1.5 text-callout">
                          <span className="font-semibold">{c.client ?? c.what}</span>
                          {c.client && <span className="text-muted-foreground">· {c.what}</span>}
                        </p>
                        <p className="flex flex-wrap items-center gap-1.5 text-footnote">
                          <span className="text-muted-foreground line-through">{money(c.what, c.before) ?? "—"}</span>
                          <ArrowRight aria-hidden className="size-3 text-muted-foreground" />
                          <span className="font-semibold text-brand-ink">{money(c.what, c.after) ?? "cleared"}</span>
                        </p>
                        <p className="text-caption text-muted-foreground">
                          {time(c.at)} · {c.by}
                          {c.sm ? ` · ${c.sm}'s lead` : ""}
                        </p>
                      </li>
                    ))}
                  </ol>
                </section>
              ))}
            </div>
          )}
        </SheetContent>
      )}
    </Sheet>
  );
}
