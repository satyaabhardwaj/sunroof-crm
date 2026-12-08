"use client";
import type { ReactNode } from "react";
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
import { WithFlow } from "./stage-flow";
import { createApiClient, apiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { DealFiles } from "./deal-files";
import { Chip } from "./closure-dialog";
import { rupees } from "./sales-data";
import type { Move } from "./stage-dialog";
import { StageToolButton, type StageTool } from "./stage-tool";

/*
 * The Lead Qualification Form (Zoho's stage Raw Quote, renamed; 8 Dec 2026, owner: "add a stage before design discussion"): Zoho's Lead Qualification
 * Form made short. Rooms priced at Zoho's own console rate per design style; one remote per room; transport; GST for
 * Indian clients only. Rates, rooms, floors and the questions' choices come from backend/raw_quote.json (made from
 * Zoho). The sums here are a preview; the server works them out again when saving.
 */

type Question = { api: string; label: string; type: "pick" | "date" | "url" | "text"; options?: string[] };
type Pricing = { remoteRate: number; remotesPerRoom: number; transportBase: number; transportBaseConsoles: number; transportPerExtraConsole: number; gstPct: number; discounts: number[] };
type Config = {
  styles: Record<string, number>; rooms: string[]; floors: string[]; questions: { group: string; fields: Question[] }[]; pricing: Pricing;
  /** Zoho's console packages, the usual grid for each (across × along) and its measurement units. */
  packages: number[]; grids: [number, number][]; units: string[];
  /** The largest frame: consoles wide (across) and long (along); length never above 3. */
  gridMax: { across: number; along: number };
  /** A file upload beside a link question: Layout_Link → the layout, any document. */
  fileFor?: Record<string, { kind: string; label: string }>;
};
type Size = { unit: string; length: number; width: number; height?: number | null; lengthIn?: number | null; widthIn?: number | null; heightIn?: number | null };
/** A room's sunroof as a grid of consoles: across (width) × along (length), 3 × 2 = 6. */
type Room = { room: string; floor: string; style: string; across: number; along: number; size?: Size | null };
type SavedRoom = Room & { consoles?: number };
type Saved = { rooms: SavedRoom[]; discountPct: number; notes: string };
type Form = { client: string; indian: boolean; config: Config; saved: Saved | null; answers: Record<string, string> };

const api = createApiClient();
const consolesOf = (r: Room) => r.across * r.along;
/** A room saved before grids (a console count only) as one row of that many. */
const withGrid = (r: SavedRoom): Room => (r.across ? r : { ...r, across: r.consoles ?? 1, along: 1 });

/** The quote's sums (the same rule as backend/sales_quote.py quote_totals / with_discount). */
function totals(rooms: Room[], c: Config, indian: boolean, discountPct: number) {
  const p = c.pricing;
  const consoles = rooms.reduce((n, r) => n + consolesOf(r), 0);
  const consoleCost = rooms.reduce((n, r) => n + consolesOf(r) * (c.styles[r.style] ?? 0), 0);
  const remotes = rooms.length * p.remotesPerRoom;
  const remoteCost = remotes * p.remoteRate;
  const transport = rooms.length ? p.transportBase + Math.max(0, consoles - p.transportBaseConsoles) * p.transportPerExtraConsole : 0;
  const beforeTax = consoleCost + remoteCost + transport;
  const afterDiscount = beforeTax * (1 - discountPct / 100);
  const gstPct = indian ? p.gstPct : 0;
  return { consoles, consoleCost, remotes, remoteCost, transport, beforeTax, afterDiscount, gstPct, total: afterDiscount * (1 + gstPct / 100) };
}

export function QuoteDialog({ move, tool, flow, onCancel, onSaved }: { move: Move; tool: StageTool | null; flow?: ReactNode; onCancel: () => void; onSaved: () => Promise<void> }) {
  const q = useQuery({ queryKey: ["quote", move.dealId], queryFn: async () => (await api.get<Form>(`/api/sales/quote/${move.dealId}`)).data, staleTime: 0 });
  return (
    <Dialog open onOpenChange={(o) => !o && onCancel()}>
      <DialogContent className={cn("max-h-[94dvh] overflow-y-auto sm:max-w-4xl", flow && "md:max-w-6xl")}>
        <DialogHeader>
          <DialogTitle>{move.value}</DialogTitle>
          <DialogDescription>{move.name} · rooms, consoles and the pricing talk</DialogDescription>
        </DialogHeader>
        <WithFlow flow={flow}>
          <StageToolButton tool={tool} />
          {q.isError ? <ErrorState message={apiError(q.error)} onRetry={() => q.refetch()} /> : !q.data ? <SkeletonList rows={5} label="Opening the quote" /> : <Body move={move} form={q.data} onCancel={onCancel} onSaved={onSaved} />}
        </WithFlow>
      </DialogContent>
    </Dialog>
  );
}

function Body({ move, form, onCancel, onSaved }: { move: Move; form: Form; onCancel: () => void; onSaved: () => Promise<void> }) {
  const c = form.config;
  const [firstAcross, firstAlong] = c.grids[0] ?? [1, 1]; // the design tool's first frame (4 × 2)
  const firstStyle = Object.keys(c.styles)[0];
  const [rooms, setRooms] = useState<Room[]>(form.saved?.rooms.map(withGrid) ?? [{ room: c.rooms[0], floor: c.floors.find((f) => /ground/i.test(f)) ?? "", style: firstStyle, across: firstAcross, along: firstAlong }]);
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
      await api.post("/api/sales/quote", { dealId: move.dealId, rooms: rooms.map(({ room, floor, style, across, along, size }) => ({ room, floor, style, across, along, size: size ?? null })), answers, discountPct: discount, notes, stay: !!move.stay });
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
              <GridPicker room={r} label={`room ${i + 1}`} grids={c.grids} most={c.gridMax} onChange={(across, along) => setRoom(i, { across, along })} />
              <div className="flex flex-wrap items-center gap-2">
                <RoomSize size={r.size ?? null} units={c.units} label={`room ${i + 1}`} onChange={(size) => setRoom(i, { size })} />
                <span className="tabular ml-auto text-footnote text-muted-foreground">
                  {consolesOf(r)} consoles · {rupees(consolesOf(r) * (c.styles[r.style] ?? 0))}
                </span>
                <button type="button" aria-label={`Remove room ${i + 1}`} disabled={rooms.length === 1} className="grid size-9 place-items-center rounded-full text-muted-foreground hover:text-danger disabled:opacity-30" onClick={() => setRooms(rooms.filter((_, k) => k !== i))}>
                  <Trash2 className="size-4" />
                </button>
              </div>
            </div>
          ))}
          <button type="button" className="h-10 rounded-full border border-dashed border-brand/50 text-callout font-medium text-brand-ink" onClick={() => setRooms([...rooms, { ...rooms[rooms.length - 1], across: firstAcross, along: firstAlong, size: null }])}>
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
                  {c.fileFor?.[f.api] && <DealFiles dealId={move.dealId} kind={c.fileFor[f.api].kind} label={c.fileFor[f.api].label} />}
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
          {busy ? "Saving…" : move.stay ? "Save changes" : form.saved ? "Update" : `Save · ${move.value}`}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** The frame grid in consoles, width × length: one tap for the design tool's sizes (4 × 2 = 8), or the two steppers within the limits; a small drawing of it. */
