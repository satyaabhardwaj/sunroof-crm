"use client";
import { useEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { pct, type BirdsEye, type Split } from "./birds-eye";
import { lakh, rupees } from "./sales-data";
import { PERIOD_ROW, tone } from "./tones";

/*
 * The Overview cards and the bird's-eye view they open (9 Dec 2026): each card says more (conversion, the PSM / SM split,
 * what is left to close, the pipeline by stage) and opens the whole bird's-eye view of the month in a side panel, at its
 * own part: the month's figures, target and achieved by period, the conversion ratio (Total, PSM, SM), the Pipeline
 * disposition (Sales Head) and the Zoho disposition of the month.
 */
type Part = "target" | "year" | "leads" | "pipeline";

export function OverviewCards({ b, monthName, stageTones }: { b: BirdsEye; monthName: string; stageTones: Record<string, string> }) {
  const [open, setOpen] = useState<Part | null>(null);
  const left = Math.max(0, b.target - b.achieved);
  const ytd = b.periods[0];
  const busiest = [...b.byStage].filter((s) => s.count && s.stage !== "Closed" && s.stage !== "Lost").sort((x, y) => y.value - x.value).slice(0, 4);
  const top = Math.max(1, ...busiest.map((s) => s.value));
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile title="Target" hint={`${monthName}'s target and what is closed`} onOpen={() => setOpen("target")}>
          <div className="flex items-center gap-4">
            <Ring value={b.target ? b.achieved / b.target : 0} />
            <div className="min-w-0">
              <p className="tabular text-title font-semibold">{lakh(b.achieved)}</p>
              <p className="text-footnote text-muted-foreground">of {b.target ? lakh(b.target) : "no target"} closed</p>
            </div>
          </div>
          <Facts
            rows={[
              ["Opening (confirmed)", openingText(b.opening)],
              ["Still to close", b.target ? lakh(left) : "–"],
              // The same deals as the closed figure above: marked Closed, week of closure in this month.
              ["Deals closed", `${b.closedThisMonth.length}${b.closedThisMonth.length ? " · avg " + lakh(b.closedThisMonth.reduce((n, r) => n + (Number(r.Value) || 0), 0) / b.closedThisMonth.length) : ""}`],
              ["Closing this month", `${b.closingThisMonth.length} open · ${lakh(b.closingThisMonth.reduce((n, r) => n + (Number(r.Value) || 0), 0))}`],
            ]}
          />
        </Tile>
        <Tile title="Year to date" hint="Target and achieved since April" onOpen={() => setOpen("year")}>
          <p className="tabular text-title font-semibold">{pct(ytd.achieved, ytd.target)}</p>
          <p className="text-footnote text-muted-foreground">
            {lakh(ytd.achieved)} of {lakh(ytd.target)}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {b.periods.slice(1, 5).map((p) => (
              <span key={p.id} className={cn("rounded-md px-2 py-0.5 text-footnote", PERIOD_ROW[p.id])}>
                {p.id} <b className="tabular">{pct(p.achieved, p.target)}</b>
              </span>
            ))}
          </div>
          <Facts
            rows={[
              ["Leads → closed", `${ytd.total.closed} of ${ytd.total.ql} · ${pct(ytd.total.closed, ytd.total.ql)}`],
              ["Closed value", `${lakh(ytd.total.value)}${ytd.total.closed ? " · avg " + lakh(ytd.total.value / ytd.total.closed) : ""}`],
            ]}
          />
        </Tile>
        <Tile title="Qualified leads" hint={`Leads given in ${monthName} and how many closed`} onOpen={() => setOpen("leads")}>
          <div className="flex items-baseline gap-2">
            <p className="tabular text-title font-semibold">{b.total.ql}</p>
            <p className="text-footnote text-muted-foreground">given in {monthName}</p>
          </div>
          <SplitBar a={b.fromPsm.ql} b={b.fromSm.ql} labels={b.sources} />
          <Facts
            rows={[
              ["Conversion", `${b.total.closed} closed · ${pct(b.total.closed, b.total.ql)}`],
              [b.sources[0], `${b.fromPsm.closed}/${b.fromPsm.ql} · ${pct(b.fromPsm.closed, b.fromPsm.ql)}`],
              [b.sources[1], `${b.fromSm.closed}/${b.fromSm.ql} · ${pct(b.fromSm.closed, b.fromSm.ql)}`],
            ]}
          />
        </Tile>
        <Tile title="Open pipeline" hint="Leads still in play, by stage" onOpen={() => setOpen("pipeline")}>
          <div className="flex items-baseline gap-2">
            <p className="tabular text-title font-semibold">{lakh(b.open.value)}</p>
            <p className="text-footnote text-muted-foreground">{b.open.count} leads in play</p>
          </div>
          <ul className="mt-2 grid gap-1.5">
            {busiest.map((s) => (
              <li key={s.stage} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 text-footnote">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span aria-hidden className={cn("size-2 shrink-0 rounded-full", tone(stageTones[s.stage]).dot)} />
                  <span className="truncate">{s.stage}</span>
                </span>
                <span className="tabular text-muted-foreground">
                  {s.count} · {lakh(s.value)}
                </span>
                <span aria-hidden className="col-span-2 h-1 overflow-hidden rounded-full bg-border/60">
                  <span className={cn("block h-full rounded-full", tone(stageTones[s.stage]).dot)} style={{ width: `${(100 * s.value) / top}%` }} />
                </span>
              </li>
            ))}
          </ul>
        </Tile>
      </div>
      <BirdsEyePanel b={b} monthName={monthName} part={open} onClose={() => setOpen(null)} stageTones={stageTones} />
    </>
  );
}

