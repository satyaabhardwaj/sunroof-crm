"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { apiError, createApiClient } from "@/lib/api-client";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

/*
 * Customer → Project → Order (owner, 9 Dec 2026): the client's customer code, every project (site) they have with us, and
 * this project's orders, one per room or area, each with its own stage. "Add an order" puts another room under the same
 * project at any time, even after earlier orders are in production (backend/sales_ids.py).
 */
type Ids = {
  customer: { code: string; name: string; mobile: string | null; email: string | null } | null;
  projects: { code: string; dealId: string; name: string; site: string | null; current: boolean }[];
  orders: { id: string; code: string | null; reference: string; room: string; stage: string; value: number | null; deliverTogether: boolean | null }[];
};

const api = createApiClient();

export function ProjectCard({ dealId, canAdd }: { dealId: string; canAdd: boolean }) {
  const q = useQuery({ queryKey: ["sales-ids", dealId], queryFn: async () => (await api.get<Ids>(`/api/sales/ids/${dealId}`)).data });
  const [adding, setAdding] = useState(false);
  if (q.isLoading) return <div className="h-24 animate-pulse rounded-2xl bg-surface-2" aria-label="Loading the customer and project" />;
  if (q.isError || !q.data?.customer) return null;
  const { customer, projects, orders } = q.data;
  const current = projects.find((p) => p.current);
  return (
    <section aria-labelledby={`pc-${dealId}`} className="grid gap-3 rounded-2xl border border-border bg-surface p-3.5 shadow-1">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 id={`pc-${dealId}`} className="text-callout font-semibold">
            {customer.name} <span className="tabular font-normal text-muted-foreground">· {customer.code}</span>
          </h4>
          <p className="text-footnote text-muted-foreground">
            Project <span className="tabular font-medium text-foreground">{current?.code}</span>
            {current?.site ? ` · ${current.site}` : ""}
            {projects.length > 1 ? ` · ${projects.length} projects with us` : ""}
          </p>
        </div>
        {canAdd && (
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            <Plus aria-hidden className="size-4" /> Add an order
          </Button>
        )}
      </div>

      <ol className="grid gap-1.5">
        {orders.map((o) => (
          <li key={o.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-border px-3 py-2 text-footnote">
            <span className="tabular font-semibold">{o.code ?? o.reference}</span>
            <span className="min-w-0 flex-1 truncate">{o.room}</span>
            {o.deliverTogether && <span className="rounded-full bg-sky-50 px-2 py-0.5 text-caption font-medium text-sky-800">delivers together</span>}
            <span className="rounded-full bg-surface-2 px-2 py-0.5 font-medium">{o.stage}</span>
            {o.value != null && <span className="tabular text-muted-foreground">{formatMoney(o.value)}</span>}
          </li>
        ))}
      </ol>

      {projects.length > 1 && (
        <div className="grid gap-1">
          <p className="text-caption font-medium text-muted-foreground">The client&apos;s other projects</p>
          <ul className="flex flex-wrap gap-1.5">
            {projects.filter((p) => !p.current).map((p) => (
              <li key={p.code} className={cn("rounded-full border border-border px-2.5 py-1 text-footnote")}>
                <span className="tabular font-medium">{p.code}</span> · {p.name}
                {p.site ? ` · ${p.site}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
      <AddOrder open={adding} dealId={dealId} project={current?.code ?? ""} onClose={() => setAdding(false)} />
    </section>
  );
}

function AddOrder({ open, dealId, project, onClose }: { open: boolean; dealId: string; project: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [room, setRoom] = useState("");
  const [value, setValue] = useState<number | null>(null);
  const [together, setTogether] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async () => (await api.post<{ order: string }>(`/api/sales/orders/${dealId}/add`, { room: room.trim(), value, deliverTogether: together })).data,
    onSuccess: (r) => {
      toast.success(`Order ${r.order} added. The Design Head is told.`);
      qc.invalidateQueries({ queryKey: ["sales-ids", dealId] });
      qc.invalidateQueries({ queryKey: ["sales-money", dealId] });
      setRoom("");
      setValue(null);
      onClose();
    },
    onError: (e) => setProblem(apiError(e)),
  });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add an order to {project}</DialogTitle>
          <DialogDescription>Another room or area for this project. It gets its own order code and goes to the Design Head; the rest of the project carries on.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!room.trim()) return setProblem("Name the room or area.");
            save.mutate();
          }}
        >
          <Field label="Room or area" required hint="e.g. Daughter's bedroom, first floor">
            <Input autoFocus value={room} onChange={(e) => { setRoom(e.target.value); setProblem(null); }} />
          </Field>
          <Field label="Value" hint="the order value in rupees, if known">
            <MoneyInput value={value} onChange={setValue} />
          </Field>
          <label className="flex items-center gap-2 text-callout">
            <input type="checkbox" checked={together} onChange={(e) => setTogether(e.target.checked)} />
            Deliver together with the project&apos;s other orders
          </label>
          {problem && <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-footnote text-danger">{problem}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? "Adding…" : "Add the order"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
