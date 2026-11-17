"use client";
import { useMemo, useState } from "react";
import { AlertTriangle, Clock3, Layers, SlidersHorizontal, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { NO_FILTERS, type OrderFilters } from "@/hooks/use-ui-store";
import { todayIST } from "@/lib/dates";
import { DESIGN_STEPS, DUE_KINDS, WHERE_KEYS, chipStats, needsMe, nextDue, urgencyOf, type Urgency } from "@/lib/order-due";
import { cn } from "@/lib/utils";
import type { Order } from "@/types/sunroof";

/** A small red (overdue) or amber (due within 3 days) dot. The meaning is also in the accessible name. */
export function UrgencyDot({ urgency, className }: { urgency: Urgency; className?: string }) {
  if (!urgency) return null;
  return (
    <span className={cn("inline-block size-2 shrink-0 rounded-full", urgency === "overdue" ? "bg-danger" : "bg-warning", className)}>
      <span className="sr-only">{urgency === "overdue" ? "Overdue" : "Due within 3 days"}</span>
    </span>
  );
}

/** A summary tile that is also a filter: the number first, then what it counts. */
function Tile({ icon: Icon, label, count, tone, selected, onClick }: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  count: number;
  tone: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "flex min-h-tap items-center gap-3 rounded-lg border bg-surface p-3 text-left shadow-1 transition-[box-shadow,transform,border-color] duration-fast ease-out hover:shadow-2 active:scale-[0.99] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:p-3.5",
        selected ? "border-primary ring-1 ring-primary" : "border-border/70",
      )}
    >
      <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full sm:size-10", tone)}>
        <Icon className="size-[18px]" aria-hidden />
      </span>
      <span className="grid min-w-0">
        <span className="tabular text-title leading-6 tracking-tight">{count}</span>
        <span className="truncate text-footnote text-muted-foreground">{label}</span>
      </span>
    </button>
  );
}

function Chip({ label, name, count, urgency, selected, onClick, tight }: { label: string; name: string; count: number; urgency: Urgency; selected: boolean; onClick: () => void; tight?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={`${name}, ${count}${urgency ? (urgency === "overdue" ? ", overdue" : ", due within 3 days") : ""}`}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full border text-footnote transition-colors duration-fast focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [@media(pointer:coarse)]:h-tap",
        tight ? "px-2.5" : "px-3",
        selected ? "border-primary bg-primary font-medium text-primary-foreground shadow-1" : "border-border/80 bg-surface text-foreground hover:border-input",
        !count && !selected && "bg-surface/50 text-muted-foreground",
      )}
    >
      <UrgencyDot urgency={urgency} className={selected ? "ring-2 ring-primary-foreground/70" : undefined} />
      {label}
      {count > 0 && <span className={cn("tabular text-caption", selected ? "text-primary-foreground/80" : "text-muted-foreground")}>{count}</span>}
    </button>
  );
}

/**
 * One filter bar for every view.
 * Tiles: All / Needs me (scope), Overdue and Due soon (urgency). Chips: What's due (any of), Where it is (one).
 * Everything combines with AND; the "What's due" chips combine with OR. On phones the chips live in a bottom sheet.
 */
