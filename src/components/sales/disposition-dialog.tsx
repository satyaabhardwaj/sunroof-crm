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
  const weeks: string[] = sheet.config.weeks ?? [];
  const [value, setValue] = useState<number | null>(row.Value ? Math.round(Number(row.Value) * 100) : null);
  const [week, setWeek] = useState(row.Closure_Week && weeks.includes(row.Closure_Week) ? row.Closure_Week : "");
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!value) return setProblem("Enter the order value.");
    if (!week) return setProblem("Choose the week of closure.");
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
        <DialogDescription>Pipeline disposition only: the Zoho stage stays {row.Stage ?? row.Zoho_Disposition}. Value and week of closure are needed.</DialogDescription>
      </DialogHeader>
      <form className="grid gap-3" onSubmit={save}>
        <Field label="Value" required hint="the order value in rupees">
          <MoneyInput autoFocus value={value} onChange={(v) => { setValue(v); setProblem(null); }} />
        </Field>
        <Field label="Week of closure" required hint={week ? shortWeek(week) : "when it closes, or closed"}>
          <Select value={week} onChange={(e) => { setWeek(e.target.value); setProblem(null); }}>
            <option value="">Choose a week…</option>
            {weeks.map((w) => (
              <option key={w} value={w}>
                {w}
              </option>
            ))}
          </Select>
        </Field>
        {problem && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-footnote text-danger">{problem}</p>}
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={saving}>{saving ? "Saving…" : `Mark ${disposition}`}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
