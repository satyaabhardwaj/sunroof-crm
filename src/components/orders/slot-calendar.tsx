"use client";
import { useState } from "react";
import { ChevronLeft, ChevronRight, MapPin, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";
import { useCalendar } from "@/hooks/use-visits";
import { formatDay, todayIST } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { CalendarPerson } from "@/types/sunroof";

export type SlotChoice = { workerId: string; date: string; slot: number };
const DAYS = 7;
const SLOT_NAMES = ["Morning", "Afternoon", "Evening"];

function addDays(day: string, n: number) {
  const d = new Date(day + "T12:00:00+05:30");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Every visit person's three daily slots (09–12, 13–16, 17–19 India time), a week at a time.
 * The people who should go (region team or nearest installation managers) come first; others are behind "Show everyone".
 * Keyboard: each free slot is a button; the chosen one is announced.
 */
export function SlotCalendar({
  orderId,
  value,
  onChange,
  onlyWorker,
}: {
  orderId: string;
  value: SlotChoice | null;
  onChange: (c: SlotChoice) => void;
  /** Show one person's slots only (a visit person moving their own visit). */
  onlyWorker?: string;
}) {
  const [start, setStart] = useState(todayIST());
  const [everyone, setEveryone] = useState(false);
  const cal = useCalendar(orderId, start, DAYS);
  if (cal.isPending) return <Skeleton className="h-48 w-full" />;
  if (cal.isError) return <ErrorState message={cal.error.message} onRetry={() => void cal.refetch()} />;
  const slots = cal.data.slots;
  const people = onlyWorker ? cal.data.people.filter((p) => p.workerId === onlyWorker) : cal.data.people.filter((p) => everyone || p.suggested);
  const shown = people.length || onlyWorker ? people : cal.data.people;
  const suggestion = onlyWorker ? null : cal.data.suggestion;
  const name = (id: string) => cal.data.people.find((p) => p.workerId === id)?.name ?? "";

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="icon" aria-label="Previous week" disabled={start <= todayIST()} onClick={() => setStart(addDays(start, -DAYS))}>
          <ChevronLeft aria-hidden />
        </Button>
        <p className="text-callout font-medium" aria-live="polite">
          {formatDay(start)} – {formatDay(addDays(start, DAYS - 1))}
        </p>
        <Button variant="outline" size="icon" aria-label="Next week" disabled={addDays(start, DAYS) > addDays(todayIST(), 28)} onClick={() => setStart(addDays(start, DAYS))}>
          <ChevronRight aria-hidden />
        </Button>
        {suggestion && (
          <Button variant="secondary" size="sm" className="ml-auto" onClick={() => onChange(suggestion)}>
            <Sparkles aria-hidden /> Earliest: {name(suggestion.workerId)}, {formatDay(suggestion.date)} {SLOT_NAMES[suggestion.slot].toLowerCase()}
          </Button>
        )}
      </div>
      <p className="text-footnote text-muted-foreground">
        {slots.map(([a, b], i) => `${SLOT_NAMES[i]} ${a}–${b}`).join(" · ")} (India time). Busy and past slots cannot be chosen.
      </p>
      <div className="grid gap-3">
        {shown.map((p) => (
          <PersonRow key={p.workerId} person={p} value={value} onChange={onChange} />
        ))}
      </div>
      {!onlyWorker && cal.data.people.some((p) => !p.suggested) && people.length > 0 && (
        <Button variant="ghost" size="sm" className="justify-self-start" onClick={() => setEveryone(!everyone)}>
          {everyone ? "Show only the people who cover this site" : `Show everyone (${cal.data.people.length})`}
        </Button>
      )}
    </div>
  );
}

function PersonRow({ person: p, value, onChange }: { person: CalendarPerson; value: SlotChoice | null; onChange: (c: SlotChoice) => void }) {
  return (
    <div className="rounded border border-border p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <p className="font-medium">{p.name}</p>
        <Badge tone={p.kind === "executive" ? "sky" : "neutral"}>{p.kind === "executive" ? "Measurement executive" : "Installation manager"}</Badge>
        {p.suggested && <Badge tone="success">Covers this site</Badge>}
        <span className="flex items-center gap-1 text-footnote text-muted-foreground">
          <MapPin className="size-3.5" aria-hidden />
          {p.region || p.location || "Location not set"}
        </span>
      </div>
      <div className="-mx-1 overflow-x-auto px-1 pb-1">
        <div role="grid" aria-label={`${p.name}'s slots`} className="grid min-w-[34rem] grid-cols-7 gap-1.5">
          {p.days.map((d) => (
            <div key={d.date} role="row" className="grid gap-1">
              <p role="columnheader" className="text-center text-caption text-muted-foreground">
                {new Date(d.date + "T12:00:00+05:30").toLocaleDateString("en-IN", { weekday: "short", timeZone: "Asia/Kolkata" })} {formatDay(d.date)}
              </p>
              {d.slots.map((state, i) => {
                const chosen = value?.workerId === p.workerId && value.date === d.date && value.slot === i;
                return (
                  <button
                    key={i}
                    type="button"
                    role="gridcell"
                    disabled={state !== "free"}
                    aria-selected={chosen}
                    aria-label={`${p.name}, ${formatDay(d.date)}, ${SLOT_NAMES[i].toLowerCase()}: ${state === "free" ? "free" : state}`}
                    onClick={() => onChange({ workerId: p.workerId, date: d.date, slot: i })}
                    className={cn(
                      "h-10 rounded-sm text-caption font-medium transition-colors duration-fast focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring [@media(pointer:coarse)]:h-tap",
                      chosen
                        ? "bg-primary text-primary-foreground"
                        : state === "free"
                          ? "border border-success/40 bg-success-soft text-success hover:bg-success/15"
                          : state === "busy"
                            ? "cursor-not-allowed bg-surface-2 text-muted-foreground line-through"
                            : "cursor-not-allowed bg-surface-2/50 text-muted-foreground/60",
                    )}
                  >
                    {SLOT_NAMES[i].slice(0, 3)}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
