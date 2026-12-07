"use client";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Phone, ListTodo } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { SkeletonList } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";
import { createApiClient, apiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";

type Step = { stage: string; group: string; at: string; by: string | null; days: number | null; now?: boolean };
type Move = { name: string; to: string; group: string; fields: string[]; needs: string[] };
type Journey = {
  deal: { id: string; title: string; owner: string | null; stage: string; group: string; value: number | null; created: string | null; closing: string | null; city: string | null };
  history: Step[];
  blueprint: { name: string | null; current: string | null; transitions: Move[] };
  map: { stage: string; group: string; visited: boolean; current: boolean }[];
  activity: { kind: "call" | "task"; at: string | null; title: string | null; detail: string; by: string | null }[];
  payments: { items: { name: string; percent: number | null; amount: number; received: number; status: string | null; receivedOn: string | null }[]; owed: number; received: number };
  order: { id: string; name?: string; status?: string; amount?: number; received?: number; type?: string; dispatch?: string } | null;
};

const api = createApiClient();

/** The sheet's stage colours (Pipeline Grip): one tone per disposition. */
const TONE: Record<string, string> = {
  New: "bg-sky-100 text-sky-900 ring-sky-300 dark:bg-sky-950 dark:text-sky-100 dark:ring-sky-800",
  "Design Discussion": "bg-violet-100 text-violet-900 ring-violet-300 dark:bg-violet-950 dark:text-violet-100 dark:ring-violet-800",
  "Price Discussion": "bg-yellow-100 text-yellow-900 ring-yellow-300 dark:bg-yellow-950 dark:text-yellow-100 dark:ring-yellow-800",
  "Payment Awaited": "bg-orange-100 text-orange-900 ring-orange-300 dark:bg-orange-950 dark:text-orange-100 dark:ring-orange-800",
  Closed: "bg-green-100 text-green-900 ring-green-300 dark:bg-green-950 dark:text-green-100 dark:ring-green-800",
  Lost: "bg-red-100 text-red-900 ring-red-300 dark:bg-red-950 dark:text-red-100 dark:ring-red-800",
  Stalled: "bg-zinc-100 text-zinc-800 ring-zinc-300 dark:bg-zinc-800 dark:text-zinc-100 dark:ring-zinc-600",
};
const DOT: Record<string, string> = {
  New: "bg-sky-500", "Design Discussion": "bg-violet-500", "Price Discussion": "bg-yellow-500", "Payment Awaited": "bg-orange-500",
  Closed: "bg-green-600", Lost: "bg-red-500", Stalled: "bg-zinc-400",
};
const tone = (g: string) => TONE[g] ?? "bg-surface-2 text-foreground ring-border";
const rs = (n: number | null | undefined) => (n == null ? "—" : "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n));
const day = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "2-digit" }) : "—";
const span = (d: number | null) => (d == null ? "" : d < 1 ? `${Math.max(1, Math.round(d * 24))}h` : `${Math.round(d)}d`);

function Chip({ stage, group, className }: { stage: string; group: string; className?: string }) {
  return <span className={cn("inline-flex items-center rounded-full px-2.5 py-0.5 text-footnote font-medium ring-1 ring-inset", tone(group), className)}>{stage}</span>;
}

