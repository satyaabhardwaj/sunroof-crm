"use client";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Minus, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SkeletonList } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";
import { Textarea } from "@/components/ui/textarea";
import { createApiClient, apiError } from "@/lib/api-client";
import { Chip } from "./closure-dialog";
import { rupees } from "./sales-data";
import type { Move } from "./stage-dialog";
import { StageToolButton, type StageTool } from "./stage-tool";

/*
 * The Raw Quote (8 Dec 2026, owner: "add a stage, the quote maker, before design discussion"): Zoho's Lead Qualification
 * Form made short. Rooms priced at Zoho's own console rate per design style; one remote per room; transport; GST for
 * Indian clients only. Rates, rooms, floors and the questions' choices come from backend/raw_quote.json (made from
 * Zoho). The sums here are a preview; the server works them out again when saving.
 */

type Question = { api: string; label: string; type: "pick" | "date" | "url" | "text"; options?: string[] };
type Pricing = { remoteRate: number; remotesPerRoom: number; transportBase: number; transportBaseConsoles: number; transportPerExtraConsole: number; gstPct: number; discounts: number[] };
type Config = { styles: Record<string, number>; rooms: string[]; floors: string[]; questions: { group: string; fields: Question[] }[]; pricing: Pricing };
type Room = { room: string; floor: string; style: string; consoles: number };
type Saved = { rooms: Room[]; discountPct: number; notes: string };
type Form = { client: string; indian: boolean; config: Config; saved: Saved | null; answers: Record<string, string> };

const api = createApiClient();
const PACKAGES = [4, 6, 8, 10];

/** The quote's sums (the same rule as backend/sales_quote.py quote_totals / with_discount). */
function totals(rooms: Room[], c: Config, indian: boolean, discountPct: number) {
  const p = c.pricing;
  const consoles = rooms.reduce((n, r) => n + r.consoles, 0);
  const consoleCost = rooms.reduce((n, r) => n + r.consoles * (c.styles[r.style] ?? 0), 0);
  const remotes = rooms.length * p.remotesPerRoom;
  const remoteCost = remotes * p.remoteRate;
  const transport = rooms.length ? p.transportBase + Math.max(0, consoles - p.transportBaseConsoles) * p.transportPerExtraConsole : 0;
  const beforeTax = consoleCost + remoteCost + transport;
  const afterDiscount = beforeTax * (1 - discountPct / 100);
  const gstPct = indian ? p.gstPct : 0;
  return { consoles, consoleCost, remotes, remoteCost, transport, beforeTax, afterDiscount, gstPct, total: afterDiscount * (1 + gstPct / 100) };
}

export function QuoteDialog({ move, tool, onCancel, onSaved }: { move: Move; tool: StageTool | null; onCancel: () => void; onSaved: () => Promise<void> }) {
  const q = useQuery({ queryKey: ["quote", move.dealId], queryFn: async () => (await api.get<Form>(`/api/sales/quote/${move.dealId}`)).data, staleTime: 0 });
  return (
    <Dialog open onOpenChange={(o) => !o && onCancel()}>
      <DialogContent className="max-h-[94dvh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Raw Quote</DialogTitle>
          <DialogDescription>{move.name} · rooms, consoles and the pricing talk</DialogDescription>
        </DialogHeader>
        <StageToolButton tool={tool} />
        {q.isError ? <ErrorState message={apiError(q.error)} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList rows={5} label="Opening the quote" /> : <Body move={move} form={q.data} onCancel={onCancel} onSaved={onSaved} />}
      </DialogContent>
    </Dialog>
  );
}

