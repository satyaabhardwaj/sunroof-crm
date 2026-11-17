"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { ArrowUpRight, CheckCircle2, ClipboardList, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SkeletonList } from "@/components/ui/skeleton";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useReportTask, useTasks } from "@/hooks/use-tasks";
import { useEditing } from "@/hooks/use-workspace";
import { useUi } from "@/hooks/use-ui-store";
import { dueLabel, formatDay, formatRelative, formatStamp } from "@/lib/dates";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableScroll } from "@/components/ui/table";
import { taskReportSchema } from "@/lib/schemas/sunroof";
import { cn } from "@/lib/utils";
import type { TaskRow } from "@/types/sunroof";

type Tab = "toMe" | "byMe" | "done";

/**
 * Tasks for everyone (owner, 14 Nov): what to do, for whom, who gave it, since when, due date.
 * Tasks come from the workflow; nobody creates or reassigns them. The person a task is for reports
 * Done or Not done (with a reason) and the giver is told.
 */
export function TasksScreen() {
  const { data, tasks, overdue, isPending, isError, error, refetch, isRefetching } = useTasks();
  const [tab, setTab] = useState<Tab>("toMe");
  const [q, setQ] = useState("");
  const [reporting, setReporting] = useState<TaskRow | null>(null);
  const router = useRouter();
  const openOrder = useUi((s) => s.openOrder);

  const filter = (rows: TaskRow[]) => {
    const s = q.trim().toLowerCase();
    return s ? rows.filter((t) => `${t.title} ${t.client} ${t.reference} ${t.to} ${t.by}`.toLowerCase().includes(s)) : rows;
  };
  const lists = useMemo(
    () => ({ toMe: filter(tasks.toMe), byMe: filter(tasks.byMe), done: filter(tasks.done) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tasks, q],
  );
  const open = (t: TaskRow) => {
    openOrder(t.orderId);
    router.push("/" + (data?.department ?? "design"));
  };

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-title-lg">Tasks</h1>
        <p className="text-callout text-muted-foreground">
          {isPending ? "Loading…" : `${tasks.toMe.length} for you${overdue ? ` · ${overdue} overdue` : ""}. Tasks come from the work itself and close when it moves on.`}
        </p>
      </div>
      <div className="relative w-full sm:w-72">
        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input aria-label="Search tasks" placeholder="Search tasks, clients, people" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
    </div>
  );

  if (isPending) return <div className="grid gap-6">{header}<SkeletonList label="Loading tasks" /></div>;
  if (isError) return <div className="grid gap-6">{header}<ErrorState message={error.message} onRetry={() => void refetch()} retrying={isRefetching} /></div>;

  const empty: Record<Tab, [string, string]> = {
    toMe: ["Nothing waiting for you", "When work reaches you (a visit, a payment to verify, a handover) it appears here."],
    byMe: ["Nothing given by you is open", "When your action creates work for someone else, for example booking a visit, you can follow it here."],
    done: ["No finished tasks yet", "Tasks close automatically when the work moves on."],
  };

  return (
    <div className="grid gap-6">
      {header}
      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
        <TabsList aria-label="Task lists">
          <TabsTrigger value="toMe">
            For me <Count n={tasks.toMe.length} danger={overdue > 0} />
          </TabsTrigger>
          <TabsTrigger value="byMe">
            Given by me <Count n={tasks.byMe.length} />
          </TabsTrigger>
          <TabsTrigger value="done">Done</TabsTrigger>
        </TabsList>
        {(["toMe", "byMe", "done"] as const).map((key) => (
          <TabsContent key={key} value={key}>
            {lists[key].length ? (
              <>
                <TaskTable rows={lists[key]} list={key} onOpen={open} onReport={data?.writable && key === "toMe" ? setReporting : undefined} />
                <ul className="grid gap-3 md:hidden">
                  {lists[key].map((t) => (
                    <TaskCard key={t.id + key} task={t} list={key} onOpen={() => open(t)} onReport={data?.writable && key === "toMe" ? () => setReporting(t) : undefined} />
                  ))}
                </ul>
              </>
            ) : (
              <EmptyState icon={key === "done" ? CheckCircle2 : ClipboardList} title={q ? "No tasks match your search" : empty[key][0]} description={q ? "Try another name or reference." : empty[key][1]} />
            )}
          </TabsContent>
        ))}
      </Tabs>
      <ReportDialog task={reporting} onClose={() => setReporting(null)} />
    </div>
  );
}

function Count({ n, danger }: { n: number; danger?: boolean }) {
  if (!n) return null;
  return <span className={cn("tabular rounded-full px-1.5 text-caption", danger ? "bg-danger-soft text-danger" : "bg-surface-2 text-muted-foreground")}>{n}</span>;
}

/** +1, +2 … days past the due date, in red (owner, 17 Nov). Kept on closed tasks for the probability matrix. */
function Late({ days }: { days?: number }) {
  if (!days) return <span className="whitespace-nowrap text-muted-foreground">On time</span>;
  return <Badge tone="danger" aria-label={`${days} day${days === 1 ? "" : "s"} late`}>+{days}</Badge>;
}