/** The whole Zoho journey of one qualified lead: every stage it went through, what Zoho's blueprint allows next, calls, tasks and payments. Read only. */
export function ZohoJourney({ dealId }: { dealId: string }) {
  const q = useQuery({
    queryKey: ["journey", dealId],
    queryFn: async () => (await api.get<Journey>(`/api/sales/journey/${dealId}`)).data,
    staleTime: 5 * 60_000,
  });
  if (q.isError) return <ErrorState message={apiError(q.error)} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList rows={6} label="Fetching the journey from Zoho" />;
  const j = q.data;

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-callout">
        <Chip stage={j.deal.stage} group={j.deal.group} />
        <span className="tabular font-semibold">{rs(j.deal.value)}</span>
        {j.deal.owner && <span className="text-muted-foreground">· {j.deal.owner}</span>}
        {j.deal.city && <span className="text-muted-foreground">· {j.deal.city}</span>}
        <span className="text-muted-foreground">· in Zoho since {day(j.deal.created)}</span>
      </div>

      {/* The blueprint's stages, with the path this lead took lit up. */}
      <section aria-labelledby="jr-map" className="grid gap-2">
        <h3 id="jr-map" className="text-footnote font-semibold uppercase tracking-wide text-muted-foreground">
          {j.blueprint.name ?? "Deal Stage Wise"} · where it has been
        </h3>
        <ol className="flex flex-wrap gap-1.5">
          {j.map.map((s) => (
            <li key={s.stage}>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-caption ring-1 ring-inset",
                  s.current ? cn(tone(s.group), "font-semibold ring-2") : s.visited ? tone(s.group) : "text-muted-foreground ring-border",
                )}
                aria-current={s.current ? "step" : undefined}
              >
                <span aria-hidden className={cn("size-1.5 rounded-full", s.visited || s.current ? DOT[s.group] ?? "bg-foreground" : "bg-border")} />
                {s.stage}
              </span>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="jr-history" className="grid gap-2">
        <h3 id="jr-history" className="text-footnote font-semibold uppercase tracking-wide text-muted-foreground">Journey · {j.history.length} moves</h3>
        {j.history.length ? (
          <ol className="relative grid gap-3 border-l border-border pl-5">
            {j.history.map((h, i) => (
              <li key={i} className="relative">
                <span aria-hidden className={cn("absolute -left-[25px] top-1.5 size-2.5 rounded-full ring-2 ring-surface", DOT[h.group] ?? "bg-foreground")} />
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <Chip stage={h.stage} group={h.group} className={h.now ? "ring-2" : undefined} />
                  <span className="tabular text-footnote text-muted-foreground">
                    {day(h.at)}
                    {h.by ? ` · ${h.by}` : ""}
                    {h.days != null ? ` · ${h.now ? "here for " : ""}${span(h.days)}` : ""}
                  </span>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-footnote text-muted-foreground">Zoho has no stage history for this lead.</p>
        )}
      </section>

      <section aria-labelledby="jr-next" className="grid gap-2">
        <h3 id="jr-next" className="text-footnote font-semibold uppercase tracking-wide text-muted-foreground">Next in Zoho (blueprint)</h3>
        {j.blueprint.transitions.length ? (
          <ul className="grid gap-1.5">
            {j.blueprint.transitions.map((t) => (
              <li key={t.name + t.to} className="flex flex-wrap items-center gap-2 text-callout">
                <span className="font-medium">{t.name}</span>
                <ArrowRight aria-hidden className="size-3.5 text-muted-foreground" />
                <Chip stage={t.to} group={t.group} />
                {(t.fields.length > 0 || t.needs.length > 0) && (
                  <span className="text-footnote text-muted-foreground">asks {[...t.fields, ...t.needs.map((n) => `a Zoho ${n}`)].join(", ")}</span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-footnote text-muted-foreground">No moves open from here.</p>
        )}
      </section>

      {(j.payments.items.length > 0 || j.order) && (
        <section aria-labelledby="jr-pay" className="grid gap-2">
          <h3 id="jr-pay" className="text-footnote font-semibold uppercase tracking-wide text-muted-foreground">
            Payments · {rs(j.payments.received)} of {rs(j.payments.owed)}
          </h3>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {j.payments.items.map((p) => (
              <li key={p.name} className="flex flex-wrap items-center gap-x-3 px-3 py-2 text-callout">
                <span className="font-medium">{p.name}</span>
                {p.percent != null && <span className="text-footnote text-muted-foreground">{p.percent}%</span>}
                <span className="tabular ml-auto">{rs(p.received)} / {rs(p.amount)}</span>
                <span className={cn("text-footnote", /paid|confirmed|discounted/i.test(p.status ?? "") ? "text-success" : "text-muted-foreground")}>{p.status ?? "—"}</span>
              </li>
            ))}
            {j.order && (
              <li className="flex flex-wrap items-center gap-x-3 px-3 py-2 text-callout">
                <span className="font-medium">Order {j.order.name}</span>
                {j.order.status && <span className="text-footnote text-muted-foreground">{j.order.status}</span>}
                <span className="tabular ml-auto">{rs(j.order.amount)}</span>
              </li>
            )}
          </ul>
        </section>
      )}

      <section aria-labelledby="jr-act" className="grid gap-2">
        <h3 id="jr-act" className="text-footnote font-semibold uppercase tracking-wide text-muted-foreground">Calls and tasks</h3>
        {j.activity.length ? (
          <ul className="grid gap-1.5">
            {j.activity.map((a, i) => (
              <li key={i} className="flex gap-2 text-callout">
                {a.kind === "call" ? <Phone aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" /> : <ListTodo aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                <span className="min-w-0">
                  <span className="block truncate">{a.title ?? (a.kind === "call" ? "Call" : "Task")}</span>
                  <span className="block text-footnote text-muted-foreground">{[day(a.at), a.detail, a.by].filter(Boolean).join(" · ")}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-footnote text-muted-foreground">No calls or tasks on this lead in Zoho.</p>
        )}
      </section>
    </div>
  );
}

/** The journey in a side sheet, opened from a lead row. */
export function JourneySheet({ dealId, title, onClose }: { dealId: string | null; title?: string; onClose: () => void }) {
  return (
    <Sheet open={!!dealId} onOpenChange={(o) => !o && onClose()}>
      {dealId && (
        <SheetContent
          header={
            <div className="min-w-0">
              <SheetTitle className="truncate text-headline">{title ?? "Lead journey"}</SheetTitle>
              <SheetDescription className="text-footnote text-muted-foreground">The whole Zoho journey · read only</SheetDescription>
            </div>
          }
        >
          <ZohoJourney dealId={dealId} />
        </SheetContent>
      )}
    </Sheet>
  );
}
