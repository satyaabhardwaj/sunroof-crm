"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Plus, RotateCcw, Search, X } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { createApiClient } from "@/lib/api-client";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { zohoChip } from "./tones";

/*
 * The leads table's columns, as in Zoho (9 Dec 2026, owner: "add columns from Zoho, only what is relevant for sales,
 * and arrange them as I like"): the table's own columns and Zoho's Deal fields (backend/sales_columns.py, the sales
 * fields Zoho has, by how full they are) can be shown, hidden and dragged into any order. Each page keeps its own
 * arrangement in this browser; Zoho's values come from the CRM's copy of Zoho (no Zoho call while browsing).
 */
export type ZohoField = { api: string; label: string; type: string; group: string; filled: number };
export type BuiltIn = { id: string; label: string };

const api = createApiClient();
const ZOHO = "z:";
export const isZoho = (id: string) => id.startsWith(ZOHO);
export const zohoApi = (id: string) => id.slice(ZOHO.length);

export function useZohoCatalog() {
  return useQuery({ queryKey: ["sales-columns-catalog"], staleTime: 60 * 60_000, queryFn: async () => (await api.get<{ fields: ZohoField[] }>("/api/sales/columns/catalog")).data.fields });
}

/** The chosen Zoho fields' values for every lead the viewer has. */
export function useZohoValues(ids: string[]) {
  const fields = ids.filter(isZoho).map(zohoApi).sort();
  return useQuery({
    queryKey: ["sales-columns", fields.join(",")],
    enabled: fields.length > 0,
    staleTime: 30_000,
    queryFn: async () => (await api.get<{ values: Record<string, Record<string, unknown>> }>(`/api/sales/columns?fields=${encodeURIComponent(fields.join(","))}`)).data.values,
  });
}

/** The columns shown on one page, in order; kept in this browser for that page. */
export function useColumns(viewKey: string, builtIns: BuiltIn[]) {
  const key = "sales-columns:" + viewKey;
  const defaults = useMemo(() => builtIns.map((b) => b.id), [builtIns]);
  const [order, setOrder] = useState<string[] | null>(null);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || "null");
      if (Array.isArray(saved)) setOrder(saved);
    } catch {
      /* nothing kept */
    }
  }, [key]);
  const save = useCallback(
    (next: string[] | null) => {
      setOrder(next);
      try {
        if (next) localStorage.setItem(key, JSON.stringify(next));
        else localStorage.removeItem(key);
      } catch {
        /* the arrangement just won't be kept */
      }
    },
    [key],
  );
  // Only the table's own columns that exist on this page (the Sales Head's Pipeline disposition, Master data's sales manager).
  const shown = (order ?? defaults).filter((id) => isZoho(id) || defaults.includes(id));
  return { shown, set: save, reset: () => save(null), custom: order != null };
}

/** A Zoho value as a cell shows it: money as rupees, dates as the day, a link as "Open", a choice in Zoho's colour. */
export function ZohoCell({ field, value, colours }: { field?: ZohoField; value: unknown; colours?: Record<string, string> }) {
  if (value == null || value === "") return <span className="text-muted-foreground">—</span>;
  const t = field?.type ?? "text";
  if ((t === "currency" || t === "formula" || t === "rollup_summary") && typeof value === "number")
    return <span className="tabular whitespace-nowrap">{formatMoney(Math.round(value * 100))}</span>;
  if (t === "double" || t === "integer" || t === "bigint" || t === "percent") return <span className="tabular">{String(value)}</span>;
  if (t === "date" || t === "datetime") {
    const d = new Date(String(value));
    if (!isNaN(+d))
      return <span className="whitespace-nowrap">{d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "2-digit" })}{t === "datetime" ? " · " + d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }) : ""}</span>;
  }
  if (t === "website" && /^https?:\/\//.test(String(value)))
    return (
      <a href={String(value)} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="font-medium text-brand-ink underline">
        Open
      </a>
    );
  if (t === "picklist" || t === "multiselectpicklist")
    return (
      <span className="inline-block max-w-[180px] truncate rounded-full bg-surface-2 px-2.5 py-0.5 text-footnote font-medium" style={zohoChip(colours?.[String(value)])}>
        {String(value)}
      </span>
    );
  return <span className="line-clamp-2 max-w-[260px] text-footnote">{String(value)}</span>;
}

