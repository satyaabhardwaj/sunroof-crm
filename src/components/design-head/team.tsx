"use client";
import { useEffect, useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableScroll } from "@/components/ui/table";
import { Section } from "@/components/orders/parts";
import { useAddDesigner, useAddWorker, useUpdateStaff } from "@/hooks/use-staff";
import { todayIST } from "@/lib/dates";
import { formatLakh } from "@/lib/money";
import { SKILLS, SKILL_LABEL } from "@/lib/schemas/sunroof";
import { cn } from "@/lib/utils";
import type { Designer, Presence, SkillKey, Worker, Workspace } from "@/types/sunroof";

const punched = (p?: Presence) => !!p && p.date === todayIST() && p.available;

/** The team the Design Head manages: designers (skills 0–5, monthly target, cap) and visit people (location, region). */
export function TeamTab({ ws }: { ws: Workspace }) {
  const [editing, setEditing] = useState<Designer | null>(null);
  const [editingWorker, setEditingWorker] = useState<Worker | null>(null);
  const [adding, setAdding] = useState<"designer" | "worker" | null>(null);
  const minimum = ws.allocation?.minimumSkill ?? 4;
  return (
    <div className="grid gap-4">
      <Section
        title="Designers"
        description={`Skills are 0–5 (0 none, 3 routine on their own, 4 complex with little support, 5 expert). An order needs ${minimum} or more in each skill it calls for.`}
        status={ws.writable ? <Button size="sm" variant="outline" onClick={() => setAdding("designer")}><Plus aria-hidden /> Add designer</Button> : undefined}
      >
        <TableScroll>
          <Table>
            <caption className="sr-only">Designers, skills and this month’s revenue</caption>
            <TableHeader>
              <TableRow>
                <TableHead>Designer</TableHead>
                <TableHead>Today</TableHead>
                <TableHead className="text-right">Open</TableHead>
                <TableHead>This month</TableHead>
                {SKILLS.map((s) => <TableHead key={s} className="text-center" title={SKILL_LABEL[s]}>{SKILL_LABEL[s].split(" ")[0]}</TableHead>)}
                <TableHead><span className="sr-only">Edit</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ws.designers.map((d) => (
                <TableRow key={d.id}>
                  <TableCell>
                    <p className="font-medium">{d.name}</p>
                    <p className="text-footnote text-muted-foreground">{d.location || "Location not set"}{d.capacity ? ` · up to ${d.capacity} open` : ""}</p>
                  </TableCell>
                  <TableCell>{punched(d.presence) ? <Badge tone="success">Punched in</Badge> : <span className="text-footnote text-muted-foreground">—</span>}</TableCell>
                  <TableCell className="tabular text-right">{d.load ?? 0}</TableCell>
                  <TableCell className="min-w-40">
                    <p className="tabular text-footnote">{formatLakh(d.monthAssigned ?? 0)} of {formatLakh(d.monthTarget)}</p>
                    <div aria-hidden className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2">
                      <div className={cn("h-full rounded-full", (d.monthAssigned ?? 0) > (d.monthTarget ?? 1) ? "bg-warning" : "bg-primary")} style={{ width: `${Math.min(100, ((d.monthAssigned ?? 0) / Math.max(d.monthTarget ?? 1, 1)) * 100)}%` }} />
                    </div>
                  </TableCell>
                  {SKILLS.map((s) => {
                    const v = d.skills?.[s];
                    return (
                      <TableCell key={s} className="text-center">
                        <span className={cn("tabular inline-flex size-7 items-center justify-center rounded-full text-footnote font-semibold", v == null ? "text-muted-foreground" : v >= minimum ? "bg-success-soft text-success" : "bg-surface-2 text-muted-foreground")}>
                          {v ?? "–"}
                        </span>
                      </TableCell>
                    );
                  })}
                  <TableCell>
                    {ws.writable && <Button variant="ghost" size="icon" aria-label={`Edit ${d.name}`} onClick={() => setEditing(d)}><Pencil aria-hidden /></Button>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableScroll>
      </Section>
      <Section
        title="Visit people"
        description="Measurement executives cover their region (Delhi NCR, Mumbai); installation managers cover their own areas; anywhere else, the nearest installation manager or a vendor."
        status={ws.writable ? <Button size="sm" variant="outline" onClick={() => setAdding("worker")}><Plus aria-hidden /> Add visit person</Button> : undefined}
      >
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {[...ws.workers].sort((a, b) => Number(a.active === false) - Number(b.active === false) || a.kind.localeCompare(b.kind)).map((w) => (
            <li key={w.id} className="flex items-start justify-between gap-2 rounded border border-border p-3">
              <div>
                <p className="font-medium">
                  {w.name}
                  {w.active === false && <Badge tone="neutral" className="ml-2">Off the team</Badge>}
                </p>
                <p className="text-footnote text-muted-foreground">
                  {w.kind === "executive" ? `Measurement executive · ${w.region || "no region"}` : `Installation manager · ${(w.areas ?? []).join(", ") || "area to confirm"}`}
                </p>
                {punched(w.presence) && <Badge tone="success" className="mt-1">Punched in</Badge>}
              </div>
              {ws.writable && <Button variant="ghost" size="icon" aria-label={`Edit ${w.name}`} onClick={() => setEditingWorker(w)}><Pencil aria-hidden /></Button>}
            </li>
          ))}
        </ul>
      </Section>
      <DesignerDialog designer={editing} defaultTarget={ws.allocation?.monthlyTarget} onClose={() => setEditing(null)} />
      <WorkerDialog worker={editingWorker} onClose={() => setEditingWorker(null)} />
      <AddDialog kind={adding} onClose={() => setAdding(null)} />
    </div>
  );
}

function DesignerDialog({ designer: d, defaultTarget, onClose }: { designer: Designer | null; defaultTarget?: number; onClose: () => void }) {
  const save = useUpdateStaff();
  const [skills, setSkills] = useState<Partial<Record<SkillKey, number>>>({});
  const [target, setTarget] = useState<number | null>(null);
  const [capacity, setCapacity] = useState("");
  const [location, setLocation] = useState("");
  useEffect(() => {
    if (!d) return;
    setSkills({ ...(d.skills ?? {}) });
    setTarget(d.target ?? null);
    setCapacity(d.capacity ? String(d.capacity) : "");
    setLocation(d.location ?? "");
  }, [d]);
  const submit = () => {
    if (!d) return;
    const body: Parameters<typeof save.mutate>[0] = { id: d.id };
    const rated = Object.fromEntries(Object.entries(skills).filter(([, v]) => v != null)) as Record<SkillKey, number>;
    if (JSON.stringify(rated) !== JSON.stringify(d.skills ?? {})) body.skills = rated;
    if (target != null && target > 0 && target !== d.target) body.target = target;
    if (capacity && Number(capacity) !== d.capacity) body.capacity = Number(capacity);
    if (location.trim() && location.trim() !== d.location) body.location = location.trim();
    if (Object.keys(body).length === 1) return onClose();
    save.mutate(body, { onSuccess: onClose });
  };
  return (
    <Dialog open={!!d} onOpenChange={(v) => !v && onClose()}>
      {d && (
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{d.name}</DialogTitle>
            <DialogDescription>Skills from the Design Head’s matrix, this designer’s monthly target and how many open orders they can hold.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {SKILLS.map((s) => (
              <Field key={s} label={SKILL_LABEL[s]}>
                <Select value={skills[s] ?? ""} onChange={(e) => setSkills({ ...skills, [s]: e.target.value === "" ? undefined : Number(e.target.value) })}>
                  <option value="">Not rated</option>
                  {[0, 1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                </Select>
              </Field>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Monthly target" hint={target == null ? `Default ${formatLakh(defaultTarget)}` : formatLakh(target)}>
              <MoneyInput value={target} onChange={setTarget} />
            </Field>
            <Field label="Most open orders" hint="1–200. An existing cap cannot be removed here yet.">
              <Input type="number" inputMode="numeric" min={1} max={200} value={capacity} onChange={(e) => setCapacity(e.target.value)} />
            </Field>
            <Field label="Based in">
              <Input value={location} maxLength={160} onChange={(e) => setLocation(e.target.value)} />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button loading={save.isPending} onClick={submit}>Save</Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}

function WorkerDialog({ worker: w, onClose }: { worker: Worker | null; onClose: () => void }) {
  const save = useUpdateStaff();
  const [location, setLocation] = useState("");
  const [region, setRegion] = useState<"" | "Delhi NCR" | "Mumbai">("");
  useEffect(() => {
    if (!w) return;
    setLocation(w.location ?? "");
    setRegion((w.region as "" | "Delhi NCR" | "Mumbai") ?? "");
  }, [w]);
  return (
    <Dialog open={!!w} onOpenChange={(v) => !v && onClose()}>
      {w && (
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{w.name}</DialogTitle>
            <DialogDescription>{w.kind === "executive" ? "Measurement executive" : "Installation manager"}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Based in"><Input value={location} maxLength={160} onChange={(e) => setLocation(e.target.value)} /></Field>
            {w.kind === "executive" && (
              <Field label="Region" hint="Visits in this region go to this executive">
                <Select value={region} onChange={(e) => setRegion(e.target.value as typeof region)}>
                  <option value="">No region</option>
                  <option>Delhi NCR</option>
                  <option>Mumbai</option>
                </Select>
              </Field>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button
              loading={save.isPending}
              onClick={() => {
                const body: Parameters<typeof save.mutate>[0] = { id: w.id };
                if (location.trim() && location.trim() !== w.location) body.location = location.trim();
                if (w.kind === "executive" && region !== (w.region ?? "")) body.region = region;
                if (Object.keys(body).length === 1) return onClose();
                save.mutate(body, { onSuccess: onClose });
              }}
            >
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}

function AddDialog({ kind, onClose }: { kind: "designer" | "worker" | null; onClose: () => void }) {
  const addDesigner = useAddDesigner();
  const addWorker = useAddWorker();
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [workerKind, setWorkerKind] = useState<"executive" | "installation_manager">("installation_manager");
  const [region, setRegion] = useState<"" | "Delhi NCR" | "Mumbai">("");
  const [error, setError] = useState("");
  const close = () => (setName(""), setLocation(""), setRegion(""), setError(""), onClose());
  return (
    <Dialog open={!!kind} onOpenChange={(v) => !v && close()}>
      {kind && (
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{kind === "designer" ? "Add a designer" : "Add a visit person"}</DialogTitle>
            <DialogDescription>Staff from Zoho are added with Read staff from Zoho (Rules tab); add here only people Zoho does not have.</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim() || !location.trim()) return setError("Enter the name and where they are based.");
              const done = { onSuccess: close };
              if (kind === "designer") addDesigner.mutate({ name: name.trim(), location: location.trim(), payGrade: "" }, done);
              else addWorker.mutate({ name: name.trim(), location: location.trim(), kind: workerKind, region: workerKind === "executive" ? region : "" }, done);
            }}
          >
            <Field label="Name" required error={error}><Input value={name} maxLength={120} onChange={(e) => (setName(e.target.value), setError(""))} /></Field>
            <Field label="Based in" required><Input value={location} maxLength={160} onChange={(e) => (setLocation(e.target.value), setError(""))} /></Field>
            {kind === "worker" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Role">
                  <Select value={workerKind} onChange={(e) => setWorkerKind(e.target.value as typeof workerKind)}>
                    <option value="installation_manager">Installation manager</option>
                    <option value="executive">Measurement executive</option>
                  </Select>
                </Field>
                {workerKind === "executive" && (
                  <Field label="Region">
                    <Select value={region} onChange={(e) => setRegion(e.target.value as typeof region)}>
                      <option value="">No region</option>
                      <option>Delhi NCR</option>
                      <option>Mumbai</option>
                    </Select>
                  </Field>
                )}
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close}>Cancel</Button>
              <Button type="submit" loading={addDesigner.isPending || addWorker.isPending}>Add</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      )}
    </Dialog>
  );
}
