"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, FileText, RotateCcw, Trash2, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SkeletonList } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { createApiClient, apiError } from "@/lib/api-client";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";

/**
 * The bin (8 Dec 2026, owner: "delete and recover"): whatever was deleted on the sales pages — a lead, a calendar entry,
 * a file on a lead — is here, whole, and Restore puts it back as it was. Nothing is removed for good. backend/crm_bin.py.
 */
type Item = { id: string; kind: "lead" | "event" | "file"; ref: string; title: string; deletedBy: string; deletedAt: string; restoredBy: string | null; restoredAt: string | null };

const api = createApiClient();
const KIND = { lead: { label: "Lead", icon: UserRound }, event: { label: "Calendar entry", icon: CalendarDays }, file: { label: "File on a lead", icon: FileText } } as const;
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** Put something back from the bin; every page that lists leads, events or files refreshes. */
export function useRestore() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await api.post<{ kind: string; ref: string }>(`/api/sales/bin/${id}/restore`)).data,
    onSuccess: () => {
      for (const key of ["sales-bin", "sales-sheet", "sales-calendar", "deal-files", "sales-incentive"]) void qc.invalidateQueries({ queryKey: [key] });
    },
    onError: (e) => toast.error(apiError(e)),
  });
}

export function BinScreen() {
  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <header className="grid gap-1">
        <h1 className="text-title-lg">Bin</h1>
        <p className="text-callout text-muted-foreground">Deleted leads, calendar entries and files stay here, whole. Restore puts one back exactly as it was.</p>
      </header>
      <BinList />
    </div>
  );
}

/** The bin from the top bar: the same list in a side panel. */
export function BinPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      {open && (
        <SheetContent
          width="sm:max-w-xl"
          aria-describedby={undefined}
          header={
            <div>
              <SheetTitle className="text-headline">Bin</SheetTitle>
              <SheetDescription className="text-footnote text-muted-foreground">What was deleted stays here, whole.</SheetDescription>
            </div>
          }
        >
          <BinList />
        </SheetContent>
      )}
    </Sheet>
  );
}

/** What is in the bin; Restore only for whoever may (the Sales Head), everyone else looks. */
function BinList() {
  const q = useQuery({ queryKey: ["sales-bin"], queryFn: async () => (await api.get<{ items: Item[]; canRestore?: boolean }>("/api/sales/bin")).data });
  const restore = useRestore();
  if (q.isError) return <ErrorState message={apiError(q.error)} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList rows={6} label="Opening the bin" />;
  const canRestore = q.data.canRestore !== false;
  const open = q.data.items.filter((x) => !x.restoredAt), back = q.data.items.filter((x) => x.restoredAt);
  return (
    <div className="grid gap-6">
      {!canRestore && <p className="rounded-xl bg-surface-2 px-3 py-2 text-footnote text-muted-foreground">View only: the Sales Head restores from the bin.</p>}
      {!open.length ? (
        <EmptyState icon={Trash2} title="The bin is empty" description="Anything deleted on the sales pages comes here." />
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface shadow-1">
          {open.map((x) => {
            const K = KIND[x.kind];
            return (
              <li key={x.id} className="flex items-center gap-3 p-3.5">
                <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-surface-2 text-muted-foreground">
                  <K.icon className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-callout font-medium">{x.title}</p>
                  <p className="text-footnote text-muted-foreground">
                    {K.label} · deleted {when(x.deletedAt)} by {x.deletedBy}
                  </p>
                </div>
                {canRestore && (
                  <Button size="sm" variant="outline" disabled={restore.isPending} onClick={() => restore.mutate(x.id, { onSuccess: () => toast.success(`${x.title} restored`) })}>
                    <RotateCcw aria-hidden /> Restore
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {back.length > 0 && (
        <section className="grid gap-2">
          <h2 className="px-1 text-footnote font-semibold uppercase tracking-wide text-muted-foreground">Restored</h2>
          <ul className="divide-y divide-border rounded-2xl border border-border bg-surface/60">
            {back.slice(0, 30).map((x) => (
              <li key={x.id} className="flex items-center gap-3 p-3 text-footnote text-muted-foreground">
                <span className="min-w-0 flex-1 truncate">{x.title}</span>
                <span>
                  {KIND[x.kind].label} · back {when(x.restoredAt!)} by {x.restoredBy}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