function GridPicker({ room, label, grids, most, onChange }: {
  room: Room; label: string; grids: [number, number][]; most: { across: number; along: number }; onChange: (across: number, along: number) => void;
}) {
  const stepper = (name: string, value: number, max: number, set: (v: number) => void) => (
    <span className="inline-flex items-center gap-1" aria-label={`${name} in ${label}`}>
      <button type="button" aria-label={`One fewer ${name}`} disabled={value <= 1} className="grid size-8 place-items-center rounded-full border border-border disabled:opacity-40" onClick={() => set(Math.max(1, value - 1))}>
        <Minus className="size-3.5" />
      </button>
      <span className="tabular w-6 text-center text-callout font-semibold">{value}</span>
      <button type="button" aria-label={`One more ${name}`} className="grid size-8 place-items-center rounded-full border border-border disabled:opacity-40" disabled={value >= max} onClick={() => set(Math.min(max, value + 1))}>
        <Plus className="size-3.5" />
      </button>
    </span>
  );
  return (
    <div className="grid gap-2 rounded-xl bg-surface-2/50 p-2.5">
      <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={`Grid of ${label}`}>
        <span className="mr-1 text-footnote font-medium text-muted-foreground">Frame grid</span>
        {grids.map(([a, b]) => {
          const on = room.across === a && room.along === b;
          return (
            <button key={`${a}x${b}`} type="button" role="radio" aria-checked={on} onClick={() => onChange(a, b)} className={cn("h-8 rounded-full border px-2.5 text-footnote tabular", on ? "border-brand bg-brand text-brand-foreground font-semibold" : "border-border hover:bg-surface-2")}>
              {a}X{b}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-footnote text-muted-foreground">Width</span>
        {stepper("width", room.across, most.across, (v) => onChange(v, room.along))}
        <span className="text-footnote text-muted-foreground">Length</span>
        {stepper("length", room.along, most.along, (v) => onChange(room.across, v))}
        <span className="text-caption text-muted-foreground">up to {most.across} × {most.along}</span>
        <span aria-hidden className="ml-auto grid gap-0.5" style={{ gridTemplateColumns: `repeat(${room.across}, 8px)` }}>
          {Array.from({ length: room.across * room.along }, (_, k) => (
            <span key={k} className="size-2 rounded-[2px] bg-brand/70" />
          ))}
        </span>
      </div>
    </div>
  );
}

/** The room's size in Zoho's own units (optional): length, width, height; inches beside feet for "Feet & Inches". */
function RoomSize({ size, units, label, onChange }: { size: Size | null; units: string[]; label: string; onChange: (s: Size | null) => void }) {
  if (!size)
    return (
      <button type="button" className="text-footnote font-medium text-brand-ink" onClick={() => onChange({ unit: units[0], length: 0, width: 0, height: null })}>
        + Room size
      </button>
    );
  const feet = /feet/i.test(size.unit);
  const num = (v: string) => (v === "" ? null : Math.max(0, Number(v) || 0));
  const box = (name: "length" | "width" | "height", inch: "lengthIn" | "widthIn" | "heightIn") => (
    <span className="inline-flex items-center gap-1">
      <Input aria-label={`${name} of ${label}`} inputMode="decimal" placeholder={name[0].toUpperCase() + name.slice(1)} className="h-9 w-20 rounded-lg" value={size[name] ?? ""} onChange={(e) => onChange({ ...size, [name]: num(e.target.value) ?? (name === "height" ? null : 0) })} />
      {feet && <Input aria-label={`${name} inches of ${label}`} inputMode="decimal" placeholder="in" className="h-9 w-14 rounded-lg" value={size[inch] ?? ""} onChange={(e) => onChange({ ...size, [inch]: num(e.target.value) })} />}
    </span>
  );
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <select aria-label={`Unit of ${label}`} value={size.unit} onChange={(e) => onChange({ ...size, unit: e.target.value })} className="h-9 rounded-lg border border-input bg-surface px-2 text-footnote">
        {units.map((u) => (
          <option key={u}>{u}</option>
        ))}
      </select>
      {box("length", "lengthIn")}
      <span className="text-muted-foreground">×</span>
      {box("width", "widthIn")}
      <span className="text-muted-foreground">×</span>
      {box("height", "heightIn")}
      <button type="button" aria-label={`Remove the size of ${label}`} className="grid size-7 place-items-center rounded-full text-muted-foreground hover:text-danger" onClick={() => onChange(null)}>
        <Trash2 className="size-3.5" />
      </button>
    </span>
  );
}
