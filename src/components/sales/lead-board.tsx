"use client";
import { useState } from "react";
import { Bell } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Column } from "./lead-table";
import { lakh, stageOf, type Row, type SalesSheet } from "./sales-data";
import { stageColour, tone, zohoChip } from "./tones";

/*
 * The board (8 Dec 2026, owner: "Kanban view", Zoho's board in the screen recording): one column per stage with its
 * count and value, a card per lead (client, city, region, source, value, next follow-up). Drag a card to another column,
 * or pick the stage on the card, to move it: the move asks what that stage asks, like the sheet view.
 */

const CARDS_PER_COLUMN = 60;

export function LeadsBoard({ sheet, rows, saving, onOpen, onChange }: { sheet: SalesSheet; rows: Row[]; saving: string | null; onOpen: (r: Row) => void; onChange: (r: Row, column: Column, value: string) => void }) {
  const [over, setOver] = useState<string | null>(null);
  const [more, setMore] = useState<Record<string, number>>({});
  const byId = new Map(rows.map((r) => [r.dealId, r]));
  const drop = (stage: string, id: string) => {
    const r = byId.get(id);
    if (r && stageOf(r) !== stage) onChange(r, "Zoho_Disposition", stage);
  };
  return (
    <div className="-mx-1 overflow-x-auto pb-2">
      <div className="flex min-w-max gap-3 px-1">
        {sheet.stageChoices.map((stage) => {
          const list = rows.filter((r) => stageOf(r) === stage);
          const t = tone(sheet.config.stageTones[stage]);
          const shown = more[stage] ?? CARDS_PER_COLUMN;
          return (
            <section
              key={stage}
              aria-label={`${stage}, ${list.length} leads`}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(stage);
              }}
              onDragLeave={() => setOver((o) => (o === stage ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                drop(stage, e.dataTransfer.getData("text/plain"));
              }}
              className={cn("flex w-[272px] shrink-0 flex-col rounded-2xl border bg-surface/60 transition-colors", over === stage ? "border-brand bg-brand/5" : "border-border")}
            >
              <span aria-hidden className={cn("h-1.5 rounded-t-2xl", t.dot)} style={stageColour(sheet.config, stage) && { backgroundColor: stageColour(sheet.config, stage)!.backgroundColor }} />
              <header className={cn("border-b border-border px-3 py-2.5", t.row)}>
                <div className="flex items-center gap-2">
                  <span aria-hidden className={cn("size-2.5 rounded-full", t.dot)} style={stageColour(sheet.config, stage) && { backgroundColor: stageColour(sheet.config, stage)!.backgroundColor }} />
                  <h3 className="text-callout font-semibold">{stage}</h3>
                  <span className="tabular ml-auto text-footnote text-muted-foreground">{list.length}</span>
                </div>
                <p className="tabular text-footnote text-muted-foreground">{lakh(list.reduce((n, r) => n + (Number(r.Value) || 0), 0))}</p>
              </header>
              <ol className="grid max-h-[68vh] content-start gap-2 overflow-y-auto p-2">
                {list.slice(0, shown).map((r) => (
                  <Card key={r.dealId} r={r} sheet={sheet} busy={saving === r.dealId} onOpen={onOpen} onChange={onChange} />
                ))}
                {!list.length && <li className="py-6 text-center text-footnote text-muted-foreground">No lead here</li>}
                {list.length > shown && (
                  <li>
                    <button type="button" className="w-full rounded-xl py-2 text-footnote font-medium text-brand-ink" onClick={() => setMore({ ...more, [stage]: shown + CARDS_PER_COLUMN })}>
                      Show more ({list.length - shown})
                    </button>
                  </li>
                )}
              </ol>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function Card({ r, sheet, busy, onOpen, onChange }: { r: Row; sheet: SalesSheet; busy: boolean; onOpen: (r: Row) => void; onChange: (r: Row, column: Column, value: string) => void }) {
  const now = stageOf(r);
  const colours = sheet.config.zohoColours ?? {};
  const follow = r.Follow_Up ? new Date(r.Follow_Up) : null;
  const late = follow && follow.getTime() < Date.now();
  return (
    <li
      draggable={!busy && now !== "Closed"}
      onDragStart={(e) => e.dataTransfer.setData("text/plain", r.dealId)}
      className={cn("grid cursor-grab gap-1.5 rounded-xl border border-border bg-surface p-3 shadow-1 active:cursor-grabbing", busy && "opacity-60")}
    >
      <button type="button" onClick={() => onOpen(r)} className="truncate text-left text-callout font-semibold hover:text-brand-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
        {r.Client_Name ?? "—"}
      </button>
      <p className="truncate text-footnote text-muted-foreground">{[r.Area, r.sm].filter(Boolean).join(" · ") || " "}</p>
      <div className="flex flex-wrap gap-1">
        {r.Region && <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", tone("slate").pill)} style={zohoChip(colours.Region?.[r.Region])}>{r.Region}</span>}
        {r.Source && <span className={cn("max-w-full truncate rounded-full px-2 py-0.5 text-[11px] font-medium", tone("slate").pill)} style={zohoChip(colours.Lead_Source?.[r.Source])}>{r.Source}</span>}
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="tabular text-footnote font-semibold">{r.Value ? lakh(Number(r.Value)) : "—"}</span>
        {follow && (
          <span className={cn("inline-flex items-center gap-1 text-[11px]", late ? "font-semibold text-danger" : "text-muted-foreground")} title="Next follow-up">
            <Bell aria-hidden className="size-3" />
            {follow.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
          </span>
        )}
      </div>
      {now !== "Closed" && (
        <select aria-label={`Move ${r.Client_Name ?? "the lead"} to`} value={now} disabled={busy} onChange={(e) => onChange(r, "Zoho_Disposition", e.target.value)} className="h-8 rounded-lg border border-border bg-surface px-2 text-footnote">
          {(sheet.stageChoices.includes(now) ? sheet.stageChoices : [now, ...sheet.stageChoices]).map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      )}
    </li>
  );
}
