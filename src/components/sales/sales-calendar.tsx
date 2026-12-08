"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlarmClock, Bell, ChevronLeft, ChevronRight, Plus, X } from "lucide-react";
import { TopSlot } from "./top-slot";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { createApiClient, apiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { Chip } from "./closure-dialog";
import type { Row } from "./sales-data";

/*
 * A sales manager's calendar and reminders (8 Dec 2026, owner: "a calendar view to see my meetings and upcoming things,
 * double-tap to add an event; a notification bar: a follow-up in two minutes shows on the laptop, not on the mail").
 * Data: /api/sales/calendar (backend/sales_calendar.py): their own events, their leads' follow-ups (Zoho) and wellness
 * specialist calls (Zoho). Days are the person's own (never UTC).
 */

type Item = { kind: "event" | "follow" | "call"; id: string; title: string; at: Date | null; day: string; dealId: string | null; note?: string | null; time?: string | null };
type Answer = {
  events: { id: string; title: string; at: string; minutes: number; dealId: string | null; note: string | null }[];
  followUps: { dealId: string; client: string; stage: string; at: string }[];
  calls: { dealId: string; client: string; day: string; time: string | null }[];
};

const api = createApiClient();
const iso = (d: Date) => d.toLocaleDateString("en-CA");
const KIND = {
  follow: { label: "Follow-up", cls: "bg-rose-100 text-rose-900 dark:bg-rose-400/15 dark:text-rose-200", dot: "bg-rose-500" },
  call: { label: "Wellness specialist call", cls: "bg-teal-100 text-teal-900 dark:bg-teal-400/15 dark:text-teal-200", dot: "bg-teal-500" },
  event: { label: "Event", cls: "bg-amber-100 text-amber-900 dark:bg-amber-400/15 dark:text-amber-200", dot: "bg-amber-500" },
} as const;
/** "11:00 AM" (Zoho's call time) as a Date on that day; null when there is no time. */
function callAt(day: string, time: string | null) {
  const m = /(\d+):(\d+)\s*(AM|PM)/i.exec(time ?? "");
  if (!m) return null;
  const h = (+m[1] % 12) + (m[3].toUpperCase() === "PM" ? 12 : 0);
  return new Date(`${day}T${String(h).padStart(2, "0")}:${m[2]}:00`);
}

/** Everything on a sales manager's calendar between two days, as one list. */
export function useCalendarItems(sm: string | null, start: string, end: string, refetchInterval?: number) {
  const q = useQuery({
    queryKey: ["sales-calendar", sm, start, end],
    enabled: !!sm,
    refetchInterval,
    queryFn: async () => (await api.get<Answer>(`/api/sales/calendar?${new URLSearchParams({ sm: sm ?? "", start, end })}`)).data,
  });
  const items = useMemo<Item[]>(() => {
    const d = q.data;
    if (!d) return [];
    return [
      ...d.events.map((e): Item => ({ kind: "event", id: e.id, title: e.title, at: new Date(e.at), day: iso(new Date(e.at)), dealId: e.dealId, note: e.note })),
      ...d.followUps.map((f): Item => ({ kind: "follow", id: "f" + f.dealId, title: `${f.client} · ${f.stage}`, at: new Date(f.at), day: iso(new Date(f.at)), dealId: f.dealId })),
      ...d.calls.map((c): Item => ({ kind: "call", id: "c" + c.dealId, title: `${c.client} · WS call`, at: callAt(c.day, c.time), day: c.day, dealId: c.dealId, time: c.time })),
    ].sort((a, b) => (a.at?.getTime() ?? 0) - (b.at?.getTime() ?? 0));
  }, [q.data]);
  return { ...q, items };
}

/** A month's grid as days (YYYY-MM-DD): Monday of the first week to Sunday of the last. */
function monthDays(month: string) {
  const first = new Date(month + "-01T12:00:00");
  const start = new Date(first);
  start.setDate(1 - ((first.getDay() + 6) % 7));
  const out: string[] = [];
  for (let d = new Date(start); out.length < 42; d.setDate(d.getDate() + 1)) out.push(iso(d));
  return out.slice(0, new Date(out[35] + "T12:00:00").getMonth() === first.getMonth() ? 42 : 35);
}
const shiftMonth = (month: string, n: number) => {
  const d = new Date(month + "-15T12:00:00");
  d.setMonth(d.getMonth() + n);
  return iso(d).slice(0, 7);
};
const monthTitle = (month: string) => new Date(month + "-15T12:00:00").toLocaleDateString("en-IN", { month: "long", year: "numeric" });

const timeOf = (i: Item) => (i.at ? i.at.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : (i.time ?? ""));

export function SalesCalendar({ sm, leads, onOpenLead }: { sm: string; leads: Row[]; onOpenLead: (r: Row) => void }) {
  const [month, setMonth] = useState(() => iso(new Date()).slice(0, 7));
  const [adding, setAdding] = useState<string | null>(null);
  const [picked, setPicked] = useState<Item | null>(null);
  const qc = useQueryClient();
  const days = useMemo(() => monthDays(month), [month]);
  const cal = useCalendarItems(sm, days[0], days[days.length - 1]);
  const byDay = useMemo(() => {
    const m: Record<string, Item[]> = {};
    for (const i of cal.items) (m[i.day] ??= []).push(i);
    return m;
  }, [cal.items]);
  const today = iso(new Date());
  const step = (n: number) => setMonth(shiftMonth(month, n));
  const leadOf = (id: string | null) => leads.find((r) => r.dealId === id);
  const openItem = (i: Item) => {
    const r = i.kind !== "event" ? leadOf(i.dealId) : undefined;
    if (r) onOpenLead(r);
    else setPicked(i);
  };

  return (
    <section aria-label="Calendar" className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center rounded-full border border-border bg-surface shadow-1">
          <button type="button" aria-label="Previous month" className="grid size-9 place-items-center rounded-full hover:bg-surface-2" onClick={() => step(-1)}>
            <ChevronLeft className="size-4" />
          </button>
          <h3 className="min-w-36 text-center text-callout font-semibold">{monthTitle(month)}</h3>
          <button type="button" aria-label="Next month" className="grid size-9 place-items-center rounded-full hover:bg-surface-2" onClick={() => step(1)}>
            <ChevronRight className="size-4" />
          </button>
        </div>
        <button type="button" className="h-9 rounded-full border border-border bg-surface px-3 text-footnote font-medium shadow-1" onClick={() => setMonth(today.slice(0, 7))}>
          Today
        </button>
        <span className="ml-auto flex flex-wrap gap-3 text-footnote text-muted-foreground">
          {Object.values(KIND).map((k) => (
            <span key={k.label} className="inline-flex items-center gap-1.5">
              <span aria-hidden className={cn("size-2 rounded-full", k.dot)} />
              {k.label}
            </span>
          ))}
          <span>· double-click a day to add</span>
        </span>
      </div>
      {cal.isError && <p className="text-footnote text-danger">{apiError(cal.error)}</p>}
      <div className="overflow-x-auto rounded-2xl border border-border bg-surface shadow-1">
        <div className="grid min-w-[720px] grid-cols-7">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
            <div key={d} className="border-b border-border px-2 py-1.5 text-footnote font-medium text-muted-foreground">
              {d}
            </div>
          ))}
          {days.map((d) => {
            const list = byDay[d] ?? [];
            const inMonth = d.startsWith(month);
            return (
              <div key={d} onDoubleClick={() => setAdding(d)} className={cn("group min-h-28 min-w-0 overflow-hidden border-b border-r border-border/60 p-1.5 [&:nth-child(7n)]:border-r-0", !inMonth && "bg-surface-2/40 text-muted-foreground")}>
                <div className="flex items-center justify-between">
                  <span className={cn("tabular grid size-6 place-items-center rounded-full text-footnote", d === today && "bg-brand font-semibold text-brand-foreground")}>{+d.slice(8)}</span>
                  <button type="button" aria-label={`Add an event on ${d}`} onDoubleClick={(e) => e.stopPropagation()} className="grid size-6 place-items-center rounded-full text-muted-foreground opacity-0 hover:bg-surface-2 focus-visible:opacity-100 group-hover:opacity-100" onClick={() => setAdding(d)}>
                    <Plus className="size-3.5" />
                  </button>
                </div>
                <ul className="mt-1 grid gap-0.5">
                  {list.slice(0, 3).map((i) => (
                    <li key={i.id}>
                      <button type="button" onClick={() => openItem(i)} onDoubleClick={(e) => e.stopPropagation()} className={cn("block w-full truncate rounded-md px-1.5 py-0.5 text-left text-[11px] font-medium", KIND[i.kind].cls)} title={`${KIND[i.kind].label}: ${i.title}`}>
                        {timeOf(i) && <span className="tabular">{timeOf(i)} </span>}
                        {i.title}
                      </button>
                    </li>
                  ))}
                  {list.length > 3 && <li className="px-1.5 text-[11px] text-muted-foreground">+{list.length - 3} more</li>}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
      {adding && <AddEvent sm={sm} day={adding} leads={leads} onClose={() => setAdding(null)} onSaved={() => qc.invalidateQueries({ queryKey: ["sales-calendar"] })} />}
      {picked && (
        <EventCard
          item={picked}
          lead={leadOf(picked.dealId)}
          onClose={() => setPicked(null)}
          onOpenLead={(r) => {
            setPicked(null);
            onOpenLead(r);
          }}
          onDeleted={() => {
            setPicked(null);
            void qc.invalidateQueries({ queryKey: ["sales-calendar"] });
          }}
        />
      )}
    </section>
  );
}

/**
 * The calendar as a card beside the incentive (owner, 8 Dec 2026: "calendar view instead of the slab table"): the month
 * with a dot per follow-up, call and event, the chosen day's list below; double-click a day (or + Add) for a new event.
 */
export function CalendarCard({ sm, leads, onOpenLead }: { sm: string; leads: Row[]; onOpenLead: (r: Row) => void }) {
  const today = iso(new Date());
  const [month, setMonth] = useState(today.slice(0, 7));
  const [day, setDay] = useState(today);
  const [adding, setAdding] = useState<string | null>(null);
  const [picked, setPicked] = useState<Item | null>(null);
  const qc = useQueryClient();
  const days = useMemo(() => monthDays(month), [month]);
  const cal = useCalendarItems(sm, days[0], days[days.length - 1]);
  const byDay = useMemo(() => {
    const m: Record<string, Item[]> = {};
    for (const i of cal.items) (m[i.day] ??= []).push(i);
    return m;
  }, [cal.items]);
  const list = byDay[day] ?? [];
  const leadOf = (id: string | null) => leads.find((r) => r.dealId === id);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["sales-calendar"] });

  return (
    <section aria-label="Calendar" className="grid content-start gap-3 rounded-3xl border border-border bg-surface p-5 shadow-1">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-headline">Calendar</h3>
        <div className="inline-flex items-center gap-1">
          <button type="button" aria-label="Previous month" className="grid size-8 place-items-center rounded-full hover:bg-surface-2" onClick={() => setMonth(shiftMonth(month, -1))}>
            <ChevronLeft className="size-4" />
          </button>
          <span className="min-w-32 text-center text-footnote font-medium">{monthTitle(month)}</span>
          <button type="button" aria-label="Next month" className="grid size-8 place-items-center rounded-full hover:bg-surface-2" onClick={() => setMonth(shiftMonth(month, 1))}>
            <ChevronRight className="size-4" />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center" role="grid" aria-label={monthTitle(month)}>
        {["M", "T", "W", "T", "F", "S", "S"].map((d, k) => (
          <span key={k} className="text-[11px] font-medium text-muted-foreground">
            {d}
          </span>
        ))}
        {days.map((d) => {
          const items = byDay[d] ?? [];
          const kinds = [...new Set(items.map((i) => i.kind))];
          return (
            <button
              key={d}
              type="button"
              role="gridcell"
              aria-selected={d === day}
              aria-label={`${d}, ${items.length} on the calendar`}
              onClick={() => setDay(d)}
              onDoubleClick={() => setAdding(d)}
              className={cn(
                "grid h-11 place-items-center rounded-xl text-footnote transition-colors",
                !d.startsWith(month) && "text-muted-foreground/60",
                d === day ? "bg-brand text-brand-foreground" : "hover:bg-surface-2",
                d === today && d !== day && "font-semibold text-brand-ink ring-1 ring-brand/40",
              )}
            >
              <span className="tabular">{+d.slice(8)}</span>
              <span aria-hidden className="flex h-1.5 gap-0.5">
                {kinds.map((k) => (
                  <span key={k} className={cn("size-1.5 rounded-full", KIND[k].dot)} />
                ))}
              </span>
            </button>
          );
        })}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-border pt-3">
        <span className="text-callout font-semibold">{new Date(day + "T12:00:00").toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short" })}</span>
        <button type="button" className="inline-flex h-8 items-center gap-1 rounded-full border border-border px-3 text-footnote font-medium hover:bg-surface-2" onClick={() => setAdding(day)}>
          <Plus className="size-3.5" /> Add
        </button>
      </div>
      {cal.isError && <p className="text-footnote text-danger">{apiError(cal.error)}</p>}
      <ul className="grid max-h-56 gap-1.5 overflow-y-auto">
        {list.map((i) => (
          <li key={i.id}>
            <button
              type="button"
              onClick={() => {
                const r = i.kind !== "event" ? leadOf(i.dealId) : undefined;
                if (r) onOpenLead(r);
                else setPicked(i);
              }}
              className={cn("flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-footnote", KIND[i.kind].cls)}
            >
              <span className="tabular w-16 shrink-0 font-semibold">{timeOf(i) || "All day"}</span>
              <span className="truncate">{i.title}</span>
            </button>
          </li>
        ))}
        {!list.length && <li className="py-3 text-center text-footnote text-muted-foreground">Nothing on this day. Double-click a day to add.</li>}
      </ul>
      <div className="flex flex-wrap gap-3 text-[11px] text-muted-foreground">
        {Object.values(KIND).map((k) => (
          <span key={k.label} className="inline-flex items-center gap-1.5">
            <span aria-hidden className={cn("size-2 rounded-full", k.dot)} />
            {k.label}
          </span>
        ))}
      </div>
      {adding && <AddEvent sm={sm} day={adding} leads={leads} onClose={() => setAdding(null)} onSaved={refresh} />}
      {picked && (
        <EventCard
          item={picked}
          lead={leadOf(picked.dealId)}
          onClose={() => setPicked(null)}
          onOpenLead={(r) => {
            setPicked(null);
            onOpenLead(r);
          }}
          onDeleted={() => {
            setPicked(null);
            refresh();
          }}
        />
      )}
    </section>
  );
}

const DURATIONS = [15, 30, 60, 120];

function AddEvent({ sm, day, leads, onClose, onSaved }: { sm: string; day: string; leads: Row[]; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(day);
  const [time, setTime] = useState("11:00");
  const [minutes, setMinutes] = useState(30);
  const [dealId, setDealId] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      await api.post("/api/sales/calendar/events", { sm, title, at: `${date}T${time}:00`, minutes, dealId: dealId || null, note: note || null });
      toast.success("Added to the calendar");
      onSaved();
      onClose();
    } catch (e) {
      toast.error(apiError(e));
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New event</DialogTitle>
          <DialogDescription>On {sm}&rsquo;s calendar</DialogDescription>
        </DialogHeader>
        <form
          className="grid min-w-0 gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label className="grid gap-1.5 text-footnote font-medium text-muted-foreground">
            What
            <Input autoFocus className="h-11 rounded-xl" placeholder="Site visit, client meeting, call…" value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <div className="grid grid-cols-2 gap-2 [&>label]:min-w-0">
            <label className="grid gap-1.5 text-footnote font-medium text-muted-foreground">
              Day
              <Input type="date" className="h-11 rounded-xl" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <label className="grid gap-1.5 text-footnote font-medium text-muted-foreground">
              Time
              <Input type="time" className="h-11 rounded-xl" value={time} onChange={(e) => setTime(e.target.value)} />
            </label>
          </div>
          <div role="radiogroup" aria-label="How long" className="flex flex-wrap gap-2">
            {DURATIONS.map((m) => (
              <Chip key={m} on={minutes === m} onClick={() => setMinutes(m)} role="radio">
                {m < 60 ? `${m} min` : `${m / 60} h`}
              </Chip>
            ))}
          </div>
          <label className="grid gap-1.5 text-footnote font-medium text-muted-foreground">
            Lead (optional)
            <select value={dealId} onChange={(e) => setDealId(e.target.value)} className="h-11 rounded-xl border border-input bg-surface px-3 text-callout">
              <option value="">None</option>
              {leads.map((r) => (
                <option key={r.dealId} value={r.dealId}>
                  {r.Client_Name ?? r.dealId}
                  {r.Area ? ` · ${r.Area}` : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1.5 text-footnote font-medium text-muted-foreground">
            Note
            <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !title.trim()} className="bg-brand hover:bg-brand/90">
              {busy ? "Saving…" : "Add"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EventCard({ item, lead, onClose, onOpenLead, onDeleted }: { item: Item; lead?: Row; onClose: () => void; onOpenLead: (r: Row) => void; onDeleted: () => void }) {
  const [busy, setBusy] = useState(false);
  async function remove() {
    setBusy(true);
    try {
      await api.delete(`/api/sales/calendar/events/${item.id}`);
      toast.success("Moved to the bin. The Sales Head can restore it.");
      onDeleted();
    } catch (e) {
      toast.error(apiError(e));
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{item.title}</DialogTitle>
          <DialogDescription>
            {KIND[item.kind].label} · {new Date(item.day + "T12:00:00").toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })} {timeOf(item)}
          </DialogDescription>
        </DialogHeader>
        {item.note && <p className="text-callout">{item.note}</p>}
        <DialogFooter className="gap-2">
          {lead && (
            <Button type="button" variant="ghost" onClick={() => onOpenLead(lead)}>
              Open {lead.Client_Name}
            </Button>
          )}
          {item.kind === "event" && (
            <Button type="button" variant="ghost" className="text-danger" disabled={busy} onClick={() => void remove()}>
              Remove
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const NOTIFY_BEFORE_MS = 2 * 60 * 1000; // owner: "a follow-up in two minutes shows on the laptop"
const LATE_DAYS = 7; // a follow-up missed in the last week still shows as late; older ones are for the leads table, not a reminder
const LOOK_EVERY_MS = 30 * 1000;

/**
 * The reminders bar: today's follow-ups, calls and events (and any follow-up already late), in a small panel at the
 * bottom right like Zoho's; two minutes before each, a notification on the laptop (with the browser's permission) and
 * a line on the screen. Each is announced once per browser tab.
 */
export function Reminders({ sm, leads, final, onOpenLead }: { sm: string | null; leads: Row[]; final: string[]; onOpenLead: (r: Row) => void }) {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const told = useRef(new Set<string>());
  const today = iso(new Date(now));
  const tomorrow = iso(new Date(now + 86400000));
  const cal = useCalendarItems(sm, today, tomorrow, 5 * 60 * 1000);
  const late = useMemo(
    () =>
      leads.filter((r) => {
        const at = r.Follow_Up ? new Date(r.Follow_Up).getTime() : NaN;
        return at < now && iso(new Date(at)) < today && now - at < LATE_DAYS * 86400000 && !final.includes(r.Stage ?? "");
      }),
    [leads, now, today, final],
  );
  const upcoming = cal.items.filter((i) => i.day === today);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");

  useEffect(() => {
    setPermission(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
    const t = setInterval(() => setNow(Date.now()), LOOK_EVERY_MS);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    for (const i of cal.items) {
      if (!i.at || told.current.has(i.id)) continue;
      const left = i.at.getTime() - now;
      if (left <= NOTIFY_BEFORE_MS && left > -LOOK_EVERY_MS) {
        told.current.add(i.id);
        const text = `${KIND[i.kind].label} at ${timeOf(i)}: ${i.title}`;
        toast(text, { duration: 15000 });
        if (permission === "granted") new Notification("Sunrooof", { body: text, tag: i.id });
      }
    }
  }, [cal.items, now, permission]);

  if (!sm) return null;
  const count = upcoming.length + late.length;
  // In the top bar (owner, 9 Dec 2026), the list dropping down from it; on a page without the bar, in the corner as before.
  return (
    <TopSlot name="tools" fallback={null}>
    <div className="relative">
      {open && (
        <section aria-label="Reminders" className="absolute right-0 top-full z-50 mt-2 max-h-[60vh] w-[min(340px,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-border bg-surface text-foreground shadow-lg">
          <header className="flex items-center gap-2 rounded-t-2xl bg-brand px-3 py-2 text-brand-foreground">
            <Bell aria-hidden className="size-4" />
            <h3 className="text-callout font-semibold">Reminders · {sm}</h3>
            <button type="button" aria-label="Close reminders" className="ml-auto grid size-7 place-items-center rounded-full hover:bg-brand-foreground/15" onClick={() => setOpen(false)}>
              <X className="size-4" />
            </button>
          </header>
          {permission === "default" && (
            <button type="button" className="w-full border-b border-border bg-brand/5 px-3 py-2 text-left text-footnote text-brand-ink" onClick={() => void Notification.requestPermission().then(setPermission)}>
              Turn on laptop notifications (2 minutes before each)
            </button>
          )}
          <ul className="divide-y divide-border">
            {late.map((r) => (
              <li key={"late" + r.dealId}>
                <button type="button" className="block w-full px-3 py-2 text-left hover:bg-surface-2" onClick={() => onOpenLead(r)}>
                  <span className="text-footnote font-semibold text-danger">Late · {new Date(r.Follow_Up!).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span>
                  <span className="block truncate text-callout">{r.Client_Name} · {r.Stage}</span>
                </button>
              </li>
            ))}
            {upcoming.map((i) => {
              const r = leads.find((x) => x.dealId === i.dealId);
              return (
                <li key={i.id}>
                  <button type="button" disabled={!r} className="block w-full px-3 py-2 text-left hover:bg-surface-2 disabled:cursor-default" onClick={() => r && onOpenLead(r)}>
                    <span className="text-footnote font-medium text-muted-foreground">{timeOf(i) || "Today"} · {KIND[i.kind].label}</span>
                    <span className="block truncate text-callout">{i.title}</span>
                  </button>
                </li>
              );
            })}
            {!count && <li className="px-3 py-4 text-center text-footnote text-muted-foreground">Nothing due today</li>}
          </ul>
        </section>
      )}
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} title="Reminders: today's follow-ups and calls, and the ones missed" className="flex h-9 items-center gap-1.5 rounded-full px-2.5 text-callout text-white/85 hover:bg-white/[.08] hover:text-white">
        <AlarmClock aria-hidden className="size-[18px]" />
        <span className="hidden lg:inline">Reminders</span>
        {count > 0 && <span className="tabular grid min-w-5 place-items-center rounded-full bg-[#f2c66d] px-1.5 text-caption font-semibold text-[#0f1733]">{count}</span>}
      </button>
    </div>
    </TopSlot>
  );
}
