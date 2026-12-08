"use client";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { createApiClient, apiError } from "@/lib/api-client";
import { Chip } from "./closure-dialog";
import { zohoChip } from "./tones";
import { DealFiles } from "./deal-files";
import { PlanDialog } from "./plan-dialog";
import { QuoteDialog } from "./quote-dialog";
import { StageToolButton, type StageTool } from "./stage-tool";
import { ClosureDialog } from "./closure-dialog";
import { allRows, stageOf, useSalesSheet } from "./sales-data";
import { StageFlow, WithFlow } from "./stage-flow";

/** One question Zoho's "Deal Stage Wise" blueprint asks on a move (backend/stage_form.py, saved from Zoho). */
type Question = { api: string; label: string; type: string; required: boolean; options?: string[]; colours?: Record<string, string> };
type Spec = { stage: string; fields: Question[]; zohoScreen: boolean; values: Record<string, unknown>; auto: Record<string, string>; kind: "questions" | "quote" | "plan" | "closure"; tool: StageTool | null; files: { kind: string; label: string } | null };
/** stay: the lead is already past this stage (a closed lead revisited): the form saves its answers, the stage stays. */
export type Move = { dealId: string; name: string; value: string; stay?: boolean };

const api = createApiClient();
const filled = (v: unknown) => !(v == null || String(v).trim() === "");
export const day = (plus: number) => {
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
 * crisp and accurate from the Zoho flows"), with the owner's own rules from the server: a note on every move, the
 * follow-up where it matters, tax set by itself for Indian numbers. The lead qualification form opens with the quote, Payment Awaited the
 * payment plan. `move` resolves true once saved, false when cancelled.
 */
export function useStageMove(onSaved: () => Promise<unknown> | void, { canClose = true }: { canClose?: boolean } = {}) {
  const [open, setOpen] = useState<{ move: Move; spec: Spec } | null>(null);
  const [own, setOwn] = useState<{ move: Move; kind: "quote" | "plan" | "closure"; tool: StageTool | null } | null>(null);
  const sheetData = useSalesSheet().data;
  const closed = sheetData?.config.finalStages[0];
  const [done, setDone] = useState<((ok: boolean) => void) | null>(null);

  async function save(m: Move, fields?: Record<string, unknown>) {
    const r = await api.post<{ queued?: boolean }>("/api/sales/sheet/lead", { dealId: m.dealId, column: "Zoho_Disposition", value: m.value, fields, stay: !!m.stay });
    await onSaved();
    toast.success(m.stay ? `${m.name}: ${m.value} answers saved; the lead stays ${closed}` : `${m.name}: ${m.value}`);
    return r.data;
  }

  async function move(m0: Move): Promise<boolean> {
    // A closed lead keeps its stage: any earlier stage opens to look at or correct what was entered (owner, 9 Dec 2026).
    const now = allRows(sheetData).find((r) => r.dealId === m0.dealId);
    const m = { ...m0, stay: m0.stay ?? (!!now && !!closed && stageOf(now) === closed && m0.value !== closed) };
    const q = new URLSearchParams({ to: m.value, dealId: m.dealId });
    const spec = (await api.get<Spec>("/api/sales/stage-form?" + q.toString())).data;
    const kind = spec.kind;
    if (kind === "closure" && !canClose) throw new Error("Only the Sales Head closes from here.");
    if (spec.kind === "questions" && !spec.fields.length && !m.stay) {
      await save(m);
      return true;
    }
    return new Promise((resolve) => {
      setDone(() => resolve);
      if (kind === "questions") setOpen({ move: m, spec });
      else setOwn({ move: m, kind, tool: spec.tool });
    });
  }

  const close = (ok: boolean) => {
    done?.(ok);
    setDone(null);
    setOpen(null);
    setOwn(null);
  };
  const saved = async (m: Move) => {
    await onSaved();
    toast.success(m.stay ? `${m.name}: ${m.value} saved` : `${m.name}: ${m.value}`);
    close(true);
  };
  /** From inside a form, another step on the flow: this form closes unsaved and that step's form opens. */
  const jump = (m: Move, to: string) => {
    close(false);
    void move({ ...m, value: to }).catch((e) => toast.error(apiError(e)));
  };
  const flow = (m: Move) => <StageFlow dealId={m.dealId} target={m.value} onJump={(to) => jump(m, to)} locked={canClose || !closed ? [] : [closed]} />;
  const dialog = (
    <>
      {open && <StageDialog key={open.move.dealId + open.move.value} {...open} flow={flow(open.move)} onCancel={() => close(false)} onSave={async (f) => { await save(open.move, f); close(true); }} />}
      {own?.kind === "quote" && <QuoteDialog move={own.move} tool={own.tool} flow={flow(own.move)} onCancel={() => close(false)} onSaved={() => saved(own.move)} />}
      {own?.kind === "plan" && <PlanDialog move={own.move} flow={flow(own.move)} onCancel={() => close(false)} onSaved={() => saved(own.move)} />}
      {own?.kind === "closure" && <ClosureDialog dealId={own.move.dealId} stages={flow(own.move)} onClose={() => close(false)} onSaved={async () => { await onSaved(); close(true); }} />}
    </>
  );
  return { move, dialog };
}

function StageDialog({ move, spec, flow, onCancel, onSave }: { move: Move; spec: Spec; flow: React.ReactNode; onCancel: () => void; onSave: (fields: Record<string, unknown>) => Promise<void> }) {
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
    if (f.type === "datetime" || f.type === "date") return <WhenInput id={"sm-" + f.api} label={f.label} withTime={f.type === "datetime"} value={values[f.api] ?? ""} onChange={(v) => set(f.api, v)} />;
    const v = values[f.api] ?? "";
    const id = "sm-" + f.api;
    if (f.type === "picklist" && (f.options?.length ?? 0) <= CHIPS_UP_TO)
      return (
        <div role="radiogroup" aria-labelledby={id + "-l"} className="flex flex-wrap gap-2">
          {f.options!.map((o) => (
            <Chip key={o} on={v === o} onClick={() => set(f.api, v === o ? "" : o)} role="radio" style={v === o ? undefined : zohoChip(f.colours?.[o])}>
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
    return (
      <Input id={id} className="h-11 rounded-xl" inputMode={["double", "integer"].includes(f.type) ? "decimal" : undefined} value={v} onChange={(e) => set(f.api, e.target.value)} />
    );
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onCancel()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg md:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{move.value}</DialogTitle>
          <DialogDescription>{move.name} · {move.stay ? "revisited: change what was entered, the stage stays" : "what Zoho asks on this move"}</DialogDescription>
        </DialogHeader>
        <WithFlow flow={flow}>
        <StageToolButton tool={spec.tool} />
        {Object.entries(spec.auto).map(([k, v]) => (
          <p key={k} className="rounded-xl bg-brand/5 px-3 py-2 text-footnote text-brand-ink">
            {k.replace(/_/g, " ")}: <b>{v}</b>, set by itself (Indian number)
          </p>
        ))}
        <form
          className="grid min-w-0 gap-4"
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
          {spec.files && <DealFiles dealId={move.dealId} kind={spec.files.kind} label={spec.files.label} />}
          {!!missing.length && <p className="text-footnote text-muted-foreground">Still needed: {missing.join(", ")}</p>}
          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !!missing.length}>
              {busy ? "Saving…" : move.stay ? "Save changes" : "Move to " + move.value}
            </Button>
          </DialogFooter>
        </form>
        </WithFlow>
      </DialogContent>
    </Dialog>
  );
}

/** A follow-up day (and time): one tap for the usual ones, any other day one field away. Value "YYYY-MM-DD[THH:MM]". */
export function WhenInput({ id, label, withTime, value, onChange }: { id: string; label: string; withTime: boolean; value: string; onChange: (v: string) => void }) {
  const [d, t] = value ? value.split("T") : ["", ""];
  const put = (date: string, time = t || DEFAULT_TIME) => onChange(date ? (withTime ? `${date}T${time}` : date) : "");
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        {SOON.map(([text, plus]) => (
          <Chip key={text} on={d === day(plus)} onClick={() => put(d === day(plus) ? "" : day(plus))} role="radio">
            {text}
          </Chip>
        ))}
      </div>
      <div className="flex gap-2">
        <Input id={id} type="date" min={day(0)} className="h-11 rounded-xl" value={d} onChange={(e) => put(e.target.value)} />
        {withTime && <Input aria-label={label + " time"} type="time" className="h-11 w-32 rounded-xl" value={t || ""} onChange={(e) => d && put(d, e.target.value)} />}
      </div>
    </div>
  );
}