/** Laptop: one row per task with Given on, Due and Late columns. Phones get the cards below. */
function TaskTable({ rows, list, onOpen, onReport }: { rows: TaskRow[]; list: Tab; onOpen: (t: TaskRow) => void; onReport?: (t: TaskRow) => void }) {
  return (
    <TableScroll className="hidden md:block">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Task</TableHead>
            <TableHead>Client</TableHead>
            <TableHead>Given by</TableHead>
            <TableHead>{list === "byMe" ? "For" : "Given on"}</TableHead>
            <TableHead>Due date</TableHead>
            <TableHead>Late</TableHead>
            {list === "done" && <TableHead>Closed</TableHead>}
            <TableHead><span className="sr-only">Actions</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((t) => {
            const late = list !== "done" && !!t.lateDays;
            return (
              <TableRow key={t.id + list} className={cn(late && "bg-danger-soft/40")}>
                <TableCell className="font-medium">
                  {t.title}
                  {t.report && <Badge className="ml-2" tone={t.report.status === "done" ? "success" : "warning"}>Reported {t.report.status === "done" ? "done" : "not done"}</Badge>}
                </TableCell>
                <TableCell>{t.client} <span className="tabular text-muted-foreground">· {t.reference}</span></TableCell>
                <TableCell>{t.by || "Workflow"}</TableCell>
                <TableCell className="tabular">{list === "byMe" ? t.to : formatStamp(t.since)}</TableCell>
                <TableCell className={cn("tabular", late && "font-semibold text-danger")}>{t.due ? formatDay(t.due) : "—"}</TableCell>
                <TableCell><Late days={t.lateDays} /></TableCell>
                {list === "done" && <TableCell className="tabular">{formatStamp(t.closedAt)}{t.closedBy ? ` · ${t.closedBy}` : ""}</TableCell>}
                <TableCell className="whitespace-nowrap text-right">
                  {onReport && <Button size="sm" variant="outline" onClick={() => onReport(t)}>Report</Button>}
                  <Button size="sm" variant="secondary" className="ml-2" onClick={() => onOpen(t)} aria-label={`Open ${t.client} (${t.reference})`}>Open <ArrowUpRight aria-hidden /></Button>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </TableScroll>
  );
}

function TaskCard({ task: t, list, onOpen, onReport }: { task: TaskRow; list: Tab; onOpen: () => void; onReport?: () => void }) {
  const due = list !== "done" ? dueLabel(t.due) : null;
  return (
    <li>
      <Card className={cn("flex flex-col gap-3 p-4 sm:flex-row sm:items-center", t.overdue && list !== "done" && "border-danger/40")}>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-headline">{t.title}</p>
            {due && <Badge tone={due.tone}>{due.text}</Badge>}
            {!!t.lateDays && <Badge tone="danger">+{t.lateDays} day{t.lateDays === 1 ? "" : "s"}</Badge>}
            {t.report && (
              <Badge tone={t.report.status === "done" ? "success" : "warning"}>
                Reported {t.report.status === "done" ? "done" : "not done"}
              </Badge>
            )}
          </div>
          <p className="mt-1 text-callout">
            {t.client} <span className="tabular text-muted-foreground">· {t.reference}</span>
          </p>
          <p className="mt-1 text-footnote text-muted-foreground">
            Given by <span className="font-medium text-foreground">{t.by || "Workflow"}</span> · for {t.to}
            {t.since && ` · given ${formatStamp(t.since)} (${formatRelative(t.since)})`}
            {list === "done" && t.closedAt && ` · closed ${formatDay(t.closedAt)}${t.closedBy ? ` by ${t.closedBy}` : ""}`}
          </p>
          {t.report?.note && <p className="mt-1 text-footnote text-muted-foreground">“{t.report.note}”</p>}
        </div>
        <div className="flex gap-2 sm:shrink-0">
          {onReport && (
            <Button variant="outline" onClick={onReport} className="flex-1 sm:flex-none">
              Report
            </Button>
          )}
          <Button variant="secondary" onClick={onOpen} className="flex-1 sm:flex-none" aria-label={`Open ${t.client} (${t.reference})`}>
            Open <ArrowUpRight aria-hidden />
          </Button>
        </div>
      </Card>
    </li>
  );
}

type ReportForm = z.input<typeof taskReportSchema>;

function ReportDialog({ task, onClose }: { task: TaskRow | null; onClose: () => void }) {
  const report = useReportTask();
  const form = useForm<ReportForm>({ resolver: zodResolver(taskReportSchema), defaultValues: { status: "done", note: "" } });
  useEditing(!!task && form.formState.isDirty);
  const status = form.watch("status");
  const close = () => (form.reset({ status: "done", note: "" }), onClose());
  return (
    <Dialog open={!!task} onOpenChange={(o) => !o && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Report this task</DialogTitle>
          <DialogDescription>
            {task?.title} · {task?.client}. {task?.by ? `${task.by} will be told.` : ""}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={form.handleSubmit(async (values) => {
            if (!task) return;
            await report.mutateAsync({ orderId: task.orderId, status: values.status, note: values.note ?? "" }).then(close, () => undefined);
          })}
        >
          <Controller
            control={form.control}
            name="status"
            render={({ field }) => (
              <fieldset className="grid grid-cols-2 gap-2">
                <legend className="sr-only">Is it done?</legend>
                {(["done", "not_done"] as const).map((v) => (
                  <label
                    key={v}
                    className={cn(
                      "flex min-h-tap cursor-pointer items-center justify-center gap-2 rounded-sm border px-3 text-callout font-medium has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring",
                      field.value === v ? "border-primary bg-accent text-accent-foreground" : "border-input",
                    )}
                  >
                    <input type="radio" className="sr-only" name={field.name} value={v} checked={field.value === v} onChange={() => field.onChange(v)} />
                    {v === "done" ? "Done" : "Not done"}
                  </label>
                ))}
              </fieldset>
            )}
          />
          <Field label={status === "not_done" ? "Why is it not done?" : "Note (optional)"} required={status === "not_done"} error={form.formState.errors.note?.message}>
            <Textarea {...form.register("note")} maxLength={2000} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" loading={report.isPending}>
              Send report
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
