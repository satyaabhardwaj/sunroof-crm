"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Bell, ListTodo, Phone } from "lucide-react";
import { SkeletonList } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";
import { createApiClient, apiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { PayProgress } from "./pay-progress";
import { stageOf, type Row, type SalesSheet } from "./sales-data";
import { tone, zohoChip } from "./tones";

/*
 * A lead's Zoho journey, in the test page's calm look (8 Dec 2026, owner: "refine this"): a summary card, where the lead
 * is on the way to Closed, the moves Zoho allows from here as buttons (each opens that stage's form), the stages it went
 * through, payments, calls and tasks. Stages are shown as the sales pages show them (backend/zoho_journey.py group()).
 */

type Step = { stage: string; group: string; at: string; by: string | null; days: number | null; now?: boolean };
type Move = { name: string; to: string; group: string };
type Journey = {
  deal: { id: string; title: string; owner: string | null; stage: string; group: string; value: number | null; created: string | null; closing: string | null; city: string | null };
  history: Step[];
  blueprint: { name: string | null; current: string | null; transitions: Move[] };
  activity: { kind: "call" | "task"; at: string | null; title: string | null; detail: string; by: string | null }[];
  payments: { items: { name: string; percent: number | null; amount: number; received: number; status: string | null; receivedOn: string | null }[]; owed: number; received: number };
  order: { id: string; name?: string; status?: string; amount?: number; received?: number; type?: string; dispatch?: string } | null;
};

const api = createApiClient();
const ACTIVITY_SHOWN = 5;
const rs = (n: number | null | undefined) => (n == null ? "—" : "₹" + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n));
const day = (v: string | null | undefined) => (v ? new Date(v).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "2-digit" }) : "—");
const span = (d: number | null) => (d == null ? "" : d < 1 ? `${Math.max(1, Math.round(d * 24))}h` : `${Math.round(d)}d`);

function Card({ title, aside, children }: { title?: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="grid gap-3 rounded-3xl border border-border bg-surface p-4 shadow-1">
      {(title || aside) && (
        <div className="flex items-baseline justify-between gap-3">
          {title && <h3 className="text-callout font-semibold">{title}</h3>}
          {aside && <span className="text-footnote text-muted-foreground">{aside}</span>}
        </div>
      )}
      {children}
    </section>
  );
}

