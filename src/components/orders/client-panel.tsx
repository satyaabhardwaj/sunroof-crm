"use client";
import { useState } from "react";
import { useForm, type FieldValues, type UseFormReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";
import { Notice } from "@/components/ui/states";
import { Textarea } from "@/components/ui/textarea";
import { useAddArea, useContact, useKeyDates, useProfile } from "@/hooks/use-order-details";
import { useEditing } from "@/hooks/use-workspace";
import { formatMoney } from "@/lib/money";
import { contactSchema, keyDatesSchema, profileSchema } from "@/lib/schemas/sunroof";
import type { KeyDates, Order, Workspace } from "@/types/sunroof";
import { Section } from "./parts";

/** Only the fields the person changed (the backend says "Nothing changed" otherwise). */
function changed<T extends FieldValues>(form: UseFormReturn<T>, values: T) {
  const dirty = form.formState.dirtyFields as Record<string, unknown>;
  return Object.fromEntries(Object.entries(values).filter(([k]) => dirty[k])) as Partial<T>;
}

export function ClientPanel({ order: o, ws }: { order: Order; ws: Workspace }) {
  return (
    <div className="grid gap-4">
      {(o.gaps ?? []).length > 0 && (
        <Notice tone="warning">
          <p className="font-medium">Missing from Sales</p>
          <ul className="mt-1 list-inside list-disc">{o.gaps!.map((g) => <li key={g}>{g}</li>)}</ul>
          <p className="mt-1">Fill them in below; no need to send it back to Sales.</p>
        </Notice>
      )}
      {o.siteAsk && !o.siteAsk.answeredAt && (
        <Notice tone="warning">
          <p className="font-medium">{o.siteAsk.by || "Measurement"} needs more details for the site visit</p>
          {o.siteAsk.items.length > 0 && <ul className="mt-1 list-inside list-disc">{o.siteAsk.items.map((i) => <li key={i}>{i}</li>)}</ul>}
          {o.siteAsk.note && <p className="mt-1">“{o.siteAsk.note}”</p>}
          <p className="mt-1">Fill them in below and save; they are told straight away.</p>
        </Notice>
      )}
      <ContactForm order={o} writable={ws.writable} />
      <DatesForm order={o} writable={ws.writable} />
      <ProfileForm order={o} writable={ws.writable} />
      <AreasCard order={o} ws={ws} />
    </div>
  );
}

const CONTACT_FIELDS: [keyof z.input<typeof contactSchema>, string, string?][] = [
  ["phone", "Client phone", "tel"], ["email", "Client email", "email"], ["shippingAddress", "Shipping address"], ["city", "City"], ["state", "State"],
  ["country", "Country"], ["architect", "Architect"], ["poc", "Contact person"], ["pocPhone", "Contact person's phone", "tel"], ["billingName", "Billing name"],
];

function ContactForm({ order: o, writable }: { order: Order; writable: boolean }) {
  const save = useContact();
  const defaults = Object.fromEntries(CONTACT_FIELDS.map(([k]) => [k, (o[k as keyof Order] as string) ?? ""]));
  const form = useForm<z.input<typeof contactSchema>>({ resolver: zodResolver(contactSchema), values: defaults, resetOptions: { keepDirtyValues: true } });
  useEditing(form.formState.isDirty);
  const e = form.formState.errors;
  return (
    <Section title="Client details">
      <form
        className="grid gap-3"
        onSubmit={form.handleSubmit(async (v) => {
          const diff = changed(form, v);
          if (!Object.keys(diff).length) return;
          await save.mutateAsync({ orderId: o.id, ...diff }).then(() => form.reset(v), () => undefined);
        })}
      >
        <fieldset disabled={!writable} className="grid gap-3 sm:grid-cols-2">
          <legend className="sr-only">Client details</legend>
          {CONTACT_FIELDS.map(([k, label, type]) =>
            k === "shippingAddress" ? (
              <Field key={k} label={label} className="sm:col-span-2" error={e[k]?.message}>
                <Textarea rows={2} maxLength={1000} {...form.register(k)} />
              </Field>
            ) : (
              <Field key={k} label={label} error={e[k]?.message}>
                <Input type={type ?? "text"} autoComplete="off" {...form.register(k)} />
              </Field>
            ),
          )}
        </fieldset>
        {writable && (
          <div className="flex gap-2">
            <Button type="submit" disabled={!form.formState.isDirty} loading={save.isPending}>Save client details</Button>
            {form.formState.isDirty && <Button type="button" variant="ghost" onClick={() => form.reset()}>Undo changes</Button>}
          </div>
        )}
      </form>
    </Section>
  );
}

const DATE_FIELDS: [keyof KeyDates, string, string][] = [
  ["requiredDispatch", "Client needs it by", "Required to send to the factory; the factory may move it"],
  ["rafterDispatch", "Rafter dispatch", "Due date for the rafter dispatch tasks"],
  ["consoleDispatch", "Console dispatch", "Due date for the console dispatch tasks"],
  ["rafterInstallation", "Rafter installation", ""],
  ["consoleInstallation", "Console installation", ""],
  ["inauguration", "Puja / handover (tentative)", ""],
];

function DatesForm({ order: o, writable }: { order: Order; writable: boolean }) {
  const save = useKeyDates();
  const defaults = Object.fromEntries(DATE_FIELDS.map(([k]) => [k, o.dates?.[k] ?? ""]));
  const form = useForm<Record<string, string>>({ values: defaults, resetOptions: { keepDirtyValues: true } });
  useEditing(form.formState.isDirty);
  return (
    <Section id="dates-section" title="Dates" description="Only the dates you change are saved. Clear a box to remove a date.">
      <form
        className="grid gap-3"
        onSubmit={form.handleSubmit(async (v) => {
          const diff = Object.fromEntries(Object.entries(changed(form, v)).map(([k, d]) => [k, d || null]));
          const parsed = keyDatesSchema.safeParse(diff);
          if (!parsed.success || !Object.keys(diff).length) return;
          await save.mutateAsync({ orderId: o.id, ...parsed.data }).then(() => form.reset(v), () => undefined);
        })}
      >
        <fieldset disabled={!writable} className="grid gap-3 sm:grid-cols-2">
          <legend className="sr-only">Key dates</legend>
          {DATE_FIELDS.map(([k, label, hint]) => (
            <Field key={k} label={label} hint={hint || undefined}>
              <Input type="date" {...form.register(k)} />
            </Field>
          ))}
        </fieldset>
        {writable && (
          <Button type="submit" className="justify-self-start" disabled={!form.formState.isDirty} loading={save.isPending}>Save dates</Button>
        )}
      </form>
    </Section>
  );
}

function ProfileForm({ order: o, writable }: { order: Order; writable: boolean }) {
  const save = useProfile();
  const form = useForm<z.input<typeof profileSchema>>({
    resolver: zodResolver(profileSchema),
    values: { clientType: o.clientType ?? "normal", projectType: o.projectType ?? "residential", complex: !!o.complex, squareFeet: o.squareFeet ?? 0 },
    resetOptions: { keepDirtyValues: true },
  });
  useEditing(form.formState.isDirty);
  return (
    <Section title="Project profile" description="Used to match designers by skill.">
      <form
        className="grid gap-3"
        onSubmit={form.handleSubmit(async (v) => {
          const diff = changed(form, v);
          if (Object.keys(diff).length) await save.mutateAsync({ orderId: o.id, ...diff }).then(() => form.reset(v), () => undefined);
        })}
      >
        <fieldset disabled={!writable} className="grid gap-3 sm:grid-cols-3">
          <legend className="sr-only">Project profile</legend>
          <Field label="Client type">
            <Select {...form.register("clientType")}>
              <option value="normal">Normal</option>
              <option value="hni">HNI</option>
              <option value="celebrity">Celebrity</option>
            </Select>
          </Field>
          <Field label="Project type">
            <Select {...form.register("projectType")}>
              <option value="residential">Residential</option>
              <option value="commercial">Commercial</option>
            </Select>
          </Field>
          <Field label="Size (sq ft)" error={form.formState.errors.squareFeet ? "Enter whole square feet." : undefined}>
            <Input type="number" inputMode="numeric" min={0} {...form.register("squareFeet", { valueAsNumber: true })} />
          </Field>
          <label className="flex min-h-tap items-center gap-3 text-callout sm:col-span-3">
            <Checkbox checked={!!form.watch("complex")} onCheckedChange={(v) => form.setValue("complex", v === true, { shouldDirty: true })} />
            Complex site
          </label>
        </fieldset>
        {writable && <Button type="submit" className="justify-self-start" disabled={!form.formState.isDirty} loading={save.isPending}>Save profile</Button>}
      </form>
    </Section>
  );
}

function AreasCard({ order: o, ws }: { order: Order; ws: Workspace }) {
  const [open, setOpen] = useState(false);
  const root = o.parentId ? ws.orders.find((x) => x.id === o.parentId) : o;
  const areas = ws.orders.filter((x) => x.parentId === (root?.id ?? o.id));
  const canAdd = ws.writable && !["dispatched", "cleared"].includes((root ?? o).stage);
  return (
    <Section title="Areas" description="Extra areas under this project run their own workflow and payments, and ship with the main order unless you say otherwise.">
      {o.parentId && root && <p className="text-callout">This is an area of <span className="font-medium">{root.reference}</span>{o.area ? ` (${o.area})` : ""}.</p>}
      {areas.length > 0 && (
        <ul className="grid gap-1 text-callout">
          {areas.map((a) => <li key={a.id}><span className="tabular font-medium">{a.reference}</span> · {a.area} · {a.stageInfo?.label}</li>)}
        </ul>
      )}
      {canAdd && (
        <Button variant="outline" className="justify-self-start" onClick={() => setOpen(true)}>
          <Plus aria-hidden /> Add an area
        </Button>
      )}
      <AreaDialog order={root ?? o} open={open} onClose={() => setOpen(false)} />
    </Section>
  );
}

function AreaDialog({ order: o, open, onClose }: { order: Order; open: boolean; onClose: () => void }) {
  const add = useAddArea();
  const [name, setName] = useState("");
  const [value, setValue] = useState<number | null>(null);
  const [ship, setShip] = useState(true);
  const [models, setModels] = useState([{ code: "", quantity: 1 }]);
  const [error, setError] = useState("");
  const reset = () => (setName(""), setValue(null), setShip(true), setModels([{ code: "", quantity: 1 }]), setError(""));
  return (
    <Dialog open={open} onOpenChange={(v) => !v && (reset(), onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add an area to {o.reference}</DialogTitle>
          <DialogDescription>It gets the next number under {o.reference}, copies the client details and stays with you.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const lines = models.filter((m) => m.code.trim());
            if (!name.trim()) return setError("Name the area, for example Terrace.");
            if (lines.some((m) => !(m.quantity >= 1))) return setError("Each model needs a quantity of at least 1.");
            add.mutate({ orderId: o.id, name: name.trim(), models: lines.map((m) => ({ code: m.code.trim(), quantity: m.quantity })), value, shipWithParent: ship },
              { onSuccess: () => (reset(), onClose()) });
          }}
        >
          <Field label="Area name" required error={error}>
            <Input value={name} onChange={(e) => (setName(e.target.value), setError(""))} maxLength={120} placeholder="Terrace" />
          </Field>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-callout font-medium">Models</legend>
            {models.map((m, i) => (
              <div key={i} className="flex gap-2">
                <Input aria-label={`Model ${i + 1} code`} placeholder="Model code" value={m.code} maxLength={80} onChange={(e) => setModels(models.map((x, j) => (j === i ? { ...x, code: e.target.value } : x)))} />
                <Input aria-label={`Model ${i + 1} quantity`} type="number" min={1} className="w-24" value={m.quantity} onChange={(e) => setModels(models.map((x, j) => (j === i ? { ...x, quantity: e.target.valueAsNumber } : x)))} />
                <Button type="button" variant="ghost" size="icon" aria-label={`Remove model ${i + 1}`} disabled={models.length === 1} onClick={() => setModels(models.filter((_, j) => j !== i))}>
                  <Trash2 aria-hidden />
                </Button>
              </div>
            ))}
            <Button type="button" variant="ghost" size="sm" className="justify-self-start" onClick={() => setModels([...models, { code: "", quantity: 1 }])}><Plus aria-hidden /> Another model</Button>
          </fieldset>
          <Field label="Value (optional)" hint={value != null ? formatMoney(value) : "Counts towards your monthly revenue"}>
            <MoneyInput value={value} onChange={setValue} />
          </Field>
          <label className="flex min-h-tap items-center gap-3 text-callout">
            <Checkbox checked={ship} onCheckedChange={(v) => setShip(v === true)} /> Ships with the main order
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => (reset(), onClose())}>Cancel</Button>
            <Button type="submit" loading={add.isPending}>Add area</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