export function OrderFilterBar({
  orders,
  filters,
  onChange,
  shown,
}: {
  /** Orders after search and the person filter, before this bar. */
  orders: Order[];
  filters: OrderFilters;
  onChange: (f: OrderFilters) => void;
  shown: number;
}) {
  const [sheet, setSheet] = useState(false);
  const stats = useMemo(() => chipStats(orders, filters.scope), [orders, filters.scope]);
  const totals = useMemo(() => {
    const today = todayIST();
    let needs = 0, overdue = 0, soon = 0;
    for (const o of orders) {
      if (needsMe(o)) needs++;
      const u = urgencyOf(nextDue(o, today)?.date, today);
      if (u === "overdue") overdue++;
      else if (u === "soon") soon++;
    }
    return { needs, overdue, soon };
  }, [orders]);
  const active = filters.due.length + (filters.where ? 1 : 0);
  const filtered = active > 0 || filters.scope !== "all" || !!filters.when;

  const toggleWhen = (w: "overdue" | "soon") => onChange({ ...filters, when: filters.when === w ? null : w });
  const label = "shrink-0 text-footnote font-medium text-muted-foreground";
  /** Due (owner, 17 Nov): one dropdown filter instead of a second row of chips, so it is not confused with Stage. */
  const dueChips = (short: boolean) => (
    <div className="flex shrink-0 items-center gap-2">
      {!short && <span aria-hidden className={label}>Due</span>}
      <div className={short ? "w-40" : "w-44"}>
        <Select aria-label="Due" className={short ? "h-8 rounded-full py-0 text-footnote" : undefined} value={filters.due[0] ?? ""} onChange={(e) => onChange({ ...filters, due: e.target.value ? [e.target.value] : [] })}>
          <option value="">{short ? "Due: anything" : "Anything"}</option>
          {DUE_KINDS.map(([k, name]) => (
            <option key={k} value={k}>{name}{stats.due[k].count ? ` (${stats.due[k].count}${stats.due[k].urgency === "overdue" ? ", overdue" : ""})` : ""}</option>
          ))}
        </Select>
      </div>
    </div>
  );
  const whereChips = (short: boolean) => (
    <div role="group" aria-label="Stage (one)" className={cn("flex items-center gap-1.5", short ? "shrink-0 flex-nowrap" : "flex-wrap")}>
      <span aria-hidden className={label}>Stage</span>
      {WHERE_KEYS.flatMap(([k, name]) => [
        <Chip key={k} tight={short} label={k === "design" ? "Design total" : short ? name.replace(/^(With|At) (.)/, (_, _w, c: string) => c.toUpperCase()) : name} name={k === "design" ? "Design total" : name} count={stats.where[k].count} urgency={stats.where[k].urgency} selected={filters.where === k} onClick={() => onChange({ ...filters, where: filters.where === k ? null : k })} />,
        // The two design steps sit right after Design: a narrower pick inside it.
        ...(k === "design" ? DESIGN_STEPS.map(([d, dname]) => (
          <Chip key={d} tight={short} label={short ? dname.replace(/^Design to be/, "To be") : dname} name={dname} count={stats.where[d].count} urgency={stats.where[d].urgency} selected={filters.where === d} onClick={() => onChange({ ...filters, where: filters.where === d ? null : d })} />
        )) : []),
      ])}
    </div>
  );

  return (
    <section aria-label="Filters" className="grid gap-3">
      <div role="group" aria-label="Show" className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <Tile icon={Layers} label="All orders" count={orders.length} tone="bg-accent text-accent-foreground" selected={filters.scope === "all" && !filters.when} onClick={() => onChange({ ...filters, scope: "all", when: null })} />
        <Tile icon={UserCheck} label="Needs me" count={totals.needs} tone="bg-sky/60 text-sky-foreground" selected={filters.scope === "needs"} onClick={() => onChange({ ...filters, scope: filters.scope === "needs" ? "all" : "needs" })} />
        <Tile icon={AlertTriangle} label="Overdue" count={totals.overdue} tone="bg-danger-soft text-danger" selected={filters.when === "overdue"} onClick={() => toggleWhen("overdue")} />
        <Tile icon={Clock3} label="Due in 3 days" count={totals.soon} tone="bg-warning-soft text-warning" selected={filters.when === "soon"} onClick={() => toggleWhen("soon")} />
      </div>
      {/* One line on laptops (owner, 17 Nov): Stage, then Due, then Clear filters; scrolls sideways if the screen is narrow. */}
      <div className="-mx-1 flex flex-wrap items-center gap-x-3 gap-y-2 px-1 py-1 sm:flex-nowrap sm:overflow-x-auto">
        <Button variant="outline" size="sm" className="rounded-full sm:hidden" onClick={() => setSheet(true)}>
          <SlidersHorizontal aria-hidden />
          Filter{active ? ` · ${active}` : ""}
        </Button>
        <div className="hidden sm:contents">
          {whereChips(true)}
          {dueChips(true)}
        </div>
        {filtered && (
          <button type="button" onClick={() => onChange(NO_FILTERS)} className="ml-auto shrink-0 rounded-sm px-1 text-footnote font-medium text-primary underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
            Clear filters
          </button>
        )}
      </div>
      <Sheet open={sheet} onOpenChange={setSheet}>
        <SheetContent side="bottom" header={<SheetTitle className="text-headline">Filter</SheetTitle>} aria-describedby={undefined}>
          <div className="grid gap-5 [&_[role=group]>span]:w-full">
            {whereChips(false)}
            {dueChips(false)}
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => onChange({ ...filters, due: [], where: null })} disabled={!active}>Clear</Button>
              <Button className="flex-1" onClick={() => setSheet(false)}>Show {shown} order{shown === 1 ? "" : "s"}</Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </section>
  );
}