/** `onMove`: open the form for a move to that stage (the same forms as the leads table). */
export function ZohoJourney({ lead, sheet, onMove }: { lead: Row; sheet: SalesSheet; onMove?: (stage: string) => void }) {
  const q = useQuery({
    queryKey: ["journey", lead.dealId],
    queryFn: async () => (await api.get<Journey>(`/api/sales/journey/${lead.dealId}`)).data,
    staleTime: 5 * 60_000,
  });
  const [allActivity, setAllActivity] = useState(false);
  if (q.isError) return <ErrorState message={apiError(q.error)} onRetry={() => q.refetch()} />;
  if (!q.data) return <SkeletonList rows={5} label="Fetching the journey from Zoho" />;
  const j = q.data;
  const { stageTones, openStages, finalStages, zohoColours } = sheet.config;
  const now = stageOf(lead);
  const pill = (stage: string) => tone(stageTones[stage]).pill;
  // The way to Closed: New, the open stages, then the last final stage that is a win (Closed); Stalled and Lost sit beside it.
  const path = sheet.stageChoices.filter((s) => s === sheet.stageChoices[0] || openStages.includes(s) || s === finalStages[0]);
  const visited = new Set(j.history.map((h) => h.group));
  const at = path.indexOf(now);
  const next = [...new Set(j.blueprint.transitions.map((t) => t.group))].filter((g) => g !== now && sheet.stageChoices.includes(g));
  const activity = allActivity ? j.activity : j.activity.slice(0, ACTIVITY_SHOWN);

  return (
    <div className="grid gap-3">
      <Card>
        <div className="flex flex-wrap items-center gap-2">
          <span className={cn("rounded-full px-3 py-1 text-footnote font-semibold", pill(now))}>{now}</span>
          {lead.Region && (
            <span className="rounded-full px-2.5 py-0.5 text-footnote font-medium" style={zohoChip(zohoColours?.Region?.[lead.Region])}>
              {lead.Region}
            </span>
          )}
          {lead.Source && (
            <span className="rounded-full px-2.5 py-0.5 text-footnote font-medium" style={zohoChip(zohoColours?.Lead_Source?.[lead.Source])}>
              {lead.Source}
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Fact label="Value" value={rs(j.deal.value)} strong />
          <Fact label="Sales manager" value={j.deal.owner ?? "—"} />
          <Fact label="In Zoho since" value={day(j.deal.created)} />
          <Fact label="Next follow-up" value={lead.Follow_Up ? day(lead.Follow_Up) : "—"} icon={lead.Follow_Up ? <Bell aria-hidden className="size-3.5" /> : null} />
        </div>
      </Card>

      <Card title="On the way to closing" aside={onMove ? (now === sheet.config.finalStages[0] ? "open any stage to look at it again" : "open a stage") : undefined}>
        <ol className="flex items-center" aria-label="Stages">
          {path.map((s, i) => {
            const done = i < at || (at < 0 && visited.has(s));
            const here = s === now;
            return (
              <li key={s} className="flex min-w-0 flex-1 items-center last:flex-none" aria-current={here ? "step" : undefined}>
                {/* Every step opens its form: a later one to move there, an earlier one (or any, once Closed) to look at or correct it. */}
                <button
                  type="button"
                  disabled={!onMove}
                  onClick={() => onMove?.(s)}
                  title={onMove ? (here ? `Open ${s} again` : `Open ${s}`) : undefined}
                  className="grid min-w-0 justify-items-center gap-1 rounded-lg p-1 transition-colors enabled:hover:bg-surface-2 disabled:cursor-default"
                >
                  <span className={cn("grid size-7 place-items-center rounded-full text-[11px] font-semibold", here ? cn(pill(s), "ring-2 ring-brand") : done ? pill(s) : "border border-border text-muted-foreground")}>{i + 1}</span>
                  <span className={cn("max-w-20 truncate text-center text-[11px]", here ? "font-semibold" : "text-muted-foreground")}>{s}</span>
                </button>
                {i < path.length - 1 && <span aria-hidden className={cn("mx-1 mb-5 h-0.5 flex-1 rounded-full", i < at ? "bg-brand/60" : "bg-border")} />}
              </li>
            );
          })}
        </ol>
        {!path.includes(now) && <p className="text-footnote text-muted-foreground">Now {now}: off the way for the moment.</p>}
      </Card>

      {onMove && next.length > 0 && (
        <Card title="Move to" aside="what Zoho allows from here">
          <div className="flex flex-wrap gap-2">
            {next.map((g) => (
              <button key={g} type="button" onClick={() => onMove(g)} className={cn("inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-footnote font-semibold transition-opacity hover:opacity-80", pill(g))}>
                {g}
                <ArrowRight aria-hidden className="size-3.5" />
              </button>
            ))}
          </div>
        </Card>
      )}

      <Card title="Journey" aside={`${j.history.length} move${j.history.length === 1 ? "" : "s"}`}>
        {j.history.length ? (
          <ol className="grid gap-2.5">
            {j.history.map((h, i) => (
              <li key={i} className="flex items-center gap-3 text-callout">
                <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", tone(stageTones[h.group]).dot)} />
                <span className={cn("font-medium", h.now && "font-semibold")}>{h.stage}</span>
                <span className="tabular ml-auto text-right text-footnote text-muted-foreground">
                  {day(h.at)}
                  {h.by ? ` · ${h.by}` : ""}
                  {h.days != null ? ` · ${h.now ? "here " : ""}${span(h.days)}` : ""}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-footnote text-muted-foreground">Zoho has no stage history for this lead.</p>
        )}
      </Card>

      {(j.payments.items.length > 0 || j.order) && (
        <Card title="Payments in Zoho" aside={`${rs(j.payments.received)} of ${rs(j.payments.owed)}`}>
          {j.payments.owed > 0 && (
            <div className="mb-3">
              <PayProgress label="Received in Zoho" got={j.payments.received} total={j.payments.owed} />
            </div>
          )}
          <ul className="grid gap-2">
            {j.payments.items.map((p) => (
              <li key={p.name} className="flex flex-wrap items-center gap-x-3 text-callout">
                <span className="font-medium">{p.name}</span>
                {p.percent != null && <span className="text-footnote text-muted-foreground">{p.percent}%</span>}
                <span className="tabular ml-auto">
                  {rs(p.received)} / {rs(p.amount)}
                </span>
                <span className={cn("text-footnote", /paid|confirmed|discounted/i.test(p.status ?? "") ? "text-success" : "text-muted-foreground")}>{p.status ?? "—"}</span>
                {p.amount > 0 && <span className="basis-full"><PayProgress compact label={`${p.name} received`} got={p.received} total={p.amount} /></span>}
              </li>
            ))}
            {j.order && (
              <li className="flex flex-wrap items-center gap-x-3 border-t border-border pt-2 text-callout">
                <span className="font-medium">Order {j.order.name}</span>
                {j.order.status && <span className="text-footnote text-muted-foreground">{j.order.status}</span>}
                <span className="tabular ml-auto">{rs(j.order.amount)}</span>
              </li>
            )}
          </ul>
        </Card>
      )}

      <Card title="Calls and tasks" aside={j.activity.length ? String(j.activity.length) : undefined}>
        {j.activity.length ? (
          <ul className="grid gap-2">
            {activity.map((a, i) => (
              <li key={i} className="flex gap-2 text-callout">
                {a.kind === "call" ? <Phone aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" /> : <ListTodo aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                <span className="min-w-0">
                  <span className="block truncate">{a.title ?? (a.kind === "call" ? "Call" : "Task")}</span>
                  <span className="block text-footnote text-muted-foreground">{[day(a.at), a.detail, a.by].filter(Boolean).join(" · ")}</span>
                </span>
              </li>
            ))}
            {j.activity.length > ACTIVITY_SHOWN && (
              <li>
                <button type="button" className="text-footnote font-medium text-brand-ink" onClick={() => setAllActivity(!allActivity)}>
                  {allActivity ? "Show fewer" : `Show all ${j.activity.length}`}
                </button>
              </li>
            )}
          </ul>
        ) : (
          <p className="text-footnote text-muted-foreground">No calls or tasks on this lead in Zoho.</p>
        )}
      </Card>
    </div>
  );
}

function Fact({ label, value, strong, icon }: { label: string; value: string; strong?: boolean; icon?: React.ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <span className="text-footnote text-muted-foreground">{label}</span>
      <span className={cn("inline-flex items-center gap-1 truncate", strong ? "tabular text-title font-semibold" : "text-callout font-medium")}>
        {icon}
        {value}
      </span>
    </div>
  );
}
