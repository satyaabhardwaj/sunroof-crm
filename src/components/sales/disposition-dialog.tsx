"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";
import { apiError, createApiClient } from "@/lib/api-client";
import { shortWeek, type Row, type SalesSheet } from "./sales-data";

/*
 * Pipeline disposition from the sales pages (owner, 9 Dec 2026): the Sales Head or the lead's own sales manager picks any
 * disposition, any time; the Zoho stage stays as it is (the stage dropdown is how Zoho changes). The value and the week of
 * closure are needed with it, since they decide achieved and incentives; both start from the lead's own.
 */
export type DispositionAsk = { row: Row; disposition: string };

const api = createApiClient();

/** A disposition with the stages it stands for: "Maybe — Design / Price Discussion", "New - Not Contacted (+ Lead Qualification Form)". */
export function dispositionLabel(sheet: SalesSheet, d: string) {
  const stages: string[] = sheet.config.dispositionStages?.[d] ?? [];
  const own = d.split(" - ")[0]; // "New - Not Contacted" already names its stage
  const others = stages.filter((s) => s !== d && s !== own);
  if (!others.length) return d;
  return stages.includes(own) ? `${d} (+ ${others.join(" / ")})` : `${d} — ${others.join(" / ").replace(/ Discussion \/ /g, " / ")}`;
}

/** The Google Sheet's weeks ("FY26/27 Q3 Week 9 (December)") as their year, quarter, month and week. */
export type WeekPart = { value: string; year: string; quarter: string; month: string; week: number };
export function weekParts(weeks: string[]): WeekPart[] {
  return weeks.flatMap((value) => {
    const m = /^(FY\d\d\/\d\d) (Q\d) Week (\d+) \((\w+)\)$/.exec(value);
    return m ? [{ value, year: m[1], quarter: m[2], week: +m[3], month: m[4] }] : [];
  });
}
const unique = (list: string[]) => [...new Set(list)];

export async function clearDisposition(dealId: string) {
  await api.post("/api/sales/sheet/disposition", { dealId, disposition: null });
}

export function DispositionDialog({ sheet, ask, onClose, onSaved }: { sheet: SalesSheet; ask: DispositionAsk | null; onClose: () => void; onSaved: () => void }) {
  return (
    <Dialog open={!!ask} onOpenChange={(o) => !o && onClose()}>
      {ask && <Body key={ask.row.dealId + ask.disposition} sheet={sheet} ask={ask} onClose={onClose} onSaved={onSaved} />}
    </Dialog>
  );
}

function Body({ sheet, ask, onClose, onSaved }: { sheet: SalesSheet; ask: DispositionAsk; onClose: () => void; onSaved: () => void }) {
  const { row, disposition } = ask;
  const parts = weekParts(sheet.config.weeks ?? []);
  const start = parts.find((p) => p.value === row.Closure_Week);
  const [value, setValue] = useState<number | null>(row.Value ? Math.round(Number(row.Value) * 100) : null);
  // Year → quarter → month → week (owner, 9 Dec 2026: "week, month, quarter, year and the order value, all mandatory").
  const [pick, setPick] = useState({ year: start?.year ?? unique(parts.map((p) => p.year)).at(-1) ?? "", quarter: start?.quarter ?? "", month: start?.month ?? "", week: start?.value ?? "" });
  const choose = (k: keyof typeof pick, v: string) => {
    const order: (keyof typeof pick)[] = ["year", "quarter", "month", "week"];
    setPick((p) => ({ ...p, ...Object.fromEntries(order.slice(order.indexOf(k) + 1).map((x) => [x, ""])), [k]: v }));
    setProblem(null);
  };
  const inYear = parts.filter((p) => p.year === pick.year), inQuarter = inYear.filter((p) => p.quarter === pick.quarter);
  const inMonth = inQuarter.filter((p) => p.month === pick.month);
  const week = pick.week;
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!value) return setProblem("Enter the order value.");
    if (!pick.year || !pick.quarter || !pick.month || !week) return setProblem("Choose the year, quarter, month and week of closure.");
    setSaving(true);
    try {
      await api.post("/api/sales/sheet/disposition", { dealId: row.dealId, disposition, value: value / 100, week });
      onSaved();
    } catch (err) {
      setProblem(apiError(err));
      setSaving(false);
    }
  }

  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>
          {row.Client_Name ?? "Lead"} · {dispositionLabel(sheet, disposition)}
        </DialogTitle>
        <DialogDescription>Pipeline disposition only: the Zoho stage stays {row.Stage ?? row.Zoho_Disposition}. Order value and the year, quarter, month and week of closure are needed.</DialogDescription>
      </DialogHeader>
      <form className="grid gap-3" onSubmit={save}>
        <Field label="Order value" required hint="in rupees">
          <MoneyInput autoFocus value={value} onChange={(v) => { setValue(v); setProblem(null); }} />
        </Field>
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-callout font-medium">
            Closure <span className="text-danger">*</span> <span className="text-footnote font-normal text-muted-foreground">{week ? shortWeek(week) : "when it closes, or closed"}</span>
          </legend>
          <div className="grid grid-cols-2 gap-2">
            <Pick label="Year" value={pick.year} options={unique(parts.map((p) => p.year))} onChange={(v) => choose("year", v)} />
            <Pick label="Quarter" value={pick.quarter} options={unique(inYear.map((p) => p.quarter))} onChange={(v) => choose("quarter", v)} />
            <Pick label="Month" value={pick.month} options={unique(inQuarter.map((p) => p.month))} onChange={(v) => choose("month", v)} />
            <Pick label="Week" value={week} options={inMonth.map((p) => p.value)} show={(v) => "Week " + (parts.find((p) => p.value === v)?.week ?? "")} onChange={(v) => choose("week", v)} />
          </div>
        </fieldset>
        {problem && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-footnote text-danger">{problem}</p>}
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={saving}>{saving ? "Saving…" : `Mark ${disposition}`}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

function Pick({ label, value, options, show = (v) => v, onChange }: { label: string; value: string; options: string[]; show?: (v: string) => string; onChange: (v: string) => void }) {
  return (
    <label className="grid gap-1 text-footnote text-muted-foreground">
      {label}
      <Select value={value} disabled={!options.length} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        <option value="">{options.length ? "Choose…" : "—"}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {show(o)}
          </option>
        ))}
      </Select>
    </label>
  );
}
