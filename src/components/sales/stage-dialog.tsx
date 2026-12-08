"use client";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { createApiClient, apiError } from "@/lib/api-client";
import { Chip } from "./closure-dialog";

/** One question Zoho's "Deal Stage Wise" blueprint asks on a move (backend/stage_form.py, saved from Zoho). */
type Question = { api: string; label: string; type: string; required: boolean; options?: string[] };
type Spec = { stage: string; fields: Question[]; zohoScreen: boolean; values: Record<string, unknown> };
type Move = { dealId: string; name: string; value: string };

const api = createApiClient();
const filled = (v: unknown) => !(v == null || String(v).trim() === "");
const day = (plus: number) => {
  const d = new Date();
  d.setDate(d.getDate() + plus);
  return d.toLocaleDateString("en-CA"); // the person's own day, never UTC
};
/** One tap for the usual follow-ups; any other day and time stays one field away. */
const SOON: [string, number][] = [["Tomorrow", 1], ["In 3 days", 3], ["Next week", 7]];
const DEFAULT_TIME = "11:00";
/** A long list (Zoho's 19 dead reasons) is a dropdown; a short one is chips. */
const CHIPS_UP_TO = 12;

/**
 * Moving a lead's stage asks what Zoho's own flow asks on that move (8 Dec 2026, the owner: "like it used to ask me,
 * crisp and accurate from the Zoho flows"): Stalled a follow-up, Lost a dead reason and a note, and so on. A move Zoho
 * asks nothing on is saved at once. `move` resolves true once saved.
 */
export function useStageMove(onSaved: () => Promise<unknown> | void) {
  const [open, setOpen] = useState<{ move: Move; spec: Spec } | null>(null);
  const [done, setDone] = useState<((ok: boolean) => void) | null>(null);

  async function save(m: Move, fields?: Record<string, unknown>) {
    const r = await api.post<{ queued?: boolean }>("/api/sales/sheet/lead", { dealId: m.dealId, column: "Zoho_Disposition", value: m.value, fields });
    await onSaved();
    toast.success(`${m.name}: ${m.value}`);
    return r.data;
  }

  async function move(m: Move): Promise<boolean> {
    const q = new URLSearchParams({ to: m.value, dealId: m.dealId });
    const spec = (await api.get<Spec>("/api/sales/stage-form?" + q.toString())).data;
    if (!spec.fields.length) {
      await save(m);
      return true;
    }
    return new Promise((resolve) => {
      setDone(() => resolve);
      setOpen({ move: m, spec });
    });
  }

  const close = (ok: boolean) => {
    done?.(ok);
    setDone(null);
    setOpen(null);
  };
  const dialog = open ? <StageDialog key={open.move.dealId + open.move.value} {...open} onCancel={() => close(false)} onSave={async (f) => { await save(open.move, f); close(true); }} /> : null;
  return { move, dialog };
}

function StageDialog({ move, spec, onCancel, onSave }: { move: Move; spec: Spec; onCancel: () => void; onSave: (fields: Record<string, unknown>) => Promise<void> }) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(spec.values).map(([k, v]) => [k, typeof v === "string" && /T\d/.test(v) ? v.slice(0, 16) : String(v ?? "")])),
  );
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: string) => setValues((x) => ({ ...x, [k]: v }));
  const missing = spec.fields.filter((f) => f.required && !filled(values[f.api])).map((f) => f.label);

  async function submit() {
    if (missing.length || busy) return;
    setBusy(true);
    try {
      await onSave(Object.fromEntries(spec.fields.filter((f) => filled(values[f.api])).map((f) => [f.api, values[f.api]])));
    } catch (e) {
      toast.error(apiError(e));
      setBusy(false);
    }
  }

  const input = (f: Question) => {
    const v = values[f.api] ?? "";
    const id = "sm-" + f.api;
    if (f.type === "picklist" && (f.options?.length ?? 0) <= CHIPS_UP_TO)
      return (
        <div role="radiogroup" aria-labelledby={id + "-l"} className="flex flex-wrap gap-2">
          {f.options!.map((o) => (
            <Chip key={o} on={v === o} onClick={() => set(f.api, v === o ? "" : o)} role="radio">
              {o}
            </Chip>
          ))}
        </div>
      );
    if (f.type === "picklist")
      return (
        <select id={id} value={v} onChange={(e) => set(f.api, e.target.value)} className="h-11 w-full rounded-xl border border-input bg-surface px-3 text-callout">
          <option value="">Choose…</option>
          {f.options!.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      );
    if (f.type === "notes" || f.type === "textarea")
      return <Textarea id={id} rows={3} value={v} onChange={(e) => set(f.api, e.target.value)} placeholder="What happened, what is next" />;
    if (f.type === "datetime" || f.type === "date") {
      const [d, t] = v ? v.split("T") : ["", ""];
      const put = (date: string, time = t || DEFAULT_TIME) => set(f.api, date ? (f.type === "date" ? date : `${date}T${time}`) : "");
      return (
        <div className="grid gap-2">
          <div className="flex flex-wrap gap-2">
            {SOON.map(([label, plus]) => (
              <Chip key={label} on={d === day(plus)} onClick={() => put(d === day(plus) ? "" : day(plus))} role="radio">
                {label}
              </Chip>
            ))}
          </div>
          <div className="flex gap-2">
            <Input id={id} type="date" min={day(0)} className="h-11 rounded-xl" value={d} onChange={(e) => put(e.target.value)} />
            {f.type === "datetime" && <Input aria-label={f.label + " time"} type="time" className="h-11 w-32 rounded-xl" value={t || ""} onChange={(e) => d && put(d, e.target.value)} />}
          </div>
        </div>
      );
    }
    return (
      <Input id={id} className="h-11 rounded-xl" inputMode={["double", "integer"].includes(f.type) ? "decimal" : undefined} value={v} onChange={(e) => set(f.api, e.target.value)} />
    );
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onCancel()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{move.value}</DialogTitle>
          <DialogDescription>{move.name} · what Zoho asks on this move</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {spec.fields.map((f) => (
            <div key={f.api} className="grid gap-1.5">
              <label id={"sm-" + f.api + "-l"} htmlFor={"sm-" + f.api} className="text-footnote font-medium text-muted-foreground">
                {f.label}
                {f.required && !filled(values[f.api]) && <span className="text-danger"> · needed</span>}
              </label>
              {input(f)}
            </div>
          ))}
          {!!missing.length && <p className="text-footnote text-muted-foreground">Still needed: {missing.join(", ")}</p>}
          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !!missing.length}>
              {busy ? "Saving…" : "Move to " + move.value}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
