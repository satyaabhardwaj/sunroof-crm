"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { CalendarClock, CheckCircle2, MapPin, Navigation, Phone, Ruler } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import { SkeletonList } from "@/components/ui/skeleton";
import { EmptyState, ErrorState, Notice } from "@/components/ui/states";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { VisitBadge } from "@/components/orders/parts";
import { useWorkspace } from "@/hooks/use-workspace";
import { usePresence } from "@/hooks/use-staff";
import { useVisitAction } from "@/hooks/use-visits";
import { useUi } from "@/hooks/use-ui-store";
import { formatDay, formatTime, todayIST } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { Workspace } from "@/types/sunroof";
import { addressLine, groupVisits, mapsUrl, nextAction, visitDay, visitRows, type VisitRow } from "./visits";
import { VisitSheet, arriveWithLocation } from "./visit-sheet";

type Tab = "today" | "upcoming" | "done";

/**
 * Measurement, phone first: today's visits on top with one big next step each (confirm, on the way, reached,
 * add results), then what is coming up and what is done. No money is ever shown here (meeting A).
 */
export function MeasurementWorkspace() {
  const { data, isPending, isError, error, refetch, isRefetching } = useWorkspace();
  const [tab, setTab] = useState<Tab>("today");
  const [open, setOpen] = useState<{ orderId: string; visitId: string } | null>(null);
  const person = useUi((s) => s.person);
  const setPerson = useUi((s) => s.setPerson);
  const rows = useMemo(() => (data ? visitRows(data).filter((r) => !person || r.visit.workerId === person) : []), [data, person]);
  const groups = useMemo(() => groupVisits(rows), [rows]);
  const me = data?.workers.find((w) => w.id === data.staffId);
  // The bell and the Tasks page ask for an order: open its current visit here.
  const wanted = useUi((s) => s.openOrderId);
  const clearWanted = useUi((s) => s.openOrder);
  useEffect(() => {
    if (!wanted || !data) return;
    const order = data.orders.find((o) => o.id === wanted);
    const visit = order && ([...(order.visits ?? [])].reverse().find((v) => !["approved", "rejected"].includes(v.status)) ?? order.visits?.at(-1));
    if (order && visit) setOpen({ orderId: order.id, visitId: visit.id });
    clearWanted(null);
  }, [wanted, data, clearWanted]);
  // Open on the first list that has something in it, once, when the visits first load.
  const picked = useRef(false);
  useEffect(() => {
    if (picked.current || !data) return;
    picked.current = true;
    if (!groups.today.length && groups.upcoming.length) setTab("upcoming");
  }, [data, groups]);

  const header = (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-title-lg">Visits</h1>
          <p className="text-callout text-muted-foreground">
            {isPending ? "Loading your visits…" : `${groups.today.length} today · ${groups.upcoming.length} coming up`}
            {me ? ` · ${me.name}` : ""}
          </p>
        </div>
        {me && data?.writable && <Presence ws={data} />}
      </div>
      {data && !me && data.workers.length > 0 && (
        <div className="w-full sm:w-64">
          <Select aria-label="Visit person" value={person} onChange={(e) => setPerson(e.target.value)}>
            <option value="">Everyone</option>
            {([["executive", "Measurement executives"], ["installation_manager", "Installation managers"]] as const).map(([kind, label]) => (
              <optgroup key={kind} label={label}>
                {data.workers.filter((w) => w.kind === kind && w.active !== false).map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                    {(w.areas ?? []).length ? ` · ${w.areas!.slice(0, 3).join(", ")}${w.areas!.length > 3 ? "…" : ""}` : kind === "installation_manager" ? " · area to confirm" : ""}
                  </option>
                ))}
              </optgroup>
            ))}
          </Select>
        </div>
      )}
    </div>
  );

  if (isPending) return <div className="grid gap-6">{header}<SkeletonList label="Loading your visits" /></div>;
  if (isError) return <div className="grid gap-6">{header}<ErrorState message={error.message} onRetry={() => void refetch()} retrying={isRefetching} /></div>;

  const corrections = rows.filter((r) => r.visit.status === "corrections");
  const toConfirm = data.writable
    ? rows.filter((r) => nextAction(r.visit, data.workers.find((w) => w.id === r.visit.workerId)?.kind === "installation_manager") === "confirm")
    : [];
  const list = (items: VisitRow[], empty: [string, string]) =>
    items.length ? (
      <ul className="grid gap-3 md:grid-cols-2">
        {items.map((r) => (
          <VisitCard key={r.visit.id} row={r} ws={data} onOpen={() => setOpen({ orderId: r.order.id, visitId: r.visit.id })} />
        ))}
      </ul>
    ) : (
      <EmptyState icon={Ruler} title={empty[0]} description={empty[1]} />
    );

  return (
    <div className="grid gap-5">
      {header}
      {corrections.length > 0 && (
        <Notice tone="danger">
          {corrections.length === 1 ? "A designer asked for corrections" : `${corrections.length} visits need corrections`}: {corrections.map((r) => r.order.client).join(", ")}.
        </Notice>
      )}
      {toConfirm.length > 0 && (
        <div role="status" className="grid gap-2 rounded-lg border border-warning/40 bg-warning-soft p-4">
          <p className="font-medium text-warning">
            {toConfirm.length === 1 ? "1 visit to confirm with the client" : `${toConfirm.length} visits to confirm with the client`}
          </p>
          <div className="flex flex-wrap gap-2">
            {toConfirm.map((r) => (
              <Button key={r.visit.id} variant="outline" onClick={() => setOpen({ orderId: r.order.id, visitId: r.visit.id })}>
                {r.order.client} · {formatDay(r.visit.start)}
              </Button>
            ))}
          </div>
        </div>
      )}
      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
        <TabsList aria-label="Visits" className="w-full sm:w-auto">
          <TabsTrigger value="today" className="flex-1 sm:flex-none">Today <Num n={groups.today.length} /></TabsTrigger>
          <TabsTrigger value="upcoming" className="flex-1 sm:flex-none">Coming up <Num n={groups.upcoming.length} /></TabsTrigger>
          <TabsTrigger value="done" className="flex-1 sm:flex-none">Done</TabsTrigger>
        </TabsList>
        <TabsContent value="today">{list(groups.today, ["No visits today", "Visits the designers book for you appear here, with the client's address and phone."])}</TabsContent>
        <TabsContent value="upcoming">{list(groups.upcoming, ["Nothing coming up", "New bookings appear here; you are notified when one is assigned."])}</TabsContent>
        <TabsContent value="done">{list(groups.done, ["No finished visits yet", "Submitted, approved and declined visits are kept here."])}</TabsContent>
      </Tabs>
      <VisitSheet ws={data} target={open} onClose={() => setOpen(null)} />
    </div>
  );
}