function Body({ move, form, onCancel, onSaved }: { move: Move; form: Form; onCancel: () => void; onSaved: () => Promise<void> }) {
  const c = form.config;
  const firstStyle = Object.keys(c.styles)[0];
  const [rooms, setRooms] = useState<Room[]>(form.saved?.rooms ?? [{ room: c.rooms[0], floor: c.floors.find((f) => /ground/i.test(f)) ?? "", style: firstStyle, consoles: PACKAGES[0] }]);
  const [answers, setAnswers] = useState<Record<string, string>>(form.answers ?? {});
  const [discount, setDiscount] = useState(form.saved?.discountPct ?? 0);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const t = useMemo(() => totals(rooms, c, form.indian, discount), [rooms, c, form.indian, discount]);
  const setRoom = (i: number, patch: Partial<Room>) => setRooms(rooms.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const missing = [...(rooms.length ? [] : ["a room"]), ...(notes.trim() ? [] : ["a note"])];

  async function save() {
    if (missing.length || busy) return;
    setBusy(true);
    try {
      await api.post("/api/sales/quote", { dealId: move.dealId, rooms, answers, discountPct: discount, notes });
      await onSaved();
    } catch (e) {
      toast.error(apiError(e));
      setBusy(false);
    }
  }

  const select = (label: string, value: string, options: string[], onChange: (v: string) => void, extra?: (o: string) => string) => (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="h-10 w-full rounded-xl border border-input bg-surface px-2.5 text-callout">
      {options.map((o) => (
        <option key={o} value={o}>
          {extra ? extra(o) : o}
        </option>
      ))}
    </select>
  );

  return (
    <form
      className="grid min-w-0 gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
        <section aria-label="Rooms" className="grid content-start gap-2">
          {rooms.map((r, i) => (
            <div key={i} className="grid gap-2 rounded-2xl border border-border bg-surface p-3 shadow-1">
              <div className="grid gap-2 sm:grid-cols-[1fr_1fr_1.5fr]">
                {select(`Room ${i + 1}`, r.room, c.rooms, (v) => setRoom(i, { room: v }))}
                {select(`Floor of room ${i + 1}`, r.floor, ["", ...c.floors], (v) => setRoom(i, { floor: v }), (o) => o || "Floor…")}
                {select(`Design style of room ${i + 1}`, r.style, Object.keys(c.styles), (v) => setRoom(i, { style: v }), (o) => `${o} · ${rupees(c.styles[o])}`)}
              </div>
              <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1" aria-label={`Consoles in room ${i + 1}`}>
                <button type="button" aria-label="One console fewer" className="grid size-9 place-items-center rounded-full border border-border" onClick={() => setRoom(i, { consoles: Math.max(1, r.consoles - 1) })}>
                  <Minus className="size-4" />
                </button>
                <span className="tabular w-14 text-center text-callout font-semibold">{r.consoles} <span className="text-footnote font-normal text-muted-foreground">cons.</span></span>
                <button type="button" aria-label="One console more" className="grid size-9 place-items-center rounded-full border border-border" onClick={() => setRoom(i, { consoles: r.consoles + 1 })}>
                  <Plus className="size-4" />
                </button>
              </span>
              {PACKAGES.map((n) => (
                <button key={n} type="button" onClick={() => setRoom(i, { consoles: n })} className={"h-8 rounded-full border px-2.5 text-footnote " + (r.consoles === n ? "border-brand bg-brand/10 font-semibold text-brand-ink" : "border-border")}>
                  {n}
                </button>
              ))}
              <span className="tabular ml-auto text-footnote text-muted-foreground">{rupees(r.consoles * (c.styles[r.style] ?? 0))}</span>
              <button type="button" aria-label={`Remove room ${i + 1}`} disabled={rooms.length === 1} className="grid size-9 place-items-center rounded-full text-muted-foreground hover:text-danger disabled:opacity-30" onClick={() => setRooms(rooms.filter((_, k) => k !== i))}>
                <Trash2 className="size-4" />
              </button>
              </div>
            </div>
          ))}
          <button type="button" className="h-10 rounded-full border border-dashed border-brand/50 text-callout font-medium text-brand-ink" onClick={() => setRooms([...rooms, { ...rooms[rooms.length - 1], consoles: PACKAGES[0] }])}>
            + Add a room
          </button>
        </section>

        <aside aria-label="Quote total" className="grid content-start gap-1.5 rounded-2xl bg-brand p-4 text-brand-foreground shadow-1 lg:sticky lg:top-0">
          {[
            [`${t.consoles} consoles`, t.consoleCost],
            [`${t.remotes} remote${t.remotes === 1 ? "" : "s"}`, t.remoteCost],
            ["Transport", t.transport],
            ["Before tax", t.beforeTax],
          ].map(([k, v]) => (
            <div key={k as string} className="flex justify-between text-footnote text-brand-foreground/85">
              <span>{k}</span>
              <span className="tabular">{rupees(v as number)}</span>
            </div>
          ))}
          <div className="mt-1 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Exceptional discount">
            {[0, ...c.pricing.discounts].map((d) => (
              <button key={d} type="button" role="radio" aria-checked={discount === d} onClick={() => setDiscount(d)} className={"h-8 rounded-full px-3 text-footnote " + (discount === d ? "bg-brand-foreground font-semibold text-brand" : "bg-brand-foreground/15")}>
                {d ? `−${d}%` : "No discount"}
              </button>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-footnote text-brand-foreground/85">
            <span>{t.gstPct ? `GST ${t.gstPct}%` : "No tax (number outside India)"}</span>
            <span className="tabular">{rupees(t.total - t.afterDiscount)}</span>
          </div>
          <div className="mt-2 border-t border-brand-foreground/25 pt-2">
            <span className="text-footnote text-brand-foreground/80">Tentative total</span>
            <p className="tabular text-title-lg font-semibold">{rupees(Math.round(t.total))}</p>
          </div>
        </aside>
      </div>

      {c.questions.map((g) => (
        <section key={g.group} aria-label={g.group} className="grid gap-3 rounded-2xl border border-border bg-surface p-4 shadow-1">
          <h3 className="text-headline">{g.group}</h3>
          <div className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
            {g.fields
              .filter((f) => f.api !== "Qualification_False_Ceiling" || answers.Project_Nature === "Renovation")
              .map((f) => (
                <div key={f.api} className="grid gap-1.5">
                  <span id={"q-" + f.api} className="text-footnote font-medium text-muted-foreground">{f.label}</span>
                  {f.type === "pick" && (f.options?.length ?? 0) <= 8 ? (
                    <div role="radiogroup" aria-labelledby={"q-" + f.api} className="flex flex-wrap gap-1.5">
                      {f.options!.map((o) => (
                        <Chip key={o} on={answers[f.api] === o} onClick={() => setAnswers({ ...answers, [f.api]: answers[f.api] === o ? "" : o })} role="radio">
                          {o}
                        </Chip>
                      ))}
                    </div>
                  ) : f.type === "pick" ? (
                    <select aria-labelledby={"q-" + f.api} value={answers[f.api] ?? ""} onChange={(e) => setAnswers({ ...answers, [f.api]: e.target.value })} className="h-10 rounded-xl border border-input bg-surface px-2.5 text-callout">
                      <option value="">Choose…</option>
                      {f.options!.map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                    </select>
                  ) : (
                    <Input aria-labelledby={"q-" + f.api} type={f.type === "date" ? "date" : f.type === "url" ? "url" : "text"} placeholder={f.type === "url" ? "https://" : undefined} className="h-10 rounded-xl" value={answers[f.api] ?? ""} onChange={(e) => setAnswers({ ...answers, [f.api]: e.target.value })} />
                  )}
                </div>
              ))}
          </div>
        </section>
      ))}

      <div className="grid gap-1.5">
        <label htmlFor="quote-notes" className="text-footnote font-medium text-muted-foreground">
          Notes{!notes.trim() && <span className="text-danger"> · needed</span>}
        </label>
        <Textarea id="quote-notes" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What the client said, what is next" />
      </div>
      {!!missing.length && <p className="text-footnote text-muted-foreground">Still needed: {missing.join(", ")}</p>}
      <DialogFooter className="gap-2">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy || !!missing.length} className="bg-brand hover:bg-brand/90">
          {busy ? "Saving…" : form.saved ? "Update the quote" : "Save the quote · Raw Quote"}
        </Button>
      </DialogFooter>
    </form>
  );
}
