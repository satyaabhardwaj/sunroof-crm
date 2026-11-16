"use client";
import { useMemo, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { NO_FILTERS, type OrderFilters } from "@/hooks/use-ui-store";
import { DUE_KINDS, WHERE_KEYS, chipStats, needsMe, type Urgency } from "@/lib/order-due";
import { cn } from "@/lib/utils";
import type { Order } from "@/types/sunroof";

/** A small red (overdue) or amber (due within 3 days) dot. The meaning is also in the accessible name. */
export function UrgencyDot({ urgency, className }: { urgency: Urgency; className?: string }) {
  if (!urgency) return null;
  return (
    <span className={cn("inline-block size-2 shrink-0 rounded-full", urgency === "overdue" ? "bg-danger" : "bg-warning", "ring-2 ring-surface", className)}>
      <span className="sr-only">{urgency === "overdue" ? "Overdue" : "Due within 3 days"}</span>
    </span>
  );
}

function Chip({ label, name, count, urgency, selected, onClick }: { label: string; name: string; count: number; urgency: Urgency; selected: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={`${name}, ${count}${urgency ? (urgency === "overdue" ? ", overdue" : ", due within 3 days") : ""}`}
      onClick={onClick}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-footnote transition-colors duration-fast focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [@media(pointer:coarse)]:h-tap",
        selected ? "border-primary bg-primary font-medium text-primary-foreground shadow-1" : "border-border bg-surface text-foreground hover:bg-surface-2",
        !count && !selected && "text-muted-foreground",
      )}
    >
      <UrgencyDot urgency={urgency} />
      {label}
      <span className={cn("tabular text-caption", selected ? "text-primary-foreground/80" : "text-muted-foreground")}>{count}</span>
    </button>
  );
}

/**
 * One filter bar for every view, in one compact panel: All / Needs me, then What's due (any of), then Where it is (one).
 * The groups wrap onto their own lines when the screen is narrow; on phones they live in a bottom sheet behind Filter.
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
  const needs = useMemo(() => orders.filter(needsMe).length, [orders]);
  const active = filters.due.length + (filters.where ? 1 : 0);
  const filtered = active > 0 || filters.scope !== "all";

  const toggleDue = (k: string) => onChange({ ...filters, due: filters.due.includes(k) ? filters.due.filter((d) => d !== k) : [...filters.due, k] });
  const label = "shrink-0 text-caption font-semibold uppercase tracking-wider text-muted-foreground";
  /** `short` drops the words the group label already says ("Payment due" -> "Payment"); the full name stays the accessible name. */
  const dueChips = (short: boolean) => (
    <div role="group" aria-label="What’s due (any of)" className="flex flex-wrap items-center gap-1.5">
      <span aria-hidden className={label}>What’s due</span>
      {DUE_KINDS.map(([k, name]) => (
        <Chip key={k} label={short ? name.replace(" due", "") : name} name={name} count={stats.due[k].count} urgency={stats.due[k].urgency} selected={filters.due.includes(k)} onClick={() => toggleDue(k)} />
      ))}
    </div>
  );
  const whereChips = (short: boolean) => (
    <div role="group" aria-label="Where it is (one)" className="flex flex-wrap items-center gap-1.5">
      <span aria-hidden className={label}>Where it is</span>
      {WHERE_KEYS.map(([k, name]) => (
        <Chip key={k} label={short ? name.replace(/^(With|At) (.)/, (_, _w, c: string) => c.toUpperCase()) : name} name={name} count={stats.where[k].count} urgency={stats.where[k].urgency} selected={filters.where === k} onClick={() => onChange({ ...filters, where: filters.where === k ? null : k })} />
      ))}
    </div>
  );
  const clear = filtered && (
    <button type="button" onClick={() => onChange(NO_FILTERS)} className="ml-auto shrink-0 rounded-sm px-1 text-footnote font-medium text-primary underline-offset-4 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
      Clear filters
    </button>
  );

  return (
    <section aria-label="Filters" className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-border bg-surface px-2.5 py-2 shadow-1">
      <Tabs value={filters.scope} onValueChange={(v) => onChange({ ...filters, scope: v as OrderFilters["scope"] })}>
        <TabsList aria-label="Show">
          <TabsTrigger value="all">All <span className="tabular font-normal text-muted-foreground">{orders.length}</span></TabsTrigger>
          <TabsTrigger value="needs">Needs me <span className="tabular font-normal text-muted-foreground">{needs}</span></TabsTrigger>
        </TabsList>
      </Tabs>
      <Button variant="outline" size="sm" className="sm:hidden" onClick={() => setSheet(true)}>
        <SlidersHorizontal aria-hidden />
        Filter{active ? ` · ${active}` : ""}
      </Button>
      <div className="hidden sm:contents">
        {dueChips(true)}
        {whereChips(true)}
      </div>
      {clear}
      <Sheet open={sheet} onOpenChange={setSheet}>
        <SheetContent side="bottom" header={<SheetTitle className="text-headline">Filter</SheetTitle>} aria-describedby={undefined}>
          <div className="grid gap-5 [&_[role=group]>span]:w-full">
            {dueChips(false)}
            {whereChips(false)}
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => onChange({ ...NO_FILTERS, scope: filters.scope })} disabled={!active}>Clear</Button>
              <Button className="flex-1" onClick={() => setSheet(false)}>Show {shown} order{shown === 1 ? "" : "s"}</Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </section>
  );
}