/** Arrange the columns: drag the shown ones into order, hide one, add the table's own or any of Zoho's sales fields. */
export function ColumnsPanel({ open, onClose, builtIns, cols }: { open: boolean; onClose: () => void; builtIns: BuiltIn[]; cols: ReturnType<typeof useColumns> }) {
  const catalog = useZohoCatalog();
  const [q, setQ] = useState("");
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const label = (id: string) => (isZoho(id) ? catalog.data?.find((f) => f.api === zohoApi(id))?.label ?? zohoApi(id) : builtIns.find((b) => b.id === id)?.label ?? id);
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    cols.set(arrayMove(cols.shown, cols.shown.indexOf(String(e.active.id)), cols.shown.indexOf(String(e.over.id))));
  };
  const hiddenOwn = builtIns.filter((b) => !cols.shown.includes(b.id));
  const term = q.trim().toLowerCase();
  const zoho = (catalog.data ?? []).filter((f) => !cols.shown.includes(ZOHO + f.api) && (!term || f.label.toLowerCase().includes(term) || f.api.toLowerCase().includes(term)));
  const groups = [...new Set(zoho.map((f) => f.group))];
  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      {open && (
        <SheetContent
          width="sm:max-w-lg"
          aria-describedby={undefined}
          header={
            <div>
              <SheetTitle className="text-headline">Columns</SheetTitle>
              <SheetDescription className="text-footnote text-muted-foreground">Drag to arrange, × to hide, + to add. Kept for this page in this browser.</SheetDescription>
            </div>
          }
        >
          <div className="grid gap-6 pb-10">
            <section className="grid gap-2">
              <div className="flex items-center justify-between">
                <h3 className="text-footnote font-semibold uppercase tracking-wide text-muted-foreground">Shown · {cols.shown.length}</h3>
                {cols.custom && (
                  <button type="button" onClick={cols.reset} className="flex items-center gap-1 text-footnote font-medium text-brand-ink">
                    <RotateCcw aria-hidden className="size-3.5" /> As it was
                  </button>
                )}
              </div>
              <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                <SortableContext items={cols.shown} strategy={verticalListSortingStrategy}>
                  <ul className="grid gap-1.5">
                    {cols.shown.map((id) => (
                      <SortableRow key={id} id={id} label={label(id)} zoho={isZoho(id)} onHide={cols.shown.length > 1 ? () => cols.set(cols.shown.filter((x) => x !== id)) : undefined} />
                    ))}
                  </ul>
                </SortableContext>
              </DndContext>
            </section>

            {hiddenOwn.length > 0 && (
              <section className="grid gap-2">
                <h3 className="text-footnote font-semibold uppercase tracking-wide text-muted-foreground">The table&apos;s own, hidden</h3>
                <ul className="flex flex-wrap gap-1.5">
                  {hiddenOwn.map((b) => (
                    <li key={b.id}>
                      <AddChip label={b.label} onAdd={() => cols.set([...cols.shown, b.id])} />
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="grid gap-3">
              <h3 className="text-footnote font-semibold uppercase tracking-wide text-muted-foreground">Add from Zoho</h3>
              <label className="relative">
                <span className="sr-only">Find a Zoho field</span>
                <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a field: budget, follow-up, region…" className="h-10 w-full rounded-full border border-input bg-surface pl-9 pr-3 text-callout" />
              </label>
              {catalog.isLoading && <p className="text-footnote text-muted-foreground">Loading Zoho&apos;s fields…</p>}
              {groups.map((g) => (
                <div key={g} className="grid gap-1.5">
                  <p className="text-caption font-medium text-muted-foreground">{g}</p>
                  <ul className="flex flex-wrap gap-1.5">
                    {zoho
                      .filter((f) => f.group === g)
                      .map((f) => (
                        <li key={f.api}>
                          <AddChip label={f.label} note={`${Math.round(f.filled * 100)}% filled`} onAdd={() => cols.set([...cols.shown, ZOHO + f.api])} />
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
              {!catalog.isLoading && !zoho.length && <p className="text-footnote text-muted-foreground">{term ? "No Zoho field by that name." : "Every Zoho field is shown already."}</p>}
            </section>
          </div>
        </SheetContent>
      )}
    </Sheet>
  );
}

function SortableRow({ id, label, zoho, onHide }: { id: string; label: string; zoho: boolean; onHide?: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn("flex items-center gap-2 rounded-xl border border-border bg-surface px-2 py-1.5 shadow-1", isDragging && "z-10 shadow-2")}>
      <button type="button" {...attributes} {...listeners} aria-label={`Move ${label}`} className="grid size-8 cursor-grab place-items-center rounded-lg text-muted-foreground hover:bg-surface-2 active:cursor-grabbing">
        <GripVertical aria-hidden className="size-4" />
      </button>
      <span className="min-w-0 flex-1 truncate text-callout">{label}</span>
      {zoho && <span className="rounded-full bg-sky-100 px-2 py-0.5 text-caption font-medium text-sky-800">Zoho</span>}
      {onHide && (
        <button type="button" onClick={onHide} aria-label={`Hide ${label}`} className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-surface-2 hover:text-danger">
          <X aria-hidden className="size-4" />
        </button>
      )}
    </li>
  );
}

function AddChip({ label, note, onAdd }: { label: string; note?: string; onAdd: () => void }) {
  return (
    <button type="button" onClick={onAdd} title={note} className="inline-flex h-8 items-center gap-1 rounded-full border border-border bg-surface px-3 text-footnote hover:border-brand hover:text-brand-ink">
      <Plus aria-hidden className="size-3.5" /> {label}
    </button>
  );
}