/** A card that opens the bird's-eye view: the whole card is the button. */
function Tile({ title, hint, onOpen, children }: { title: string; hint: string; onOpen: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      title={hint}
      className="group grid content-start gap-1 overflow-hidden rounded-3xl border border-border bg-surface/95 p-5 text-left shadow-1 transition-[box-shadow,transform] hover:-translate-y-0.5 hover:shadow-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
    >
      <span className="mb-1 flex items-center justify-between gap-2">
        <span className="text-headline font-semibold">{title}</span>
        <ChevronRight aria-hidden className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
      </span>
      {children}
    </button>
  );
}

function Facts({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="mt-3 grid gap-1 border-t border-border/60 pt-3 text-footnote">
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-baseline justify-between gap-3">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="tabular text-right font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function SplitBar({ a, b, labels }: { a: number; b: number; labels: readonly [string, string] }) {
  const t = a + b;
  return (
    <div className="mt-2 grid gap-1">
      <div aria-hidden className="flex h-2 overflow-hidden rounded-full bg-border/60">
        {t > 0 && <span className="h-full bg-amber-500" style={{ width: `${(100 * a) / t}%` }} />}
        {t > 0 && <span className="h-full bg-violet-500" style={{ width: `${(100 * b) / t}%` }} />}
      </div>
      <p className="flex justify-between text-caption text-muted-foreground">
        <span>
          <span aria-hidden className="mr-1 inline-block size-2 rounded-full bg-amber-500" />
          {labels[0]} {a}
        </span>
        <span>
          {labels[1]} {b}
          <span aria-hidden className="ml-1 inline-block size-2 rounded-full bg-violet-500" />
        </span>
      </p>
    </div>
  );
}

/** The bird's-eye view of the month, as the sheet has it, in parts; it opens at the part of the card that was clicked. */
export function BirdsEyePanel({ b, monthName, part, onClose, stageTones }: { b: BirdsEye; monthName: string; part: Part | null; onClose: () => void; stageTones: Record<string, string> }) {
  const [split, setSplit] = useState<"total" | "psm" | "sm">("total");
  const refs = useRef<Record<Part, HTMLElement | null>>({ target: null, year: null, leads: null, pipeline: null });
  useEffect(() => {
    if (part) setTimeout(() => refs.current[part]?.scrollIntoView({ block: "start", behavior: "smooth" }), 250);
  }, [part]);
  const at = (p: Part) => (el: HTMLElement | null) => {
    refs.current[p] = el;
  };
  const metric = (label: string, v: string, strong = false) => (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <dt className={cn("text-callout", strong ? "font-semibold" : "text-muted-foreground")}>{label}</dt>
      <dd className={cn("tabular text-callout", strong && "font-semibold")}>{v}</dd>
    </div>
  );
  const group = (title: string, s: Split, edge: string) => (
    <div className={cn("rounded-2xl border border-border bg-surface p-4 shadow-1", edge)}>
      <h4 className="mb-1 text-footnote font-semibold uppercase tracking-wide text-muted-foreground">{title}</h4>
      <dl className="divide-y divide-border/50">
        {metric("Qualified leads", String(s.ql))}
        {metric("Closures", String(s.closed))}
        {metric("Closure value", rupees(s.value))}
        {metric("Conversion", pct(s.closed, s.ql), true)}
      </dl>
    </div>
  );
  const pick = (p: (typeof b.periods)[number]) => (split === "total" ? p.total : split === "psm" ? p.psm : p.sm);
  return (
    <Sheet open={!!part} onOpenChange={(o) => !o && onClose()}>
      {part && (
        <SheetContent
          width="sm:max-w-3xl"
          aria-describedby={undefined}
          header={
            <div>
              <SheetTitle className="text-headline">Bird&apos;s-eye view · {monthName}</SheetTitle>
              <SheetDescription className="text-footnote text-muted-foreground">Closures counted by {b.closedBy}. Every figure as the Pipeline Grip sheet works it out.</SheetDescription>
            </div>
          }
        >
          <div className="grid gap-8 pb-10">
            <section ref={at("target")} className="grid scroll-mt-4 gap-3">
              <h3 className="text-title font-semibold">{monthName}</h3>
              <div className="grid gap-3 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center">
                <Ring value={b.target ? b.achieved / b.target : 0} big />
                <dl className="divide-y divide-border/50">
                  {metric("Month target", b.target ? rupees(b.target) : "–")}
                  {metric("Month achieved (closed value)", rupees(b.achieved), true)}
                  {metric("Opening: Confirmed for this month on the last day of the month before", b.opening ? `${rupees(b.opening.value)} · ${b.opening.leads} lead${b.opening.leads === 1 ? "" : "s"}${b.opening.late ? " (captured late)" : ""}` : "not captured yet")}
                  {metric("Still to close", b.target ? rupees(Math.max(0, b.target - b.achieved)) : "–")}
                  {metric("Open leads closing this month", `${b.closingThisMonth.length} · ${rupees(b.closingThisMonth.reduce((n, r) => n + (Number(r.Value) || 0), 0))}`)}
                </dl>
              </div>
              <div ref={at("leads")} className="grid scroll-mt-4 gap-3 sm:grid-cols-3">
                {group("Total QL", b.total, "border-t-4 border-t-sky-400")}
                {group(b.sources[0], b.fromPsm, "border-t-4 border-t-amber-500")}
                {group(b.sources[1], b.fromSm, "border-t-4 border-t-violet-500")}
              </div>
            </section>

            <section ref={at("year")} className="grid scroll-mt-4 gap-3">
              <h3 className="text-title font-semibold">Target and achieved</h3>
              <div className="overflow-x-auto rounded-2xl border border-border bg-surface shadow-1">
                <table className="w-full text-callout">
                  <thead className="text-footnote text-muted-foreground">
                    <tr>
                      {["Period", "Target", "Achieved", "Achieved %"].map((h, i) => (
                        <th key={h} className={cn("px-3 py-2 font-medium", i ? "text-right" : "text-left")}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.periods.map((p) => (
                      <tr key={p.id} className={cn("border-t border-border/50", PERIOD_ROW[p.id])}>
                        <th scope="row" className="px-3 py-2 text-left font-semibold">{p.label}</th>
                        <td className="tabular px-3 py-2 text-right">{p.target ? lakh(p.target) : "–"}</td>
                        <td className="tabular px-3 py-2 text-right">{lakh(p.achieved)}</td>
                        <td className="tabular px-3 py-2 text-right font-semibold">{pct(p.achieved, p.target)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-headline font-semibold">Conversion ratio</h4>
                <div role="tablist" aria-label="Leads from" className="flex gap-1 rounded-full bg-surface-2 p-1">
                  {(["total", "psm", "sm"] as const).map((k) => (
                    <button key={k} role="tab" aria-selected={split === k} onClick={() => setSplit(k)} className={cn("rounded-full px-3 py-1 text-footnote", split === k ? "bg-surface font-semibold shadow-1" : "text-muted-foreground")}>
                      {k === "total" ? "Total" : k === "psm" ? b.sources[0] : b.sources[1]}
                    </button>
                  ))}
                </div>
              </div>
              <div className="overflow-x-auto rounded-2xl border border-border bg-surface shadow-1">
                <table className="w-full text-callout">
                  <thead className="text-footnote text-muted-foreground">
                    <tr>
                      {["Period", "QL", "Closed", "Conversion", "Order value", "Average"].map((h, i) => (
                        <th key={h} className={cn("px-3 py-2 font-medium", i ? "text-right" : "text-left")}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.periods.map((p) => {
                      const s = pick(p);
                      return (
                        <tr key={p.id} className={cn("border-t border-border/50", PERIOD_ROW[p.id])}>
                          <th scope="row" className="px-3 py-2 text-left font-semibold">{p.label}</th>
                          <td className="tabular px-3 py-2 text-right">{s.ql}</td>
                          <td className="tabular px-3 py-2 text-right">{s.closed}</td>
                          <td className="tabular px-3 py-2 text-right font-semibold">{pct(s.closed, s.ql)}</td>
                          <td className="tabular px-3 py-2 text-right">{s.value ? lakh(s.value) : "–"}</td>
                          <td className="tabular px-3 py-2 text-right">{s.closed ? lakh(s.value / s.closed) : "–"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <section ref={at("pipeline")} className="grid scroll-mt-4 gap-3">
              <h3 className="text-title font-semibold">Pipeline</h3>
              <Bars title="Every lead by stage" rows={b.byStage.map((s) => ({ label: s.stage, count: s.count, value: s.value, dot: tone(stageTones[s.stage]).dot }))} />
              <Bars title={`Zoho disposition — ${monthName} (week of closure in the month)`} rows={b.zohoMonth.map((s) => ({ label: s.stage, count: s.count, value: s.value, dot: tone(stageTones[s.stage]).dot }))} />
              {b.pipeline && <Bars title="Pipeline disposition" rows={b.pipeline.map((s) => ({ label: s.label, count: s.count, value: s.value, dot: "bg-brand" }))} />}
            </section>
          </div>
        </SheetContent>
      )}
    </Sheet>
  );
}

function Bars({ title, rows }: { title: string; rows: { label: string; count: number; value: number; dot: string }[] }) {
  const top = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="rounded-2xl border border-border bg-surface p-4 shadow-1">
      <h4 className="mb-2 text-footnote font-semibold uppercase tracking-wide text-muted-foreground">{title}</h4>
      <ul className="grid gap-2">
        {rows.map((r) => (
          <li key={r.label} className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)_auto] items-center gap-3 text-callout">
            <span className="flex min-w-0 items-center gap-2">
              <span aria-hidden className={cn("size-2 shrink-0 rounded-full", r.dot)} />
              <span className="truncate">{r.label}</span>
            </span>
            <span aria-hidden className="h-2 overflow-hidden rounded-full bg-border/50">
              <span className={cn("block h-full rounded-full", r.dot)} style={{ width: `${(100 * r.value) / top}%` }} />
            </span>
            <span className="tabular w-36 text-right text-footnote">
              <b className="font-semibold">{r.count}</b> <span className="text-muted-foreground">· {r.value ? lakh(r.value) : "₹0"}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Ring({ value, big }: { value: number; big?: boolean }) {
  const r = 26, c = 2 * Math.PI * r, v = Math.max(0, Math.min(1, value));
  return (
    <svg viewBox="0 0 64 64" className={cn("shrink-0", big ? "size-28" : "size-[72px]")} role="img" aria-label={`${Math.round(value * 100)}% of the target`}>
      <circle cx="32" cy="32" r={r} fill="none" strokeWidth="8" className="stroke-surface-2" />
      {v > 0 && <circle cx="32" cy="32" r={r} fill="none" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${v * c} ${c}`} transform="rotate(-90 32 32)" className={value >= 1 ? "stroke-green-600" : "stroke-[#1a56db]"} />}
      <text x="32" y="36" textAnchor="middle" className="fill-foreground text-[13px] font-semibold">
        {Math.round(value * 100)}%
      </text>
    </svg>
  );
}

/** The month's opening bucket in a few words: its value and lead count as registered, or that it is not captured yet. */
function openingText(o: { value: number; leads: number; late: boolean } | null) {
  return o ? `${lakh(o.value)} · ${o.leads} lead${o.leads === 1 ? "" : "s"}${o.late ? " · late" : ""}` : "not captured yet";
}
