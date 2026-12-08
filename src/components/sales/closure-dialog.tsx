"use client";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SkeletonList } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/ui/states";
import { createApiClient, apiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { DealFiles } from "./deal-files";
import { zohoChip } from "./tones";

type Field = { key: string; label: string; type: string; required?: boolean; options?: string[]; hidden?: boolean; defaultToday?: boolean };
/** A group behind a switch (backend/closure_form.json "reveal"): closed until needed; `key` is the Zoho field the switch writes. */
type Reveal = { label: string; key?: string; on?: string; off?: string };
/** `files`: a place to add files in this group; needed once `requiredWith` holds something (the receipt with the money). */
type Group = { group: string; hint?: string; reveal?: Reveal; fields: Field[]; files?: { kind: string; label: string; requiredWith?: string } };
type ZohoFile = { kind: "field" | "attachment"; id: string; name: string; size: number | null; at: string | null; by: string | null; closure: boolean };
type Form = { dealId: string; title: string; owner: string | null; groups: Group[]; values: Record<string, unknown>; closedAt: string | null; zohoOrderId: string | null; colours: Record<string, Record<string, string>> };

const api = createApiClient();
const select = "h-11 w-full rounded-xl border border-input bg-surface px-3 text-callout focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring";
const filled = (v: unknown) => !(v == null || v === "" || (Array.isArray(v) && !v.length));
const today = () => new Date().toLocaleDateString("en-CA");

/**
 * The order closure form, made short (8 Dec 2026, the owner: "ask little; show the rest only when it is needed").
 * Two groups are always there (the order, where). Everything else sits behind a switch — "An architect is involved",
 * "Add the full site address"… — and opens only when switched on, or by itself when it already holds something.
 * Short choices are one tap (chips), not dropdowns. The button says what is still missing instead of failing on save.
 */
export function ClosureDialog({ dealId, onClose, onSaved }: { dealId: string | null; onClose: () => void; onSaved: () => void }) {
  const form = useQuery({ queryKey: ["closure", dealId], enabled: !!dealId, queryFn: async () => (await api.get<Form>(`/api/sales/closure/${dealId}`)).data });
  const files = useQuery({
    queryKey: ["closure-files", dealId],
    enabled: !!dealId,
    queryFn: async () => (await api.get<{ files: ZohoFile[] }>(`/api/sales/closure/${dealId}/files`)).data.files,
  });
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const d = form.data;
    if (!d) return;
    const v: Record<string, unknown> = { ...d.values };
    for (const g of d.groups) for (const f of g.fields) if (f.defaultToday && !filled(v[f.key])) v[f.key] = today(); // the booking date
    setValues(v);
    // A switch starts on when its group already holds something (prefilled from the lead, or saved before).
    const o: Record<string, boolean> = {};
    for (const g of d.groups)
      if (g.reveal) o[g.group] = g.reveal.key ? v[g.reveal.key] === (g.reveal.on ?? "Yes") : g.fields.some((f) => !f.hidden && filled(v[f.key]));
    setOpen(o);
    setProblem("");
  }, [form.data]);

  const set = (k: string, v: unknown) => {
    setValues((x) => ({ ...x, [k]: v }));
    setProblem("");
  };
  const toggle = (g: Group, on: boolean) => {
    setOpen((x) => ({ ...x, [g.group]: on }));
    setValues((x) => {
      const next = { ...x };
      if (!on) for (const f of g.fields) delete next[f.key]; // switched off: nothing of it is sent
      if (g.reveal?.key) next[g.reveal.key] = on ? (g.reveal.on ?? "Yes") : (g.reveal.off ?? "No");
      return next;
    });
  };

  const groups = form.data?.groups ?? [];
  const shown = (g: Group) => !g.reveal || open[g.group];
  const [fileCounts, setFileCounts] = useState<Record<string, number>>({});
  const fileNeeded = (g: Group) => !!g.files?.requiredWith && filled(values[g.files.requiredWith]);
  const missing = useMemo(
    () =>
      groups.filter(shown).flatMap((g) => [
        ...g.fields.filter((f) => f.required && !f.hidden && !filled(values[f.key])).map((f) => f.label),
        ...(g.files && fileNeeded(g) && !fileCounts[g.files.kind] ? [g.files.label] : []),
      ]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [groups, values, open, fileCounts],
  );

  async function save() {
    setSaving(true);
    try {
      const r = await api.post<{ pushMode: string; zohoOrderId: string | null }>("/api/sales/closure", { dealId, fields: values });
      toast.success(r.data.pushMode === "live" ? "Deal closed. The order goes to Zoho in the next batch." : "Deal closed. The order is ready for Zoho (nothing is sent yet: dry run).");
      onSaved();
      onClose();
    } catch (e) {
      setProblem(apiError(e));
    } finally {
      setSaving(false);
    }
  }

  const input = (f: Field) => {
    const v = values[f.key];
    const id = "cf-" + f.key;
    // Up to six choices: one tap each. Longer lists (the state) stay a dropdown.
    if (f.type === "pick" && (f.options?.length ?? 0) <= 6)
      return (
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-labelledby={id + "-l"}>
          {f.options?.map((o) => (
            <Chip key={o} on={v === o} onClick={() => set(f.key, v === o ? "" : o)} role="radio" style={v === o ? undefined : zohoChip(form.data?.colours[f.key]?.[o])}>
              {o}
            </Chip>
          ))}
        </div>
      );
    if (f.type === "pick")
      return (
        <select id={id} className={select} value={String(v ?? "")} onChange={(e) => set(f.key, e.target.value)}>
          <option value="">Choose…</option>
          {f.options?.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      );
    if (f.type === "multi") {
      const on = Array.isArray(v) ? (v as string[]) : v ? [String(v)] : [];
      return (
        <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby={id + "-l"}>
          {f.options?.map((o) => (
            <Chip key={o} on={on.includes(o)} onClick={() => set(f.key, on.includes(o) ? on.filter((x) => x !== o) : [...on, o])}>
              {o}
            </Chip>
          ))}
        </div>
      );
    }
    const type = f.type === "date" ? "date" : f.type === "tel" ? "tel" : f.type === "email" ? "email" : f.type === "url" ? "url" : "text";
    return (
      <Input
        id={id}
        className="h-11 rounded-xl"
        type={type}
        inputMode={["money", "number", "percent"].includes(f.type) ? "decimal" : type === "tel" ? "tel" : undefined}
        placeholder={f.type === "money" ? "₹" : f.type === "percent" ? "%" : undefined}
        value={String(v ?? "")}
        onChange={(e) => set(f.key, e.target.value)}
      />
    );
  };

  const fieldGrid = (g: Group) => (
    <div className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-2">
      {g.fields
        .filter((f) => !f.hidden)
        .map((f) => (
          <div key={f.key} className={cn("grid gap-1.5", ["multi", "pick"].includes(f.type) && (f.options?.length ?? 0) > 2 && "sm:col-span-2")}>
            <label id={"cf-" + f.key + "-l"} htmlFor={"cf-" + f.key} className="text-footnote font-medium text-muted-foreground">
              {f.label}
              {f.required && !filled(values[f.key]) && <span className="text-danger"> · needed</span>}
            </label>
            {input(f)}
          </div>
        ))}
    </div>
  );

  const closureFile = files.data?.find((f) => f.closure) ?? files.data?.[0];

  return (
    <Dialog open={!!dealId} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{form.data?.closedAt ? "The order" : "Close the deal"}</DialogTitle>
          <DialogDescription>
            {form.data ? form.data.title + (form.data.owner ? " · " + form.data.owner : "") : "Opening…"}
          </DialogDescription>
        </DialogHeader>

        {form.isError ? (
          <ErrorState message={apiError(form.error)} onRetry={() => form.refetch()} />
        ) : !form.data ? (
          <SkeletonList rows={5} label="Opening the form" />
        ) : (
          <div className="grid gap-5">
            {groups
              .filter((g) => !g.reveal)
              .map((g) => (
                <section key={g.group} aria-label={g.group} className="grid gap-3 rounded-2xl border border-border bg-surface p-4 shadow-1">
                  <div>
                    <h3 className="text-headline">{g.group}</h3>
                    {g.hint && <p className="text-footnote text-muted-foreground">{g.hint}</p>}
                  </div>
                  {fieldGrid(g)}
                </section>
              ))}

            <section aria-label="Only if it applies" className="grid gap-2">
              <h3 className="px-1 text-footnote font-semibold uppercase tracking-wide text-muted-foreground">Only if it applies</h3>
              <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface shadow-1">
                {groups
                  .filter((g) => g.reveal)
                  .map((g) => (
                    <li key={g.group}>
                      <Toggle on={!!open[g.group]} onChange={(on) => toggle(g, on)} label={g.reveal!.label} />
                      {open[g.group] && (
                        <div className="grid gap-4 border-t border-border/60 bg-surface-2/40 p-4">
                          {fieldGrid(g)}
                          {g.files && dealId && (
                            <DealFiles dealId={dealId} kind={g.files.kind} label={g.files.label} needed={fileNeeded(g)} onCount={(n) => setFileCounts((c) => (c[g.files!.kind] === n ? c : { ...c, [g.files!.kind]: n }))} />
                          )}
                        </div>
                      )}
                    </li>
                  ))}
              </ul>
            </section>

            <p className="flex items-center gap-2 px-1 text-footnote text-muted-foreground">
              <FileText aria-hidden className="size-4 shrink-0" />
              {files.isError ? (
                "Could not look for the closure form file in Zoho."
              ) : !files.data ? (
                "Looking for the closure form file in Zoho…"
              ) : closureFile ? (
                <>
                  Closure form file:{" "}
                  <a className="font-medium text-primary underline" href={`/api/sales/closure/${dealId}/files/${closureFile.kind}/${closureFile.id}`} target="_blank" rel="noopener">
                    {closureFile.name}
                  </a>
                  {files.data.length > 1 && ` (+${files.data.length - 1} more in Zoho)`}
                </>
              ) : (
                "No closure form file in Zoho yet."
              )}
            </p>
          </div>
        )}

        {problem && (
          <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-footnote text-danger">
            {problem}
          </p>
        )}
        <DialogFooter className="items-center gap-3 sm:justify-between">
          <p className="text-footnote text-muted-foreground" aria-live="polite">
            {!form.data ? "" : missing.length ? `Still needed: ${missing.join(", ")}` : "Everything needed is in."}
          </p>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={save} disabled={saving || !form.data || missing.length > 0}>
              {saving ? "Saving…" : form.data?.closedAt ? "Save changes" : "Close the deal"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function Chip({ on, onClick, children, role, style }: { on: boolean; onClick: () => void; children: React.ReactNode; role?: string; style?: React.CSSProperties }) {
  return (
    <button
      type="button"
      role={role}
      aria-pressed={role ? undefined : on}
      aria-checked={role ? on : undefined}
      onClick={onClick}
      style={style}
      className={cn(
        "inline-flex h-10 items-center gap-1.5 rounded-full border px-4 text-callout transition-colors",
        on ? "border-brand bg-brand text-brand-foreground" : "border-border bg-surface hover:bg-surface-2",
      )}
    >
      {on && <Check aria-hidden className="size-4" />}
      {children}
    </button>
  );
}

function Toggle({ on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="flex min-h-14 w-full items-center justify-between gap-4 px-4 text-left hover:bg-surface-2/60">
      <span className={cn("text-callout", on && "font-semibold")}>{label}</span>
      <span aria-hidden className={cn("relative h-7 w-12 shrink-0 rounded-full transition-colors", on ? "bg-brand" : "bg-border")}>
        <span className={cn("absolute top-0.5 size-6 rounded-full bg-white shadow-1 transition-transform", on ? "translate-x-[22px]" : "translate-x-0.5")} />
      </span>
    </button>
  );
}
