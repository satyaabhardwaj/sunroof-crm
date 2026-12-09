"use client";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Clock, RefreshCw } from "lucide-react";
import { createApiClient } from "@/lib/api-client";
import { cn } from "@/lib/utils";

/*
 * What became of a deal's changes for Zoho (backend/zoho_push.py deal_status): a change shows as done only when Zoho
 * answered success ("sent"). Dry run (Zoho writes off until the owner says go live) says so plainly; nothing is called
 * sent that Zoho has not confirmed.
 */
type Row = { id: number; module: string; action: string; status: string; reason: string; queued_at: string; batch_at: string | null; next_try_at: string | null; attempts: number; code: string | null; message: string | null };
type Status = { mode: "live" | "dry_run"; ready: boolean; nextBatch: string | null; rows: Row[] };

const api = createApiClient();
const time = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");

const LOOK: Record<string, { label: string; tone: string; Icon: typeof Clock }> = {
  queued: { label: "Waiting to go", tone: "text-sky-800 bg-sky-50", Icon: Clock },
  sending: { label: "Sending now", tone: "text-sky-800 bg-sky-50", Icon: RefreshCw },
  sent: { label: "Zoho confirmed", tone: "text-emerald-800 bg-emerald-50", Icon: CheckCircle2 },
  dry_run: { label: "Not sent (dry run)", tone: "text-slate-700 bg-slate-100", Icon: Clock },
  failed: { label: "Zoho refused", tone: "text-rose-800 bg-rose-50", Icon: AlertTriangle },
  retrying: { label: "Failed, will retry", tone: "text-amber-800 bg-amber-50", Icon: RefreshCw },
  unknown: { label: "No answer: needs a check", tone: "text-amber-800 bg-amber-50", Icon: AlertTriangle },
  superseded: { label: "Replaced by a newer change", tone: "text-slate-600 bg-slate-100", Icon: CheckCircle2 },
};

export function ZohoSyncCard({ dealId }: { dealId: string }) {
  const q = useQuery({
    queryKey: ["zoho-sync", dealId],
    queryFn: async () => (await api.get<Status>(`/api/sales/zoho-sync/${dealId}`)).data,
    // Poll only while something is on its way; otherwise the answer cannot change by itself until the next batch.
    // A qualifying deal's queued rows go within seconds (the immediate writeback runs beside the save), so poll then too.
    refetchInterval: (query) => {
      const d = query.state.data;
      return d && d.rows.some((r) => r.status === "sending" || (d.ready && r.status === "queued")) ? 4000 : false;
    },
  });
  if (q.isLoading) return <div className="h-16 animate-pulse rounded-2xl bg-surface-2" aria-label="Loading the Zoho status" />;
  if (q.isError || !q.data) return <p className="text-footnote text-muted-foreground">The Zoho status could not be read. It will show once the server answers.</p>;
  const { mode, ready, nextBatch, rows } = q.data;
  const shown = rows.filter((r) => r.module !== "-").slice(0, 6);
  return (
    <section aria-labelledby={`zs-${dealId}`} className="grid gap-2 rounded-2xl border border-border bg-surface p-3.5 shadow-1">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 id={`zs-${dealId}`} className="text-callout font-semibold">Zoho</h4>
        <p className="text-footnote text-muted-foreground">
          {mode === "dry_run" ? "Writes to Zoho are off until you say go live" : ready ? "Closed, approved and finalised: changes go at once" : `Next batch ${time(nextBatch)}`}
        </p>
      </div>
      {!shown.length ? (
        <p className="text-footnote text-muted-foreground">Nothing for Zoho on this deal yet.</p>
      ) : (
        <ul className="grid gap-1">
          {shown.map((r) => {
            const key = r.status === "failed" && r.next_try_at ? "retrying" : r.status;
            const look = LOOK[key] ?? LOOK.queued;
            return (
              <li key={r.id} className="flex items-center gap-2 text-footnote">
                <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 font-medium", look.tone)}>
                  <look.Icon aria-hidden className="size-3.5" /> {look.label}
                </span>
                <span className="min-w-0 flex-1 truncate" title={r.message ?? r.reason}>
                  {r.reason}
                  {key === "retrying" && ` · next try ${time(r.next_try_at)}`}
                  {key === "failed" && r.message && ` · ${r.message}`}
                </span>
                <span className="shrink-0 text-muted-foreground">{time(r.batch_at ?? r.queued_at)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