function Num({ n }: { n: number }) {
  return n ? <span className="tabular text-muted-foreground">{n}</span> : null;
}

function Presence({ ws }: { ws: Workspace }) {
  const me = ws.workers.find((w) => w.id === ws.staffId);
  const presence = usePresence();
  const on = !!me?.presence && me.presence.date === todayIST() && me.presence.available;
  return (
    <Button
      variant={on ? "secondary" : "outline"}
      loading={presence.isPending}
      aria-pressed={on}
      onClick={() => presence.mutate({ available: !on, staffId: "" })}
    >
      <span aria-hidden className={cn("size-2.5 rounded-full", on ? "bg-success" : "bg-muted-foreground/50")} />
      {on ? "Available today" : "Punch in for today"}
    </Button>
  );
}

function VisitCard({ row: { order: o, visit: v }, ws, onOpen }: { row: VisitRow; ws: Workspace; onOpen: () => void }) {
  const act = useVisitAction();
  const worker = ws.workers.find((w) => w.id === v.workerId);
  const next = ws.writable ? nextAction(v, worker?.kind === "installation_manager") : null;
  const today = visitDay(v) === todayIST();
  const late = visitDay(v) < todayIST() && ["pending", "confirmed"].includes(v.status);
  const run = (action: "accept" | "depart") => act.mutate({ orderId: o.id, visitId: v.id, action });
  return (
    <li>
      <Card className={cn("grid gap-3 p-4", v.status === "corrections" && "border-danger/50", late && "border-warning/60")}>
        <button type="button" onClick={onOpen} className="grid gap-2 rounded-sm text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1.5 text-headline">
              <CalendarClock className="size-5 text-primary" aria-hidden />
              {today ? "Today" : formatDay(v.start)}, {formatTime(v.start)}–{formatTime(v.end)}
            </span>
            {v.kind === "pdi" && <Badge tone="peach">PDI</Badge>}
            {late && <Badge tone="warning">Date passed</Badge>}
          </div>
          <p className="text-body font-semibold">{o.client} <span className="tabular text-footnote font-normal text-muted-foreground">{o.reference}</span></p>
          <p className="flex items-start gap-1.5 text-callout text-muted-foreground">
            <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />
            {addressLine(o)}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <VisitBadge status={v.status} />
            {!!v.reschedules && <span className="text-footnote text-muted-foreground">moved {v.reschedules}×</span>}
            {!ws.staffId && worker && <span className="text-footnote text-muted-foreground">{worker.name}</span>}
          </div>
        </button>
        <div className="flex flex-wrap gap-2">
          {next === "confirm" && <Button className="flex-1" onClick={onOpen}><CheckCircle2 aria-hidden /> Confirm or decline</Button>}
          {next === "depart" && <Button className="flex-1" loading={act.isPending} onClick={() => run("depart")}><Navigation aria-hidden /> I&apos;m on the way</Button>}
          {next === "arrive" && <Button className="flex-1" loading={act.isPending} onClick={() => arriveWithLocation(act, o.id, v.id)}><MapPin aria-hidden /> Reached site</Button>}
          {next === "results" && <Button className="flex-1" onClick={onOpen}><Ruler aria-hidden /> {v.status === "corrections" ? "Fix and resubmit" : "Add results"}</Button>}
          {o.phone && (
            <Button asChild variant="outline" size="icon" aria-label={`Call ${o.client}`}>
              <a href={`tel:${o.phone.replace(/\s/g, "")}`}><Phone aria-hidden /></a>
            </Button>
          )}
          <Button asChild variant="outline" size="icon" aria-label="Open the address in Maps">
            <a href={mapsUrl(o)} target="_blank" rel="noopener"><MapPin aria-hidden /></a>
          </Button>
        </div>
      </Card>
    </li>
  );
}
